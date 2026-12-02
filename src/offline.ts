/**
 * Offline für unterwegs (Regio ohne Netz): Aussprache vorab laden. Der Service Worker legt jede geladene
 * Audiodatei im Cache „lernmedien“ ab (CacheFirst) – danach spielt sie auch ohne Verbindung.
 */
import { assetUrl, type LearnData } from './data'
import { isLearned } from './srs'
import type { CardState } from './types'

/** Audiodateien zu Wörtern (Wort + Beispielsatz + Satzteile). */
export function audioDateien(data: LearnData, wordIds: Iterable<string>): string[] {
  const byId = new Map(data.words.map((w) => [w.id, w]))
  const out = new Set<string>()
  for (const id of wordIds) {
    const w = byId.get(id)
    if (!w) continue
    if (w.audio) out.add(w.audio)
    for (const sid of w.sentenceIds) {
      const s = data.sentences.get(sid)
      if (s?.audio) out.add(s.audio)
      for (const c of s?.chunkAudio ?? []) if (c) out.add(c)
    }
  }
  return [...out]
}

/** Was unterwegs gebraucht wird: alle gelernten Wörter (Wiederholungen) + die nächsten `neu` neuen Wörter. */
export function unterwegsWoerter(data: LearnData, cards: CardState[], neu = 250): string[] {
  const vokabel = cards.filter((c) => c.kind === 'vokabel')
  const gelernt = vokabel.filter(isLearned).map((c) => c.refId)
  const gesehen = new Set(vokabel.map((c) => c.refId))
  const naechste = [...data.words].sort((a, b) => a.rank - b.rank).filter((w) => !gesehen.has(w.id)).slice(0, neu).map((w) => w.id)
  return [...gelernt, ...naechste]
}

const geladen = new Set<string>()

/** Lädt Dateien mit wenigen parallelen Anfragen; Fehler (offline) werden still übersprungen. */
export async function vorladen(dateien: string[], onFortschritt?: (fertig: number, gesamt: number) => void, parallel = 4) {
  const offen = dateien.filter((f) => !geladen.has(f))
  let fertig = dateien.length - offen.length
  onFortschritt?.(fertig, dateien.length)
  const arbeiter = async () => {
    for (let f = offen.shift(); f; f = offen.shift()) {
      try {
        const r = await fetch(assetUrl(f))
        if (r.ok) { await r.arrayBuffer(); geladen.add(f) }
      } catch { /* offline – später erneut */ }
      onFortschritt?.(++fertig, dateien.length)
    }
  }
  await Promise.all(Array.from({ length: parallel }, arbeiter))
  return geladen.size
}

/** Bittet den Browser, den Cache nicht bei Platzmangel zu löschen. */
export async function speicherBehalten() {
  try { return await navigator.storage?.persist?.() } catch { return false }
}
