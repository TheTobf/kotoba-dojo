import { useCallback, useEffect, useMemo, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { DEFAULT_SETTINGS, type Role, type SatzwoerterDaten, type Sentence, type Token } from '../types'
import { hatStriche, loadData, type LearnData } from '../data'
import { db } from '../db'
import { loadSatzwoerter, satzwoerter } from '../satzwoerter'
import WortBlase from './WortBlase'

const ROLE_CLS: Record<Role, string> = {
  subjekt: 'text-sky-500 dark:text-sky-300',
  objekt: 'text-amber-600 dark:text-amber-300',
  verb: 'text-rose-500 dark:text-rose-300',
  partikel: 'text-emerald-600 dark:text-emerald-300',
  sonst: '',
}

/** Text, in dem antippbare Kanji markiert sind (Tippen öffnet das Nachzeichnen). */
export function KanjiTippbar({ text, onKanji }: { text: string; onKanji?: (c: string) => void }) {
  if (!onKanji) return <>{text}</>
  return (
    <>
      {[...text].map((c, i) => hatStriche(c) ? (
        <span key={i} role="button" tabIndex={0} title="Antippen zum Nachzeichnen"
          onClick={(e) => { e.stopPropagation(); onKanji(c) }}
          className="cursor-pointer underline decoration-dotted decoration-1 underline-offset-[6px] hover:text-sakura">{c}</span>
      ) : <span key={i}>{c}</span>)}
    </>
  )
}

/** Lerndaten und Wortbedeutungen, sobald sie geladen sind (offline aus dem Speicher). */
function useWortDaten(an: boolean) {
  const [d, setD] = useState<{ data: LearnData; woerter: SatzwoerterDaten }>()
  useEffect(() => {
    if (!an) return
    let da = true
    Promise.all([loadData(), loadSatzwoerter()]).then(([data, woerter]) => { if (da) setD({ data, woerter }) }).catch(() => { /* dann bleibt der Satz ohne Antippen */ })
    return () => { da = false }
  }, [an])
  return d
}

/**
 * Japanischer Satz mit Furigana (ein-/ausblendbar), hervorgehobenem Zielwort und optionalen Rollenfarben.
 * `tippbar`: Jedes Wort lässt sich antippen und zeigt seine Bedeutung (wie bei Duolingo).
 */
export default function SentenceText({ sentence, furigana = true, roles = false, hideTarget = false, tippbar = false, className = '', onKanji }: {
  sentence: Sentence
  furigana?: boolean
  roles?: boolean
  hideTarget?: boolean
  tippbar?: boolean
  className?: string
  onKanji?: (c: string) => void
}) {
  const d = useWortDaten(tippbar)
  const woerter = useMemo(() => (tippbar ? satzwoerter(sentence, d?.woerter) : undefined), [tippbar, sentence, d])
  const [offen, setOffen] = useState<{ i: number; anker: HTMLElement; satz: string }>()
  const zu = useCallback(() => setOffen(undefined), [])
  const stored = useLiveQuery(() => (tippbar ? db.settings.get('me') : undefined), [tippbar])
  // Neuer Satz: alte Blase weg
  useEffect(() => { setOffen(undefined) }, [sentence.id])

  const token = (t: Token, i: number): ReactNode => {
    const cls = t.target
      ? 'rounded-md bg-sakura/15 px-0.5 font-bold text-sakura underline decoration-2 underline-offset-8'
      : roles && t.role ? ROLE_CLS[t.role] : ''
    if (t.target && hideTarget) return <span key={i} className="mx-0.5 inline-block min-w-12 border-b-2 border-sakura">&nbsp;</span>
    return (
      <span key={i} className={cls}>
        {t.f
          ? t.f.map((f, j) =>
              f.r ? (
                <ruby key={j}>
                  <KanjiTippbar text={f.s} onKanji={woerter ? undefined : onKanji} />
                  <rt className={`text-[0.5em] font-normal opacity-70 ${furigana ? '' : 'invisible'}`}>{f.r}</rt>
                </ruby>
              ) : (
                <span key={j}>{f.s}</span>
              ),
            )
          : t.s}
      </span>
    )
  }

  const inhalt = woerter
    ? woerter.map((w, i) => {
        const teile = w.tokens.map((t, k) => token(t, w.von + k))
        // Satzzeichen und die Lücke im Quiz bleiben einfacher Text
        if (!w.de || (hideTarget && w.tokens.some((t) => t.target))) return <span key={w.von}>{teile}</span>
        const auf = offen?.i === i && offen.satz === sentence.id
        const tipp = (e: MouseEvent<HTMLElement> | KeyboardEvent<HTMLElement>) => {
          e.stopPropagation()
          const anker = e.currentTarget
          setOffen(auf ? undefined : { i, anker, satz: sentence.id })
        }
        return (
          <span key={w.von} role="button" tabIndex={0} data-satzwort aria-expanded={auf} onClick={tipp}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tipp(e) } }}
            className={`mx-[1.5px] cursor-pointer rounded-sm border-b-2 border-dotted py-1 transition-colors ${w.s.length < 10 ? 'whitespace-nowrap ' : ''}${
              w.tokens.some((t) => t.target) ? `border-transparent ${auf ? 'bg-sakura/15' : ''}` // Zielwort ist schon unterstrichen
                : auf ? 'border-sakura bg-sakura/15' : 'border-black/25 hover:border-sakura dark:border-white/30'}`}>
            {teile}
          </span>
        )
      })
    : sentence.tokens.map(token)

  return (
    <>
      <p lang="ja" className={`leading-[2.4] ${className}`}>{inhalt}</p>
      {offen && offen.satz === sentence.id && woerter?.[offen.i] && d && (
        <WortBlase woerter={woerter} index={offen.i} satz={sentence} data={d.data} settings={{ ...DEFAULT_SETTINGS, ...stored }}
          anker={offen.anker} onClose={zu} onKanji={onKanji} />
      )}
    </>
  )
}
