import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { Exchange, PIECE, safeName, type Outgoing } from '../src/main/exchange'

function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'jx-'))
  let waiting: Outgoing[] = []
  const log: string[] = []
  const x = new Exchange({ folder: join(dir, 'in'), temp: join(dir, 'temp'), waiting: { get: () => waiting, set: (f) => { waiting = f } }, received: (n) => log.push(`received ${n}`), taken: (n) => log.push(`taken ${n}`) })
  return { dir, x, log }
}
const id = 'abcdefgh-1'
const put = (x: Exchange, o: object) => x.handle('file_put', { id, name: 'a.txt', size: 3, offset: 0, data: btoa('abc'), ...o })

test('names from the phone can never leave the folder', () => {
  expect(safeName('../../Windows/system32/evil.dll')).toBe('evil.dll')
  expect(safeName('C:\\Users\\x\\photo.jpg')).toBe('photo.jpg')
  expect(safeName('..')).toBe('File')
  expect(safeName('CON.txt')).toBe('_CON.txt')
  expect(safeName('photo\u202Egpj.exe')).toBe('photogpj.exe')
  expect(safeName('a<b>:"|?*.txt. ')).toBe('ab.txt')
  expect(safeName('Іспит з фізики.pdf')).toBe('Іспит з фізики.pdf')
  expect(safeName(`${'x'.repeat(400)}.pdf`)).toHaveLength(124)
})
test('a file from the phone arrives whole, and never replaces another', async () => {
  const { dir, x, log } = setup()
  const big = Buffer.alloc(PIECE * 2 + 5, 7)
  for (let offset = 0; offset < big.length; offset += PIECE) await put(x, { name: 'big.bin', size: big.length, offset, data: big.subarray(offset, offset + PIECE).toString('base64') })
  expect(readFileSync(join(dir, 'in', 'big.bin')).equals(big)).toBe(true)
  await put(x, {}); await put(x, { id: 'abcdefgh-2' })
  expect(readdirSync(join(dir, 'in')).sort()).toEqual(['a (2).txt', 'a.txt', 'big.bin'])
  expect(await put(x, { id: 'abcdefgh-3', name: 'empty', size: 0, data: '' })).toMatchObject({ saved: 'empty' })
  expect(log).toContain('received a (2).txt')
  expect(readdirSync(join(dir, 'temp'))).toEqual([])
})
test('pieces that do not fit are refused and cleaned up', async () => {
  const { dir, x } = setup()
  await expect(put(x, { offset: 5 })).rejects.toThrow('beginning')
  await expect(put(x, { data: btoa('too much') })).rejects.toThrow('does not fit')
  await expect(put(x, { size: 900 * 1024 * 1024 })).rejects.toThrow()
  await expect(put(x, { id: '../../../x' })).rejects.toThrow()
  expect(existsSync(join(dir, 'in'))).toBe(false)
  expect(readdirSync(join(dir, 'temp'))).toEqual([])
})
test('only files the user picked can be fetched, and their place stays secret', async () => {
  const { dir, x, log } = setup()
  const path = join(dir, 'notes.pdf'), body = Buffer.alloc(PIECE + 9, 3)
  writeFileSync(path, body)
  const [file] = await x.offer([path])
  expect(x.list()).toEqual([{ id: file!.id, name: 'notes.pdf', size: body.length }])
  const a: any = await x.handle('file_get', { id: file!.id, offset: 0 }), b: any = await x.handle('file_get', { id: file!.id, offset: PIECE })
  expect(Buffer.concat([Buffer.from(a.data, 'base64'), Buffer.from(b.data, 'base64')]).equals(body)).toBe(true)
  await expect(x.handle('file_get', { id: 'not-one-of-them', offset: 0 })).rejects.toThrow('no longer waiting')
  await x.handle('file_done', { id: file!.id })
  expect(x.list()).toEqual([]); expect(log).toEqual(['taken notes.pdf'])
  await expect(x.offer([dir])).rejects.toThrow('not a file')
  const [again] = await x.offer([path]); writeFileSync(path, 'changed')
  await expect(x.handle('file_get', { id: again!.id, offset: 0 })).rejects.toThrow('has changed')
  expect(x.list()).toEqual([])
})
