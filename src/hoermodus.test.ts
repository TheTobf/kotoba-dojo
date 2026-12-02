import { describe, expect, it } from 'vitest'
import { hoerListe } from './hoermodus'
import type { CardState, Word } from './types'

const w = (id: string, rank: number) => ({ id, rank, sentenceIds: [] }) as unknown as Word
const c = (refId: string, due: number, introducedAt: number): CardState =>
  ({ id: `vokabel:${refId}`, kind: 'vokabel', refId, due, introducedAt, reps: 1 }) as CardState

describe('Hörmodus', () => {
  const now = 100 * 86_400_000
  const words = [w('a', 1), w('b', 2), w('c', 3), w('d', 4)]
  it('fällige zuerst, dann frisch gelernte, dann der Rest', () => {
    const cards = [c('a', now + 9e9, now - 30 * 86_400_000), c('b', now - 1, now - 20 * 86_400_000), c('c', now + 9e9, now - 86_400_000)]
    expect(hoerListe(words, cards, now, () => 0.5).map((x) => x.id)).toEqual(['b', 'c', 'a'])
  })
  it('ohne gelernte Wörter: die nächsten neuen zum Vorhören', () => {
    expect(hoerListe(words, [], now).map((x) => x.id)).toEqual(['a', 'b', 'c', 'd'])
  })
})
