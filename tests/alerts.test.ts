import { expect, test } from 'vitest'
import { Alerts, type Health, type PcAlert } from '../src/main/alerts'

const good: Health = { cpu: 10, ram: 50, disk: 60, freeGb: 200, battery: null }
function setup() { let list: PcAlert[] = []; return new Alerts({ get: () => list, set: (l) => { list = l } }) }
const NOW = 1_800_000_000_000

test('a low battery rings once, and again only after charging', () => {
  const a = setup()
  for (const battery of [25, 20, 19, 21, 20]) a.look({ ...good, battery }, NOW)
  expect(a.since(0, NOW).map((x) => x.title)).toEqual(['Your computer needs power'])
  a.look({ ...good, battery: 6 }, NOW); expect(a.since(0, NOW)).toHaveLength(2)
  a.look(good, NOW); a.look({ ...good, battery: 18 }, NOW); expect(a.since(0, NOW)).toHaveLength(3)
})
test('a short burst of work is no news, ten minutes are', () => {
  const a = setup()
  for (let i = 0; i < 9; i++) a.look({ ...good, cpu: 99 }, NOW)
  a.look(good, NOW); expect(a.since(0, NOW)).toEqual([])
  for (let i = 0; i < 25; i++) a.look({ ...good, cpu: 99 }, NOW)
  expect(a.since(0, NOW)).toHaveLength(1)
})
test('the phone gets only what is new, and nothing older than a day', () => {
  const a = setup()
  a.add('Old', '', NOW - 2 * 86_400_000); a.add('One', '', NOW - 5000); a.add('Two', '', NOW - 1000)
  expect(a.since(0, NOW).map((x) => x.title)).toEqual(['One', 'Two'])
  expect(a.since(NOW - 5000, NOW).map((x) => x.title)).toEqual(['Two'])
  for (let i = 0; i < 50; i++) a.add(`${i}`, '', NOW)
  expect(a.since(0, NOW)).toHaveLength(30)
})
