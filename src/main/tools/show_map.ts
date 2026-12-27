import { z } from 'zod'
import { plan } from '../places'
import { clampYear, yearText } from '../../shared/year'
import { defineTool } from '../toolbox'

export default defineTool({
  name: 'show_map',
  description: 'Open the map in front of the user and show where something is, or where and how it happens. Give one stop per place, in the order of events. The map flies along while you speak. Use it whenever your answer is about real places: news, history, travel, nature, war, weather, or "where is".',
  input: z.object({
    title: z.string().min(1).max(80).describe('What the map is about, in a few words'),
    stops: z.array(z.object({
      place: z.string().min(2).max(120).describe('Name to search for in OpenStreetMap, with the country: "Pompeii, Italy"'),
      what: z.string().max(160).optional().describe('What happens here, in one short sentence'),
      when: z.string().max(40).optional().describe('Date or time, if it matters')
    })).max(12).default([]),
    year: z.number().int().optional().describe('Shows the borders of that year. Negative is BC. Needs no stops.'),
    connect: z.boolean().optional().describe('True if something moves from stop to stop: a journey, a storm, an army, a trade route')
  }),
  async run({ title, stops, year, connect = false }, { host, signal }) {
    if (!host) throw new Error('The map is not available.')
    if (!stops.length && year === undefined) throw new Error('Give at least one stop, or a year.')
    const then = year === undefined ? undefined : clampYear(year)
    const { story, missing } = await plan(title, stops, connect, signal)
    if (then !== undefined) story.year = then
    if (!story.stops.length && missing.length) throw new Error(`The map does not know ${missing.join(', ')}.`)
    signal.throwIfAborted()
    host.map(story)
    return { map_is_open: true, ...(then === undefined ? {} : { borders_of: yearText(then), note: 'Old borders have gaps, above all before 1200.' }), shown: story.stops.map((s) => s.full), ...(missing.length ? { not_found: missing } : {}), next: 'Now explain it aloud in the order of the stops, naming each place, so that the map can follow.' }
  }
})
