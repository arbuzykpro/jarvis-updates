const files = import.meta.glob<string>([
  '/../../node_modules/lucide-static/icons/{blocks,folder-search,chart-column,images,audio-lines,clipboard-list,hourglass,scan-text,languages,mic-off,layout-dashboard,brain,bot,file-text,calendar,database,message-square,boxes,wrench,workflow,zap,search,scan,layout-grid,bell,settings,circle-user,mic,shield-check,code-xml,globe,list-checks,circle-check,check,triangle-alert,lightbulb,cpu,list-x,plus,play,map-pin,sun,wifi,map,sparkle,chevron-right,chevron-down,aperture,zoom-in,asterisk,minus,maximize,x,volume-2,fish,refresh-cw,cloud,cloud-sun,cloud-rain,cloud-snow,cloud-fog,cloud-lightning,picture-in-picture-2,maximize-2}.svg'
], { query: '?raw', import: 'default', eager: true })

const icons = Object.fromEntries(Object.entries(files).map(([path, svg]) => [path.split('/').pop()!.slice(0, -4), svg.replace(/<!--.*?-->/s, '').trim()]))

/** Lucide icons, bundled as text and inserted as SVG. */
export const icon = (name: string): string => {
  const svg = icons[name]
  if (!svg) throw new Error(`Unknown icon ${name}`)
  return svg
}
