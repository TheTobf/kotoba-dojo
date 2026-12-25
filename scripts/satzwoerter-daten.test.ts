import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { LearnData } from '../src/data'
import { erklaerung, ERKLAERUNGEN, FORMEN, hilfsverbHinweis, romajiVon, satzwoerter, sprechtext, vokabelZu } from '../src/satzwoerter'
import type { SatzwoerterDaten, Sentence, Word } from '../src/types'

const lies = <T,>(p: string) => JSON.parse(readFileSync(new URL(`../public/data/${p}`, import.meta.url), 'utf8')) as T
const saetze = lies<Sentence[]>('sentences.json')
const words = lies<Word[]>('words.json')
const daten = lies<SatzwoerterDaten>('satzwoerter.json')
const data = { words } as LearnData
const satz = (ja: string) => { const s = saetze.find((x) => x.ja === ja); if (!s) throw new Error(ja); return s }
const kurz = (s: Sentence) => satzwoerter(s, daten)!.filter((w) => w.de).map((w) => `${w.s}=${w.de}`)

describe('Wörter im Satz antippen', () => {
  it('hat für jeden Satz passende Wörter mit Bedeutung', () => {
    const satzzeichen = /^[。、！？!?…「」『』（）()・〜～ー―—\-:：\s]+$/
    for (const s of saetze) {
      const w = satzwoerter(s, daten)
      expect(w, s.id).toBeDefined()
      expect(w!.map((x) => x.s).join(''), s.id).toBe(s.ja)
      for (const x of w!) {
        if (satzzeichen.test(x.s)) expect(x.de, `${s.id} ${x.s}`).toBeUndefined()
        else {
          expect(x.de?.trim(), `${s.id} ${x.s}`).toBeTruthy()
          expect(x.de!.length, `${s.id} ${x.de}`).toBeLessThanOrEqual(40)
          expect(x.de, s.id).not.toMatch(/[぀-ヿ㐀-鿿]/)
        }
        for (const f of x.formen) expect(FORMEN[f], `${s.id} ${f}`).toBeTruthy()
      }
    }
  })

  it('trennt Partikel ab und lässt Verben ganz', () => {
    expect(kurz(satz('卵と砂糖を混ぜてください。'))).toEqual(['卵=Ei', 'と=und', '砂糖=Zucker', 'を=(Objekt)', '混ぜて=vermischen Sie', 'ください=bitte'])
    expect(kurz(satz('コーヒーに砂糖は入れますか。')).at(-2)).toMatch(/^入れます=/)
    expect(kurz(satz('ひらがなを漢字に変換する。'))[0]).toBe('ひらがな=Hiragana')
  })

  it('findet zur gebeugten Form das Wort aus der Vokabelliste', () => {
    const s = satz('コーヒーに砂糖は入れますか。')
    const w = satzwoerter(s, daten)!
    expect(vokabelZu(w.find((x) => x.s === '入れます')!, s, data)?.surface).toBe('入れる')
    expect(vokabelZu(w.find((x) => x.s === '砂糖')!, s, data)?.id).toBe(s.wordId)
    expect(vokabelZu(w.find((x) => x.s === 'に')!, s, data)).toBeUndefined()
  })

  it('spricht は, へ und を als Partikel richtig aus', () => {
    const w = satzwoerter(satz('コーヒーに砂糖は入れますか。'), daten)!
    const wa = w.find((x) => x.s === 'は')!
    expect([sprechtext(wa), romajiVon(wa)]).toEqual(['わ', 'wa'])
    const o = satzwoerter(satz('卵と砂糖を混ぜてください。'), daten)!.find((x) => x.s === 'を')!
    expect(romajiVon(o)).toBe('o')
  })

  it('erklärt die häufigen Partikel und ください nach der て-Form', () => {
    const zahl = new Map<string, number>()
    for (const s of saetze) for (const w of satzwoerter(s, daten)!) if (w.tokens.length === 1 && w.tokens[0].role === 'partikel' && w.de) zahl.set(w.s, (zahl.get(w.s) ?? 0) + 1)
    const ohne = [...zahl].filter(([p, n]) => n >= 5 && !ERKLAERUNGEN[p])
    expect(ohne).toEqual([])
    const w = satzwoerter(satz('卵と砂糖を混ぜてください。'), daten)!
    expect(hilfsverbHinweis(w, w.findIndex((x) => x.s === 'ください'))).toMatch(/bitte/)
    expect(erklaerung(w[1])).toMatch(/und/)
  })

  it('zeigt den Satz normal, wenn Daten fehlen oder nicht passen', () => {
    const s = saetze[0]
    expect(satzwoerter(s, undefined)).toBeUndefined()
    expect(satzwoerter(s, { [s.id]: [[1, 'x']] })).toBeUndefined()
  })
})
