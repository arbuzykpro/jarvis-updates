import { z } from 'zod'
import { LIVE, sayQuakes, sayStation, sunAt } from '../../shared/live'
import { quakes, stationNow, whereIs } from '../live'
import { defineTool } from '../toolbox'

export default defineTool({
  name: 'live_world',
  description: 'Live on the map: the space station (ISS), earthquakes of the last day, day and night.',
  input: z.object({ show: z.array(z.enum(LIVE)).min(1).max(3) }),
  async run({ show }, { host, signal }) {
    if (!host?.live) throw new Error('The map is not available.')
    const said: string[] = []
    let strongest: unknown
    if (show.includes('station')) { const { fix, over } = await stationNow(); said.push(sayStation(fix, over)) }
    if (show.includes('quakes')) { const all = await quakes(); said.push(sayQuakes(all)); strongest = all.slice(0, 5).map((q) => ({ place: q.place, magnitude: q.size, when: new Date(q.at).toLocaleString('en-GB'), depth_km: Math.round(q.depth) })) }
    if (show.includes('night')) { const sun = sunAt(Date.now()); said.push(`The sun is straight above ${await whereIs(sun.lon, sun.lat)} at the moment.`) }
    signal.throwIfAborted()
    host.live(show)
    return { map_is_open: true, said: said.join(' '), ...(strongest ? { strongest } : {}) }
  }
})
