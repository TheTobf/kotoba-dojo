import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { speak } from '../audio'
import { hatStriche, type LearnData } from '../data'
import { db } from '../db'
import { erklaerung, FORMEN, hilfsverbHinweis, romajiVon, sprechtext, vokabelZu, type Satzwort } from '../satzwoerter'
import { isLearned } from '../srs'
import type { Sentence, Settings } from '../types'

const ABSTAND = 10
const RAND = 10

/**
 * Kleine Blase am angetippten Wort: Bedeutung an dieser Stelle, Grundform, Form und Aussprache.
 * Hängt am <body>, damit die gedrehte Karteikarte sie nicht abschneidet.
 */
export default function WortBlase({ woerter, index, satz, data, settings, anker, onClose, onKanji }: {
  woerter: Satzwort[]
  index: number
  satz: Sentence
  data: LearnData
  settings: Settings
  anker: HTMLElement
  onClose: () => void
  onKanji?: (c: string) => void
}) {
  const wort = woerter[index]
  const ref = useRef<HTMLDivElement>(null)
  const [ort, setOrt] = useState<{ x: number; y: number; pfeil: number; unten: boolean }>()
  const vokabel = vokabelZu(wort, satz, data)
  const karte = useLiveQuery(() => (vokabel ? db.cards.get(`vokabel:${vokabel.id}`) : undefined), [vokabel?.id])
  const hinweis = hilfsverbHinweis(woerter, index) ?? erklaerung(wort)
  const kanji = onKanji ? [...new Set([...wort.s].filter(hatStriche))] : []
  const lesung = wort.lesung !== wort.s ? wort.lesung : ''
  const romaji = settings.romaji ? romajiVon(wort) : ''
  // Aufnahme aus der App nur, wenn genau dieses Wort gesprochen wird – sonst die Gerätestimme
  const datei = vokabel && (vokabel.surface === wort.s || vokabel.reading === wort.s) ? vokabel.audio : undefined
  const sprechen = () => void speak(sprechtext(wort), datei, { volume: settings.volume })

  useLayoutEffect(() => {
    const lege = () => {
      const b = ref.current
      if (!b) return
      // Bei Zeilenumbruch im Wort zählt das erste Stück
      const a = anker.getClientRects()[0] ?? anker.getBoundingClientRect()
      const breite = b.offsetWidth, hoehe = b.offsetHeight
      const mitte = a.left + a.width / 2
      const x = Math.min(Math.max(RAND, mitte - breite / 2), window.innerWidth - breite - RAND)
      // Die Blase soll keine anderen Wörter des Satzes verdecken: in der letzten Zeile nach unten, sonst nach oben
      const satzfeld = (anker.closest('p') ?? anker).getBoundingClientRect()
      const passtUnten = a.bottom + ABSTAND + hoehe <= window.innerHeight - RAND
      const passtOben = a.top - ABSTAND - hoehe >= RAND
      const letzteZeile = satzfeld.bottom - a.bottom < a.height
      const unten = letzteZeile ? passtUnten || !passtOben : !passtOben
      setOrt({ x, y: unten ? a.bottom + ABSTAND : a.top - ABSTAND - hoehe, pfeil: Math.min(Math.max(18, mitte - x), breite - 18), unten })
    }
    lege()
    window.addEventListener('resize', lege)
    return () => window.removeEventListener('resize', lege)
  }, [anker, index, karte, vokabel?.id])

  useEffect(() => {
    if (settings.autoplayAudio && !settings.muted) sprechen()
  }, [index, satz.id]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const daneben = (e: PointerEvent) => {
      const z = e.target as Node
      if (ref.current?.contains(z) || (z instanceof Element && z.closest('[data-satzwort]'))) return
      onClose()
    }
    const taste = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }
    // Beim Scrollen schließen, sonst schwebt die Blase neben ihrem Wort
    const start = anker.getBoundingClientRect().top
    const scroll = () => { if (Math.abs(anker.getBoundingClientRect().top - start) > 24) onClose() }
    document.addEventListener('pointerdown', daneben, true)
    document.addEventListener('keydown', taste, true)
    window.addEventListener('scroll', scroll, true)
    return () => {
      document.removeEventListener('pointerdown', daneben, true)
      document.removeEventListener('keydown', taste, true)
      window.removeEventListener('scroll', scroll, true)
    }
  }, [anker, onClose])

  const grund = wort.grund && wort.grund !== wort.s ? wort.grund : undefined
  const eigenes = vokabel?.id === satz.wordId // das Wort der Karte selbst: Lektion und Lernstand stehen schon da
  // Die Vokabelzeile nur, wenn sie mehr sagt als die Bedeutung oben
  const zeigeVokabel = vokabel && !hinweis && (!!grund || vokabel.meaningsDe.join(', ') !== wort.de)
  return createPortal(
    <div ref={ref} role="dialog" aria-label={`${wort.s}: ${wort.de ?? ''}`} onClick={(e) => e.stopPropagation()}
      style={{ left: ort?.x ?? 0, top: ort?.y ?? 0, visibility: ort ? 'visible' : 'hidden' }}
      className="fixed z-[70] w-max max-w-[min(20rem,calc(100vw-1.25rem))] rounded-2xl bg-paper-2 p-4 text-ink shadow-xl ring-1 ring-black/10 dark:bg-ink-3 dark:text-paper dark:ring-white/15">
      <span aria-hidden style={{ left: (ort?.pfeil ?? 0) - 7 }}
        className={`absolute h-3.5 w-3.5 rotate-45 bg-paper-2 ring-black/10 dark:bg-ink-3 dark:ring-white/15 ${ort?.unten === false ? '-bottom-1.5 border-b border-r' : '-top-1.5 border-l border-t'} border-black/10 dark:border-white/15`} />
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="text-xl font-bold leading-snug text-sakura">{wort.de}</div>
          <div className="mt-0.5 text-sm opacity-70">
            <span lang="ja" className="font-bold">{wort.s}</span>
            {lesung && <span lang="ja"> · {lesung}</span>}{romaji && <> · {romaji}</>}
          </div>
        </div>
        <button type="button" aria-label="Wort anhören" onClick={sprechen}
          className="h-10 w-10 shrink-0 rounded-full bg-sakura/15 text-base transition hover:bg-sakura/25 active:scale-90">🔊</button>
      </div>
      {hinweis && <p className="mt-2 text-sm leading-snug">{hinweis}</p>}
      {(zeigeVokabel || grund) && (
        <p className="mt-2 text-sm leading-snug">
          {(grund || (zeigeVokabel && vokabel.surface !== wort.s)) && (
            <span lang="ja" className="font-bold">{grund ?? vokabel!.surface}{' '}</span>
          )}
          {zeigeVokabel && (
            <>
              {vokabel.reading !== vokabel.surface && vokabel.surface === (grund ?? vokabel.surface) && <span lang="ja" className="opacity-70">（{vokabel.reading}） </span>}
              {vokabel.meaningsDe.join(', ')}
            </>
          )}
        </p>
      )}
      {wort.formen.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {wort.formen.filter((f) => FORMEN[f]).map((f) => (
            <span key={f} className="rounded-full bg-black/5 px-2.5 py-0.5 text-xs dark:bg-white/10">{FORMEN[f]}</span>
          ))}
        </div>
      )}
      {((vokabel && !hinweis && !eigenes) || kanji.length > 0) && (
        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
          {kanji.map((c) => (
            <button key={c} type="button" onClick={() => { onClose(); onKanji!(c) }} aria-label={`${c} nachzeichnen`}
              className="min-h-9 rounded-full bg-sakura/10 px-3 font-bold text-sakura transition active:scale-95">✍️ <span lang="ja">{c}</span></button>
          ))}
          {vokabel && !hinweis && !eigenes && (
            <span className="opacity-60">{karte ? (isLearned(karte) ? '✓ kannst du schon' : '◐ lernst du gerade') : `kommt in Lektion ${vokabel.lesson}`}</span>
          )}
        </div>
      )}
    </div>,
    document.body,
  )
}
