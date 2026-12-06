/**
 * Hörmodus (freihändig, z. B. im Auto): Wort hören → kurz überlegen → deutsche Bedeutung → Satz → nachsprechen →
 * Satz noch einmal. Ohne Bewertung, ändert keine Karten. Hier nur die Auswahl der Wörter (testbar).
 */
import { isLearned, istFaellig } from './srs'
import type { CardState, Word } from './types'

const DAY = 86_400_000

/**
 * Reihenfolge: zuerst heute fällige, dann in den letzten 7 Tagen neu gelernte, dann die übrigen gelernten (gemischt).
 * Ohne gelernte Wörter: die nächsten neuen Wörter (zum Vorhören).
 */
export function hoerListe(words: Word[], cards: CardState[], now = Date.now(), zufall = Math.random): Word[] {
  const byId = new Map(words.map((w) => [w.id, w]))
  const vok = cards.filter((c) => c.kind === 'vokabel' && byId.has(c.refId) && isLearned(c))
  const faellig = vok.filter((c) => istFaellig(c, now)).sort((a, b) => a.due - b.due)
  const frisch = vok.filter((c) => !istFaellig(c, now) && (c.introducedAt ?? 0) >= now - 7 * DAY)
    .sort((a, b) => (b.introducedAt ?? 0) - (a.introducedAt ?? 0))
  const rest = vok.filter((c) => !faellig.includes(c) && !frisch.includes(c))
  const gemischt = rest.map((c) => ({ c, r: zufall() })).sort((a, b) => a.r - b.r).map((x) => x.c)
  const liste = [...faellig, ...frisch, ...gemischt].map((c) => byId.get(c.refId)!)
  if (liste.length) return liste
  const gesehen = new Set(cards.filter((c) => c.kind === 'vokabel').map((c) => c.refId))
  return [...words].sort((a, b) => a.rank - b.rank).filter((w) => !gesehen.has(w.id)).slice(0, 30)
}
