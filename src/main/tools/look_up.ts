import { z } from 'zod'
import { readWithin, request } from '../http'
import { defineTool } from '../toolbox'

interface Pages { error?: unknown; batchcomplete?: string; query?: { pages?: Record<string, { title: string; extract?: string; index?: number; fullurl?: string }> } }

export default defineTool({
  name: 'look_up',
  description: 'Look up facts about people, places, things and events in Wikipedia.',
  input: z.object({ topic: z.string().min(1).max(200) }),
  async run({ topic }, { signal }) {
    const query = new URLSearchParams({ action: 'query', format: 'json', generator: 'search', gsrsearch: topic, gsrlimit: '3', prop: 'extracts|info', exintro: '1', explaintext: '1', exlimit: '3', exchars: '1000', inprop: 'url' })
    const ask = async () => {
      const response = await request(`https://en.wikipedia.org/w/api.php?${query}`, { headers: { 'User-Agent': 'desktop-assistant/1.0' } }, { service: 'network', timeoutMs: 8000, retries: 1, signal })
      return readWithin(response.json() as Promise<Pages>, 8000, 'network')
    }
    // Wikipedia now and then sends an empty answer or an error with status 200. The second try normally works.
    let answer = await ask()
    if (!answer.query?.pages) { await new Promise((done) => setTimeout(done, 700)); answer = await ask() }
    if (answer.error) throw new Error('Wikipedia is not answering properly right now.')
    const pages = Object.values(answer.query?.pages ?? {})
    if (!pages.length) throw new Error(`Nothing was found about ${topic}.`)
    return pages.toSorted((a, b) => (a.index ?? 0) - (b.index ?? 0)).map((p) => ({ title: p.title, text: p.extract ?? '', source: p.fullurl }))
  }
})
