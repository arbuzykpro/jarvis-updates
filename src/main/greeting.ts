/** Fixed lines, so that starting up costs nothing and works before any key is set. */
export function greeting(address: string, now = new Date(), pick = Math.random()): string {
  const h = now.getHours()
  const hello = h < 5 ? 'Good evening' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'
  const lines = h < 5
    ? [`You're up late, ${address}. I'm here if you need me.`, `${hello}, ${address}. Everything is running, though I suspect one of us ought to be asleep.`]
    : [`${hello}, ${address}. All systems are ready when you are.`, `${hello}, ${address}. Everything is in order. Where shall we begin?`, `${hello}, ${address}. I'm at your disposal.`]
  return lines[Math.min(lines.length - 1, Math.floor(pick * lines.length))]!
}
