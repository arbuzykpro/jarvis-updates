import { z } from 'zod'
import { readWithin, request } from '../http'
import { unescapeHtml } from '../page'
import { defineTool } from '../toolbox'

const FEEDS = { top: 'news', world: 'news/world', technology: 'news/technology', business: 'news/business', science: 'news/science_and_environment', health: 'news/health', sport: 'sport' } as const
export const TOPICS = Object.keys(FEEDS) as [keyof typeof FEEDS, ...(keyof typeof FEEDS)[]]

export function parseFeed(xml: string): { title: string; summary: string; link: string }[] {
  const tag = (item: string, name: string) => unescapeHtml((new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`, 'i').exec(item)?.[1] ?? '').replace(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/, '$1')).replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()
  return [...xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)].map(([, item]) => ({ title: tag(item!, 'title'), summary: tag(item!, 'description'), link: tag(item!, 'link') })).filter((i) => i.title)
}

export default defineTool({
  name: 'news',
  description: 'Current headlines from the BBC. read_page can open their links.',
  input: z.object({ topic: z.enum(TOPICS).optional() }),
  async run({ topic = 'top' }, { signal, pages }) {
    const response = await request(`https://feeds.bbci.co.uk/${FEEDS[topic]}/rss.xml`, {}, { service: 'network', timeoutMs: 8000, retries: 1, signal })
    const items = parseFeed(await readWithin(response.text(), 8000, 'network')).slice(0, 6)
    if (!items.length) throw new Error('The headlines are not available right now.')
    pages.allow(items.map((i) => i.link))
    return { source: 'BBC', items }
  }
})
