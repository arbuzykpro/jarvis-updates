import { expect, test } from 'vitest'
import { Flv, TIERS, VideoPace, videoArgs } from '../src/main/video'

const tag = (type: number, body: number[]) => { const b = Buffer.alloc(15 + body.length); b[0] = type; b.writeUIntBE(body.length, 1, 3); Buffer.from(body).copy(b, 11); return b }
const film = Buffer.concat([Buffer.from('FLV\x01\x01\0\0\0\x09\0\0\0\0', 'latin1'), tag(18, [1, 2, 3, 4, 5, 6]), tag(9, [0x17, 0, 0, 0, 0, 1, 66]), tag(9, [0x17, 1, 0, 0, 0, 7, 7]), tag(9, [0x27, 1, 0, 0, 0, 8])])

test('pictures are taken out of the video, however it is cut up', () => {
  for (const size of [1, 5, 1000]) {
    const got: unknown[] = []
    const flv = new Flv((c) => got.push(['config', ...c]), (key, d) => got.push([key, ...d]))
    for (let i = 0; i < film.length; i += size) flv.push(film.subarray(i, i + size))
    expect(got).toEqual([['config', 1, 66], [true, 7, 7], [false, 8]])
  }
  expect(() => new Flv(() => {}, () => {}).push(Buffer.alloc(20))).toThrow()
})
test('the picture keeps its shape and is never made larger than the screen', () => {
  const at = (tier: number, width: number, height: number) => /width=(\d+):height=(\d+)/.exec(videoArgs(0, TIERS[tier]!, { id: '', width, height, source: 'monitor_idx=0' }).join(' '))!.slice(1).map(Number)
  expect(at(1, 1920, 1080)).toEqual([1280, 720])
  expect(at(0, 1366, 768)).toEqual([1366, 768])
  expect(at(1, 1080, 1920)[1]! % 2).toBe(0)
})
test('the size follows the connection', () => {
  const pace = new VideoPace(false); let now = 0
  const run = (took: number, ms: number) => { for (const end = now + ms; now < end; now += 16) pace.arrived(took, now) }
  run(10, 20_000); expect(pace.tier).toBe(1)
  pace.sharp = true; run(10, 8000); expect(pace.tier).toBe(0)
  pace.sharp = false; run(10, 100); expect(pace.tier).toBe(1)
  run(600, 1500); expect(pace.tier).toBe(2)
  run(600, 20_000); expect(pace.tier).toBe(TIERS.length - 1)
  run(12, 8000); const soon = pace.tier; run(12, 400_000); expect(pace.tier).toBeLessThan(soon); expect(pace.tier).toBe(1)
  expect(new VideoPace(true).tier).toBe(2)
})
