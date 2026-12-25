/**
 * Teilt einen Satz in antippbare Wörter: 寿司 | と | 味噌汁 | を | 飲みます.
 * Verb und Adjektiv bleiben mit ihren Endungen zusammen, Partikel stehen einzeln.
 */
import type { KToken } from './nlp'

/** Form eines Verbs oder Adjektivs, in Lesereihenfolge. Die Texte dazu stehen in src/satzwoerter.ts. */
export type Form =
  | 'hoeflich' | 'vergangen' | 'nicht' | 'te' | 'gerade' | 'will' | 'passiv' | 'lassen' | 'ba' | 'tara' | 'tari' | 'nagara'
  | 'vorschlag' | 'befehl' | 'versehentlich' | 'vorab' | 'muss' | 'temo' | 'na' | 'adverb' | 'stamm'

export interface Satzwort {
  /** Anzahl Tokens */
  n: number
  /** Grundform des Hauptworts, wenn sie anders aussieht als im Satz */
  grund?: string
  formen: Form[]
  satzzeichen?: boolean
}

const zeichen = (t: KToken) => (t.pos === '記号' && t.surface_form !== '々') || /^[。、！？!?…「」『』（）()・〜～ー―—\-:：\s]+$/.test(t.surface_form)
const FRAGEWORT = new Set(['何', '誰', 'どこ', 'いつ', 'どれ', 'なに', 'だれ', 'いくつ', '幾つ'])
const istTe = (t: KToken | undefined) => t?.pos === '助詞' && t.pos_detail_1 === '接続助詞' && ['て', 'で', 'ちゃ', 'じゃ'].includes(t.surface_form)
const beugbar = (t: KToken | undefined) => !!t && (t.pos === '動詞' || t.pos === '形容詞' || t.pos === '助動詞')
const kopula = (t: KToken) => t.pos === '助動詞' && ['特殊・ダ', '特殊・デス'].includes(t.conjugated_type)
const KLEBT = new Set(['て', 'で', 'ちゃ', 'じゃ', 'ば', 'ながら', 'つつ', 'たって', 'だって', 'ても', 'でも', 'ちゃあ'])
/** Hilfsverben nach て, die ein eigenes Wort bleiben („probieren“, „für mich“, „bitte“ …). いる gehört dagegen zum Verb. */
const NACH_TE_EIGEN = new Set(['しまう', 'くる', '来る', 'いく', '行く', 'みる', '見る', 'おく', '置く', 'くれる', '呉れる', 'もらう', '貰う', 'くださる', '下さる', 'あげる', 'やる', 'いただく', '頂く', 'いただける', 'もらえる', 'ある', 'ほしい', '欲しい', 'ちょうだい', 'まいる', 'いらっしゃる', 'おる'])

function klebt(kt: KToken[], i: number, start: number): boolean {
  const t = kt[i], vor = kt[i - 1]
  if (!vor || zeichen(t) || zeichen(vor)) return false
  if (t.surface_form === '々') return true // 昔々
  const bisher = kt.slice(start, i).map((x) => x.surface_form).join('')
  // お寿司, 第一, 新メニュー
  if (vor.pos === '接頭詞' && vor.surface_form !== '今') return true
  // 三千, 3時, 2人
  if (t.pos_detail_1 === '数' && vor.pos_detail_1 === '数') return true
  if (t.pos_detail_1 === '接尾') return true
  // 何か „etwas“, 誰か „jemand“ – aber nicht 何か。 als Frage
  if (t.surface_form === 'か' && t.pos === '助詞' && FRAGEWORT.has(vor.surface_form) && kt[i + 1] && !zeichen(kt[i + 1])) return true
  // Verneinte Kopula: ではない, じゃない, ではありません
  if (/^(で|じゃ|では|でも|じゃあ)$/.test(bisher) && kopulaStart(kt, start) && (t.surface_form === 'は' || t.basic_form === 'ない' || (t.basic_form === 'ある' && /ませ|ない/.test(kt[i + 1]?.surface_form ?? '')))) return verneinteKopula(kt, start)
  if (/^(で|じゃ)(は|も)?(あり|ない|なく|なかっ|ませ)/.test(bisher) && t.pos === '助動詞') return true
  // かもしれない
  if (bisher === 'かも' && t.basic_form === 'しれる') return true
  if (/^かもしれ/.test(bisher) && t.pos === '助動詞') return true
  // 行かなければならない, 行かなきゃいけない
  if (/(なければ|なくては|なくちゃ|なきゃ)$/.test(bisher) && ['なる', 'いける', '成る'].includes(t.basic_form)) return true
  if (/(なければ|なくては|なくちゃ|なきゃ)(なら|いけ)/.test(bisher) && t.pos === '助動詞') return true
  // 芸術 | なの, デート | なんだ, 通話中 | なので
  if (bisher === 'な' && ['の', 'ん', 'ので', 'のに'].includes(t.surface_form)) return true
  if (['なん', 'なの'].includes(bisher) && kt[start].pos === '助動詞' && kopula(t)) return true // なん „was“ + です bleibt getrennt
  // のです, んです
  if (['ん', 'の'].includes(bisher) && vor.pos === '名詞' && kopula(t)) return true
  if (t.pos === '助動詞') {
    if (['らしい', 'べし', 'まい', 'ごとし'].includes(t.basic_form)) return false
    if (kopula(t)) {
      if (t.surface_form === 'な') return vor.pos === '名詞' && !['の', 'ん', 'ので', 'のに'].includes(kt[i + 1]?.surface_form ?? '') // 静かな
      return vor.pos === '形容詞' || (vor.pos === '助動詞' && !kopula(vor) && vor.conjugated_type.startsWith('形容詞')) || (vor.pos === '助動詞' && ['ない', 'たい'].includes(vor.basic_form)) || (kopula(vor) && t.surface_form !== 'な')
    }
    return beugbar(vor) || istTe(vor)
  }
  if (t.pos === '助詞') {
    if (t.pos_detail_1 === '接続助詞' && KLEBT.has(t.surface_form)) return beugbar(vor)
    if (['たり', 'だり'].includes(t.surface_form)) return beugbar(vor)
    if (['は', 'も'].includes(t.surface_form) && istTe(vor)) return true // 食べても, 食べては
    if (t.pos_detail_1 === '副詞化') return vor.pos === '名詞' // 静かに
    return false
  }
  if (t.basic_form === 'する' && vor.pos === '名詞' && vor.pos_detail_1 === 'サ変接続') return true // 電話する
  if (t.pos_detail_1 === '非自立' && (t.pos === '動詞' || t.pos === '形容詞')) {
    if (istTe(vor)) return !NACH_TE_EIGEN.has(t.basic_form)
    return beugbar(vor) && vor.conjugated_form !== '基本形'
  }
  return false
}
const kopulaStart = (kt: KToken[], i: number) => kt[i].surface_form.startsWith('じゃ') || kt[i].pos === '助動詞' || kt[i].pos === '助詞'
/** Steht ab `start` wirklich ではない / じゃない / ではありません? (Sonst ist で die Ortspartikel: 東京では) */
function verneinteKopula(kt: KToken[], start: number): boolean {
  return /^(?:で(?:は|も)?|じゃ(?:あ)?)(?:な[いくかけ]|あり(?:ませ|ない))/.test(kt.slice(start, start + 5).map((x) => x.surface_form).join(''))
}

function formen(teil: KToken[]): Form[] {
  const f: Form[] = []
  const dazu = (x: Form) => { if (!f.includes(x)) f.push(x) }
  const ganz = teil.map((t) => t.surface_form).join('')
  teil.forEach((t, i) => {
    const erster = i === 0
    if (t.pos === '動詞' && /^命令/.test(t.conjugated_form) && !['くださる', '下さる', 'なさる'].includes(t.basic_form)) dazu('befehl')
    if (erster) return
    const b = t.basic_form
    if (t.pos === '助動詞') {
      if (b === 'ます' || b === 'です') dazu('hoeflich')
      else if (t.conjugated_type === '特殊・タ') dazu(t.surface_form === 'たら' || t.surface_form === 'だら' ? 'tara' : 'vergangen')
      else if (b === 'ない' || b === 'ぬ' || b === 'ん') dazu('nicht')
      else if (b === 'たい') dazu('will')
      if (b === 'う' || b === 'よう') dazu('vorschlag')
      if (t.surface_form === 'な' && b === 'だ') dazu('na')
      if (t.surface_form === 'なきゃ' || t.surface_form === 'なくちゃ') dazu('muss')
    } else if (t.pos === '助詞') {
      if (['て', 'で'].includes(t.surface_form)) dazu(teil[i + 1]?.basic_form === 'ます' ? 'gerade' : 'te') // 分かってます = 分かっています
      else if (t.surface_form === 'ば') dazu('ba')
      else if (['ちゃ', 'じゃ'].includes(t.surface_form)) dazu('te')
      else if (['たり', 'だり'].includes(t.surface_form)) dazu('tari')
      else if (['ながら', 'つつ'].includes(t.surface_form)) dazu('nagara')
      else if (['ても', 'でも', 'たって', 'だって'].includes(t.surface_form)) dazu('temo')
      else if (t.surface_form === 'も' && istTe(teil[i - 1])) dazu('temo')
      else if (t.pos_detail_1 === '副詞化') dazu('adverb')
    } else if (t.pos === '動詞') {
      if (['れる', 'られる'].includes(b)) dazu('passiv')
      else if (['せる', 'させる'].includes(b)) dazu('lassen')
      else if (['いる', '居る', 'てる', 'でる', 'とる'].includes(b)) dazu('gerade')
      else if (['ちゃう', 'じゃう', 'ちまう'].includes(b)) dazu('versehentlich')
      else if (['とく', 'どく'].includes(b)) dazu('vorab')
      else if (b === 'たがる') dazu('will')
    }
  })
  if (ganz.startsWith('かもしれ')) return f.filter((x) => x === 'hoeflich') // „vielleicht“, keine Verneinung
  if (/なさい$/.test(ganz)) return [...f, 'befehl']
  // なければならない ist „müssen“, nicht „nicht“
  if (/(なければ|なくては|なくちゃ|なきゃ)/.test(ganz) && /(なら|いけ)(ない|ませ|なか)|(なきゃ|なくちゃ|なければ)$/.test(ganz)) return [...f.filter((x) => !['nicht', 'ba', 'te'].includes(x)), 'muss']
  // 食べている: „て-Form“ sagt dann nichts Neues. Bei 食べても genauso.
  if (f.includes('gerade') || f.includes('temo')) return f.filter((x) => x !== 'te')
  return f
}

export function satzwoerter(kt: KToken[]): Satzwort[] {
  const out: Satzwort[] = []
  let start = 0
  for (let i = 1; i <= kt.length; i++) {
    if (i < kt.length && klebt(kt, i, start)) continue
    const teil = kt.slice(start, i)
    if (teil.length === 1 && zeichen(teil[0])) out.push({ n: 1, formen: [], satzzeichen: true })
    else {
      // Hauptwort: bei 電話しました ist das 電話する, sonst das erste beugbare Wort
      const kopf = teil[0]
      const suru = teil[1]?.basic_form === 'する' && kopf.pos === '名詞'
      const haupt = kopf.pos === '接頭詞' && teil[1] ? teil[1] : kopf
      const basis = suru ? kopf.surface_form + 'する' : haupt.basic_form !== '*' ? haupt.basic_form : haupt.surface_form
      const flektiert = suru || haupt.pos === '動詞' || haupt.pos === '形容詞' || haupt.pos === '助動詞'
      const ganz = teil.map((t) => t.surface_form).join('')
      out.push({ n: i - start, formen: formen(teil), ...(flektiert && basis !== ganz ? { grund: basis } : {}) })
    }
    start = i
  }
  return out
}
