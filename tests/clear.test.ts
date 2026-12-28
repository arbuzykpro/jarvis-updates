import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { Alerts, type PcAlert } from '../src/main/alerts'
import { clearData } from '../src/main/backup'
import { DataStore } from '../src/main/data'
import { Exchange, type Outgoing } from '../src/main/exchange'
import { JsonFile } from '../src/main/store'
import { Desk } from '../src/shared/document'

it('Clear data also forgets alerts, waiting files, the open document, habits and suggestions, for good', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'jarvis-clear-'))
  const at = (name: string) => join(dir, name)
  const read = (name: string) => JSON.parse(readFileSync(at(name), 'utf8'))
  const data = new DataStore(dir)
  const alerts = new Alerts(new JsonFile<PcAlert[]>(at('alerts.json'), []))
  const files = new Exchange({ folder: at('in'), temp: at('temp'), waiting: new JsonFile<Outgoing[]>(at('outbox.json'), []), received() {}, taken() {} })
  const desk = new Desk()

  alerts.add('The Researcher has finished', 'A private question')
  writeFileSync(at('holiday.txt'), 'mine')
  await files.offer([at('holiday.txt')])
  desk.open({ name: 'Contract', pages: ['Secret'], images: [] })
  data.habits.set([{ id: 'h', text: 'Drink water', createdAt: 1, log: {} }])
  data.suggest('Has a sister called Ann')
  for (const name of ['alerts', 'outbox', 'habits', 'suggestions', 'settings']) writeFileSync(at(`${name}.json.corrupt-5`), '{}')
  expect([alerts.since(0).length, files.list().length, data.suggestions.get().length]).toEqual([1, 1, 1])

  clearData(data, dir, { alerts, files, desk })
  expect([alerts.since(0), files.list(), data.habits.get(), data.suggestions.get(), desk.doc, desk.take()]).toEqual([[], [], [], [], null, null])
  expect(['alerts.json', 'outbox.json', 'habits.json', 'suggestions.json'].map(read)).toEqual([[], [], [], []])
  expect(['alerts', 'outbox', 'habits', 'suggestions', 'settings'].map((n) => existsSync(at(`${n}.json.corrupt-5`)))).toEqual([false, false, false, false, true])
  // The user's own file is not touched.
  expect(readFileSync(at('holiday.txt'), 'utf8')).toBe('mine')

  // What comes later does not bring the old entries back.
  alerts.add('New', 'Later')
  await files.offer([at('holiday.txt')])
  expect(read('alerts.json').map((a: PcAlert) => a.title)).toEqual(['New'])
  expect(read('outbox.json')).toHaveLength(1)
})
