#!/usr/bin/env python3
"""Build data-sr.js: the reports in Serbian.

    python3 tools/build_sr.py

    data/sr/*.md ----+
    data.js ---------+--> checks --> data-sr.js  {date: [title, text]}
    i18n-sr.js ------+

Fails when a report, quote, caption, place or transfer has no Serbian, or when a
quote isn't in that day's Serbian report.
"""
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
# Names that stay as they are: no usual Serbian name, or the same in both.
SAME = re.compile(r"Kosovo|Vladičin Han|Fushë-Arrëz|Dobra Voda|Dubrovnik|Neum|Brela|Split|Tisno|Gračac|Smiljan|Perušić|Slunj|Samobor|Ptuj|"
                  r"Zalalövő|Bratislava|Grein|Passau|Regensburg|Neuburg an der Donau|Schorndorf|Rastatt|Nancy|Vitry-le-François|Boufféré|"
                  r"Noirmoutier(-en-l'Île)?|Nantes|Mayenne|Ouistreham|London|St Anthony|Flower's Cove|Port au Choix|Rocky Harbour|Corner Brook|"
                  r"St George's|Port aux Basques|Whycocomagh|North Sydney|Port Hawkesbury|New Glasgow|Granville Ferry|Yarmouth|Digby|Portland|"
                  r"Boston|Groton|Westbury|Trenton|Jersey City|Havre de Grace|Rockville|Omiš|Blois|L'Anse aux Meadows")


def read_js(name):
    text = (ROOT / name).read_text(encoding='utf-8')
    body = text[text.index('{', text.index('=')):text.rindex('}') + 1]

    return json.loads(re.sub(r'^\s*//.*$', '', body, flags=re.M))


def read_reports():
    out = {}
    for path in sorted((ROOT / 'data' / 'sr').glob('*.md')):
        title, _, text = path.read_text(encoding='utf-8').partition('\n')
        out[path.stem] = [title.lstrip('# ').strip(), text.strip()]

    return out


def missing(trip, words, reports):
    """Everything in the trip that would show in English."""
    pages = trip['days'] + trip['rests']
    gaps = [f"report {d['date']}" for d in pages if d['date'] not in reports or bool(d['text']) != bool(reports[d['date']][1])]
    used = {t['text'] for t in trip['transfers']} | {n['name'] for n in trip['nights']}
    for d in trip['days']:
        used |= {d['from'], d['to'], d['quote']} | {name for _, name in d['lands']}
        for p in d['photos']:
            used |= {p[1], p[3] or '', (p[4].get('mark', '') if len(p) > 4 else '')}
        if d['quote'] and words.get(d['quote'], '\0').lower() not in reports[d['date']][1].lower():
            gaps.append(f"quote of {d['date']} is not in its report")

    return gaps + sorted(u for u in used if u and u not in words and not SAME.fullmatch(u))


def main():
    reports = read_reports()
    gaps = missing(read_js('data.js'), read_js('i18n-sr.js'), reports)
    assert not gaps, 'No Serbian for:\n' + '\n'.join(gaps)
    out = json.dumps(reports, ensure_ascii=False, separators=(',', ':'))
    (ROOT / 'data-sr.js').write_text(f'var TRIP_SR = {out};\n', encoding='utf-8')

    print(f'{len(reports)} reports, data-sr.js {len(out.encode()) // 1024} KB')


if __name__ == '__main__':
    main()
