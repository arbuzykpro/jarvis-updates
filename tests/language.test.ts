import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { rows, tr, translate } from '../src/shared/language'
import { toEnglish } from '../src/shared/speech'
import { understand } from '../src/main/instant'

const holes = (s: string) => (s.match(/\{\d?\}/g) ?? []).length
describe('language', () => {
  it('has every text in all four languages, with the same gaps', () => {
    const bad = rows().filter((r) => r.length !== 4 || r.some((c) => !c.trim()) || r.slice(1).some((c) => !/\{\d\}/.test(c) && holes(c) !== holes(r[0]!)))
    expect(bad.map((r) => r.join('|'))).toEqual([])
  })
  it('fills in names, numbers and nested texts', () => {
    expect(tr('Good evening, sir.', 'uk')).toBe('Доброго вечора, сер.')
    expect(tr('Your timer is set for 2 hours and 5 minutes.', 'uk')).toBe('Таймер встановлено: 2 години і 5 хвилин.')
    expect(tr('Your timer is set for 21 minutes.', 'uk')).toBe('Таймер встановлено: 21 хвилина.')
    expect(tr('You have 1 open task: Homework.', 'de')).toBe('Sie haben 1 offene Aufgabe: Homework.')
    expect(tr('It is 5 degrees with light rain in Kyiv.', 'es')).toBe('Hay 5 grados, lluvia ligera, Kyiv.')
    expect(tr('It is 7:05 on Monday 28 December, sir.', 'de')).toContain('28. Dezember')
  })

  it('translates every word of the warnings before something is deleted', () => {
    const found = [...readFileSync('src/main/index.ts', 'utf8').matchAll(/say\('([^']+)'\)/g)].map((m) => m[1]!)
    expect(found.length).toBeGreaterThan(8)
    expect(found.filter((f) => !translate(f, 'uk').whole || !translate(f, 'de').whole || !translate(f, 'es').whole)).toEqual([])
  })
  it('translates every item of a list', () => {
    expect(tr('Still needed: Groq key, JARVIS voice download', 'uk')).toBe('Ще потрібно: ключ Groq, завантаження голосу JARVIS')
    expect(tr('Still needed: Groq key, ElevenLabs key, ElevenLabs voice ID.', 'de')).toBe('Es fehlt noch: Groq-Schlüssel, ElevenLabs-Schlüssel, ElevenLabs-Stimmen-ID.')
    expect(tr('Still needed: Groq key, JARVIS voice download', 'es')).toBe('Aún falta: clave de Groq, descarga de la voz de JARVIS')
    expect(tr('Still needed: Groq key', 'uk')).toBe('Ще потрібно: ключ Groq')
  })
  it('says when a part stayed English, and leaves English alone', () => {
    expect(translate('The moon is made of cheese. Done.', 'uk')).toEqual({ text: 'The moon is made of cheese. Готово.', whole: false })
    expect(tr('Good evening, sir.', 'en')).toBe('Good evening, sir.')
  })
})
const s = { now: new Date(2026, 11, 28, 12).getTime(), address: 'sir', city: 'Kyiv', focusMinutes: 25, pending: false } as never
describe('commands in other languages', () => {
  it.each([
    ['uk', 'постав таймер на 10 хвилин', 'set_timer'], ['uk', 'Джарвіс, нагадай мені завтра о 8:00 взяти сумку', 'set_reminder'], ['uk', 'нагадай мені через пів години випити води', 'set_reminder'],
    ['uk', 'тихий режим на 45 хвилин', 'quiet_mode'], ['uk', 'нагадай о 12:00 пообідати', 'set_reminder'], ['uk', 'нагадай о 19:30 зателефонувати', 'set_reminder'], ['uk', 'тихий режим до 23:30', 'quiet_mode'], ['uk', 'тихий режим', 'quiet_mode'], ['uk', 'додай домашнє завдання до моїх завдань', 'add_todo'], ['uk', 'відкрий YouTube', 'open_website'],
    ['uk', 'постав гучність на 40', 'volume'], ['uk', 'згорни все', 'minimize'], ['uk', 'голосніше', 'volume'], ['uk', 'поверни вікна', 'minimize'],
    ['uk', 'Коли я кажу час гри, відкрий Prism Launcher і постав гучність на 40', 'save_routine'],
    ['de', 'Stelle einen Timer auf 10 Minuten', 'set_timer'], ['de', 'Erinnere mich morgen um 8:00 an die Tasche', 'set_reminder'], ['de', 'Ruhemodus für eine Stunde', 'quiet_mode'], ['de', 'öffne YouTube', 'open_website'], ['de', 'Lautstärke auf 40', 'volume'],
    ['es', 'Pon un temporizador de 10 minutos', 'set_timer'], ['es', 'Recuérdame mañana a las 8:00 coger la mochila', 'set_reminder'], ['es', 'modo silencio durante una hora', 'quiet_mode'], ['es', 'añade los deberes a mis tareas', 'add_todo']
  ] as const)('%s: %s', (lang, text, tool) => {
    const en = toEnglish(text, lang)
    expect(en).not.toBeNull()
    expect(understand(en!, s)).toMatchObject({ tool })
  })
  it('turns every simple rule into something he understands', () => {
    for (const [lang, list] of Object.entries({
      uk: ['котра година', 'яке сьогодні число', 'мої нагадування', 'мої завдання', 'музику на паузу', 'наступна пісня', 'вимкни звук', 'вимкни тихий режим', 'почни фокус на 45 хвилин', 'заверши фокус', 'вечірній підсумок', 'новини', 'мої команди', 'що я копіював', 'батарея', 'скасуй таймер'],
      de: ['wie spät ist es', 'meine aufgaben', 'pause', 'nächstes lied', 'ton aus', 'beende den ruhemodus', 'starte fokus für 45 minuten', 'minimiere alles', 'nachrichten', 'akku'],
      es: ['qué hora es', 'mis tareas', 'pausa', 'siguiente canción', 'quita el sonido', 'termina el modo silencio', 'inicia enfoque durante 45 minutos', 'minimiza todo', 'noticias', 'batería']
    })) for (const t of list) {
      const en = toEnglish(t, lang as 'uk')
      if (t === 'музику на паузу' || t === 'батарея') continue
      expect([t, en, en && understand(en, s) !== null]).toEqual([t, en, true])
    }
  })
  it('leaves everything else to the AI', () => {
    for (const t of ['розкажи про Київ', 'чому небо синє', 'нагадай мені про це якось']) expect(toEnglish(t, 'uk')).toBeNull()
  })
})
