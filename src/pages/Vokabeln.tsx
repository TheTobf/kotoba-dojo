import { useCallback, useEffect, useMemo, useRef, useState, type TouchEvent } from 'react'
import { Link } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import type { Grade } from 'ts-fsrs'
import { loadData, type LearnData } from '../data'
import { db } from '../db'
import { speak, stopSpeaking } from '../audio'
import { audioDateien, vorladen } from '../offline'
import { DEFAULT_SETTINGS, type CardState, type Settings } from '../types'
import { countNewToday, markKnown, previewIntervals, rate, Rating, tagesplan, type QueueItem } from '../srs'
import { flipSound, rateSound, tickSound, unlockSound, vibrate } from '../sfx'
import { learnedIds, newlyReached, situationStatus } from '../progress'
import { belohnen, sammeln, XP } from '../motivation'
import { ALLE_BELOHNUNGEN, MUSTER_CSS, NEKO } from '../content/pass'
import type { Medium, Situation } from '../content/ziele'
import SentenceText from '../components/SentenceText'
import PlayButtons from '../components/PlayButtons'
import Typewriter from '../components/Typewriter'
import WortListe from '../components/WortListe'
import Hoermodus from '../components/Hoermodus'
import Heute from '../components/Heute'
import KanjiUeben, { kanjiVon } from '../components/KanjiUeben'
import { KanjiTippbar } from '../components/SentenceText'
import { ShadowFenster } from '../components/Shadowing'

const BUTTONS: { grade: Grade; label: string; key: string; cls: string }[] = [
  { grade: Rating.Again, label: 'Nochmal', key: '1', cls: 'bg-rose-500/15 text-rose-600 dark:text-rose-300' },
  { grade: Rating.Hard, label: 'Schwer', key: '2', cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-300' },
  { grade: Rating.Good, label: 'Gut', key: '3', cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' },
  { grade: Rating.Easy, label: 'Einfach', key: '4', cls: 'bg-sky-500/15 text-sky-700 dark:text-sky-300' },
]

interface Session {
  queue: QueueItem[]
  idx: number
  before: Set<string>
  started: number
  reviewed: number
  good: number
  known: number
  /** Kartenstand vor der ersten Bewertung je Position – damit Zurückspringen + neu Bewerten sauber überschreibt */
  vorher: Record<number, CardState | null>
  /** weiteste erreichte Position (Weiter-Knopf geht nur bis hierhin) */
  max: number
}

interface Result { session: Session; situationen: Situation[]; medien: Medium[] }

export default function Vokabeln() {
  const [data, setData] = useState<LearnData>()
  const [view, setView] = useState<'lernen' | 'liste'>('lernen')
  const [session, setSession] = useState<Session>()
  const [result, setResult] = useState<Result>()
  const [newToday, setNewToday] = useState(0)
  const [hoeren, setHoeren] = useState(false)
  const cardsArr = useLiveQuery(() => db.cards.where('kind').equals('vokabel').toArray())
  const stored = useLiveQuery(() => db.settings.get('me'))
  const settings: Settings = { ...DEFAULT_SETTINGS, ...stored }

  // Neu berechnen, sobald eine Karte von heute fällig wird (z. B. „Nochmal“ nach 10 Min) oder die App wieder sichtbar ist
  const [tick, setTick] = useState(0)

  useEffect(() => { loadData().then(setData) }, [])
  useEffect(() => { countNewToday().then(setNewToday) }, [cardsArr])
  useEffect(() => {
    const sichtbar = () => { if (document.visibilityState === 'visible') setTick((t) => t + 1) }
    document.addEventListener('visibilitychange', sichtbar)
    return () => document.removeEventListener('visibilitychange', sichtbar)
  }, [])

  const cards = useMemo(() => new Map((cardsArr ?? []).map((c) => [c.refId, c])), [cardsArr])
  const tp = useMemo(
    () => (data && cardsArr
      ? tagesplan(data.words, cardsArr, settings.newPerDay, newToday, Date.now(), settings.neueNachWiederholungen)
      : undefined),
    // tick: neu rechnen, wenn sich die Uhrzeit weiterbewegt hat (Date.now() oben)
    [data, cardsArr, settings.newPerDay, newToday, settings.neueNachWiederholungen, tick], // eslint-disable-line react-hooks/exhaustive-deps
  )
  const plan = tp?.queue ?? []
  const naechste = tp?.spaeter[0]?.card?.due

  useEffect(() => {
    if (!naechste) return
    const t = setTimeout(() => setTick((x) => x + 1), Math.min(Math.max(0, naechste - Date.now()) + 500, 3_600_000))
    return () => clearTimeout(t)
  }, [naechste])

  // Heutige Karten (Wiederholungen + neue Wörter, auch die noch wartenden) gleich vorladen,
  // damit der Ton auch im Zug ohne Netz kommt.
  const vorladenIds = [...plan, ...(tp?.wartend ?? [])].map((q) => q.word.id)
  useEffect(() => {
    if (data && vorladenIds.length) void vorladen(audioDateien(data, vorladenIds))
  }, [data, vorladenIds.length]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!data || !cardsArr || !tp) return <p className="opacity-60">Lade Wörter …</p>

  const start = (queue: QueueItem[] = plan) => {
    setResult(undefined)
    setSession({ queue, idx: 0, before: learnedIds(cardsArr), started: Date.now(), reviewed: 0, good: 0, known: 0, vorher: {}, max: 0 })
  }

  /** Tageslimit für neue Wörter in 5er-Schritten (0–60, wie der Regler in den Einstellungen) */
  const limitAendern = (richtung: 1 | -1) => {
    const n = settings.newPerDay
    const neu = richtung > 0 ? Math.floor(n / 5) * 5 + 5 : Math.ceil(n / 5) * 5 - 5
    void db.settings.put({ ...settings, newPerDay: Math.min(60, Math.max(0, neu)) })
  }
  const nachWdhUmschalten = () =>
    void db.settings.put({ ...settings, neueNachWiederholungen: !settings.neueNachWiederholungen })

  const finish = async (s: Session) => {
    const after = learnedIds(await db.cards.toArray())
    const reached = newlyReached(data.words, s.before, after)
    if (reached.situationen.length || reached.medien.length) setTimeout(() => unlockSound(settings), 300)
    setSession(undefined)
    setResult({ session: s, ...reached })
    setTimeout(sammeln, 250)
  }

  if (hoeren) return <Hoermodus data={data} cards={cardsArr} settings={settings} onClose={() => setHoeren(false)} />

  if (session) {
    return <Lernen data={data} session={session} settings={settings}
      onUpdate={setSession} onFinish={finish} onCancel={() => finish(session)} />
  }

  const gesperrt = tp.wartend.length > 0
  const nextLesson = (plan.find((q) => !q.card) ?? tp.wartend[0])?.word.lesson
  const learned = learnedIds(cardsArr)
  const nextGoal = situationStatus(data.words, learned).filter((x) => !x.ready).sort((a, b) => b.pct - a.pct)[0]
  const begleiter = ALLE_BELOHNUNGEN.find((b) => b.id === settings.companion) ?? NEKO

  return (
    <section className="space-y-4">
      <h1 className="text-3xl font-bold">
        Vokabeln <span className="text-sakura">単語</span>
      </h1>

      <div className="flex gap-2">
        {(['lernen', 'liste'] as const).map((v) => (
          <button key={v} onClick={() => setView(v)}
            className={`btn min-h-10 ${view === v ? 'bg-sakura/15 font-bold text-sakura' : 'opacity-60'}`}>
            {v === 'lernen' ? '🃏 Lernen' : '📖 Wortliste'}
          </button>
        ))}
      </div>

      {view === 'liste' ? <WortListe data={data} cards={cards} settings={settings} /> : (
        <>
          {result && <Ergebnis result={result} />}

          <div className="card space-y-4 p-6 text-center">
            {!plan.length && !gesperrt && (
              <>
                <div className="text-5xl">🎉</div>
                <p className="text-lg font-bold">Für heute alles erledigt!</p>
                <p className="opacity-70">Morgen warten die nächsten Wörter. Mit + gibst du heute noch mehr neue Wörter frei.</p>
              </>
            )}
            <div className="flex items-start justify-center gap-6">
              <Stat n={tp.faellig} label="Wiederholungen" cls="text-neon" />
              <NeueWoerter n={gesperrt ? tp.wartend.length : tp.neu} limit={settings.newPerDay} gesperrt={gesperrt}
                onMinus={() => limitAendern(-1)} onPlus={() => limitAendern(1)} />
            </div>
            {gesperrt && (
              <p className="rounded-xl bg-sakura/10 p-3 text-sm">
                🔒 Die {tp.wartend.length} neuen Wörter kommen, sobald jede Wiederholung auf morgen oder später steht.
                {tp.spaeter.length > 0 && naechste && <>
                  {' '}Noch {tp.spaeter.length} {tp.spaeter.length === 1 ? 'Karte kommt' : 'Karten kommen'} heute wieder,
                  die nächste um {new Date(naechste).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} Uhr.
                </>}
              </p>
            )}
            {nextLesson && (tp.neu > 0 || gesperrt) && <p className="opacity-70">{gesperrt ? 'Danach' : 'Heute'} neu: Lektion {nextLesson}</p>}
            {plan.length > 0 && (
              <button onClick={() => start()} className="btn-primary w-full text-lg">
                {gesperrt ? 'Wiederholungen starten' : 'Los geht’s'}
              </button>
            )}
            {!plan.length && gesperrt && tp.spaeter.length > 0 && (
              <button onClick={() => start(tp.spaeter)} className="btn-primary w-full text-lg">
                Jetzt schon wiederholen ({tp.spaeter.length})
              </button>
            )}
            <label className="flex cursor-pointer items-center justify-between gap-3 border-t border-black/5 pt-4 text-left dark:border-white/10">
              <span>
                <span className="block font-medium">Neue Wörter erst nach Wiederholungen</span>
                <span className="block text-xs opacity-60">Bleibt an, bis du es ausschaltest – du musst nichts täglich umstellen.</span>
              </span>
              <input type="checkbox" checked={settings.neueNachWiederholungen} onChange={nachWdhUmschalten}
                className="h-6 w-6 shrink-0 accent-sakura" />
            </label>
          </div>

          <Heute />

          <button onClick={() => setHoeren(true)} className="card flex w-full items-center gap-4 p-4 text-left">
            <span className="text-4xl">🚗</span>
            <span className="min-w-0 flex-1">
              <span className="block font-bold">Hörmodus – freihändig</span>
              <span className="block text-sm opacity-70">Fürs Auto: Wort, Bedeutung und Satz laufen von allein, du sprichst nach.</span>
            </span>
          </button>

          <div className="card flex items-center gap-4 p-4">
            <div className="mascot text-4xl" title={begleiter.name}>{begleiter.icon}</div>
            <div className="min-w-0 flex-1">
              <div className="text-sm opacity-60">{learned.size} von {data.words.length} Wörtern gelernt</div>
              {nextGoal && <div className="font-bold">Nächstes Ziel: {nextGoal.s.title} ({nextGoal.pct} %)</div>}
            </div>
            <Link to="/ziele" className="btn min-h-10 bg-sakura/10 text-sakura">Ziele →</Link>
          </div>
        </>
      )}
    </section>
  )
}

function Stat({ n, label, cls }: { n: number; label: string; cls: string }) {
  return (
    <div>
      <div className={`text-4xl font-bold ${cls}`}>{n}</div>
      <div className="text-sm opacity-60">{label}</div>
    </div>
  )
}

/** Neue Wörter mit − und + daneben: ändert das Tageslimit pro Tag direkt hier statt in den Einstellungen. */
function NeueWoerter({ n, limit, gesperrt, onMinus, onPlus }: {
  n: number; limit: number; gesperrt: boolean; onMinus: () => void; onPlus: () => void
}) {
  const knopf = 'btn h-11 min-h-11 w-11 bg-sakura/10 p-0 text-2xl leading-none text-sakura disabled:opacity-30'
  return (
    <div>
      <div className="flex items-center gap-2">
        <button onClick={onMinus} disabled={limit <= 0} className={knopf} aria-label="Weniger neue Wörter pro Tag">−</button>
        <div className={`min-w-[2ch] text-4xl font-bold tabular-nums text-sakura ${gesperrt ? 'opacity-50' : ''}`}>{n}</div>
        <button onClick={onPlus} disabled={limit >= 60} className={knopf} aria-label="Mehr neue Wörter pro Tag">+</button>
      </div>
      <div className="text-sm opacity-60">{gesperrt && '🔒 '}neue Wörter</div>
      <div className="text-xs opacity-50">Limit {limit} pro Tag</div>
    </div>
  )
}

function Ergebnis({ result: { session: s, situationen, medien } }: { result: Result }) {
  const min = Math.max(1, Math.round((Date.now() - s.started) / 60_000))
  return (
    <div className="card space-y-3 p-5">
      <div className="font-bold">Einheit geschafft ✨</div>
      <p className="opacity-80">
        {s.reviewed} {s.reviewed === 1 ? 'Karte' : 'Karten'} in ca. {min} Min · {s.reviewed ? Math.round((100 * s.good) / s.reviewed) : 0} % gewusst
        {s.known > 0 && ` · ${s.known}× „Kenn ich schon“`}
      </p>
      {situationen.map((x) => (
        <div key={x.id} className="pop-in rounded-xl bg-matcha/15 p-3">
          <b>{x.icon} Neu in Japan möglich: {x.title}</b>
          <div className="text-sm opacity-80">{x.canDo}</div>
        </div>
      ))}
      {medien.map((m) => (
        <a key={m.id} href={m.url} target="_blank" rel="noreferrer" className="pop-in block rounded-xl bg-yuzu/20 p-3">
          <b>🔓 Freigeschaltet: {m.title}</b>
          <div className="text-sm opacity-80">{m.note}</div>
        </a>
      ))}
    </div>
  )
}

function Lernen({ data, session, settings, onUpdate, onFinish, onCancel }: {
  data: LearnData
  session: Session
  settings: Settings
  onUpdate: (s: Session) => void
  onFinish: (s: Session) => void
  onCancel: () => void
}) {
  const item = session.queue[session.idx]
  const [flipped, setFlipped] = useState(false)
  const [skipType, setSkipType] = useState(false)
  const [busy, setBusy] = useState(false)
  const [ueben, setUeben] = useState<{ wort: string; start: string }>()
  const [shadow, setShadow] = useState(false)
  const shownAt = useRef(Date.now())
  // Wischen auf der Karte (eine Hand): vorne → umdrehen; hinten → rechts = Gut, links = Nochmal
  const touch = useRef<{ x: number; y: number } | null>(null)
  const wischte = useRef(false)
  const onTouchStart = (e: TouchEvent) => {
    touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }
    wischte.current = false
  }
  const sfx = { volume: settings.volume, muted: settings.muted }

  useEffect(() => { setFlipped(false); setSkipType(!settings.typewriter); shownAt.current = Date.now() }, [session.idx, settings.typewriter])

  const satzVorne = settings.vorderseite === 'satz'

  // Beim Zeigen der Karte: das Wort aussprechen, damit Klang und Schriftbild zusammen hängen bleiben.
  // (Mit Satz auf der Vorderseite: erst das Wort, dann der Satz.)
  useEffect(() => {
    if (!item || !settings.autoplayAudio || settings.muted) return
    const s = satzVorne ? data.sentences.get(item.word.sentenceIds[0]) : undefined
    const t = setTimeout(() => speak(item.word.reading, item.word.audio, {
      volume: settings.volume,
      onEnd: s ? () => setTimeout(() => speak(s.ja, s.audio, { volume: settings.volume }), 350) : undefined,
    }), 350)
    return () => { clearTimeout(t); stopSpeaking() }
  }, [session.idx]) // eslint-disable-line react-hooks/exhaustive-deps

  const flip = useCallback(() => {
    if (flipped) { setSkipType(true); return }
    setFlipped(true)
    flipSound(sfx)
    vibrate(settings.vibration)
    // Rückseite: den Beispielsatz vorlesen (das Wort lief schon vorne)
    const s = data.sentences.get(item.word.sentenceIds[0])
    if (settings.autoplayAudio && !settings.muted) {
      setTimeout(() => (s ? speak(s.ja, s.audio, { volume: settings.volume })
        : speak(item.word.reading, item.word.audio, { volume: settings.volume })), 450)
    }
  }, [flipped, item, settings]) // eslint-disable-line react-hooks/exhaustive-deps

  const furiganaUmschalten = (e: { stopPropagation: () => void }) => {
    e.stopPropagation()
    void db.settings.put({ ...settings, furigana: !settings.furigana })
  }

  const romajiUmschalten = (e: { stopPropagation: () => void }) => {
    e.stopPropagation()
    void db.settings.put({ ...settings, romaji: !settings.romaji })
  }

  const advance = useCallback((next: Session) => {
    next = { ...next, max: Math.max(next.max, next.idx) }
    if (next.idx >= next.queue.length) onFinish(next)
    else onUpdate(next)
  }, [onFinish, onUpdate])

  /**
   * Vor dem Bewerten: Stand vor der ersten Bewertung dieser Position merken – oder, wenn der Nutzer
   * zurückgesprungen ist, diesen Stand wiederherstellen, damit die neue Bewertung die alte ersetzt.
   */
  const vorbereiten = async () => {
    const id = `vokabel:${item.word.id}`
    const nochmal = session.idx in session.vorher
    if (nochmal) {
      const alt = session.vorher[session.idx]
      if (alt) await db.cards.put(alt); else await db.cards.delete(id)
    }
    const card = nochmal ? session.vorher[session.idx] ?? undefined : await db.cards.get(id)
    // Wiederholung, die die alte Bewertung hinten angehängt hat, wieder entfernen
    const queue = nochmal
      ? session.queue.filter((q, i) => i <= session.max || q.word.id !== item.word.id)
      : [...session.queue]
    const vorher = nochmal ? session.vorher : { ...session.vorher, [session.idx]: card ?? null }
    return { card: card ?? (nochmal ? undefined : item.card), nochmal, queue, vorher }
  }

  const zurueck = () => { if (session.idx > 0 && !busy) onUpdate({ ...session, idx: session.idx - 1 }) }
  const vor = () => { if (session.idx < session.max && !busy) onUpdate({ ...session, idx: session.idx + 1 }) }

  const answer = useCallback(async (grade: Grade) => {
    if (busy || !flipped) return
    setBusy(true)
    try {
      const now = Date.now()
      const { card, nochmal, queue, vorher } = await vorbereiten()
      const state = await rate(item.word, card, grade, now - shownAt.current)
      rateSound(grade, sfx)
      if (!nochmal) void belohnen(grade >= Rating.Good ? XP.karteGut : grade === Rating.Hard ? XP.karteSchwer : XP.karteNochmal, { dailyGoal: settings.dailyGoal })
      // Lernschritte (< 1 Std) kommen in dieser Einheit noch einmal
      if (state.due - now < 60 * 60_000) queue.push({ word: item.word, card: state })
      advance({
        ...session, queue, vorher, idx: session.idx + 1,
        reviewed: session.reviewed + (nochmal ? 0 : 1), good: session.good + (!nochmal && grade >= Rating.Good ? 1 : 0),
      })
    } catch (e) {
      console.error('Bewertung fehlgeschlagen', e)
      alert(`Bewertung konnte nicht gespeichert werden: ${(e as Error).message}`)
    } finally {
      setBusy(false)
    }
  }, [busy, flipped, item, session, advance]) // eslint-disable-line react-hooks/exhaustive-deps

  const known = useCallback(async () => {
    if (busy) return
    setBusy(true)
    try {
      const { nochmal, queue, vorher } = await vorbereiten()
      await markKnown(item.word)
      rateSound(Rating.Easy, sfx)
      if (!nochmal) void belohnen(XP.kennIchSchon, { dailyGoal: settings.dailyGoal })
      advance({ ...session, queue, vorher, idx: session.idx + 1, known: session.known + (nochmal ? 0 : 1) })
    } catch (e) {
      console.error('Kenn ich schon fehlgeschlagen', e)
      alert(`Konnte nicht gespeichert werden: ${(e as Error).message}`)
    } finally {
      setBusy(false)
    }
  }, [busy, item, session, advance]) // eslint-disable-line react-hooks/exhaustive-deps

  const onTouchEnd = (e: TouchEvent) => {
    const t = touch.current
    touch.current = null
    if (!t || !settings.grosseKnoepfe) return
    const dx = e.changedTouches[0].clientX - t.x
    const dy = e.changedTouches[0].clientY - t.y
    if (Math.abs(dx) < 70 || Math.abs(dx) < Math.abs(dy) * 1.5) return
    wischte.current = true
    setTimeout(() => { wischte.current = false }, 400)
    if (!flipped) flip()
    else void answer(dx > 0 ? Rating.Good : Rating.Again)
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || document.body.dataset.modal) return
      if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); flip() }
      else if (flipped && ['1', '2', '3', '4'].includes(e.key)) void answer(+e.key as Grade)
      else if (e.key.toLowerCase() === 'k') void known()
      else if (e.key === 'ArrowLeft') zurueck()
      else if (e.key === 'ArrowRight') vor()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [flip, answer, known, flipped, session, busy]) // eslint-disable-line react-hooks/exhaustive-deps

  const intervals = useMemo(() => previewIntervals(item?.card), [item])
  if (!item) return null
  const { word } = item
  const sentence = data.sentences.get(word.sentenceIds[0])
  const isNew = !item.card
  const hasKanji = word.surface !== word.reading
  /** Schreibweise zum Nachzeichnen: bei Kana-Wörtern die Kanji-Form (ころ → 頃) */
  const schreibweise = word.kanjiForm ?? word.surface
  const remaining = session.queue.length - session.idx

  return (
    <section className="space-y-4">
      <div className="flex items-center gap-3">
        <button onClick={onCancel} className="btn min-h-10 px-2 opacity-60" aria-label="Beenden">✕</button>
        <div className="h-2 flex-1 overflow-hidden rounded-full bg-black/10 dark:bg-white/10">
          <div className="h-full rounded-full bg-sakura transition-all"
            style={{ width: `${(100 * session.idx) / session.queue.length}%` }} />
        </div>
        <span className="text-sm tabular-nums opacity-60">{remaining}</span>
      </div>

      <div className="flex justify-between gap-2">
        <button onClick={zurueck} disabled={busy || session.idx === 0}
          className="btn min-h-10 px-3 text-sm disabled:opacity-30">← Zurück</button>
        {session.idx in session.vorher && (
          <span className="self-center text-xs opacity-60">schon bewertet – neu bewerten ersetzt es</span>
        )}
        <button onClick={vor} disabled={busy || session.idx >= session.max}
          className="btn min-h-10 px-3 text-sm disabled:opacity-30">Weiter →</button>
      </div>

      <div className="flip-scene" onClick={() => { if (!wischte.current) flip() }}
        onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
        <div className={`flip-card cursor-pointer select-none ${flipped ? 'is-flipped' : ''}`}>
          {/* Vorderseite */}
          <div className="flip-face card flex min-h-80 flex-col items-center justify-center gap-3 p-6"
            style={settings.cardPattern && MUSTER_CSS[settings.cardPattern] ? { background: `${MUSTER_CSS[settings.cardPattern]('#888888')}, var(--card-bg)` } : undefined}>
            <span className={`rounded-full px-3 py-0.5 text-xs font-bold ${isNew ? 'bg-sakura/15 text-sakura' : 'bg-neon/15 text-sky-700 dark:text-neon'}`}>
              {isNew ? `NEU · Lektion ${word.lesson}` : 'Wiederholung'}
            </span>
            {/* Vorderseite: nur das Wort – Kanji, sonst Kana –, ohne Furigana. Die Aussprache läuft dazu. */}
            <div lang="ja" className={`font-bold leading-tight ${satzVorne && sentence ? 'text-5xl md:text-6xl' : 'text-7xl md:text-8xl'}`}>{word.surface}</div>
            {word.kanjiForm && <div lang="ja" className="-mt-2 text-2xl opacity-50">{word.kanjiForm}</div>}
            <span onClick={(e) => e.stopPropagation()}>
              <PlayButtons text={word.reading} file={word.audio} credit={word.audioCredit} size="sm" />
            </span>
            {satzVorne && sentence && (
              <div className="mt-2 flex w-full items-start gap-2 rounded-xl bg-black/[0.03] p-3 dark:bg-white/[0.04]">
                <SentenceText sentence={sentence} furigana={false} className="flex-1 text-xl" />
                <span onClick={(e) => e.stopPropagation()}>
                  <PlayButtons text={sentence.ja} file={sentence.audio} credit={sentence.audioCredit} size="sm" />
                </span>
              </div>
            )}
            <div className="mt-4 text-sm opacity-40">Tippen zum Umdrehen</div>
          </div>

          {/* Rückseite */}
          <div className="flip-face flip-back card flex min-h-80 flex-col gap-3 p-6">
            <div className="flex items-start gap-3">
              {settings.emoji && <span className="text-4xl">{word.emoji}</span>}
              <div className="min-w-0 flex-1">
                <div lang="ja" className="text-4xl font-bold">
                  <KanjiTippbar text={word.surface} onKanji={(c) => setUeben({ wort: word.surface, start: c })} />
                  {word.kanjiForm && (
                    <span className="inline-block whitespace-nowrap text-2xl font-normal opacity-60">
                      （<KanjiTippbar text={word.kanjiForm} onKanji={(c) => setUeben({ wort: schreibweise, start: c })} />）
                    </span>
                  )}
                </div>
                <div className="opacity-70">
                  {hasKanji && <span lang="ja">{word.reading} · </span>}{settings.romaji && <>{word.romaji} · </>}<span className="text-sm">{word.pos}</span>
                </div>
              </div>
              <span onClick={(e) => e.stopPropagation()}>
                <PlayButtons text={word.reading} file={word.audio} credit={word.audioCredit} size="sm" />
              </span>
            </div>
            <div className="min-h-9 text-2xl font-bold text-sakura">
              <Typewriter text={word.meaningsDe.join(', ')} active={flipped} skip={skipType}
                onTick={settings.typewriter ? () => tickSound(sfx) : undefined} />
            </div>
            {sentence && (
              <div className="rounded-xl bg-black/[0.03] p-3 dark:bg-white/[0.04]">
                <div className="flex items-start gap-2">
                  <SentenceText sentence={sentence} furigana={settings.furigana} tippbar={flipped} className="flex-1 text-xl"
                    onKanji={(c) => setUeben(schreibweise.includes(c) ? { wort: schreibweise, start: c } : { wort: c, start: c })} />
                  <span onClick={(e) => e.stopPropagation()}>
                    <PlayButtons text={sentence.ja} file={sentence.audio} credit={sentence.audioCredit} size="sm" />
                    <button type="button" aria-label="Shadowing" onClick={() => setShadow(true)}
                      className="ml-1 h-9 w-9 rounded-full bg-yuzu/20 text-base transition hover:bg-yuzu/30 active:scale-90">🎙️</button>
                  </span>
                </div>
                {settings.romaji && <div className="text-sm opacity-60">{sentence.romaji}</div>}
                <div className="mt-1">{sentence.de}</div>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button type="button" onClick={furiganaUmschalten} aria-pressed={settings.furigana}
                    className={`rounded-full px-3 py-1 text-xs font-bold transition active:scale-95 ${
                      settings.furigana ? 'bg-sakura/15 text-sakura' : 'bg-black/5 opacity-70 dark:bg-white/10'}`}>
                    <span lang="ja">ふりがな</span> {settings.furigana ? 'an' : 'aus'}
                  </button>
                  <button type="button" onClick={romajiUmschalten} aria-pressed={settings.romaji}
                    className={`rounded-full px-3 py-1 text-xs font-bold transition active:scale-95 ${
                      settings.romaji ? 'bg-sakura/15 text-sakura' : 'bg-black/5 opacity-70 dark:bg-white/10'}`}>
                    Romaji {settings.romaji ? 'an' : 'aus'}
                  </button>
                </div>
              </div>
            )}
            {kanjiVon(schreibweise, data).length > 0 && (
              <button onClick={(e) => { e.stopPropagation(); setUeben({ wort: schreibweise, start: kanjiVon(schreibweise, data)[0] }) }}
                className="self-start text-sm text-sakura underline-offset-4 hover:underline">
                ✍️ Kanji nachzeichnen ({kanjiVon(schreibweise, data).join('')})
              </button>
            )}
            <a href={`https://youglish.com/pronounce/${encodeURIComponent(word.surface)}/japanese`} target="_blank" rel="noreferrer"
              onClick={(e) => e.stopPropagation()} className="self-start text-sm text-sakura underline-offset-4 hover:underline">
              ▶️ In echten Videos hören (YouGlish)
            </a>
          </div>
        </div>
      </div>

      {shadow && sentence && <ShadowFenster s={sentence} settings={settings} onClose={() => setShadow(false)} />}
      {ueben && <KanjiUeben wort={ueben.wort} start={ueben.start} data={data} settings={settings} onClose={() => setUeben(undefined)} />}

      {flipped ? (
        <div className="space-y-2">
          {settings.grosseKnoepfe ? (
            <>
              {/* Eine Hand: Schwer/Einfach klein, Nochmal/Gut groß im Daumenbereich (oder auf der Karte wischen) */}
              <div className="grid grid-cols-2 gap-2">
                {BUTTONS.filter((b) => b.grade === Rating.Hard || b.grade === Rating.Easy).map((b) => (
                  <button key={b.grade} disabled={busy} onClick={() => answer(b.grade)}
                    className={`btn min-h-11 gap-2 py-1 text-sm ${b.cls}`}>
                    <span className="font-bold">{b.label}</span>
                    <span className="text-xs opacity-70">{intervals[b.grade - 1]}</span>
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-2">
                {BUTTONS.filter((b) => b.grade === Rating.Again || b.grade === Rating.Good).map((b) => (
                  <button key={b.grade} disabled={busy} onClick={() => answer(b.grade)}
                    className={`btn min-h-24 flex-col gap-0 text-2xl ${b.cls}`}>
                    <span className="font-bold">{b.grade === Rating.Again ? '← ' : ''}{b.label}{b.grade === Rating.Good ? ' →' : ''}</span>
                    <span className="text-sm opacity-70">{intervals[b.grade - 1]}</span>
                  </button>
                ))}
              </div>
            </>
          ) : (
            <div className="grid grid-cols-4 gap-2">
              {BUTTONS.map((b) => (
                <button key={b.grade} disabled={busy} onClick={() => answer(b.grade)}
                  className={`btn flex-col gap-0 py-2 ${b.cls}`}>
                  <span className="font-bold">{b.label}</span>
                  <span className="text-xs opacity-70">{intervals[b.grade - 1]}</span>
                </button>
              ))}
            </div>
          )}
          {/* Auch nach dem Umdrehen: erst den Satz hören, dann das Wort als bekannt überspringen */}
          <button onClick={known} disabled={busy} className="btn w-full bg-matcha/20 text-emerald-700 dark:text-matcha">
            Kenn ich schon <span className="text-xs opacity-70">· {isNew ? 'Kontrolle in 7 T' : 'erst in ~6 Mon. wieder'}</span>
          </button>
        </div>
      ) : (
        <div className="flex gap-2">
          <button onClick={flip} className={`btn-primary flex-1 ${settings.grosseKnoepfe ? 'min-h-24 text-2xl' : ''}`}>Umdrehen</button>
          <button onClick={known} disabled={busy} className="btn bg-matcha/20 text-emerald-700 dark:text-matcha"
            title={isNew ? 'Überspringt das Lernen – Kontrolle in 7 Tagen' : 'Sitzt sicher – kommt erst in ~6 Monaten wieder'}>
            Kenn ich schon
          </button>
        </div>
      )}
      <p className="hidden text-center text-xs opacity-40 md:block">
        Leertaste = umdrehen · 1–4 = bewerten · K = kenn ich schon
      </p>
      {settings.grosseKnoepfe && (
        <p className="text-center text-xs opacity-40 md:hidden">Karte wischen: vorne umdrehen · hinten → Gut, ← Nochmal</p>
      )}
    </section>
  )
}
