import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { db, exportBackup, importBackup } from '../db'
import { loadData } from '../data'
import { audioDateien, speicherBehalten, unterwegsWoerter, vorladen } from '../offline'
import { DEFAULT_PROFILE, DEFAULT_SETTINGS, type Settings } from '../types'
import { THEMEN } from '../motivation'
import { letzterSync, synchronisieren, syncToken } from '../sync'

export default function Einstellungen() {
  const stored = useLiveQuery(() => db.settings.get('me'))
  const s: Settings = { ...DEFAULT_SETTINGS, ...stored }
  const set = (patch: Partial<Settings>) => db.settings.put({ ...s, ...patch })
  const profile = { ...DEFAULT_PROFILE, ...useLiveQuery(() => db.profile.get('me')) }

  return (
    <section className="space-y-4">
      <h1 className="text-3xl font-bold">
        Einstellungen <span className="text-sakura">設定</span>
      </h1>

      <div className="card divide-y divide-black/5 dark:divide-white/10">
        <Row label="Design">
          <select className="rounded-lg bg-transparent p-2 ring-1 ring-black/10 dark:ring-white/20"
            value={s.theme} onChange={(e) => set({ theme: e.target.value as Settings['theme'] })}>
            <option value="system">wie System</option>
            <option value="hell">Hell</option>
            <option value="dunkel">Dunkel</option>
          </select>
        </Row>
        <div className="space-y-2 px-4 py-3">
          <div>Farbthema</div>
          <div className="flex flex-wrap gap-2">
            {THEMEN.map((t) => {
              const frei = profile.unlockedThemes.includes(t.id) || t.id === 'sakura'
              return (
                <button key={t.id} type="button" disabled={!frei} onClick={() => set({ accent: t.id })}
                  title={frei ? t.name : `Freischalten: ${t.bedingung}`}
                  className={`flex items-center gap-2 rounded-full px-3 py-1.5 text-sm ring-1 transition ${
                    s.accent === t.id ? 'ring-2 ring-current font-bold' : 'ring-black/10 dark:ring-white/20'} ${frei ? '' : 'opacity-40'}`}>
                  <span className="h-4 w-4 rounded-full" style={{ background: t.farbe }} />
                  {frei ? t.name : `🔒 ${t.bedingung}`}
                </button>
              )
            })}
          </div>
        </div>
        <Row label={`Neue Karten pro Tag: ${s.newPerDay}`}>
          <input type="range" min={0} max={60} value={s.newPerDay}
            onChange={(e) => set({ newPerDay: +e.target.value })} className="accent-sakura" />
        </Row>
        <Toggle label="Neue Wörter erst nach allen Wiederholungen des Tages" value={s.neueNachWiederholungen}
          onChange={(v) => set({ neueNachWiederholungen: v })} />
        <Row label={`Tagesziel: ${s.dailyGoal} Karten`}>
          <input type="range" min={5} max={100} step={5} value={s.dailyGoal}
            onChange={(e) => set({ dailyGoal: +e.target.value })} className="accent-sakura" />
        </Row>
        <Toggle label="Furigana anzeigen" value={s.furigana} onChange={(v) => set({ furigana: v })} />
        <Toggle label="Romaji anzeigen" value={s.romaji} onChange={(v) => set({ romaji: v })} />
        <Toggle label="Schreibmaschinen-Effekt beim Umdrehen" value={s.typewriter} onChange={(v) => set({ typewriter: v })} />
        <Toggle label="Audio automatisch abspielen" value={s.autoplayAudio} onChange={(v) => set({ autoplayAudio: v })} />
        <Toggle label="Beispielsatz schon auf der Vorderseite (sonst nur das Wort)" value={s.vorderseite === 'satz'}
          onChange={(v) => set({ vorderseite: v ? 'satz' : 'wort' })} />
        <Toggle label="Emojis auf den Karten zeigen" value={s.emoji} onChange={(v) => set({ emoji: v })} />
        <Toggle label="Große Bewerten-Knöpfe und Wischen (eine Hand)" value={s.grosseKnoepfe} onChange={(v) => set({ grosseKnoepfe: v })} />
        <Toggle label="Ton aus" value={s.muted} onChange={(v) => set({ muted: v })} />
        <Row label={`Lautstärke: ${Math.round(s.volume * 100)} %`}>
          <input type="range" min={0} max={1} step={0.05} value={s.volume}
            onChange={(e) => set({ volume: +e.target.value })} className="accent-sakura" />
        </Row>
        <Toggle label="Vibration" value={s.vibration} onChange={(v) => set({ vibration: v })} />
      </div>

      <Offline />
      <Sync />
      <Daten />

      <p className="text-center text-xs opacity-50">
        App-Stand: {new Date(__APP_STAND__).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' })}
      </p>

      <div className="card space-y-1 p-4 text-xs opacity-70">
        <div className="font-bold">Quellen & Lizenzen</div>
        <p>Wörterbuch: JMdict/KANJIDIC2 (EDRDG, CC BY-SA 4.0) · Strichreihenfolge: KanjiVG (CC BY-SA 3.0) · Häufigkeit: Leeds-Korpus</p>
        <p>Sätze & Aufnahmen: Tatoeba (CC BY 2.0 FR; Audio CC BY / CC BY-NC) · Sprachausgabe: VOICEVOX:四国めたん, VOICEVOX:青山龍星</p>
        <p>Deutsche Übersetzungen, Notizen und Ersatzsätze teils von Claude (in der Wortliste als „Claude“ markiert).</p>
      </div>
    </section>
  )
}

/** Sicherung als JSON-Datei exportieren und auf einem anderen Gerät wieder einlesen. */
function Offline() {
  const [stand, setStand] = useState<{ fertig: number; gesamt: number }>()
  const [busy, setBusy] = useState(false)
  const laden = async () => {
    setBusy(true)
    try {
      const [data, cards] = await Promise.all([loadData(), db.cards.toArray()])
      const dateien = audioDateien(data, unterwegsWoerter(data, cards, 250))
      await speicherBehalten()
      await vorladen(dateien, (fertig, gesamt) => setStand({ fertig, gesamt }))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="card space-y-3 p-4">
      <div className="font-bold">🚆 Offline für unterwegs</div>
      <p className="text-sm opacity-70">
        Lädt die Aussprache für alle Wiederholungen und die nächsten 250 neuen Wörter aufs Handy –
        dann klappt es auch im Zug ohne Netz. Am besten zu Hause im WLAN.
        Die Karten für heute lädt die App beim Öffnen der Vokabeln automatisch.
      </p>
      <button onClick={laden} disabled={busy} className="btn-primary w-full">
        {busy ? 'Lade …' : 'Jetzt für unterwegs laden'}
      </button>
      {stand && (
        <div className="space-y-1">
          <div className="h-2 overflow-hidden rounded-full bg-black/10 dark:bg-white/10">
            <div className="h-full rounded-full bg-sakura transition-all" style={{ width: `${(100 * stand.fertig) / Math.max(1, stand.gesamt)}%` }} />
          </div>
          <div className="text-sm opacity-70">{stand.fertig} von {stand.gesamt} Aufnahmen{!busy && ' – fertig ✓'}</div>
        </div>
      )}
    </div>
  )
}

function Daten() {
  const [msg, setMsg] = useState<string>()
  const exportieren = async () => {
    const b = await exportBackup()
    const url = URL.createObjectURL(new Blob([JSON.stringify(b)], { type: 'application/json' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `kotoba-dojo-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(url)
    setMsg(`✓ ${b.cards.length} Karten gesichert`)
  }
  const importieren = async (f?: File) => {
    if (!f) return
    if (!confirm('Alle Lerndaten auf diesem Gerät werden durch die Sicherung ersetzt. Fortfahren?')) return
    try {
      const b = JSON.parse(await f.text())
      await importBackup(b)
      setMsg(`✓ ${b.cards.length} Karten wiederhergestellt`)
    } catch (e) {
      setMsg(`✗ ${(e as Error).message}`)
    }
  }
  return (
    <div className="card space-y-3 p-4">
      <div className="font-bold">Daten & Sicherung</div>
      <p className="text-sm opacity-70">Dein Fortschritt liegt nur auf diesem Gerät. Mit einer Sicherungsdatei kannst du ihn auf Handy/PC übertragen.</p>
      <div className="flex flex-wrap gap-2">
        <button onClick={exportieren} className="btn-primary">⬇️ Sicherung speichern</button>
        <label className="btn cursor-pointer bg-black/5 dark:bg-white/10">
          ⬆️ Sicherung laden
          <input type="file" accept="application/json,.json" className="hidden" onChange={(e) => importieren(e.target.files?.[0])} />
        </label>
      </div>
      {msg && <p className="text-sm">{msg}</p>}
    </div>
  )
}

/** Automatischer Abgleich Handy ↔ Mac über ein privates GitHub Gist. */
function Sync() {
  const [token, setToken] = useState(syncToken.get())
  const [eingabe, setEingabe] = useState('')
  const [msg, setMsg] = useState<string>()
  const [busy, setBusy] = useState(false)
  const zeit = letzterSync()
  const jetzt = async () => {
    setBusy(true)
    try { setMsg(await synchronisieren()) } catch (e) { setMsg(`✗ ${(e as Error).message}`) }
    setBusy(false)
  }
  const speichern = async () => {
    syncToken.set(eingabe)
    setToken(syncToken.get())
    setEingabe('')
    await jetzt()
  }
  const trennen = () => {
    if (!confirm('Abgleich auf diesem Gerät beenden? Dein Fortschritt bleibt hier und im Gist erhalten.')) return
    syncToken.set('')
    setToken('')
    setMsg(undefined)
  }
  return (
    <div className="card space-y-3 p-4">
      <div className="font-bold">🔄 Geräte-Abgleich (GitHub)</div>
      {token ? (
        <>
          <p className="text-sm opacity-70">
            Aktiv. Gleicht automatisch beim Öffnen und Verlassen der App ab.
            {zeit && <> Zuletzt: {new Date(zeit).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' })}</>}
          </p>
          <div className="flex flex-wrap gap-2">
            <button onClick={jetzt} disabled={busy} className="btn-primary">{busy ? 'Gleiche ab …' : '🔄 Jetzt abgleichen'}</button>
            <button onClick={trennen} className="btn bg-black/5 dark:bg-white/10">Trennen</button>
          </div>
        </>
      ) : (
        <>
          <p className="text-sm opacity-70">
            Einmal pro Gerät einen GitHub-Token (classic, nur Recht <b>gist</b>) einfügen – dann bleiben Handy und Mac automatisch gleich.
            Der Token bleibt nur auf diesem Gerät.
          </p>
          <a className="text-sm text-sakura underline" target="_blank" rel="noreferrer"
            href="https://github.com/settings/tokens/new?scopes=gist&description=Kotoba%20Dojo%20Sync">
            → Token auf GitHub erstellen
          </a>
          <div className="flex gap-2">
            <input type="password" value={eingabe} onChange={(e) => setEingabe(e.target.value)} placeholder="ghp_…" autoComplete="off"
              className="min-w-0 flex-1 rounded-xl bg-black/5 px-3 py-2 dark:bg-white/10" />
            <button onClick={speichern} disabled={!eingabe.trim() || busy} className="btn-primary">Verbinden</button>
          </div>
        </>
      )}
      {msg && <p className="text-sm">{msg}</p>}
    </div>
  )
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex min-h-14 items-center justify-between gap-4 px-4 py-2">
      <span>{label}</span>
      {children}
    </label>
  )
}

function Toggle({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <Row label={label}>
      <input type="checkbox" checked={value} onChange={(e) => onChange(e.target.checked)}
        className="h-6 w-6 accent-sakura" />
    </Row>
  )
}
