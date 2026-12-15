/**
 * Japanisch-Sprint (Dez. 2026): erweitert die fertigen Lerndaten um zusätzliche Wörter und sortiert die
 * Lernreihenfolge nach gesprochener Alltagssprache (Untertitel + wordfreq, siehe scripts/rank_spoken.py).
 *
 * Läuft NACH `npm run data:build` (das die Grunddaten aus Tatoeba/JMdict baut) und ist beliebig wiederholbar:
 *   npm run data:sprint
 * Danach `npm run audio:gen` (VOICEVOX muss laufen), damit die neuen Wörter und Sätze Ton bekommen.
 *
 * Eingaben:
 *   public/data/{words,sentences,kanji}.json   – Grunddaten
 *   scripts/manual/sprint-*.json               – neue Wörter (Bedeutung, Emoji, eigener Satz + Übersetzung)
 *   scripts/manual/sprint-rank.json            – Rang je Wort-ID in der gesprochenen Sprache
 *   scripts/manual/kanji*.json                 – deutsche Kanji-Bedeutungen
 *   scripts/raw/jmdict-all, kanjidic2, kanjivg, leeds-lemmas.txt (npm run data:download)
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import * as wk from 'wanakana'
import { analyse, buildTokenizer, hasKanji, type KToken } from './lib/nlp'
import { attachAudio } from './lib/audio-manifest'
import { withKanjiForm } from './lib/kanji-form'
import type { Kanji, Sentence, Word, Wortart } from '../src/types'

const ROOT = join(import.meta.dirname, '..')
const RAW = join(ROOT, 'scripts/raw')
const OUT = join(ROOT, 'public/data')
const MANUAL = join(ROOT, 'scripts/manual')
const LESSON_SIZE = 6
const readJson = <T>(p: string, fallback?: T): T => (existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : fallback as T)

/** Ein neues Wort (kompakt, von Hand geschrieben). */
export interface SprintEntry {
  skip?: boolean
  /** deutsche Bedeutungen */
  m?: string[]
  /** Emoji */
  e?: string
  /** eigener Beispielsatz (Japanisch) */
  ja?: string
  /** deutsche Übersetzung des Satzes */
  de?: string
  /** optionale Grammatik-Notiz */
  g?: string
  /** Schreibweise erzwingen (z. B. Kana statt seltenem Kanji) */
  s?: string
  /** Lesung des Wortes erzwingen (z. B. 背 = せ statt せい) */
  r?: string
  /** Lesungen im Satz erzwingen, Oberfläche → Hiragana (falls kuromoji falsch liest) */
  f?: Record<string, string>
}

const sprintFiles = readdirSync(MANUAL).filter((f) => /^sprint-\d+\.json$/.test(f)).sort()
const sprint: Record<string, SprintEntry> = Object.assign({}, ...sprintFiles.map((f) => readJson(join(MANUAL, f), {})))
const rankOf: Record<string, number> = readJson(join(MANUAL, 'sprint-rank.json'), {})
const lemmaCfg = readJson<{ travel: string[]; furigana: Record<string, string> }>(join(MANUAL, 'lemmas.json'))
const manualKanji: Record<string, string[]> = Object.assign({}, ...readdirSync(MANUAL)
  .filter((f) => f.startsWith('kanji') && f.endsWith('.json')).sort()
  .map((f) => readJson(join(MANUAL, f), {})))

const sprintIds = new Set(Object.keys(sprint))
// frühere Sprint-Läufe herausnehmen → wiederholbar
const words: Word[] = readJson<Word[]>(join(OUT, 'words.json')).filter((w) => !sprintIds.has(w.id) && !w.sprint)
const keepIds = new Set(words.map((w) => w.id))
const sentences: Sentence[] = readJson<Sentence[]>(join(OUT, 'sentences.json')).filter((s) => keepIds.has(s.wordId))
const oldKanji = new Map(readJson<Kanji[]>(join(OUT, 'kanji.json')).map((k) => [k.char, k]))

// ---------- JMdict ----------
interface JEntry {
  id: string
  kanji: { common: boolean; text: string; tags: string[] }[]
  kana: { common: boolean; text: string; tags: string[]; appliesToKanji: string[] }[]
  sense: { partOfSpeech: string[]; appliesToKanji: string[]; appliesToKana: string[]; misc: string[] }[]
}
const jm: { words: JEntry[] } = JSON.parse(readFileSync(join(RAW, 'jmdict-all/jmdict-all-3.6.2.json'), 'utf8'))
const jmById = new Map(jm.words.map((e) => [e.id, e]))

const leeds = new Map<string, number>()
readFileSync(join(RAW, 'leeds-lemmas.txt'), 'utf8').split('\n').forEach((l, i) => {
  const lemma = l.trim().split(/\s+/)[1]
  if (lemma && !leeds.has(lemma)) leeds.set(lemma, i + 1)
})

function wortart(pos: string[]): Wortart {
  const p = pos[0] ?? ''
  if (/^v[15kz]|^vs-/.test(p)) return 'Verb'
  if (p === 'adj-i' || p === 'adj-ix') return 'i-Adjektiv'
  if (p === 'adj-na') return 'na-Adjektiv'
  if (p === 'adj-pn') return 'Adnominal'
  if (p.startsWith('adv')) return 'Adverb'
  if (p === 'pn') return 'Pronomen'
  if (p === 'conj') return 'Konjunktion'
  if (p === 'int') return 'Interjektion'
  if (p === 'ctr') return 'Zählwort'
  if (p === 'exp') return 'Ausdruck'
  if (p.startsWith('n') || p === 'vs') return 'Nomen'
  return 'Sonstiges'
}

/** Schreibweise wie in der App: Kanji, außer das Wort wird üblicherweise in Kana geschrieben. */
function mainForm(e: JEntry, forced?: string): { surface: string; reading: string } {
  const uk = !e.kanji.length || e.sense[0].misc.includes('uk')
  const kanji = e.kanji.find((k) => k.common && !k.tags.includes('rK') && !k.tags.includes('sK')) ?? e.kanji.find((k) => !k.tags.includes('sK'))
  const kana = e.kana.find((k) => k.common && !k.tags.includes('sk')) ?? e.kana[0]
  const reading = (kanji && e.kana.find((k) => k.common && (k.appliesToKanji.includes('*') || k.appliesToKanji.includes(kanji.text))))?.text ?? kana.text
  if (forced) {
    const k = e.kana.find((x) => x.text === forced)
    if (k) return { surface: forced, reading: wk.toHiragana(forced) === forced ? forced : k.text }
    const r = e.kana.find((x) => x.appliesToKanji.includes('*') || x.appliesToKanji.includes(forced))?.text ?? reading
    return { surface: forced, reading: r }
  }
  return uk || !kanji ? { surface: kana.text, reading: kana.text } : { surface: kanji.text, reading }
}

// ---------- neue Wörter ----------
const tk = await buildTokenizer()
const problems: string[] = []
let added = 0

for (const [id, m] of Object.entries(sprint)) {
  if (m.skip) continue
  const e = jmById.get(id.slice(1))
  if (!e) { problems.push(`${id}: nicht in JMdict`); continue }
  if (!m.m?.length || !m.ja || !m.de) { problems.push(`${id}: Bedeutung/Satz/Übersetzung fehlt`); continue }
  const mf = mainForm(e, m.s)
  const surface = mf.surface
  const reading = m.r ?? mf.reading
  const forms = new Set([surface, reading, ...e.kanji.map((k) => k.text), ...e.kana.map((k) => k.text)])
  const isTarget = (t: KToken) => t.pos !== '助詞' && t.pos !== '助動詞' && t.pos !== '記号' &&
    (forms.has(t.basic_form) || forms.has(t.surface_form))
  const a = analyse(tk, m.ja, isTarget, undefined, { ...lemmaCfg.furigana, ...(hasKanji(surface) ? { [surface]: reading } : {}), ...m.f })
  // Rückfall: Zielwort über mehrere Tokens verteilt (申し訳ない = 申し訳 + ない) → zusammenhängende Tokens markieren
  if (!a.tokens.some((t) => t.target)) {
    const text = a.tokens.map((t) => t.s)
    const cands = [surface, ...forms].filter((f) => m.ja!.includes(f))
    outer: for (const f of cands) for (let i = 0; i < text.length; i++) {
      let acc = ''
      for (let j = i; j < text.length && acc.length < f.length; j++) {
        acc += text[j]
        if (acc === f || (acc.startsWith(f.slice(0, -1)) && f.length > 2 && acc.length >= f.length - 1 && j > i)) {
          for (let k = i; k <= j; k++) a.tokens[k].target = true
          break outer
        }
      }
    }
  }
  // Rückfall 2: Zielwort steckt in einem längeren Token (我が家, 時半) → dieses Token markieren
  if (!a.tokens.some((t) => t.target)) {
    const tok = a.tokens.find((t) => [surface, ...forms].some((f) => f.length && t.s.includes(f)))
    if (tok) tok.target = true
  }
  if (!a.tokens.some((t) => t.target)) problems.push(`${id} ${surface}: Zielwort im Satz nicht gefunden – ${m.ja}`)
  // Lesung des Zielworts im Satz prüfen (kuromoji vs. JMdict)
  const tgt = a.tokens.filter((t) => t.target)
  if (tgt.length === 1 && hasKanji(tgt[0].s) && tgt[0].s === surface) {
    const r = (tgt[0].f ?? []).map((f) => f.r ?? f.s).join('')
    if (r && wk.toHiragana(r) !== wk.toHiragana(reading)) problems.push(`${id} ${surface}: Lesung im Satz ${r} ≠ ${reading}`)
  }
  const sid = `s${id.slice(1)}k` // k = Kotoba-Sprint (eigener Satz)
  sentences.push({
    id: sid, wordId: id, ja: m.ja, tokens: a.tokens, kana: a.kana, romaji: a.romaji, de: m.de, grammar: m.g ?? '',
    chunks: a.chunks, source: 'claude', furiganaSource: a.furiganaSource,
  })
  const pos = e.sense[0].partOfSpeech
  words.push({
    id, rank: 0, lesson: 0,
    freqRank: leeds.get(surface) ?? leeds.get(reading) ?? (rankOf[id] ?? 20000) + 150,
    surface, reading, romaji: wk.toRomaji(reading), pos: wortart(pos),
    meaningsDe: m.m, meaningSource: 'claude',
    kanji: [...new Set([...surface].filter(hasKanji))],
    ...withKanjiForm(e, surface, reading, m.ja),
    sentenceIds: [sid],
    ...(m.e && { emoji: m.e }),
    sprint: true,
  })
  added++
}

// ---------- Lernreihenfolge ----------
// 1. Reise-Block (wie bisher, den hat Tobias schon gelernt). 2. Rest nach gesprochener Sprache, aber aufbauend:
// aus den nächsten WINDOW Wörtern kommt zuerst das, dessen Satz die wenigsten noch unbekannten Kurswörter enthält.
const sentById = new Map(sentences.map((s) => [s.id, s]))
const basicsOf = new Map<string, string[]>()
for (const w of words) {
  const s = sentById.get(w.sentenceIds[0])
  if (!s) continue
  basicsOf.set(w.id, tk.tokenize(s.ja)
    .filter((t) => ['名詞', '動詞', '形容詞', '副詞'].includes(t.pos) && t.pos_detail_1 !== '数' && t.pos_detail_1 !== '非自立')
    .map((t) => (t.basic_form === '*' ? t.surface_form : t.basic_form)))
}
const known = new Set<string>()
const learn = (w: Word) => [w.surface, w.reading].forEach((f) => known.add(f))
const order: Word[] = []
const travel = new Set<string>()
for (const t of lemmaCfg.travel ?? []) {
  const w = words.find((x) => !travel.has(x.id) && (x.surface === t || x.reading === t))
  if (w) { order.push(w); travel.add(w.id); learn(w) }
}
const score = (w: Word) => rankOf[w.id] ?? 30000 + w.rank
const rest = words.filter((w) => !travel.has(w.id)).sort((a, b) => score(a) - score(b))
const inCourse = new Set(words.flatMap((w) => [w.surface, w.reading]))
const WINDOW = Number(process.env.ORDER_WINDOW ?? 40)
const PENALTY = Number(process.env.ORDER_PENALTY ?? 12)
while (rest.length) {
  let best = 0
  let bestScore = Infinity
  rest.slice(0, WINDOW).forEach((w, i) => {
    const own = new Set([w.surface, w.reading])
    const unknown = (basicsOf.get(w.id) ?? []).filter((b) => inCourse.has(b) && !known.has(b) && !own.has(b)).length
    const sc = unknown * PENALTY + i
    if (sc < bestScore) { bestScore = sc; best = i }
  })
  const [w] = rest.splice(best, 1)
  order.push(w)
  learn(w)
}
order.forEach((w, i) => { w.rank = i + 1; w.lesson = Math.floor(i / LESSON_SIZE) + 1 })

// ---------- Kanji ----------
interface KD {
  literal: string
  misc: { strokeCounts: number[]; frequency: number | null }
  readingMeaning: { groups: { readings: { type: string; value: string }[]; meanings: { lang: string; value: string }[] }[] } | null
}
const kd: { characters: KD[] } = JSON.parse(readFileSync(join(RAW, 'kanjidic2/kanjidic2-en-3.6.2.json'), 'utf8'))
const kdMap = new Map(kd.characters.map((c) => [c.literal, c]))
const kanjiUse = new Map<string, string[]>()
for (const w of order) for (const k of w.kanji) (kanjiUse.get(k) ?? kanjiUse.set(k, []).get(k)!).push(w.id)
const kanji: Kanji[] = []
const kanjiOffen: { char: string; en: string[] }[] = []
for (const [char, wordIds] of kanjiUse) {
  const old = oldKanji.get(char)
  if (old) {
    const meaningsDe = manualKanji[char] ?? old.meaningsDe
    if (!meaningsDe.length) kanjiOffen.push({ char, en: (kdMap.get(char)?.readingMeaning?.groups ?? []).flatMap((g) => g.meanings.filter((m) => m.lang === 'en').map((m) => m.value)).slice(0, 4) })
    kanji.push({ ...old, meaningsDe, wordIds })
    continue
  }
  const c = kdMap.get(char)
  const groups = c?.readingMeaning?.groups ?? []
  const reads = (t: string) => groups.flatMap((g) => g.readings.filter((r) => r.type === t).map((r) => r.value))
  const hex = char.codePointAt(0)!.toString(16).padStart(5, '0')
  const svgFile = join(RAW, 'kanjivg/kanji', `${hex}.svg`)
  if (existsSync(svgFile)) {
    const paths = [...readFileSync(svgFile, 'utf8').matchAll(/<path id="kvg:[^"]+-s\d+"[^>]* d="([^"]+)"/g)].map((m) => m[1])
    writeFileSync(join(OUT, 'strokes', `${hex}.json`), JSON.stringify(paths))
  }
  const meaningsDe = manualKanji[char] ?? []
  if (!meaningsDe.length) kanjiOffen.push({ char, en: groups.flatMap((g) => g.meanings.filter((m) => m.lang === 'en').map((m) => m.value)).slice(0, 4) })
  kanji.push({
    char, rank: c?.misc.frequency ?? 9999, strokes: c?.misc.strokeCounts[0] ?? 0,
    onyomi: reads('ja_on'), kunyomi: reads('ja_kun'), meaningsDe, wordIds,
    ...(existsSync(svgFile) && { svg: `strokes/${hex}.json` }),
  })
}
kanji.sort((a, b) => a.rank - b.rank)

// ---------- Schreiben ----------
attachAudio(order, sentences)
writeFileSync(join(OUT, 'words.json'), JSON.stringify(order))
writeFileSync(join(OUT, 'sentences.json'), JSON.stringify(sentences))
writeFileSync(join(OUT, 'kanji.json'), JSON.stringify(kanji))
writeFileSync(join(ROOT, 'scripts/work/sprint-offen.json'), JSON.stringify({ problems, kanji: kanjiOffen }, null, 1))

console.log(`${order.length} Wörter (${added} neu im Sprint), ${sentences.length} Sätze, ${kanji.length} Kanji`)
console.log(`Ohne Audio: ${order.filter((w) => !w.audio).length} Wörter, ${sentences.filter((s) => !s.audio).length} Sätze`)
console.log(`Offen: ${problems.length} Hinweise, ${kanjiOffen.length} Kanji ohne deutsche Bedeutung (scripts/work/sprint-offen.json)`)
for (const p of problems.slice(0, 40)) console.log('  ·', p)
