import { beforeAll, describe, expect, it } from 'vitest'
import { buildTokenizer } from './lib/nlp'
import { satzwoerter } from './lib/satzwoerter'

let teile: (ja: string) => string[]
beforeAll(async () => {
  const tk = await buildTokenizer()
  teile = (ja) => {
    const kt = tk.tokenize(ja)
    let i = 0
    return satzwoerter(kt).map((w) => {
      const s = kt.slice(i, i + w.n).map((t) => t.surface_form).join('')
      i += w.n
      return w.satzzeichen ? '' : s + (w.formen.length ? `:${w.formen.join('+')}` : '')
    }).filter(Boolean)
  }
}, 30_000)

describe('Satz in antippbare Wörter teilen', () => {
  it.each([
    ['寿司と味噌汁を飲みます。', ['寿司', 'と', '味噌汁', 'を', '飲みます:hoeflich']],
    ['水を飲みたくなかった。', ['水', 'を', '飲みたくなかった:will+nicht+vergangen']],
    ['今、本を読んでいます。', ['今', '本', 'を', '読んでいます:gerade+hoeflich']],
    ['明日行かなければならない。', ['明日', '行かなければならない:muss']],
    ['これは本ではありません。', ['これ', 'は', '本', 'ではありません:hoeflich+nicht']],
    ['東京ではありません。', ['東京', 'ではありません:hoeflich+nicht']],
    ['東京では雨だ。', ['東京', 'で', 'は', '雨', 'だ']],
    ['何か食べたい？', ['何か', '食べたい:will']],
    ['これは何か。', ['これ', 'は', '何', 'か']],
    ['昨日電話しました。', ['昨日', '電話しました:hoeflich+vergangen']],
    ['来るかもしれない。', ['来る', 'かもしれない']],
    ['試してみる。', ['試して:te', 'みる']],
    ['静かな部屋で静かに話す。', ['静かな:na', '部屋', 'で', '静かに:adverb', '話す']],
    ['お寿司を三人で食べたら、楽しい。', ['お寿司', 'を', '三人', 'で', '食べたら:tara', '楽しい']],
    ['飲んだ。', ['飲んだ:vergangen']],
    ['これは芸術なの？', ['これ', 'は', '芸術', 'なの']],
    ['昔々、神々がいた。', ['昔々', '神々', 'が', 'いた:vergangen']],
    ['写真を撮っていただけませんか？', ['写真', 'を', '撮って:te', 'いただけません:hoeflich+nicht', 'か']],
  ])('%s', (ja, soll) => { expect(teile(ja)).toEqual(soll) })
})
