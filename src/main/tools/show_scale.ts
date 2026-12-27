import { z } from 'zod'
import { SCALE_IDS, SCALES } from '../../shared/scale'
import { defineTool } from '../toolbox'

export default defineTool({
  name: 'show_scale',
  description: 'Show space or the world of the very small on the map: the universe, galaxies, the black hole of the Milky Way, stars, each planet, the Moon, a person, blood cells, a virus, DNA, a molecule, an atom, its nucleus or quarks. Give several to fly from one to the next while you speak. Use it whenever your answer is about one of these. For places on Earth use show_map.',
  input: z.object({ stops: z.array(z.enum(SCALE_IDS)).min(1).max(12).describe('In the order in which you will talk about them') }),
  async run({ stops }, { host }) {
    if (!host) throw new Error('The map is not available.')
    host.scale(stops)
    return { map_is_open: true, shown: stops.map((id) => { const s = SCALES.find((x) => x.id === id)!; return { name: s.name, size: s.size, about: s.text } }), next: 'Now explain it aloud in this order, naming each by its name, so that the map can follow.' }
  }
})
