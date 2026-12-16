import { describe, expect, it } from 'vitest'
import { KotobaDB } from './db'
import { buildQueue, countNewToday, markKnown, previewIntervals, rate, Rating, State, istFaellig, tagesplan } from './srs'
import { learnedIds, newlyReached, situationStatus } from './progress'
import type { Word } from './types'

const DAY = 86_400_000
const w = (i: number, surface = `語${i}`): Word => ({
  id: `w${i}`, rank: i, lesson: Math.ceil(i / 6), surface, reading: 'ご', romaji: 'go', pos: 'Nomen',
  meaningsDe: ['Wort'], meaningSource: 'claude', kanji: [], sentenceIds: [],
})
const words = Array.from({ length: 20 }, (_, i) => w(i + 1))

describe('Karteikarten (FSRS)', () => {
  it('stellt fällige Wiederholungen vor neue Wörter und hält das Tageslimit ein', async () => {
    const d = new KotobaDB('srs-1')
    const now = Date.now()
    const c = await rate(words[4], undefined, Rating.Good, undefined, d, now - 10 * DAY)
    const q = buildQueue(words, [{ ...c, due: now - 1000 }], 6, 0, now)
    expect(q[0].word.id).toBe('w5')
    expect(q.length).toBe(7)
    expect(q.slice(1).map((x) => x.word.rank)).toEqual([1, 2, 3, 4, 6, 7])
    expect(buildQueue(words, [], 6, 4, now).length).toBe(2)
  })

  it('„Kenn ich schon“ plant die Karte genau 7 Tage später ein', async () => {
    const d = new KotobaDB('srs-2')
    const now = Date.now()
    const c = await markKnown(words[0], d, now)
    expect(c.due).toBe(now + 7 * DAY)
    expect(c.state).toBe(State.Review)
    expect(c.knownSkip).toBe(true)
    expect(await countNewToday(d, now)).toBe(1)
  })

  it('„Kenn ich schon“ bei schon gelernter Karte schiebt sie ~6 Monate weg', async () => {
    const d = new KotobaDB('srs-2b')
    const now = Date.now()
    const alt = await rate(words[1], undefined, Rating.Easy, undefined, d, now - 3 * DAY)
    const c = await markKnown(words[1], d, now)
    expect(c.due).toBe(now + 180 * DAY)
    expect(c.introducedAt).toBe(alt.introducedAt)
  })

  it('„Nochmal“ bei neuer Karte bleibt kurz, „Einfach“ springt Tage weiter', () => {
    const [again, , , easy] = previewIntervals(undefined)
    expect(again).toMatch(/Min/)
    expect(easy).toMatch(/T/)
  })

  it('Bewertung speichert Log und aktiven Tag', async () => {
    const d = new KotobaDB('srs-3')
    await rate(words[0], undefined, Rating.Good, 1200, d)
    expect(await d.reviewLog.count()).toBe(1)
    const p = await d.profile.get('me')
    expect(Object.values(p!.activeDays)[0]).toBe(1)
  })
})

describe('Ziele', () => {
  it('eine Situation gilt als geschafft, wenn alle Schlüsselwörter gelernt sind', async () => {
    const gruss = ['はい', 'いいえ', 'すみません', 'ありがとう', 'こんにちは', 'おはよう', 'こんばんは', 'さようなら'].map((s, i) => w(100 + i, s))
    const all = [...words, ...gruss]
    const d = new KotobaDB('ziele-1')
    for (const x of gruss) await markKnown(x, d)
    const after = learnedIds(await d.cards.toArray())
    expect(situationStatus(all, after).find((x) => x.s.id === 'gruessen')?.ready).toBe(true)
    expect(newlyReached(all, new Set(), after).situationen.map((s) => s.id)).toContain('gruessen')
  })
})

describe('Neue Wörter erst nach Wiederholungen', () => {
  const now = new Date(2026, 11, 16, 20, 0).getTime()
  const MIN = 60_000

  it('ohne Schalter: Wiederholungen und neue Wörter zusammen', async () => {
    const d = new KotobaDB('nach-wdh-0')
    const c = await rate(words[4], undefined, Rating.Good, undefined, d, now - 10 * DAY)
    const tp = tagesplan(words, [{ ...c, due: now - 1000 }], 6, 0, now, false)
    expect(tp.queue.length).toBe(7)
    expect(tp.wartend).toEqual([])
  })

  it('sperrt neue Wörter, solange eine Wiederholung fällig ist', async () => {
    const d = new KotobaDB('nach-wdh-1')
    const c = await rate(words[4], undefined, Rating.Good, undefined, d, now - 10 * DAY)
    const tp = tagesplan(words, [{ ...c, due: now - 1000 }], 6, 0, now, true)
    expect(tp.queue.map((q) => q.word.id)).toEqual(['w5'])
    expect(tp.faellig).toBe(1)
    expect(tp.neu).toBe(0)
    expect(tp.wartend.map((q) => q.word.rank)).toEqual([1, 2, 3, 4, 6, 7])
  })

  it('sperrt auch, wenn eine Karte erst in 10 Minuten wiederkommt („Nochmal“)', async () => {
    const d = new KotobaDB('nach-wdh-2')
    const c = await rate(words[4], undefined, Rating.Again, undefined, d, now)
    expect(c.due - now).toBeLessThan(60 * MIN)
    const tp = tagesplan(words, [c], 6, 0, now + 30_000, true)
    expect(tp.queue).toEqual([])
    expect(tp.spaeter.map((q) => q.word.id)).toEqual(['w5'])
    expect(tp.wartend.map((q) => q.word.rank)).toEqual([1, 2, 3, 4, 6, 7])
  })

  it('gibt neue Wörter frei, sobald jede Karte auf morgen oder später steht', async () => {
    const d = new KotobaDB('nach-wdh-3')
    let c = await rate(words[4], undefined, Rating.Good, undefined, d, now - 30 * MIN)
    c = await rate(words[4], c, Rating.Good, undefined, d, now - 15 * MIN)
    expect(c.scheduled_days).toBeGreaterThanOrEqual(1)
    const tp = tagesplan(words, [c], 6, 1, now, true)
    expect(tp.wartend).toEqual([])
    expect(tp.neu).toBe(5)
    expect(tp.queue.every((q) => !q.card)).toBe(true)
  })

  it('Tageslimit gilt weiter: schon geschaffte neue Wörter zählen mit', () => {
    expect(tagesplan(words, [], 15, 15, now, true).neu).toBe(0)
    expect(buildQueue(words, [], 15, 10, now, true).length).toBe(5)
  })
})

describe('istFaellig (Lerntag ab 4 Uhr)', () => {
  const abend = new Date(2026, 11, 5, 21, 0).getTime()
  const morgen = new Date(2026, 11, 6, 7, 0).getTime()
  it('1-Tages-Wiederholung von gestern Abend ist morgens schon dran', () => {
    expect(istFaellig({ due: abend + 86_400_000, scheduled_days: 1 }, morgen)).toBe(true)
  })
  it('aber nicht noch am selben Abend', () => {
    expect(istFaellig({ due: abend + 86_400_000, scheduled_days: 1 }, abend + 60_000)).toBe(false)
  })
  it('kurze Lernschritte bleiben minutengenau', () => {
    expect(istFaellig({ due: morgen + 10 * 60_000, scheduled_days: 0 }, morgen)).toBe(false)
    expect(istFaellig({ due: morgen - 1, scheduled_days: 0 }, morgen)).toBe(true)
  })
})
