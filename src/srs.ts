import { createEmptyCard, fsrs, generatorParameters, Rating, State, type Card, type Grade } from 'ts-fsrs'
import { db, type KotobaDB } from './db'
import type { CardKind, CardState, Word } from './types'

export { Rating, State }

const DAY = 86_400_000

export const scheduler = fsrs(generatorParameters({ enable_fuzz: true, request_retention: 0.9 }))

export function toFsrs(c: CardState): Card {
  return {
    due: new Date(c.due), stability: c.stability, difficulty: c.difficulty,
    elapsed_days: c.elapsed_days, scheduled_days: c.scheduled_days, learning_steps: c.learning_steps,
    reps: c.reps, lapses: c.lapses, state: c.state as State,
    last_review: c.last_review ? new Date(c.last_review) : undefined,
  }
}

export function fromFsrs(id: string, refId: string, c: Card, kind: CardKind = 'vokabel'): CardState {
  return {
    id, kind, refId,
    due: c.due.getTime(), stability: c.stability, difficulty: c.difficulty,
    elapsed_days: c.elapsed_days, scheduled_days: c.scheduled_days, learning_steps: c.learning_steps,
    reps: c.reps, lapses: c.lapses, state: c.state,
    last_review: c.last_review?.getTime(),
  }
}

export const cardId = (wordId: string, kind: CardKind = 'vokabel') => `${kind}:${wordId}`

/** Gilt als „gelernt“: mindestens einmal bewertet oder per „Kenn ich schon“ übersprungen. */
export const isLearned = (c: CardState) => c.reps > 0 || !!c.knownSkip

export function startOfDay(now = Date.now()) {
  const d = new Date(now)
  d.setHours(4, 0, 0, 0) // neuer Lerntag beginnt um 4 Uhr
  if (d.getTime() > now) d.setTime(d.getTime() - DAY)
  return d.getTime()
}

/**
 * Fällig? Karten mit einem Abstand von mindestens einem Tag kommen wie bei Anki schon ab Beginn ihres Lerntags
 * (4 Uhr) – nicht erst exakt 24 h nach der letzten Bewertung. Wer abends lernt, hat die Wiederholungen also
 * morgens im Zug. Kurze Lernschritte (Minuten) bleiben minutengenau.
 */
export function istFaellig(c: Pick<CardState, 'due' | 'scheduled_days'>, now = Date.now()) {
  if (c.due <= now) return true
  return c.scheduled_days >= 1 && c.due < startOfDay(now) + DAY
}

export interface QueueItem { word: Word; card?: CardState }

export interface Tagesplan {
  /** Was jetzt drankommt: fällige Wiederholungen, dann (falls frei) neue Wörter */
  queue: QueueItem[]
  /** Fällige Wiederholungen in der Schlange */
  faellig: number
  /** Neue Wörter in der Schlange */
  neu: number
  /** Neue Wörter, die warten, bis alle Wiederholungen von heute erledigt sind (nur mit „erst nach Wiederholungen“) */
  wartend: QueueItem[]
  /** Karten, die heute noch einmal kommen, aber noch nicht fällig sind (Lernschritte, z. B. „Nochmal“ → 10 Min) */
  spaeter: QueueItem[]
}

/**
 * Plan für heute: fällige Wiederholungen zuerst, dann neue Wörter bis zum Tageslimit (in Lernreihenfolge).
 * Mit `neueNachWiederholungen` bleiben die neuen Wörter gesperrt, solange heute noch irgendeine Vokabelkarte
 * offen ist – auch eine, die erst in ein paar Minuten wiederkommt. Erst wenn jede Karte auf morgen oder später
 * steht, kommen die neuen Wörter.
 */
export function tagesplan(words: Word[], cards: CardState[], newPerDay: number, newToday: number,
  now = Date.now(), neueNachWiederholungen = false): Tagesplan {
  const byId = new Map(words.map((w) => [w.id, w]))
  const vok = cards.filter((c) => c.kind === 'vokabel' && byId.has(c.refId)).sort((a, b) => a.due - b.due)
  const item = (c: CardState): QueueItem => ({ word: byId.get(c.refId)!, card: c })
  const due = vok.filter((c) => istFaellig(c, now)).map(item)
  const morgen = startOfDay(now) + DAY
  const spaeter = vok.filter((c) => !istFaellig(c, now) && c.due < morgen).map(item)
  const seen = new Set(cards.filter((c) => c.kind === 'vokabel').map((c) => c.refId))
  const fresh = [...words].sort((a, b) => a.rank - b.rank)
    .filter((w) => !seen.has(w.id))
    .slice(0, Math.max(0, newPerDay - newToday))
    .map((word) => ({ word }))
  const gesperrt = neueNachWiederholungen && due.length + spaeter.length > 0
  return {
    queue: gesperrt ? due : [...due, ...fresh],
    faellig: due.length,
    neu: gesperrt ? 0 : fresh.length,
    wartend: gesperrt ? fresh : [],
    spaeter,
  }
}

/** Fällige Wiederholungen zuerst, dann neue Wörter bis zum Tageslimit (in Lernreihenfolge). */
export function buildQueue(words: Word[], cards: CardState[], newPerDay: number, newToday: number,
  now = Date.now(), neueNachWiederholungen = false): QueueItem[] {
  return tagesplan(words, cards, newPerDay, newToday, now, neueNachWiederholungen).queue
}

/** Wie viele neue Wörter heute schon eingeführt wurden (erste Bewertung heute). */
export async function countNewToday(d: KotobaDB = db, now = Date.now()) {
  const since = startOfDay(now)
  const cards = await d.cards.where('kind').equals('vokabel').toArray()
  return cards.filter((c) => (c.introducedAt ?? 0) >= since).length
}

/** Vorschau der nächsten Abstände für die vier Knöpfe. */
export function previewIntervals(card: CardState | undefined, now = Date.now()) {
  const c = card ? toFsrs(card) : createEmptyCard(new Date(now))
  const p = scheduler.repeat(c, new Date(now))
  const grades = [Rating.Again, Rating.Hard, Rating.Good, Rating.Easy] as Grade[]
  return grades.map((g) => formatInterval(p[g].card.due.getTime() - now))
}

export function formatInterval(ms: number) {
  const min = Math.max(1, Math.round(ms / 60_000))
  if (min < 60) return `${min} Min`
  const h = Math.round(min / 60)
  if (h < 24) return `${h} Std`
  const d = Math.round(ms / DAY)
  if (d < 31) return `${d} T`
  if (d < 365) return `${Math.round(d / 30)} Mon`
  return `${(d / 365).toFixed(1).replace('.', ',')} J`
}

async function logDay(d: KotobaDB, now: number) {
  const day = new Date(now).toISOString().slice(0, 10)
  const p = await d.profile.get('me')
  const base = p ?? { id: 'me' as const, xp: 0, streak: 0, bestStreak: 0, achievements: [], unlockedThemes: ['sakura'], activeDays: {} }
  await d.profile.put({ ...base, activeDays: { ...base.activeDays, [day]: (base.activeDays[day] ?? 0) + 1 } })
}

/** Bewertet eine Karte, speichert Zustand + Log und gibt den neuen Zustand zurück. */
export async function rate(word: Pick<Word, 'id'>, card: CardState | undefined, grade: Grade, durationMs?: number, d: KotobaDB = db, now = Date.now(), kind: CardKind = 'vokabel') {
  const before = card ? toFsrs(card) : createEmptyCard(new Date(now))
  const next = scheduler.next(before, new Date(now), grade).card
  const state: CardState = { ...fromFsrs(cardId(word.id, kind), word.id, next, kind), introducedAt: card?.introducedAt ?? now }
  await d.transaction('rw', [d.cards, d.reviewLog, d.profile], async () => {
    await d.cards.put(state)
    await d.reviewLog.add({ cardId: state.id, kind, rating: grade, at: now, durationMs })
    await logDay(d, now)
  })
  return state
}

/** Abstand für „Kenn ich schon“ bei Karten, die schon gelernt sind (z. B. Zahlen): ~6 Monate. */
export const KNOWN_DAYS_LEARNED = 180

/**
 * „Kenn ich schon“: neue Karte überspringt das Lernen und kommt in 7 Tagen zur Kontrolle wieder;
 * eine schon gelernte Karte kommt erst in ~6 Monaten wieder.
 */
export async function markKnown(word: Word, d: KotobaDB = db, now = Date.now()) {
  const alt = await d.cards.get(cardId(word.id))
  const tage = alt && isLearned(alt) ? KNOWN_DAYS_LEARNED : 7
  const good = scheduler.next(createEmptyCard(new Date(now)), new Date(now), Rating.Easy).card
  const state: CardState = {
    ...fromFsrs(cardId(word.id), word.id, good),
    state: State.Review, stability: Math.max(good.stability, tage), scheduled_days: tage,
    due: now + tage * DAY, knownSkip: true, introducedAt: alt?.introducedAt ?? now,
    reps: Math.max(good.reps, alt?.reps ?? 0), last_review: now,
  }
  await d.transaction('rw', [d.cards, d.reviewLog, d.profile], async () => {
    await d.cards.put(state)
    await d.reviewLog.add({ cardId: state.id, kind: 'vokabel', rating: 0, at: now })
    await logDay(d, now)
  })
  return state
}

/**
 * Quiz-Runde: nur Wörter, die schon als Karteikarte gelernt wurden.
 * Zuerst fällige Quiz-Karten, dann gelernte Wörter, die noch nie im Quiz waren (Lernreihenfolge).
 */
export function quizQueue(words: Word[], cards: CardState[], size = 10, now = Date.now()): QueueItem[] {
  const byId = new Map(words.map((w) => [w.id, w]))
  const learned = new Set(cards.filter((c) => c.kind === 'vokabel' && isLearned(c)).map((c) => c.refId))
  const quiz = cards.filter((c) => c.kind === 'quiz' && byId.has(c.refId))
  const due = quiz.filter((c) => istFaellig(c, now)).sort((a, b) => a.due - b.due)
    .map((c) => ({ word: byId.get(c.refId)!, card: c }))
  const inQuiz = new Set(quiz.map((c) => c.refId))
  const fresh = words.filter((w) => learned.has(w.id) && !inQuiz.has(w.id))
    .sort((a, b) => a.rank - b.rank).map((word) => ({ word }))
  return [...due, ...fresh].slice(0, size)
}
