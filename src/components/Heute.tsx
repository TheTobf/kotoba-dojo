import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db'
import { dauerText, lerntag } from '../lernzeit'
import { startOfDay } from '../srs'

/** Heute auf einen Blick: Lernzeit, geschaffte Karten, davon neue Wörter. */
export default function Heute() {
  const ab = startOfDay()
  const p = useLiveQuery(() => db.profile.get('me'))
  const karten = useLiveQuery(() => db.reviewLog.where('at').aboveOrEqual(ab).count(), [ab])
  const neu = useLiveQuery(() => db.cards.where('kind').equals('vokabel')
    .filter((c) => (c.introducedAt ?? 0) >= ab).count(), [ab])
  const sek = p?.lernzeit?.[lerntag()] ?? 0

  return (
    <div className="card grid grid-cols-3 divide-x divide-black/10 p-4 text-center dark:divide-white/10">
      <Wert n={dauerText(sek)} label="heute gelernt" />
      <Wert n={`${karten ?? 0}`} label={karten === 1 ? 'Karte heute' : 'Karten heute'} />
      <Wert n={`${neu ?? 0}`} label="neue Wörter" />
    </div>
  )
}

function Wert({ n, label }: { n: string; label: string }) {
  return (
    <div className="px-1">
      <div className="text-xl font-bold tabular-nums">{n}</div>
      <div className="text-xs opacity-60">{label}</div>
    </div>
  )
}
