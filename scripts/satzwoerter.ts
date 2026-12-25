/**
 * Baut public/data/satzwoerter.json: welche Tokens im Satz ein antippbares Wort sind, was es dort heißt und welche Form es hat.
 *
 *   npm run data:woerter            prüft und baut
 *   npm run data:woerter -- fehlt   listet Sätze ohne Bedeutungen (Vorlage für scripts/manual/satzwoerter.tsv)
 *
 * Die Bedeutungen stehen in scripts/manual/satzwoerter.tsv, je Satz eine Zeile:
 * Satz-ID <Tab> Wort|Wort|… <Tab> Bedeutung|Bedeutung|…
 * Die Wörter dienen nur der Kontrolle: Ändert sich ein Satz, fällt die Zeile hier auf.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { SatzwoerterDaten, Sentence, WortEintrag } from '../src/types'
import { buildTokenizer } from './lib/nlp'
import { satzwoerter } from './lib/satzwoerter'

const wurzel = join(import.meta.dirname, '..')
const lies = (p: string) => readFileSync(join(wurzel, p), 'utf8')

async function main() {
  const saetze = JSON.parse(lies('public/data/sentences.json')) as Sentence[]
  const bedeutungen = new Map(lies('scripts/manual/satzwoerter.tsv').split('\n').filter(Boolean).map((z) => {
    const [id, woerter, de] = z.split('\t')
    return [id, { woerter, de: de.split('|') }] as const
  }))
  const tk = await buildTokenizer()
  const daten: SatzwoerterDaten = {}
  const fehler: string[] = [], fehlt: string[] = []
  for (const s of saetze) {
    const kt = tk.tokenize(s.ja)
    if (kt.map((t) => t.surface_form).join('|') !== s.tokens.map((t) => t.s).join('|')) { fehler.push(`${s.id}: Tokens passen nicht zu sentences.json`); continue }
    let i = 0
    const teile = satzwoerter(kt).map((w) => { const t = kt.slice(i, i + w.n).map((x) => x.surface_form).join(''); i += w.n; return { ...w, t } })
    const woerter = teile.filter((w) => !w.satzzeichen).map((w) => w.t)
    const b = bedeutungen.get(s.id)
    if (!b) { fehlt.push(`${s.id}\t${woerter.join('|')}\t${s.de}`); continue }
    if (b.woerter !== woerter.join('|')) { fehler.push(`${s.id}: Wörter haben sich geändert: ${b.woerter} → ${woerter.join('|')}`); continue }
    if (b.de.length !== woerter.length || b.de.some((x) => !x.trim())) { fehler.push(`${s.id}: ${woerter.length} Wörter, ${b.de.length} Bedeutungen`); continue }
    let k = 0
    daten[s.id] = teile.map((w): WortEintrag => {
      if (w.satzzeichen) return [w.n]
      const de = b.de[k++].trim()
      return w.formen.length ? [w.n, de, w.grund ?? '', w.formen.join(' ')] : w.grund ? [w.n, de, w.grund] : [w.n, de]
    })
  }
  if (process.argv.includes('fehlt')) { console.log(fehlt.join('\n')); return }
  for (const f of fehler) console.error('FEHLER', f)
  if (fehler.length || fehlt.length) { console.error(`${fehler.length} Fehler, ${fehlt.length} Sätze ohne Bedeutungen`); process.exitCode = 1 }
  const text = `{\n${Object.entries(daten).map(([id, e]) => `${JSON.stringify(id)}:${JSON.stringify(e)}`).join(',\n')}\n}\n`
  writeFileSync(join(wurzel, 'public/data/satzwoerter.json'), text)
  console.log(`${Object.keys(daten).length} Sätze, ${Object.values(daten).flat().filter((e) => e[1]).length} Wörter, ${(text.length / 1024).toFixed(0)} KB`)
}

void main()
