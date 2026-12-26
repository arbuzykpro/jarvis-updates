import { z } from 'zod'
import { defineTool } from '../toolbox'

export default defineTool({
  name: 'get_time',
  description: 'Current date and time, here or in another time zone.',
  input: z.object({ time_zone: z.string().max(60).optional().describe('IANA zone, e.g. Europe/London') }),
  async run({ time_zone }) {
    try {
      return { now: new Date().toLocaleString('en-GB', { dateStyle: 'full', timeStyle: 'medium', timeZone: time_zone }), time_zone: time_zone ?? 'local' }
    } catch {
      throw new Error(`${time_zone} is not a valid time zone.`)
    }
  }
})
