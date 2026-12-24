#!/usr/bin/env python3
"""Build data.js and photos/ from a Strava account export.

    python3 -I tools/build.py <export.zip>

    export.zip ----+                     +--> data.js  (tracks, stats, reports)
    data/days.csv -+--> one record a day +
    transfers.csv -+                     +--> photos/  (resized, needs macOS sips)

Only rides of the trip are read. Nothing else in the export (contacts,
logins, privacy zones) is opened.
"""
import csv
import gzip
import io
import json
import math
import re
import subprocess
import sys
import tempfile
import zipfile
from datetime import date, datetime, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PHOTOS = ROOT / 'photos'
SPHERES = ROOT / 'spheres'
SMALL = ROOT / 'small'

FIRST, LAST = date(2018, 5, 20), date(2018, 8, 19)
# Day 1 was uploaded later as a placeholder route stamped 21 May: its line and
# distance stand, its clock (46 km/h) does not.
PLACEHOLDER = 'activities/1712344550.gpx.gz'

STEP_KM = 0.2          # spacing of the points kept
BREAK_KM = 4.6         # a longer jump is a transfer or a dead recording
STRAY_POINTS = 5       # a piece this short beside a jump is a GPS error
TRIM_KM = 0.3          # cut from both ends of a day: hides where Wil slept
MOVING_MS = 0.8        # slower than this counts as stopped
SMOOTH = 2             # points each side in the elevation and speed average
PHOTO_PX, SMALL_PX, PHOTO_QUALITY = 1100, 480, 60
SPHERE_PX, SPHERE_SMALL_PX = 2048, 1024   # the export's 360 photos are 2048 wide; sips would blow them up

# Columns by position: the header repeats some names.
WHEN, NAME, TEXT, FILE, KG = 1, 2, 4, 12, 13
ELAPSED, MOVING, METERS, CLIMB, TOP, WATTS, KCAL, MEDIA = 15, 16, 17, 20, 23, 33, 34, 102

POINT = re.compile(r'<trkpt lat="([-\d.]+)" lon="([-\d.]+)">(.*?)</trkpt>', re.S)
ELE = re.compile(r'<ele>([-\d.]+)')
TIME = re.compile(r'<time>([^<]+)')


def read_csv(path):
    with open(ROOT / 'data' / path, encoding='utf-8') as f:
        return list(csv.DictReader(f))


def read_journal():
    """{date: (title, text)} from data/journal/*.md, Wil's travel blog. On a riding
    day it replaces the Strava report."""
    out = {}
    for path in sorted((ROOT / 'data' / 'journal').glob('*.md')):
        title, text = path.read_text(encoding='utf-8').split('\n', 1)
        out[path.stem] = (title.lstrip('# ').strip(), text.strip())

    return out


def km(a, b):
    """Great-circle distance between two (lat, lon, ...) points."""
    la, lb = math.radians(a[0]), math.radians(b[0])
    dlon = math.radians(b[1] - a[1])
    h = math.sin((lb - la) / 2) ** 2 + math.cos(la) * math.cos(lb) * math.sin(dlon / 2) ** 2

    return 12742 * math.asin(math.sqrt(h))


def read_track(zf, name):
    """Points of one GPX file as (lat, lon, ele, seconds)."""
    raw = zf.read(name)
    if name.endswith('.gz'):
        raw = gzip.decompress(raw)

    points = []
    for lat, lon, rest in POINT.findall(raw.decode()):
        ele, when = ELE.search(rest), TIME.search(rest)
        height = float(ele[1]) if ele else (points[-1][2] if points else 0.0)
        sec = datetime.fromisoformat(when[1].replace('Z', '+00:00')).timestamp()
        points.append((float(lat), float(lon), height, sec))

    return points


def split(points):
    """Cut a track at its jumps and drop stray pieces."""
    pieces = [[points[0]]]
    for a, b in zip(points, points[1:]):
        if km(a, b) > BREAK_KM:
            pieces.append([])
        pieces[-1].append(b)

    return [p for p in pieces if len(p) > STRAY_POINTS]


def trim(points):
    """Drop points within TRIM_KM along the track from its start."""
    gone = 0.0
    for i in range(1, len(points)):
        gone += km(points[i - 1], points[i])
        if gone >= TRIM_KM:
            return points[i:]

    return points


def thin(points):
    """One (lat, lon, ele, km/h) about every STEP_KM."""
    out, dist, moving = [(*points[0][:3], 0)], 0.0, 0.0
    for a, b in zip(points, points[1:]):
        d, dt = km(a, b), b[3] - a[3]
        dist += d
        if dt > 0 and d * 1000 / dt > MOVING_MS:
            moving += dt
        if dist < STEP_KM:
            continue
        out.append((*b[:3], dist / moving * 3600 if moving else 0))
        dist = moving = 0.0

    return out


def smooth(values):
    out = []
    for i in range(len(values)):
        near = values[max(0, i - SMOOTH):i + SMOOTH + 1]
        out.append(sum(near) / len(near))

    return out


def deltas(values):
    """[5, 7, 6] -> [5, 2, -1]: shorter in the file."""
    ints = [round(v) for v in values]

    return ints[:1] + [b - a for a, b in zip(ints, ints[1:])]


def pack(pieces):
    """Delta-coded columns; `cuts` are the indexes where a new piece starts."""
    cuts, rows, ele, speed = [], [], [], []
    for piece in pieces:
        if rows:
            cuts.append(len(rows))
        rows += piece
        ele += smooth([p[2] for p in piece])
        speed += smooth([p[3] for p in piece])

    return {'x': deltas([p[1] * 1e5 for p in rows]), 'y': deltas([p[0] * 1e5 for p in rows]),
            'z': deltas(ele), 'v': deltas(speed), 'cuts': cuts}


def skipped(code, skips):
    return any(s['first'] <= code <= s['last'] for s in skips)


def shrink(source, target, size, turn=0):
    if target.exists():
        return
    subprocess.run(['sips', '-Z', str(size), *(['-r', str(turn)] if turn else []), '-s', 'format', 'jpeg',
                    '-s', 'formatOptions', str(PHOTO_QUALITY), str(source), '--out', str(target)], check=True, capture_output=True)


def strava_spheres():
    """{code: degrees to turn} for the export's 360 photos, listed by hand in strava_spheres.csv.
    Exactly 2:1 is not enough: some flat panoramas are 2:1 too."""
    return {r['code']: int(r['turn'] or 0) for r in read_csv('strava_spheres.csv')}


def km_at(points, test):
    """Recorded km at the point where test(point) is smallest."""
    dist, best = 0.0, (math.inf, 0.0)
    for i, p in enumerate(points):
        step = km(points[i - 1], p) if i else 0
        dist += step if step < BREAK_KM else 0
        best = min(best, (test(p), dist))

    return best[1]


def place_photos(codes, points, length):
    """[(km, place)] for a day's photos. Strava strips the GPS from photos, so:
    an exact time, else a place Wil's photo shows, else spread along the day in
    album order (place None: approximate)."""
    times = {t['photo']: datetime.fromisoformat(t['utc'].replace('Z', '+00:00')).timestamp() for t in read_csv('photo_times.csv')}
    known = read_csv('photo_places.csv')
    out = []
    for i, code in enumerate(codes):
        spot = next((k for k in known if k['first'] <= code <= k['last']), None)
        if code in times:
            out.append((km_at(points, lambda p: abs(p[3] - times[code])), ''))
        elif not spot:
            out.append((length * (i + 0.5) / len(codes), None))
        elif spot['at'] in ('start', 'end'):
            out.append((0 if spot['at'] == 'start' else length, spot['place']))
        else:
            target = tuple(map(float, spot['at'].split()))
            out.append((km_at(points, lambda p: km(p, target)), spot['place']))

    return [(round(min(length, k), 1), place) for k, place in out]


def add_media(days):
    """Append data/media.csv (made by tools/media.py) to each ride's photos.
    One taken on a day off goes with the ride before it and carries its own day
    number `n`. `mark`: the moment of the trip. `film`: shot while riding. `lapse`: one of a series taken every minute."""
    for m in read_csv('media.csv'):
        day, points = next((d, p) for d, p in reversed(days) if d['date'] <= m['date'])
        when = datetime.fromisoformat(m['utc'].replace('Z', '+00:00')).timestamp()
        extra = {'time': m['time']}
        if m['kind'] != 'photo':
            extra['kind'] = m['kind']
        if m['lapse']:
            extra['lapse'] = 1
        if m['moving']:
            extra['film'] = 1
            extra['secs'] = int(m['secs'])
        if m['mark']:
            extra['mark'] = m['mark']
        riding = day['date'] == m['date']
        if not riding:
            extra['n'] = (date.fromisoformat(m['date']) - FIRST).days + 1
        dist, place = km_at(points, lambda p: abs(p[3] - when)) if riding else day['km'], ''
        # A picture without a clock: `at` is its km, or the 'lat lon' it shows.
        if m['at'] and ' ' in m['at']:
            spot = tuple(map(float, m['at'].split()))
            dist = km_at(points, lambda p: km(p, spot))
        elif m['at']:
            dist, place = float(m['at']), None
        day['photos'].append([f"{m['code']}.jpg", m['caption'], round(min(day['km'], dist), 1), place, extra])


def save_photos(zf, names, day):
    """Resize a day's photos. Returns [(file, original name)]."""
    have, skips, saved, spheres = set(zf.namelist()), read_csv('photos_skip.csv'), [], strava_spheres()
    for i, name in enumerate([n for n in names if n in have], 1):
        code = f'{day:%m%d}-{i:02d}'
        target = PHOTOS / f'{code}.jpg'
        if skipped(code, skips):
            target.unlink(missing_ok=True)
            (SMALL / target.name).unlink(missing_ok=True)
            continue
        saved.append((target.name, name))
        if code in spheres:   # a 360 photo: full size in spheres/, its preview in small/, as tools/media.py makes them
            target.unlink(missing_ok=True)
            with tempfile.NamedTemporaryFile(suffix='.jpg') as tmp:
                tmp.write(zf.read(name))
                tmp.flush()
                shrink(tmp.name, SPHERES / target.name, SPHERE_PX, spheres[code])
            shrink(SPHERES / target.name, SMALL / target.name, SPHERE_SMALL_PX)
            continue
        if not target.exists():
            with tempfile.NamedTemporaryFile(suffix='.jpg') as tmp:
                tmp.write(zf.read(name))
                tmp.flush()
                shrink(tmp.name, target, PHOTO_PX)
        shrink(target, SMALL / target.name, SMALL_PX)

    return saved


def trip_rides(zf):
    """{date: row}. Every trip ride starts and ends on one local date."""
    rows = csv.reader(io.StringIO(zf.read('activities.csv').decode()))
    next(rows)
    rides = {}
    for row in rows:
        day = datetime.strptime(row[WHEN], '%b %d, %Y, %I:%M:%S %p').date()
        if row[FILE] == PLACEHOLDER:
            day = FIRST
        if FIRST <= day <= LAST:
            assert day not in rides, f'two rides on {day}'
            rides[day] = row

    return rides


def cut(text, day, cuts):
    """Remove passages Wil chose not to publish, each from `start` to `end`."""
    for c in cuts:
        if c['date'] != day.isoformat():
            continue
        passage = re.compile(re.escape(c['start']) + '.*?' + re.escape(c['end']), re.S)
        text, count = passage.subn(lambda _: c['put'], text)
        assert count == 1, f"{count} matches for the cut '{c['start']}' on {day}"

    return text.strip()


def build_day(zf, row, info, captions, cuts, journal):
    day = date.fromisoformat(info['date'])
    text = journal[info['date']][1] if info['date'] in journal else cut(row[TEXT], day, cuts)
    assert info['quote'] in text, f'quote not in the report of {day}'

    points = read_track(zf, row[FILE])
    pieces = split(points)
    pieces[0] = trim(pieces[0])
    pieces[-1] = trim(pieces[-1][::-1])[::-1]
    photos = save_photos(zf, [m for m in row[MEDIA].split('|') if m], day)
    timed = row[FILE] != PLACEHOLDER
    length = round(float(row[METERS]) / 1000, 1)
    spots = place_photos([f[:-4] for f, _ in photos], points, length)

    own = {c['photo']: c['caption'] for c in read_csv('captions.csv')}
    spheres = strava_spheres()

    record = {
        'n': (day - FIRST).days + 1, 'date': info['date'], 'title': row[NAME].strip(), 'text': text,
        'from': info['from'], 'to': info['to'],
        'quote': info['quote'], 'quoteKm': float(info['quote_km']) if info['quote_km'] else None,
        'lands': [[float(b['km']), b['country']] for b in read_csv('borders.csv') if b['date'] == info['date']],
        'km': length, 'up': round(float(row[CLIMB])),
        'top': round(float(row[TOP])), 'kg': float(row[KG]),
        'hours': round(float(row[MOVING]) / 3600, 2) if timed else None,
        'out': round(float(row[ELAPSED]) / 3600, 2) if timed else None,
        'watts': round(float(row[WATTS])) if timed else None, 'kcal': round(float(row[KCAL])) if timed else None,
        # a photo of the day, or one from another day as 0605-01
        'lead': f"{info['photo'] if '-' in info['photo'] else format(day, '%m%d-') + info['photo']}.jpg" if info['photo'] else '',
        # file, caption, km, place: '' from the exact time, None approximate.
        # add_media() adds a fifth item: {time, kind, lapse, n}
        'photos': [[f, own.get(f[:-4]) or captions.get(name, ''), *spot, *([{'kind': 'sphere'}] if f[:-4] in spheres else [])]
                   for (f, name), spot in zip(photos, spots)],
        'track': pack([thin(p) for p in pieces]),
    }

    return record, points


def main():
    PHOTOS.mkdir(exist_ok=True)
    SMALL.mkdir(exist_ok=True)
    with zipfile.ZipFile(sys.argv[1]) as zf:
        rides = trip_rides(zf)
        infos = read_csv('days.csv')
        missing = set(rides) ^ {date.fromisoformat(i['date']) for i in infos}
        assert not missing, f'days.csv and the export differ: {sorted(missing)}'
        # Kept beside the export, because it quotes what it removes.
        cuts = read_csv(Path(sys.argv[1]).resolve().parent / 'report_cuts.csv')
        captions = dict(r[:2] for r in csv.reader(io.StringIO(zf.read('media.csv').decode())))
        journal = read_journal()
        days = [build_day(zf, rides[date.fromisoformat(i['date'])], i, captions, cuts, journal) for i in infos]

    add_media(days)
    days = [d for d, _ in days]

    ridden = {d['date'] for d in days}
    rests = [{'n': (date.fromisoformat(d) - FIRST).days + 1, 'date': d, 'title': t, 'text': x} for d, (t, x) in journal.items() if d not in ridden]
    data = {'rests': rests, 'first': FIRST.isoformat(), 'length': (LAST - FIRST + timedelta(1)).days,
            'days': days, 'transfers': read_csv('transfers.csv'), 'nights': read_csv('nights.csv')}
    out = json.dumps(data, ensure_ascii=False, separators=(',', ':'))
    (ROOT / 'data.js').write_text(f'var TRIP = {out};\n', encoding='utf-8')

    print(f"{len(days)} rides, {sum(d['km'] for d in days):.0f} km, {sum(d['up'] for d in days)} m up, "
          f"{sum(len(d['photos']) for d in days)} photos, data.js {len(out) // 1024} KB")


if __name__ == '__main__':
    main()
