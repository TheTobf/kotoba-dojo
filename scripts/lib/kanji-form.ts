/** Kanji-Schreibweise für Wörter, die in der App in Kana stehen (ころ → 頃). */

/** Der Teil eines JMdict-Eintrags, der dafür gebraucht wird. */
export interface KanjiFormEntry {
  kanji: { common: boolean; text: string; tags: string[] }[]
  kana: { text: string; appliesToKanji: string[] }[]
}

/** Seltene, veraltete, falsche oder nur lautlich passende Schreibweisen zeigen wir nicht. */
const SELTEN = new Set(['rK', 'sK', 'oK', 'iK', 'ateji'])
const NUR_HIRAGANA = /^[ぁ-ゟー]+$/u
const KANJI = /[㐀-鿿\u{20000}-\u{2ffff}々]/gu

/**
 * Gängige Kanji-Form eines Wortes, das in Hiragana angezeigt wird – sonst `undefined`
 * (Wörter mit Kanji, Katakana-Wörter und Wörter ohne gängige Kanji-Form).
 * Kommt eine Form im Beispielsatz vor, gewinnt sie (うまい: 美味い statt 上手い, wenn der Satz es so schreibt).
 */
export function kanjiForm(e: KanjiFormEntry, surface: string, reading: string, satz = ''): string | undefined {
  if (!NUR_HIRAGANA.test(surface)) return undefined
  const lesung = e.kana.filter((k) => k.text === reading)
  const kandidaten = e.kanji.filter((k) =>
    k.common && !k.tags.some((t) => SELTEN.has(t)) &&
    (!lesung.length || lesung.some((l) => l.appliesToKanji.includes('*') || l.appliesToKanji.includes(k.text))))
  const imSatz = kandidaten.find((k) => {
    const zeichen = k.text.match(KANJI) ?? []
    return zeichen.length > 0 && zeichen.every((c) => satz.includes(c))
  })
  return (imSatz ?? kandidaten[0])?.text
}

/** Zum Einsetzen in ein Wort-Objekt: `{ kanjiForm }` nur, wenn es eine gibt. */
export function withKanjiForm(...args: Parameters<typeof kanjiForm>): { kanjiForm?: string } {
  const k = kanjiForm(...args)
  return k ? { kanjiForm: k } : {}
}
