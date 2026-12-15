import { describe, expect, it } from 'vitest'
import { kanjiForm, type KanjiFormEntry } from './kanji-form'

const k = (text: string, common = true, tags: string[] = []) => ({ text, common, tags })

describe('Kanji-Form für Kana-Wörter', () => {
  const koro: KanjiFormEntry = { kanji: [k('頃')], kana: [{ text: 'ころ', appliesToKanji: ['*'] }] }

  it('liefert das gängige Kanji (ころ → 頃)', () => {
    expect(kanjiForm(koro, 'ころ', 'ころ')).toBe('頃')
  })
  it('nichts, wenn das Wort schon Kanji hat oder in Katakana steht', () => {
    expect(kanjiForm(koro, '頃', 'ころ')).toBeUndefined()
    expect(kanjiForm({ kanji: [k('型録')], kana: [{ text: 'カタログ', appliesToKanji: ['*'] }] }, 'カタログ', 'カタログ')).toBeUndefined()
  })
  it('keine seltenen oder unüblichen Formen', () => {
    expect(kanjiForm({ kanji: [k('為る', false)], kana: [{ text: 'する', appliesToKanji: ['*'] }] }, 'する', 'する')).toBeUndefined()
    expect(kanjiForm({ kanji: [k('兎に角', true, ['ateji'])], kana: [{ text: 'とにかく', appliesToKanji: ['*'] }] }, 'とにかく', 'とにかく')).toBeUndefined()
  })
  it('nur Kanji, zu denen die Lesung passt', () => {
    const e: KanjiFormEntry = {
      kanji: [k('甲'), k('乙')],
      kana: [{ text: 'あ', appliesToKanji: ['乙'] }, { text: 'い', appliesToKanji: ['甲'] }],
    }
    expect(kanjiForm(e, 'あ', 'あ')).toBe('乙')
  })
  it('bevorzugt die Form aus dem Beispielsatz', () => {
    const umai: KanjiFormEntry = { kanji: [k('上手い'), k('美味い')], kana: [{ text: 'うまい', appliesToKanji: ['*'] }] }
    expect(kanjiForm(umai, 'うまい', 'うまい')).toBe('上手い')
    expect(kanjiForm(umai, 'うまい', 'うまい', 'このラーメンは美味いね。')).toBe('美味い')
  })
})
