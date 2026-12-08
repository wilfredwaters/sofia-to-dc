#!/usr/bin/env python3
"""Shrink the photos, 360 photos and videos that data/media.csv picks.

    python3 -I tools/media.py <folder with the originals> <compiled shrink.swift>

    original --+--> photos/ or spheres/  full view
               +--> clips/               short cut of a video
               +--> small/               preview, for playback

Files that exist are kept. Run tools/build.py afterwards.
"""
import csv
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PHOTO, SPHERE, CLIP, SPHERE_CLIP = 'photo', 'sphere', 'clip', 'sphere clip'

# kind: (folder, command, longest side, then quality, or megabits a second and sound gain)
FULL = {
    PHOTO: ('photos', 'still', 1100, 0.6),
    SPHERE: ('spheres', 'still', 4096, 0.4),        # 4096: the most every phone can draw
    CLIP: ('clips', 'clip', 1280, 2.5, 15),        # the phone recorded almost no sound
    SPHERE_CLIP: ('clips', 'clip', 2880, 3.5, 1),
}
SMALL_PX = {PHOTO: 480, SPHERE: 1024, CLIP: 480, SPHERE_CLIP: 1024}
SMALL_QUALITY = 0.55
JOBS = 4


def shrink(tool, *args):
    subprocess.run([tool, *map(str, args)], check=True)


def make(row, source, tool):
    folder, command, *settings = FULL[row['kind']]
    video = command == 'clip'
    full = ROOT / folder / f"{row['code']}.{'mp4' if video else 'jpg'}"
    small = ROOT / 'small' / f"{row['code']}.jpg"
    if not full.exists():
        cut = [row['start'], row['secs']] if video else []
        shrink(tool, command, source / row['file'], full, *settings, *cut)
    if not small.exists():
        shrink(tool, 'frame' if video else 'still', full if video else source / row['file'], small, SMALL_PX[row['kind']], SMALL_QUALITY)


def main():
    source, tool = Path(sys.argv[1]), sys.argv[2]
    for folder in ('photos', 'spheres', 'clips', 'small'):
        (ROOT / folder).mkdir(exist_ok=True)
    with open(ROOT / 'data' / 'media.csv', encoding='utf-8') as f:
        rows = list(csv.DictReader(f))
    with ThreadPoolExecutor(JOBS) as pool:
        list(pool.map(lambda row: make(row, source, tool), rows))
    # AVFoundation leaves its temporary files behind.
    for left in (ROOT / 'clips').glob('*.mp4.sb-*'):
        left.unlink()
    print(len(rows), 'files')


if __name__ == '__main__':
    main()
