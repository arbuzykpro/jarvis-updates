import * as THREE from 'three'
import { tintHex } from './theme'

/** One unit is one design pixel, with the origin at the centre of the globe. */
const VIEW = { left: -211, right: 216, top: 92, bottom: -85 }
const RADIUS = 72
const CYAN = 0x7fc4e8

interface Orbit { x: number; y: number; a: number; b: number; tilt: number; opacity: number; nodes: { angle: number; size: number }[] }
/** Orbit shapes and starting node positions measured from the design. */
const ORBITS: Orbit[] = [
  { x: 0, y: -3, a: 132.5, b: 6, tilt: 0.4, opacity: 0.25, nodes: [{ angle: 2.68, size: 13 }, { angle: -0.48, size: 23 }] },
  { x: 0, y: 14, a: 106.5, b: 32, tilt: 1, opacity: 0.25, nodes: [{ angle: 2.05, size: 21 }] },
  { x: -5, y: 9.5, a: 120.6, b: 23, tilt: 27, opacity: 0.27, nodes: [{ angle: 0.76, size: 12 }, { angle: 3.42, size: 16 }] },
  { x: 0, y: -1, a: 196, b: 77, tilt: 0, opacity: 0.045, nodes: [] }
]

export class Core {
  private readonly renderer: THREE.WebGLRenderer
  private readonly scene = new THREE.Scene()
  private readonly camera = new THREE.OrthographicCamera(VIEW.left, VIEW.right, VIEW.top, VIEW.bottom, -400, 400)
  private readonly globe = new THREE.Group()
  private readonly nodes: { sprite: THREE.Sprite; orbit: Orbit; angle: number; size: number }[] = []
  private readonly glow: THREE.Sprite
  private readonly halo: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>
  private readonly floor: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>
  private readonly dust: THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial>
  private readonly meshes: THREE.LineBasicMaterial[] = []
  /** Every coloured part with its original colour, for the themes. */
  private readonly colours: { target: { setHex(hex: number): unknown }; hex: number }[] = []
  private readonly light = { rim: { value: new THREE.Color() }, bleed: { value: new THREE.Color() }, floor: { value: new THREE.Color() } }
  private time = 0

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' })
    this.renderer.setClearColor(0, 0)
    const spot = spotTexture()

    this.globe.rotation.set(0.35, 0, 0.18)
    this.scene.add(disc(RADIUS - 1, 0x020b18, 0.62))
    this.glow = new THREE.Sprite(additive(new THREE.SpriteMaterial({ map: spot, color: 0x3a7fa0 })))
    this.scene.add(this.glow)

    const sphere = new THREE.IcosahedronGeometry(RADIUS * 0.985, 3)
    this.globe.add(this.lines(new THREE.EdgesGeometry(sphere, 0), 0.13))
    this.globe.add(this.lines(chords(170), 0.2))
    this.globe.add(new THREE.Points(scatter(150, RADIUS * 0.985, RADIUS * 1.03), additive(new THREE.PointsMaterial({ color: 0xbfe9ff, size: 1.6, map: spot, sizeAttenuation: false, opacity: 0.6 }))))
    this.scene.add(this.globe)

    this.halo = new THREE.Mesh(new THREE.PlaneGeometry(RADIUS * 3, RADIUS * 3), new THREE.ShaderMaterial({
      ...LIGHT,
      uniforms: { time: { value: 0 }, power: { value: 0 }, level: { value: 0 }, rimColour: this.light.rim, bleedColour: this.light.bleed },
      vertexShader: 'varying vec2 p; void main() { p = position.xy / 72.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `varying vec2 p; uniform float time, power, level; uniform vec3 rimColour, bleedColour;
        float line(float r, float at, float w) { return exp(-pow((r - at) / w, 2.0)); }
        void main() {
          float r = length(p), a = atan(p.y, p.x);
          float wobble = 0.006 * sin(a * 5.0 + time * 0.7) + 0.004 * sin(a * 9.0 - time * 1.1) + level * 0.012 * sin(a * 14.0 + time * 6.0);
          float rim = line(r, 0.985 + wobble, 0.010) * 0.62 + line(r, 1.0 - wobble, 0.008) * 0.5 + line(r, 0.965 + wobble * 1.6, 0.007) * 0.28;
          rim *= 0.72 + 0.28 * sin(a * 2.0 + time * 0.5);
          rim += 0.30 * smoothstep(-0.55, -1.0, p.y) * line(r, 0.985, 0.03);
          float bleed = exp(-abs(r - 0.99) / (0.045 + level * 0.09)) * (0.13 + power * 0.14 + level * 0.32);
          vec3 c = rimColour * rim * (0.80 + power * 0.4 + level * 0.8) + bleedColour * bleed;
          gl_FragColor = vec4(c, 1.0);
        }`
    }))
    this.scene.add(this.halo)

    for (const orbit of ORBITS) {
      const points = Array.from({ length: 200 }, (_, i) => place(orbit, (i / 200) * Math.PI * 2))
      this.scene.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(points), additive(new THREE.LineBasicMaterial({ color: CYAN, opacity: orbit.opacity }))))
      for (const { angle, size } of orbit.nodes) {
        const sprite = new THREE.Sprite(additive(new THREE.SpriteMaterial({ map: spot, color: 0xb4f1ff })))
        this.nodes.push({ sprite, orbit, angle, size })
        this.scene.add(sprite)
      }
    }
    this.floor = this.platform()
    this.dust = new THREE.Points(scatterBox(130), additive(new THREE.PointsMaterial({ color: 0x4b9cc4, size: 1.7, map: spot, sizeAttenuation: false, opacity: 0.6 })))
    this.scene.add(this.floor, this.dust)
    const seen = new Set<THREE.Material>()
    this.scene.traverse((o) => {
      const material = (o as THREE.Mesh).material as THREE.Material & { color?: THREE.Color }
      if (material?.color && !seen.has(material)) { seen.add(material); this.colours.push({ target: material.color, hex: material.color.getHex() }) }
    })
    this.recolour()
  }

  recolour(): void {
    for (const { target, hex } of this.colours) target.setHex(tintHex(hex))
    // The shaders work with plain values, without colour conversion.
    for (const [part, hex] of [['rim', 0x619ec7], ['bleed', 0x126bd1], ['floor', 0x2ea8eb]] as const) {
      const c = tintHex(hex)
      this.light[part].value.setRGB((c >> 16) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255, THREE.LinearSRGBColorSpace)
    }
  }

  resize(scale: number): void {
    const { offsetWidth: w, offsetHeight: h } = this.canvas
    this.renderer.setPixelRatio(1)
    this.renderer.setSize(Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale)), false)
    this.floor.material.uniforms.size!.value = 0.85 * scale
  }

  draw(dt: number, look: { glow: number; turn: number; level: number }, calm: boolean): void {
    this.time += dt * (calm ? 0.2 : 1)
    const { time } = this
    const breathe = 0.5 + 0.5 * Math.sin(time * 1.25)
    this.globe.rotation.y += dt * look.turn * (calm ? 0.15 : 1) * (1 + look.level * 1.5)
    this.globe.scale.setScalar(1 + look.level * 0.025)
    this.meshes.forEach((m, i) => { m.opacity = (i ? 0.13 : 0.07) * (0.85 + look.glow * 0.7 + look.level * 1.4) })
    this.glow.scale.setScalar(110 + look.level * 60 + breathe * 8)
    this.glow.material.opacity = 0.42 + look.glow * 0.25 * breathe + look.level * 0.6
    this.halo.material.uniforms.time!.value = time
    this.halo.material.uniforms.power!.value = look.glow * (0.6 + 0.4 * breathe)
    this.halo.material.uniforms.level!.value = look.level
    this.nodes.forEach((n, i) => {
      n.angle += dt * look.turn * 0.22 * (calm ? 0.1 : 1) * (i % 2 ? 1 : -1)
      n.sprite.position.copy(place(n.orbit, n.angle))
      n.sprite.scale.setScalar(n.size * (0.92 + 0.12 * Math.sin(time * 1.7 + i * 2.1) + look.level * 0.5))
    })
    this.floor.material.uniforms.time!.value = time * (1 + look.glow)
    this.floor.material.uniforms.power!.value = 0.5 + look.glow * 0.5 + look.level
    this.dust.rotation.z = Math.sin(time * 0.05) * 0.03
    this.dust.visible = !calm
    this.renderer.render(this.scene, this.camera)
  }

  private lines(geometry: THREE.BufferGeometry, opacity: number): THREE.LineSegments {
    const material = additive(new THREE.LineBasicMaterial({ color: CYAN, opacity }))
    this.meshes.push(material)
    return new THREE.LineSegments(geometry, material)
  }

  private platform(): THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial> {
    const at: number[] = []
    for (let ring = 0; ring < 15; ring++) {
      const k = 0.2 + (ring / 14) * 0.8
      const count = Math.round(70 + 190 * k)
      for (let i = 0; i < count; i++) { const a = (i / count) * Math.PI * 2; at.push(Math.cos(a) * 115 * k, -62 + Math.sin(a) * 11 * k, k) }
    }
    const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(at, 3))
    return new THREE.Points(geometry, new THREE.ShaderMaterial({
      ...LIGHT, uniforms: { time: { value: 0 }, power: { value: 0 }, size: { value: 2 }, colour: this.light.floor },
      vertexShader: `uniform float time, size, power; varying float a;
        void main() { float k = position.z; a = (0.22 + 0.5 * pow(0.5 + 0.5 * sin(k * 19.0 - time * 1.8), 2.0)) * (1.25 - k * 0.75) * power; gl_Position = projectionMatrix * modelViewMatrix * vec4(position.xy, 0.0, 1.0); gl_PointSize = size; }`,
      fragmentShader: 'varying float a; uniform vec3 colour; void main() { gl_FragColor = vec4(colour * a, 1.0); }'
    }))
  }
}

/** Adds light without making the transparent canvas opaque, so the background stays visible behind it. */
const LIGHT = { transparent: true, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor } as const

function additive<T extends THREE.Material>(material: T): T {
  return Object.assign(material, LIGHT)
}
function place(o: Orbit, angle: number): THREE.Vector3 {
  const t = (o.tilt * Math.PI) / 180
  const x = Math.cos(angle) * o.a
  const y = Math.sin(angle) * o.b
  return new THREE.Vector3(o.x + x * Math.cos(t) - y * Math.sin(t), o.y + x * Math.sin(t) + y * Math.cos(t), 0)
}
function disc(radius: number, color: number, opacity: number): THREE.Mesh {
  return new THREE.Mesh(new THREE.CircleGeometry(radius, 96), new THREE.MeshBasicMaterial({ color, opacity, transparent: true, depthTest: false }))
}
function onSphere(radius: number): THREE.Vector3 { return new THREE.Vector3().randomDirection().multiplyScalar(radius) }
function scatter(count: number, inner: number, outer: number): THREE.BufferGeometry {
  return new THREE.BufferGeometry().setFromPoints(Array.from({ length: count }, () => onSphere(inner + Math.random() * (outer - inner))))
}
function scatterBox(count: number): THREE.BufferGeometry {
  return new THREE.BufferGeometry().setFromPoints(Array.from({ length: count }, () => new THREE.Vector3(-205 + Math.random() * 415, -80 + Math.random() * 165, 0)))
}
/** Arcs between random points on the sphere, for the woven look of the globe. */
function chords(count: number): THREE.BufferGeometry {
  const points: THREE.Vector3[] = []
  for (let i = 0; i < count; i++) {
    const a = onSphere(RADIUS * 0.985)
    const b = a.clone().add(onSphere(RADIUS * 0.75)).setLength(RADIUS * 0.985)
    let before = a
    for (let s = 1; s <= 6; s++) { const next = a.clone().lerp(b, s / 6).setLength(RADIUS * 0.985); points.push(before, next); before = next }
  }
  return new THREE.BufferGeometry().setFromPoints(points)
}
function spotTexture(): THREE.Texture {
  const canvas = new OffscreenCanvas(128, 128)
  const g = canvas.getContext('2d')!
  const fill = g.createRadialGradient(64, 64, 0, 64, 64, 64)
  fill.addColorStop(0, '#fff'); fill.addColorStop(0.16, '#ffffffd0'); fill.addColorStop(0.4, '#ffffff48'); fill.addColorStop(1, '#fff0')
  g.fillStyle = fill
  g.fillRect(0, 0, 128, 128)
  return new THREE.CanvasTexture(canvas)
}
