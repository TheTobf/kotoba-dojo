import { assetUrl } from './data'

let current: HTMLAudioElement | undefined
let ctx: AudioContext | undefined
let quelle: AudioBufferSourceNode | undefined
let lauf = 0 // jede neue Wiedergabe / jedes Stoppen zählt hoch – alte, noch ladende Aufrufe verfallen dann
let tonBis = 0

/**
 * Stiller Vorlauf vor jeder Aufnahme. Handys (vor allem mit Bluetooth-Kopfhörern) schlucken beim Anlaufen
 * des Tons die ersten Millisekunden – bei だれ fehlte dann das kurze „d“ und man hörte „are“.
 */
const VORLAUF_S = 0.25

const puffer = new Map<string, AudioBuffer>()
const MAX_PUFFER = 40

/** Läuft gerade eine Aufnahme? (für die Lernzeit, z. B. im Hörmodus) */
export function tonLaeuft(now = Date.now()) {
  return now < tonBis || !!(current && !current.paused && !current.ended)
}

async function ladePuffer(c: AudioContext, file: string) {
  const vorhanden = puffer.get(file)
  if (vorhanden) return vorhanden
  const r = await fetch(assetUrl(file))
  if (!r.ok) throw new Error(`Audio ${r.status}`)
  const buf = await c.decodeAudioData(await r.arrayBuffer())
  puffer.set(file, buf)
  if (puffer.size > MAX_PUFFER) puffer.delete(puffer.keys().next().value!)
  return buf
}

/** Spielt über Web Audio mit stillem Vorlauf. false = ging nicht (dann übernimmt das <audio>-Element). */
async function webAudio(file: string, volume: number, meinLauf: number, onEnd?: () => void): Promise<boolean> {
  try {
    ctx ??= new AudioContext()
    if (ctx.state === 'suspended') await ctx.resume()
    if (ctx.state !== 'running') return false
    const buf = await ladePuffer(ctx, file)
    if (meinLauf !== lauf) return true // inzwischen gestoppt oder etwas anderes gestartet
    const src = ctx.createBufferSource()
    src.buffer = buf
    const g = ctx.createGain()
    g.gain.value = volume
    src.connect(g).connect(ctx.destination)
    src.onended = () => {
      if (quelle === src) quelle = undefined
      if (meinLauf === lauf) onEnd?.() // nicht nach manuellem Stopp (sonst käme z. B. der Satz der alten Karte)
    }
    quelle = src
    src.start(ctx.currentTime + VORLAUF_S)
    tonBis = Date.now() + (VORLAUF_S + buf.duration) * 1000
    return true
  } catch {
    return false
  }
}

/**
 * Spielt eine Audiodatei ab; ohne Datei (oder bei Fehler) spricht die Browser-Stimme (ja-JP).
 * `slow` verlangsamt auf 70 % bei gleicher Tonhöhe.
 */
export async function speak(text: string, file?: string, { slow = false, volume = 1, onEnd }: { slow?: boolean; volume?: number; onEnd?: () => void } = {}) {
  stopSpeaking()
  const meinLauf = lauf
  if (file && !slow && await webAudio(file, volume, meinLauf, onEnd)) return
  if (meinLauf !== lauf) return
  if (file) {
    const a = new Audio(assetUrl(file))
    a.playbackRate = slow ? 0.7 : 1
    a.preservesPitch = true
    a.volume = volume
    current = a
    if (onEnd) a.addEventListener('ended', onEnd, { once: true })
    try { await a.play(); return } catch { /* Fallback unten */ }
  }
  if (!('speechSynthesis' in window)) return
  const u = new SpeechSynthesisUtterance(text)
  u.lang = 'ja-JP'
  u.rate = slow ? 0.6 : 0.95
  u.volume = volume
  if (onEnd) u.onend = onEnd
  const ja = speechSynthesis.getVoices().find((v) => v.lang.startsWith('ja'))
  if (ja) u.voice = ja
  speechSynthesis.speak(u)
}

/** Hält die laufende Wiedergabe an (z. B. beim Kartenwechsel). */
export function stopSpeaking() {
  lauf++
  tonBis = 0
  current?.pause()
  try { quelle?.stop() } catch { /* schon zu Ende */ }
  quelle = undefined
  if ('speechSynthesis' in window) speechSynthesis.cancel()
}
