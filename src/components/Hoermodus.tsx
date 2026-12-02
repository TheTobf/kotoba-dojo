import { useEffect, useRef, useState } from 'react'
import type { LearnData } from '../data'
import { speak, stopSpeaking } from '../audio'
import { hoerListe } from '../hoermodus'
import type { CardState, Settings, Word } from '../types'

const warte = (ms: number, signal: AbortSignal) => new Promise<void>((res, rej) => {
  const t = setTimeout(res, ms)
  signal.addEventListener('abort', () => { clearTimeout(t); rej(new DOMException('abgebrochen', 'AbortError')) }, { once: true })
})

/** Spielt Japanisch (Datei oder Gerätestimme) und wartet, bis es zu Ende ist. */
function abspielen(text: string, file: string | undefined, volume: number, signal: AbortSignal) {
  return new Promise<void>((res, rej) => {
    if (signal.aborted) return rej(new DOMException('abgebrochen', 'AbortError'))
    const sicherheit = setTimeout(res, 15_000) // falls „ended“ nie kommt
    signal.addEventListener('abort', () => { clearTimeout(sicherheit); stopSpeaking(); rej(new DOMException('abgebrochen', 'AbortError')) }, { once: true })
    void speak(text, file, { volume, onEnd: () => { clearTimeout(sicherheit); res() } })
  })
}

/** Deutsche Bedeutung mit der Gerätestimme (de-DE). */
function deutsch(text: string, volume: number, signal: AbortSignal) {
  return new Promise<void>((res, rej) => {
    if (!('speechSynthesis' in window)) return res()
    const u = new SpeechSynthesisUtterance(text)
    u.lang = 'de-DE'
    u.rate = 1
    u.volume = volume
    const de = speechSynthesis.getVoices().find((v) => v.lang.startsWith('de'))
    if (de) u.voice = de
    const sicherheit = setTimeout(res, 8_000)
    u.onend = () => { clearTimeout(sicherheit); res() }
    signal.addEventListener('abort', () => { clearTimeout(sicherheit); speechSynthesis.cancel(); rej(new DOMException('abgebrochen', 'AbortError')) }, { once: true })
    speechSynthesis.speak(u)
  })
}

/**
 * Hörmodus fürs Auto: läuft von allein, ohne aufs Display zu schauen. Pro Wort:
 * Wort → Pause zum Erinnern → deutsche Bedeutung → Satz → Pause zum Nachsprechen → Satz noch einmal.
 * Bewertet nichts und ändert keine Karten.
 */
export default function Hoermodus({ data, cards, settings, onClose }: {
  data: LearnData
  cards: CardState[]
  settings: Settings
  onClose: () => void
}) {
  const [liste] = useState<Word[]>(() => hoerListe(data.words, cards))
  const [idx, setIdx] = useState(0)
  const [laeuft, setLaeuft] = useState(true)
  const [schritt, setSchritt] = useState('')
  const lauf = useRef<AbortController | null>(null)
  const vol = settings.volume

  useEffect(() => {
    if (!laeuft || !liste.length) return
    const ctrl = new AbortController()
    lauf.current = ctrl
    const s = ctrl.signal
    ;(async () => {
      try {
        for (let i = idx; ; i = (i + 1) % liste.length) {
          setIdx(i)
          const w = liste[i]
          const satz = data.sentences.get(w.sentenceIds[0])
          setSchritt('Wort')
          await abspielen(w.reading, w.audio, vol, s)
          await warte(2500, s)
          setSchritt('Bedeutung')
          await deutsch(w.meaningsDe.slice(0, 2).join(', '), vol, s)
          await warte(800, s)
          if (satz) {
            setSchritt('Satz')
            const t0 = Date.now()
            await abspielen(satz.ja, satz.audio, vol, s)
            const dauer = Math.min(8000, Date.now() - t0)
            setSchritt('Nachsprechen')
            await warte(dauer + 1200, s)
            setSchritt('Satz')
            await abspielen(satz.ja, satz.audio, vol, s)
          }
          await warte(1500, s)
        }
      } catch { /* abgebrochen */ }
    })()
    return () => ctrl.abort()
  }, [laeuft]) // eslint-disable-line react-hooks/exhaustive-deps

  // Bildschirm wach halten, solange es läuft
  useEffect(() => {
    if (!laeuft) return
    let lock: { release: () => Promise<void> } | undefined
    const wl = (navigator as unknown as { wakeLock?: { request: (t: 'screen') => Promise<typeof lock> } }).wakeLock
    wl?.request('screen').then((l) => { lock = l }).catch(() => {})
    return () => { void lock?.release().catch(() => {}) }
  }, [laeuft])

  useEffect(() => () => { lauf.current?.abort(); stopSpeaking() }, [])

  const w = liste[idx]
  const satz = w && data.sentences.get(w.sentenceIds[0])
  const zeigeDeutsch = schritt !== 'Wort'

  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">🚗 Hörmodus</h1>
        <button onClick={onClose} className="btn min-h-12 px-4">Beenden</button>
      </div>
      {!w ? (
        <p className="card p-6 text-center opacity-70">Noch keine Wörter zum Hören – lerne erst ein paar Karten.</p>
      ) : (
        <>
          <div className="card space-y-3 p-6 text-center">
            <div className="text-sm opacity-60">{idx + 1} / {liste.length} · {schritt || 'bereit'}</div>
            <div lang="ja" className="text-7xl font-bold leading-tight">{w.surface}</div>
            <div className={`text-2xl font-bold text-sakura transition-opacity ${zeigeDeutsch ? 'opacity-100' : 'opacity-0'}`}>
              {w.meaningsDe.slice(0, 2).join(', ')}
            </div>
            {satz && (
              <div className={`space-y-1 transition-opacity ${schritt === 'Satz' || schritt === 'Nachsprechen' ? 'opacity-100' : 'opacity-40'}`}>
                <div lang="ja" className="text-xl">{satz.ja}</div>
                <div className="text-sm opacity-70">{satz.de}</div>
              </div>
            )}
          </div>
          <button onClick={() => setLaeuft((x) => !x)} className="btn-primary min-h-32 w-full text-3xl">
            {laeuft ? '⏸ Pause' : '▶ Weiter'}
          </button>
          <p className="text-center text-sm opacity-60">
            Läuft von allein: Wort → kurz überlegen → Bedeutung → Satz → nachsprechen → Satz.
            Bewertet nichts. Bildschirm bleibt an. Bitte nur bedienen, wenn das Auto steht.
          </p>
        </>
      )}
    </section>
  )
}
