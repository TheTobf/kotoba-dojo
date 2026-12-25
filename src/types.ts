// ---------- Statische Lerndaten (von /scripts erzeugt, als JSON ausgeliefert) ----------

export type Quelle = 'tatoeba' | 'jmdict' | 'claude' | 'manuell'

export type Wortart =
  | 'Nomen' | 'Verb' | 'i-Adjektiv' | 'na-Adjektiv' | 'Adverb'
  | 'Partikel' | 'Pronomen' | 'Hilfsverb' | 'Konjunktion' | 'Zählwort' | 'Ausdruck'
  | 'Adnominal' | 'Interjektion' | 'Sonstiges'

export interface Word {
  id: string            // z. B. "w0001"
  rank: number          // Position in der Lernreihenfolge (Reise-Block zuerst, dann aufbauend)
  lesson: number        // Lektion à 6 Wörter
  freqRank?: number     // Häufigkeitsrang in der Leeds-Liste
  surface: string       // Schreibweise (Kanji/Kana)
  /** gängige Kanji-Form, wenn das Wort üblicherweise in Kana geschrieben wird (ころ → 頃) */
  kanjiForm?: string
  reading: string       // Lesung in Hiragana
  romaji: string
  pos: Wortart
  meaningsDe: string[]
  meaningSource: Quelle
  kanji: string[]       // enthaltene Kanji, verweisen auf Kanji.char
  sentenceIds: string[]
  jlpt?: number
  emoji?: string
  image?: string
  audio?: string
  audioCredit?: string
  /** im Japanisch-Sprint ergänzt (scripts/sprint.ts) */
  sprint?: boolean
}

/** Furigana-Abschnitt: `r` nur bei Kanji, z. B. 食べる → [{s:'食',r:'た'},{s:'べる'}] */
export interface Furi {
  s: string
  r?: string
}

export type Role = 'subjekt' | 'objekt' | 'verb' | 'partikel' | 'sonst'

/** Ein Satz, vorab tokenisiert. Die Tokens ergeben aneinandergereiht den Satz. */
export interface Token {
  s: string             // Oberfläche
  f?: Furi[]            // Furigana-Aufteilung (nur wenn Kanji enthalten)
  b?: string            // Grundform
  role?: Role
  target?: boolean      // Zielwort
}

export interface Sentence {
  id: string
  wordId: string
  tokens: Token[]
  ja: string
  kana: string
  romaji: string
  de: string
  grammar: string       // kurze Grammatik-Notiz auf Deutsch
  chunks: string[]      // Satzteile für die Satzbau-Übung
  chunkAudio?: string[] // Aufnahme je Satzteil (Reihenfolge wie chunks), '' = keine
  source: Quelle
  tatoebaId?: number
  audio?: string        // Pfad/URL zur Audiodatei
  audioCredit?: string
  furiganaSource?: 'tatoeba' | 'kuromoji'
}

/** Antippbares Wort im Satz: [Anzahl Tokens, Bedeutung an dieser Stelle, Grundform, Formen]. Ohne Bedeutung = Satzzeichen. */
export type WortEintrag = [n: number, de?: string, grund?: string, formen?: string]
/** Satz-ID → Wörter der Reihe nach (public/data/satzwoerter.json) */
export type SatzwoerterDaten = Record<string, WortEintrag[]>

export interface Kanji {
  char: string
  rank: number
  strokes: number
  onyomi: string[]
  kunyomi: string[]
  meaningsDe: string[]
  wordIds: string[]
  svg?: string          // KanjiVG-Pfade
}

export type SchriftStufe = 'hiragana' | 'hiragana-dakuten' | 'katakana' | 'katakana-dakuten' | 'kanji'

export interface Kana {
  char: string
  romaji: string
  script: 'hiragana' | 'katakana'
  stage: Exclude<SchriftStufe, 'kanji'>
  row: number
  svg?: string          // Striche (KanjiVG)
  audio?: string
}

// ---------- Nutzerdaten (IndexedDB) ----------

/** Welche Übung eine Karte trainiert – jede hat ihren eigenen FSRS-Zustand. */
export type CardKind = 'vokabel' | 'quiz' | 'zeichen'

export interface CardState {
  id: string            // `${kind}:${refId}`
  kind: CardKind
  refId: string         // Word.id oder Zeichen
  due: number           // Zeitstempel (ms)
  stability: number
  difficulty: number
  elapsed_days: number
  scheduled_days: number
  learning_steps: number
  reps: number
  lapses: number
  state: number         // ts-fsrs State
  last_review?: number
  knownSkip?: boolean   // per „Kenn ich schon" übersprungen
  introducedAt?: number // erste Bewertung (für das Tageslimit neuer Karten)
}

export interface ReviewLogEntry {
  id?: number
  cardId: string
  kind: CardKind
  rating: number        // 1 Nochmal … 4 Einfach
  at: number
  durationMs?: number
}

export interface Profile {
  id: 'me'
  xp: number
  streak: number
  bestStreak: number
  lastActiveDay?: string   // YYYY-MM-DD
  achievements: string[]
  unlockedThemes: string[]
  activeDays: Record<string, number> // Tag → Anzahl Karten (Heatmap)
  seasonXp?: Record<string, number>  // Reise-Pass: XP je Saison
  omamoriUsed?: number               // verbrauchte Streak-Glücksbringer
  lernzeit?: Record<string, number>  // Lerntag (YYYY-MM-DD, ab 4 Uhr) → Sekunden aktiv gelernt
}

export interface Settings {
  id: 'me'
  newPerDay: number
  /** Neue Wörter erst, wenn heute keine Wiederholung mehr offen ist (auch keine, die erst in ein paar Minuten kommt) */
  neueNachWiederholungen: boolean
  dailyGoal: number
  dailyGoalType: 'karten' | 'minuten'
  theme: 'hell' | 'dunkel' | 'system'
  furigana: boolean
  romaji: boolean       // Romaji-Umschrift unter Wörtern und Sätzen zeigen
  autoplayAudio: boolean
  volume: number        // 0..1
  muted: boolean
  vibration: boolean
  typewriter: boolean   // Bedeutung wird Buchstabe für Buchstabe geschrieben
  satzVorne: boolean    // veraltet (vor dem Sprint): Beispielsatz auf der Vorderseite – wird nicht mehr verwendet
  /** Vorderseite: 'wort' = nur das Wort (Kanji, sonst Kana) ohne Furigana; 'satz' = Wort + Beispielsatz. */
  vorderseite: 'wort' | 'satz'
  emoji: boolean        // Emoji auf Karte und in der Wortliste zeigen
  grosseKnoepfe: boolean // Karteikarte für eine Hand: große Bewerten-Knöpfe unten + Wischen
  accent: string        // Farbthema (muss freigeschaltet sein)
  companion: string     // Begleiter-Tierchen (Belohnungs-ID)
  cardPattern: string   // Kartenmuster ('' = keins)
  soundPack: string     // Klangpaket ('' = Standard)
  title: string         // Titel-ID ('' = keiner)
  edgeEffect: string    // Randeffekt ('' = aus)
}

export const DEFAULT_SETTINGS: Settings = {
  id: 'me',
  newPerDay: 30, // Japanisch-Sprint: 30–40 neue Wörter an 5 Tagen pro Woche
  neueNachWiederholungen: true, // Sprint-Ablauf: erst alle Wiederholungen, dann die neuen Wörter
  dailyGoal: 20,
  dailyGoalType: 'karten',
  theme: 'system',
  furigana: true,
  romaji: true,
  autoplayAudio: true,
  volume: 0.7,
  muted: false,
  vibration: true,
  typewriter: true,
  satzVorne: false,
  vorderseite: 'wort',
  emoji: false,
  grosseKnoepfe: true,
  accent: 'sakura',
  companion: 'tier-neko',
  cardPattern: '',
  soundPack: '',
  title: '',
  edgeEffect: '',
}

export const DEFAULT_PROFILE: Profile = {
  id: 'me',
  xp: 0,
  streak: 0,
  bestStreak: 0,
  achievements: [],
  unlockedThemes: ['sakura'],
  activeDays: {},
}
