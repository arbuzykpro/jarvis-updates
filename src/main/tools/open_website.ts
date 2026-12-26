import { z } from 'zod'
import { defineTool } from '../toolbox'

export default defineTool({
  name: 'open_website',
  description: 'Open a website, or a web search, in the default browser.',
  input: z.object({ url: z.string().max(2000).optional(), search: z.string().max(300).optional() }),
  async run({ url, search }, { openExternal }) {
    if (!url && !search) throw new Error('Give a url or a search.')
    const target = url ? parseWebUrl(url) : new URL(`https://www.google.com/search?q=${encodeURIComponent(search!)}`)
    await openExternal(target.href)
    return { opened: target.hostname }
  }
})

export function parseWebUrl(input: string): URL {
  const text = input.trim()
  let url: URL
  try { url = new URL(/^[a-z][a-z\d+.-]*:/i.test(text) && !/^[\w.-]+:\d+/.test(text) ? text : `https://${text}`) } catch { throw new Error('That is not a valid web address.') }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('Only ordinary web addresses can be opened.')
  return url
}
