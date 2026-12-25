/**
 * Wörter im Beispielsatz antippen (wie bei Duolingo): welche Tokens zusammengehören, was das Wort hier heißt
 * und welche Form es hat. Die Daten entstehen mit `npm run data:woerter`.
 */
import { toRomaji } from 'wanakana'
import { assetUrl, type LearnData } from './data'
import type { SatzwoerterDaten, Sentence, Token, Word } from './types'

let cache: Promise<SatzwoerterDaten> | undefined
export function loadSatzwoerter(): Promise<SatzwoerterDaten> {
  cache ??= fetch(assetUrl('data/satzwoerter.json'))
    .then((r) => { if (!r.ok) throw new Error(`Satzwörter ${r.status}`); return r.json() as Promise<SatzwoerterDaten> })
    .catch((e) => { cache = undefined; throw e }) // offline beim ersten Mal: später noch einmal versuchen
  return cache
}

export interface Satzwort {
  /** Position des ersten Tokens */
  von: number
  tokens: Token[]
  /** Schreibweise im Satz */
  s: string
  /** Lesung in Kana */
  lesung: string
  de?: string
  grund?: string
  formen: string[]
}

const lesungVon = (t: Token) => t.f ? t.f.map((f) => f.r ?? f.s).join('') : t.s

/** Teilt die Tokens in antippbare Wörter. undefined, wenn die Daten nicht zum Satz passen. */
export function satzwoerter(satz: Sentence, daten: SatzwoerterDaten | undefined): Satzwort[] | undefined {
  const eintraege = daten?.[satz.id]
  if (!eintraege || eintraege.reduce((n, e) => n + e[0], 0) !== satz.tokens.length) return undefined
  let von = 0
  return eintraege.map(([n, de, grund, formen]) => {
    const tokens = satz.tokens.slice(von, von + n)
    const wort: Satzwort = {
      von, tokens, de: de || undefined, grund: grund || undefined,
      s: tokens.map((t) => t.s).join(''), lesung: tokens.map(lesungVon).join(''),
      formen: formen ? formen.split(' ') : [],
    }
    von += n
    return wort
  })
}

// ---------- Wort in der Vokabelliste finden ----------

const verzeichnisse = new WeakMap<Word[], { schreibweise: Map<string, Word>; lesung: Map<string, Word[]> }>()
function verzeichnis(words: Word[]) {
  let v = verzeichnisse.get(words)
  if (!v) {
    const schreibweise = new Map<string, Word>()
    const lesung = new Map<string, Word[]>()
    for (const w of words) if (!schreibweise.has(w.surface)) schreibweise.set(w.surface, w)
    for (const w of words) {
      if (w.kanjiForm && !schreibweise.has(w.kanjiForm)) schreibweise.set(w.kanjiForm, w)
      const l = lesung.get(w.reading)
      if (l) l.push(w); else lesung.set(w.reading, [w])
    }
    v = { schreibweise, lesung }
    verzeichnisse.set(words, v)
  }
  return v
}

/** Der Eintrag aus der Vokabelliste zu einem Wort im Satz (z. B. 飲みました → 飲む). */
export function vokabelZu(wort: Satzwort, satz: Sentence, data: LearnData): Word | undefined {
  if (wort.tokens.some((t) => t.target)) {
    const ziel = data.words.find((w) => w.id === satz.wordId)
    if (ziel) return ziel
  }
  if (erklaerung(wort)) return undefined
  const v = verzeichnis(data.words)
  const suche = [wort.grund, wort.s, wort.grund?.endsWith('する') ? wort.grund.slice(0, -2) : undefined, wort.tokens[0].b, wort.tokens[0].s]
  for (const x of suche) {
    if (!x) continue
    const treffer = v.schreibweise.get(x)
    if (treffer) return treffer
    // Nur Kana: über die Lesung, aber nur wenn es genau ein Wort gibt
    if (/^[぀-ヿー]+$/.test(x)) { const l = v.lesung.get(x); if (l?.length === 1 && x.length > 1) return l[0] }
  }
  return undefined
}

// ---------- Aussprache ----------

const PARTIKEL_LAUT: Record<string, string> = { は: 'わ', へ: 'え', を: 'お' }
const istPartikel = (w: Satzwort) => w.tokens.length === 1 && w.tokens[0].role === 'partikel'
/** Was gesprochen wird: は als Partikel klingt wie „wa“. */
export const sprechtext = (w: Satzwort) => {
  if (istPartikel(w) && PARTIKEL_LAUT[w.s]) return PARTIKEL_LAUT[w.s]
  // 食べては, それでは: das は am Ende einer Form
  const letztes = w.tokens.at(-1)!
  if (w.tokens.length > 1 && letztes.s === 'は' && letztes.role === 'partikel') return w.lesung.slice(0, -1) + 'わ'
  return w.lesung.replace(/^(じゃ|で)は(?=な|あ)/, (_, a) => a + 'わ')
}
export const romajiVon = (w: Satzwort) => istPartikel(w) && w.s === 'を' ? 'o' : toRomaji(sprechtext(w))

// ---------- Erklärungen ----------

/** Kurze Namen der Formen, wie sie in der Blase stehen. */
export const FORMEN: Record<string, string> = {
  hoeflich: 'höflich',
  vergangen: 'Vergangenheit',
  nicht: 'verneint',
  te: 'て-Form',
  gerade: 'gerade dabei / Zustand (ている)',
  will: 'möchte (たい)',
  passiv: 'Passiv oder „können“',
  lassen: 'lassen, veranlassen (せる)',
  ba: 'wenn (ば)',
  tara: 'wenn, sobald (たら)',
  tari: 'unter anderem (たり)',
  nagara: 'während (ながら)',
  vorschlag: 'lass uns / wohl (う)',
  befehl: 'Aufforderung',
  versehentlich: 'aus Versehen / ganz (ちゃう)',
  vorab: 'schon mal vorab (とく)',
  muss: 'müssen',
  temo: 'auch wenn (ても)',
  na: 'mit な vor dem Nomen',
  adverb: 'mit に als Adverb',
}

/** Partikel und Hilfswörter: ein Satz, wozu sie da sind. Schlüssel = Schreibweise im Satz oder Grundform. */
export const ERKLAERUNGEN: Record<string, string> = {
  は: 'Zeigt das Thema: „Was … angeht“. Gesprochen wa.',
  が: 'Zeigt, wer oder was etwas tut oder ist. Zwischen zwei Satzteilen heißt es „aber“.',
  を: 'Zeigt das Objekt: womit man etwas macht. Gesprochen o.',
  に: 'Zeigt Ziel, Zeitpunkt, Ort oder Empfänger: „nach“, „um“, „in“, „jemandem“.',
  へ: 'Zeigt die Richtung: „nach“, „zu“. Gesprochen e.',
  で: 'Zeigt, wo etwas passiert oder womit: „in“, „mit“, „per“.',
  と: 'Verbindet Dinge („A und B“), heißt „mit“ jemandem oder steht nach einem Zitat („dass“).',
  の: 'Verbindet zwei Nomen wie „von“: 私の本 = mein Buch. Am Satzende macht es eine Frage oder Erklärung weich.',
  も: '„auch“. Nach Mengen: „sogar“.',
  か: 'Macht den Satz zur Frage. Zwischen Wörtern: „oder“.',
  や: '„und“ bei einer Aufzählung, die nicht vollständig ist.',
  ね: 'Sucht Zustimmung: „nicht wahr?“, „gell?“.',
  よ: 'Betont, dass man etwas mitteilt: „weißt du“, „doch“.',
  な: 'Am Satzende: nachdenklich („hm“) oder nach der Grundform ein Verbot („nicht …!“).',
  なあ: 'Gefühl am Satzende: „ach“, „hach“.',
  わ: 'Weicher Ton am Satzende.',
  ぞ: 'Kräftiger Ton am Satzende, eher männlich.',
  さ: 'Lockerer Ton: „halt“, „nun“.',
  ぜ: 'Kräftiger, lockerer Ton am Satzende.',
  から: 'Nach Nomen: „von“, „ab“. Nach einem Satz: „weil“.',
  まで: '„bis“.',
  より: 'Beim Vergleich: „als“. Auch „von … her“.',
  だけ: '„nur“.',
  しか: '„nur“, immer mit verneintem Verb.',
  ばかり: '„nur“, „lauter“, „gerade erst“.',
  ばっかり: 'Umgangssprachlich für ばかり: „nur“, „ständig“.',
  など: '„und so weiter“.',
  なんて: '„so etwas wie“, oft erstaunt oder abwertend.',
  なんか: '„so etwas wie“, „irgendwie“.',
  くらい: '„ungefähr“, „so sehr wie“.',
  ぐらい: '„ungefähr“, „so sehr wie“.',
  ほど: '„so sehr, dass“, „ungefähr“. Verneint: „nicht so … wie“.',
  こそ: 'Hebt das Wort davor hervor: „gerade“, „erst recht“.',
  でも: 'Nach einem Wort: „selbst“, „oder so“. Am Satzanfang: „aber“.',
  って: 'Umgangssprachlich: gibt etwas Gesagtes wieder („dass“, „heißt es“) oder nennt das Thema.',
  という: '„namens“, „der/die/das sogenannte“.',
  として: '„als“ (in der Rolle von).',
  について: '„über“ (ein Thema).',
  によって: '„durch“, „je nach“.',
  に対する: '„gegenüber“, „gegen“.',
  に対して: '„gegenüber“, „gegen“.',
  に関する: '„über“, „bezüglich“.',
  において: '„in“, „bei“ (förmlich).',
  にとって: '„für“ (aus Sicht von).',
  けど: '„aber“, „obwohl“. Am Satzende macht es weicher.',
  けれど: '„aber“, „obwohl“.',
  けれども: '„aber“, „obwohl“.',
  のに: '„obwohl“, „dabei … doch“.',
  ので: '„weil“, „da“.',
  し: '„und außerdem“ bei Gründen.',
  ながら: '„während“ (zwei Dinge gleichzeitig).',
  とか: '„zum Beispiel … oder so“.',
  かな: '„ob wohl …?“, man fragt sich selbst.',
  かしら: '„ob wohl …?“, eher weiblich.',
  っけ: 'Man versucht sich zu erinnern: „… war das noch mal?“.',
  です: '„ist“, „bin“, „sind“, höflich.',
  だ: '„ist“, „bin“, „sind“, locker.',
  んです: 'Erklärt oder fragt nach dem Grund: „es ist nämlich so …“.',
  のです: 'Erklärt oder fragt nach dem Grund: „es ist nämlich so …“.',
  んだ: 'Erklärt etwas, locker: „es ist nämlich so …“.',
  のだ: 'Erklärt etwas: „es ist nämlich so …“.',
  だろう: '„wohl“, „oder?“, locker.',
  でしょう: '„wohl“, „nicht wahr?“, höflich.',
  らしい: '„anscheinend“, „soll“ (man hat es gehört).',
  みたい: '„wie“, „anscheinend“.',
  かもしれない: '„vielleicht“, „könnte sein“.',
  かも: 'Kurz für かもしれない: „vielleicht“.',
  べし: '„sollte“ (べき).',
}

/** Hilfsverben nach der て-Form: eigene Bedeutung, wenn sie hinter einem Verb stehen. */
const NACH_TE: Record<string, string> = {
  くださる: '„bitte“ nach der て-Form: 見せてください = zeig mir bitte.',
  しまう: 'Nach der て-Form: etwas ist ganz fertig oder dummerweise passiert.',
  みる: 'Nach der て-Form: etwas ausprobieren.',
  おく: 'Nach der て-Form: etwas schon mal vorab tun.',
  くれる: 'Nach der て-Form: jemand tut etwas für mich.',
  もらう: 'Nach der て-Form: jemanden etwas für mich tun lassen.',
  いただく: 'Nach der て-Form: höflich „jemanden etwas für mich tun lassen“.',
  いただける: 'Nach der て-Form: sehr höfliche Bitte, „könnten Sie …?“.',
  もらえる: 'Nach der て-Form: Bitte, „kannst du …?“.',
  あげる: 'Nach der て-Form: etwas für jemanden tun.',
  くる: 'Nach der て-Form: etwas kommt her oder hat bis jetzt angefangen.',
  いく: 'Nach der て-Form: etwas geht weiter oder von hier weg.',
  ほしい: 'Nach der て-Form: ich möchte, dass jemand etwas tut.',
  ある: 'Nach der て-Form: etwas ist schon gemacht und bleibt so.',
}

/** Wozu ein Partikel oder Hilfswort da ist; undefined bei normalen Wörtern. */
export function erklaerung(w: Satzwort): string | undefined {
  const nur = w.tokens.length === 1
  if (nur && w.tokens[0].role === 'partikel') return ERKLAERUNGEN[w.s]
  if (/^(?:じゃ|では?|じゃあ)(?:な|あり)/.test(w.s)) return 'Verneintes です / だ: „ist nicht“.'
  if (/^かもしれ/.test(w.s)) return ERKLAERUNGEN['かもしれない']
  if (/^(?:ん|の)(?:です|だ)|^な(?:ん|の)(?:です|だ|$)/.test(w.s)) return ERKLAERUNGEN['んです']
  if (w.s === 'なので' || w.s === 'なのに') return ERKLAERUNGEN[w.s.slice(1)]
  if (/^(?:だろう|でしょう)/.test(w.s)) return ERKLAERUNGEN[w.s]
  if (/^(?:です|でした|だ|だった|だったら)$/.test(w.s)) return ERKLAERUNGEN[w.s.startsWith('で') ? 'です' : 'だ']
  if (nur && (w.tokens[0].role === 'verb' || w.tokens[0].role === 'sonst') && ['らしい', 'みたい', 'べき'].includes(w.s)) return ERKLAERUNGEN[w.s === 'べき' ? 'べし' : w.s]
  return undefined
}

/** Zusatz bei くれる, みる … hinter einem て (試してみる). */
export function hilfsverbHinweis(woerter: Satzwort[], i: number): string | undefined {
  const w = woerter[i], vor = woerter[i - 1]
  if (!vor || !/[てで]$/.test(vor.s) || !vor.formen.includes('te')) return undefined
  return NACH_TE[w.grund ?? w.s] ?? NACH_TE[{ 下さる: 'くださる', 見る: 'みる', 来る: 'くる', 行く: 'いく', 置く: 'おく', 欲しい: 'ほしい', 頂く: 'いただく' }[w.grund ?? w.s] ?? '']
}
