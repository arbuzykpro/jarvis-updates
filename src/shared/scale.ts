/** Everything between the whole universe and a single quark, from large to small. `width` is how many metres fit across the view. */
export interface Scale { id: string; name: string; short: string; width: number; size: string; text: string; words: string }
const stop = (id: string, short: string, name: string, width: number, size: string, text: string, words: string): Scale => ({ id, short, name, width, size, text, words })

export const SCALES = [
  stop('universe', 'Universe', 'The observable universe', 1.3e27, '93 billion light-years across', 'Every point stands for many galaxies. The oldest light we see has travelled for 13.8 billion years.', 'universe|cosmos|observable universe'),
  stop('galaxies', 'Galaxies', 'The nearest galaxies', 5.6e22, 'About 6 million light-years across', 'Andromeda, 2.5 million light-years away, is the nearest large galaxy.', 'nearest galaxies|galaxies|local group|andromeda|andromeda galaxy'),
  stop('galaxy', 'Milky Way', 'The Milky Way', 1.5e21, 'About 100,000 light-years across', 'Our own galaxy, with 100 to 400 billion stars. The Sun lies 26,000 light-years from its centre.', 'galaxy|our galaxy|whole galaxy|milky way|milky way galaxy'),
  stop('blackhole', 'Black hole', 'Sagittarius A*', 1.7e11, 'About 25 million kilometres across', 'The black hole in the middle of the Milky Way, as heavy as four million Suns.', 'black hole|sagittarius a|sagittarius a\\*'),
  stop('stars', 'Stars', 'The nearest stars', 4.4e17, 'About 45 light-years across', 'The Sun and its real neighbours, where they stand in space. The nearest, beside Alpha Centauri, is 4.2 light-years away.', 'nearest stars|stars|alpha centauri|proxima centauri'),
  stop('solar', 'Solar System', 'The Solar System', 1.15e13, '9 billion kilometres across', 'The planets stand where they are today. They are drawn larger than they are, or nobody could see them.', 'solar system|planets'),
  stop('sun', 'Sun', 'The Sun', 2.6e9, '1.4 million kilometres across', 'It holds more than 99 percent of everything in the Solar System.', 'sun'),
  stop('mercury', 'Mercury', 'Mercury', 1.2e7, '4,900 kilometres across', 'The smallest planet, and the nearest to the Sun.', 'mercury|planet mercury'),
  stop('venus', 'Venus', 'Venus', 3e7, '12,100 kilometres across', 'The hottest planet, at about 460 degrees under thick clouds.', 'venus'),
  stop('earth', 'Earth', 'The Earth', 3e7, '12,700 kilometres across', 'Zoom in for the real map, down to streets and buildings.', 'earth|our planet|planet earth'),
  stop('moon', 'Moon', 'The Moon', 8e6, '3,500 kilometres across', '384,000 kilometres from the Earth: about 30 Earths would fit in between.', 'moon'),
  stop('mars', 'Mars', 'Mars', 1.6e7, '6,800 kilometres across', 'The red planet is about half as wide as the Earth.', 'mars'),
  stop('jupiter', 'Jupiter', 'Jupiter', 3.3e8, '140,000 kilometres across', 'The largest planet. Eleven Earths would fit side by side.', 'jupiter'),
  stop('saturn', 'Saturn', 'Saturn', 4.2e8, 'Rings 270,000 kilometres wide', 'The rings are ice and rock, and in most places only about ten metres thick.', 'saturn'),
  stop('uranus', 'Uranus', 'Uranus', 1.2e8, '51,000 kilometres across', 'An ice giant that rolls around the Sun on its side.', 'uranus'),
  stop('neptune', 'Neptune', 'Neptune', 1.2e8, '49,000 kilometres across', 'The farthest planet. One year there lasts 165 of ours.', 'neptune'),
  stop('person', 'You', 'A person', 2.3, 'About 1.7 metres tall', 'Made of roughly 30 trillion cells.', 'person|human|human body'),
  stop('eye', 'Eye', 'The iris of an eye', 0.017, '12 millimetres across', 'No two are alike, not even your own left and right.', 'iris|eye'),
  stop('blood', 'Blood cells', 'Red blood cells', 3.6e-5, 'Each about 0.0075 millimetres wide', 'About 13 of them side by side are as wide as a sheet of paper is thick.', 'blood|blood cell|blood cells|red blood cells|cell|cells'),
  stop('virus', 'Virus', 'A virus', 2e-7, 'About 100 nanometres across', 'Some 75 of them would fit across one red blood cell.', 'virus|coronavirus'),
  stop('dna', 'DNA', 'DNA', 1.15e-8, '2 nanometres wide', 'The two strands hold your building plan. Unrolled, the DNA of one cell is about two metres long.', 'dna|double helix'),
  stop('water', 'Molecule', 'A water molecule', 7e-10, 'About 0.3 nanometres across', 'One oxygen atom and two hydrogen atoms. A drop holds more than a billion trillion of them.', 'molecule|water molecule'),
  stop('atom', 'Atom', 'A carbon atom', 3e-10, 'About 0.15 nanometres across', 'The cloud shows where its six electrons may be found. The nucleus in the middle is far too small to see from here.', 'atom|atoms|carbon atom'),
  stop('nucleus', 'Nucleus', 'The nucleus of the atom', 1.1e-14, 'About 5 femtometres across', 'Six protons and six neutrons. The whole atom is about 30,000 times wider, and almost entirely empty.', 'nucleus|atomic nucleus'),
  stop('proton', 'Quarks', 'Inside a proton', 2.6e-15, '1.7 femtometres across', 'Three quarks, held together by gluons. Nobody has found anything smaller inside a quark.', 'proton|quark|quarks')
] as const satisfies readonly Scale[]
export const SCALE_IDS = SCALES.map((s) => s.id) as [string, ...string[]]
/** Finds a stop by what the user calls it: "the Milky Way" or "an atom". */
export function scaleOf(name: string): Scale | null {
  const plain = name.trim().toLowerCase().replace(/^(?:the|a|an|our|my)(?: (?:whole|entire|full|inside of(?: an?)?))? /, '')
  return SCALES.find((s) => new RegExp(`^(?:${s.words})$`).test(plain) || s.name.toLowerCase() === name.trim().toLowerCase()) ?? null
}
