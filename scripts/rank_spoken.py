"""
Japanisch-Sprint: Rangliste der wichtigsten Wörter der gesprochenen Alltagssprache.

Mischt zwei Häufigkeitsquellen (beide CC BY-SA 4.0, siehe SOURCES.md):
  - OpenSubtitles 2016 (Film- und Serien-Untertitel) via hermitdave/FrequencyWords → gesprochene Sprache
  - wordfreq (Robyn Speer; Untertitel, Wikipedia, Web, Twitter, Reddit) → glättet Ausreißer der Untertitel
Gezählt wird pro JMdict-Eintrag über alle Beugungsformen (食べ, 食べた → 食べる).

Aufruf (einmalig, Ergebnis liegt im Repo):
  python3 -m venv .venv && .venv/bin/pip install wordfreq
  .venv/bin/python scripts/rank_spoken.py [Anzahl neue Wörter, Standard 2000]
Rohdaten: scripts/raw/opensub-ja-50k.txt und scripts/raw/jmdict-all/ (npm run data:download).
Ausgabe:
  scripts/manual/sprint-rank.json  – Wort-ID → Rang (für die Lernreihenfolge, auch bestehende Wörter)
  scripts/work/sprint-candidates.json – neue Kandidaten in Reihenfolge (Grundlage für scripts/manual/sprint-*.json)
"""
import json
import math
import sys
from collections import defaultdict
from pathlib import Path

from wordfreq import get_frequency_dict

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / 'scripts/raw'
N_NEW = int(sys.argv[1]) if len(sys.argv) > 1 else 2000

# ---------- Quellen ----------
subs: dict[str, int] = {}
for line in (RAW / 'opensub-ja-50k.txt').read_text(encoding='utf8').splitlines():
    parts = line.split()
    if len(parts) == 2:
        subs[parts[0]] = subs.get(parts[0], 0) + int(parts[1])
subs_total = sum(subs.values())
wf = get_frequency_dict('ja')

jm = json.loads((RAW / 'jmdict-all/jmdict-all-3.6.2.json').read_text(encoding='utf8'))['words']
existing = json.loads((ROOT / 'public/data/words.json').read_text(encoding='utf8'))
exist_ids = {w['id'][1:] for w in existing}
lemma_cfg = json.loads((ROOT / 'scripts/manual/lemmas.json').read_text(encoding='utf8'))
skip = set(lemma_cfg['skip'])

# ---------- Beugungsformen ----------
ROWS = {
    'u': 'うわいえお', 'k': 'くかきけこ', 'g': 'ぐがぎげご', 's': 'すさしせそ', 't': 'つたちてと',
    'n': 'ぬなにねの', 'b': 'ぶばびべぼ', 'm': 'むまみめも', 'r': 'るらりれろ',
}
ONBIN = {'u': 'っ', 't': 'っ', 'r': 'っ', 'n': 'ん', 'b': 'ん', 'm': 'ん', 'k': 'い', 'g': 'い', 's': 'し'}


def forms(lemma: str, pos: list[str]) -> set[str]:
    f = {lemma}
    p = next((x for x in pos if x.startswith(('v5', 'v1', 'vk', 'vs-i', 'adj-i', 'adj-ix'))), '')
    stem = lemma[:-1]
    if p.startswith('v5') and len(lemma) >= 2:
        row = p[2] if len(p) > 2 else ''
        if p == 'v5k-s':
            f |= {stem + 'き', stem + 'か', stem + 'け', stem + 'こ', stem + 'っ', stem}
        elif p == 'v5aru':
            f |= {stem + 'い', stem + 'ら', stem + 'れ', stem + 'っ', stem}
        elif p == 'v5r-i':
            f |= {stem + 'り', stem + 'れ', stem + 'ろ', stem + 'っ', stem}
        elif row in ROWS:
            r = ROWS[row]
            f |= {stem + r[1], stem + r[2], stem + r[3], stem + r[4], stem + ONBIN[row], stem}
    elif p.startswith('v1'):
        f |= {stem, stem + 'れ', stem + 'ろ', stem + 'よ'}
    elif p == 'vk':
        f |= {'来', '来る', '来れ', '来い', 'き', 'こ', 'くれ', 'こい'} if lemma.startswith(('来', 'く')) else set()
    elif p == 'vs-i':
        f |= {stem + 'し', stem + 'さ', stem + 'せ', stem + 'すれ', stem + 'しろ'} if lemma.endswith('する') else set()
    elif p in ('adj-i', 'adj-ix') and lemma.endswith('い'):
        if p == 'adj-ix':  # いい/良い → よく, よかっ
            base = lemma[:-2] if lemma.endswith('いい') else stem
            f |= {base + 'よく', base + 'よかっ', base + 'よけれ', base + 'よ'} if lemma.endswith('いい') else {stem + 'く', stem + 'かっ', stem + 'けれ', stem}
        else:
            f |= {stem + 'く', stem + 'かっ', stem + 'けれ', stem}
    return {x for x in f if x}


def is_kana(s: str) -> bool:
    return all('぀' <= c <= 'ヿ' or c == 'ー' for c in s)


FUNC = {'prt', 'aux', 'aux-v', 'aux-adj', 'suf', 'n-suf', 'pref', 'cop', 'cop-da', 'unc'}
BAD_MISC = {'arch', 'obs', 'rare', 'vulg', 'X', 'sens', 'obsc', 'dated', 'pn'}


def main_form(e) -> tuple[str, str] | None:
    """Schreibweise wie in der App (Kanji, außer das Wort wird üblicherweise in Kana geschrieben) + Lesung."""
    uk = not e['kanji'] or 'uk' in e['sense'][0]['misc']
    kanji = next((k for k in e['kanji'] if k['common'] and 'rK' not in k['tags'] and 'sK' not in k['tags']), None)
    kana = next((k for k in e['kana'] if k['common'] and 'sk' not in k['tags'] and 'rk' not in k['tags']), None) \
        or (e['kana'][0] if e['kana'] else None)
    if not kana:
        return None
    if uk or not kanji:
        return kana['text'], kana['text']
    reading = next((k['text'] for k in e['kana'] if k['common'] and
                    ('*' in k['appliesToKanji'] or kanji['text'] in k['appliesToKanji'])), kana['text'])
    return kanji['text'], reading


# Grammatik (wird im Satzbau geübt), keine Vokabeln
GRAMMAR = set('から けど けれど けれども たら なら ながら より とも なんて らしい たり まし がる たい そう だけ ので のに まで'
              ' ほど など しか ばかり くらい ぐらい って ってば かも かな かしら でしょう だろう ませ です ござる 様 さま'.split())

cands = []
for e in jm:
    common = any(k['common'] for k in e['kanji']) or any(k['common'] for k in e['kana'])
    if not common and e['id'] not in exist_ids:
        continue
    pos = [p for s in e['sense'][:2] for p in s['partOfSpeech']]
    all_pos = [p for s in e['sense'] for p in s['partOfSpeech']]
    mf = main_form(e)
    if not mf:
        continue
    surface, reading = mf
    if e['id'] not in exist_ids:
        if all(p in FUNC for p in all_pos):
            continue
        if set(e['sense'][0]['misc']) & BAD_MISC or 'num' in pos or \
                set(e['sense'][0]['partOfSpeech']) & {'suf', 'n-suf', 'pref', 'ctr'}:
            continue
        if surface in skip or reading in skip or any(c.isdigit() for c in surface):
            continue
        if is_kana(surface) and len(surface) < 2:
            continue
    if e['id'] not in exist_ids and surface in GRAMMAR:
        continue
    uk = is_kana(surface)
    # auch Kana-Wörter beanspruchen ihre Kanji-Schreibung (わかる ← 分かっ, 分か)
    written = [k['text'] for k in e['kanji'] if (k['common'] or not uk) and 'sK' not in k['tags'] and 'rK' not in k['tags']]
    kana_forms = [k['text'] for k in e['kana'] if k['common'] or k['text'] == surface] if uk else []
    fs, lemmas = set(), [surface] + written + kana_forms
    for lemma in lemmas:
        # Kana-Formen: keine Einzelzeichen; gebeugte Kana-Formen erst ab 3 Zeichen (sonst zählt か, かん … mit)
        fs |= {f for f in forms(lemma, pos) if not is_kana(f) or f in lemmas and len(f) >= 2 or len(f) >= 3}
    is_verb = any(p.startswith(('v5', 'v1', 'vk', 'vs-i', 'adj-i', 'adj-ix')) for p in pos)
    cands.append({'id': e['id'], 'surface': surface, 'reading': reading, 'pos': pos[:2], 'forms': fs,
                  'lemmas': set(lemmas), 'verb': is_verb, 'existing': e['id'] in exist_ids})

# Stämme von Verben/Adjektiven (言, 出, 教え …) zählen nicht für gleich geschriebene Nomen
# – umgekehrt zählt ein reiner Kanji-Stamm (力 aus 力む) nicht für das Verb, wenn es das Nomen 力 gibt.
def all_kanji(x: str) -> bool:
    return all('\u4e00' <= ch <= '\u9fff' or ch in '々ヶ' for ch in x)


verb_stems = {f for c in cands if c['verb'] for f in c['forms'] - c['lemmas']}
noun_surfaces = {c['surface'] for c in cands if not c['verb']}
for c in cands:
    if c['verb']:
        c['forms'] = {f for f in c['forms'] if f in c['lemmas'] or not (all_kanji(f) and f in noun_surfaces)}
    else:
        c['forms'] = {f for f in c['forms'] if f not in verb_stems or f == c['surface']}
# Formen bestehender Wörter gehören nur ihnen (分か → 分かる, nicht 分かつ; 下 → した, nicht 下る)
exist_forms = {f for c in cands if c['existing'] for f in c['forms']}
for c in cands:
    if not c['existing']:
        c['forms'] -= exist_forms
# Formen, die mehrere Einträge beanspruchen, werden geteilt (話 = 話す + 話)
claims = defaultdict(int)
for c in cands:
    for f in c['forms']:
        claims[f] += 1
# Bestehende Wörter haben Vorrang bei gleicher Schreibweise (上 = うえ, nicht じょう)
exist_surface = {c['surface'] for c in cands if c['existing']}

for c in cands:
    s = sum(subs.get(f, 0) / claims[f] for f in c['forms']) / subs_total
    w = sum(wf.get(f, 0.0) / claims[f] for f in c['forms'])
    if len(c['surface']) == 1 and not is_kana(c['surface']) and not c['existing']:
        s = min(s, w)  # Einzel-Kanji: Untertitel-Liste zerlegt unbekannte Wörter in Einzelzeichen → nur wordfreq trauen
    c['subs'] = s
    c['wf'] = w
    # Untertitel = gesprochene Sprache, wordfreq = breiter Alltag (damit nicht nur Krimi-Wortschatz); Boden für fehlende Werte
    c['score'] = 0.4 * math.log10(s + 2e-8) + 0.6 * math.log10(w + 2e-9)
    if not c['existing'] and c['surface'] in exist_surface:
        c['score'] -= 99  # andere Lesung eines Wortes, das schon im Kurs ist

cands.sort(key=lambda c: -c['score'])
# Dubletten (gleiche Schreibweise + Lesung) entfernen
seen, ranked = set(), []
for c in cands:
    if c['surface'] in seen and not c['existing']:
        continue
    seen.add(c['surface'])
    ranked.append(c)

rank = {f"w{c['id']}": i + 1 for i, c in enumerate(ranked)}
new = [c for c in ranked if not c['existing'] and c['score'] > -50][:N_NEW]
(ROOT / 'scripts/manual/sprint-rank.json').write_text(json.dumps(
    {k: v for k, v in rank.items() if v <= 12000 or k[1:] in exist_ids}, ensure_ascii=False), encoding='utf8')
(ROOT / 'scripts/work').mkdir(exist_ok=True)
(ROOT / 'scripts/work/sprint-candidates.json').write_text(json.dumps(
    [{'id': f"w{c['id']}", 'surface': c['surface'], 'reading': c['reading'], 'pos': c['pos'], 'rank': rank[f"w{c['id']}"]}
     for c in new], ensure_ascii=False, indent=0), encoding='utf8')

ex_ranks = sorted(rank[w['id']] for w in existing if w['id'] in rank)
print(f'{len(ranked)} Kandidaten, {len(new)} neue gewählt; bestehende Wörter: Median-Rang {ex_ranks[len(ex_ranks)//2]}, '
      f'fehlen in Rangliste: {sum(1 for w in existing if w["id"] not in rank)}')
print('Top 80 neu:', ' '.join(c['surface'] for c in new[:80]))
print('Rang 1000–1060 neu:', ' '.join(c['surface'] for c in new[1000:1060]))
print('Letzte 40 neu:', ' '.join(c['surface'] for c in new[-40:]))
print('Top 100 gesamt:', ' '.join(('*' if c['existing'] else '') + c['surface'] for c in ranked[:100]))
