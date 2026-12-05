/**
 * Lernzeit pro Tag: zählt, solange die App offen und sichtbar ist und du gerade etwas machst
 * (Tippen/Tasten in den letzten 90 s) oder eine Aufnahme läuft (z. B. Hörmodus im Auto).
 * Liegt das Handy mit offener App herum, zählt es nicht weiter.
 */
import { db, getProfile } from './db'
import { startOfDay } from './srs'
import { tonLaeuft } from './audio'

const TICK_MS = 15_000
export const PAUSE_MS = 90_000

/** Lerntag als YYYY-MM-DD in Ortszeit; beginnt wie die Karten um 4 Uhr. */
export function lerntag(now = Date.now()) {
  const d = new Date(startOfDay(now))
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** Wie viele Sekunden seit dem letzten Tick als Lernzeit zählen. */
export function aktiveSekunden(seitTickMs: number, seitEingabeMs: number, sichtbar: boolean, ton: boolean) {
  if (!sichtbar || seitTickMs <= 0) return 0
  if (seitEingabeMs > PAUSE_MS && !ton) return 0
  return Math.round(Math.min(seitTickMs, 2 * TICK_MS) / 1000)
}

export async function lernzeitDazu(sekunden: number, now = Date.now(), d = db) {
  if (sekunden <= 0) return
  const tag = lerntag(now)
  await d.transaction('rw', d.profile, async () => {
    const p = await getProfile(d)
    await d.profile.put({ ...p, lernzeit: { ...p.lernzeit, [tag]: (p.lernzeit?.[tag] ?? 0) + sekunden } })
  })
}

/** „12 Min“ bzw. „1 Std 05 Min“. */
export function dauerText(sekunden: number) {
  const min = Math.floor(sekunden / 60)
  if (min < 60) return `${min} Min`
  return `${Math.floor(min / 60)} Std ${String(min % 60).padStart(2, '0')} Min`
}

let gestartet = false

export function startLernzeit() {
  if (gestartet) return
  gestartet = true
  let letzteEingabe = Date.now()
  let letzterTick = Date.now()
  const eingabe = () => { letzteEingabe = Date.now() }
  for (const ev of ['pointerdown', 'keydown', 'touchstart', 'wheel'] as const) {
    window.addEventListener(ev, eingabe, { passive: true, capture: true })
  }
  const tick = () => {
    const now = Date.now()
    const sek = aktiveSekunden(now - letzterTick, now - letzteEingabe, document.visibilityState === 'visible', tonLaeuft(now))
    letzterTick = now
    void lernzeitDazu(sek, now).catch(() => {})
  }
  setInterval(tick, TICK_MS)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') tick() // Rest noch mitnehmen, bevor die App in den Hintergrund geht
    else { letzterTick = Date.now(); letzteEingabe = Date.now() }
  })
}
