# Sofia to Washington DC by Bicycle

Day-by-day 3D replay of a 2018 ride: 92 days, 17 countries, 6,712 recorded km,
with the daily reports, photos, effort and trends.

    Strava export + data/*.csv --> tools/build.py --> data.js, photos/, small/

    python3 -I tools/build.py <export.zip>

- `data/days.csv`: places, quotes, their photos, and the km where each shows.
- `data/nights.csv`: nights not spent where the day's ride ended.
- `data/borders.csv`: border crossings, from `tools/borders.js`.
- `data/transfers.csv`: ferries, trains, flights, a lift, and unrecorded riding.
- `data/photo_times.csv`, `data/photo_places.csv`: where photos were taken, when
  known. The rest are spread along the day.
- `views.js`: where the camera stands so no hill hides the route. Rerun `tools/views.js`
  after changing tracks, videos or cameras.
- `data/journal/`: travel blog entries, one file a day. They replace the Strava report.
  `data/captions.csv`: captions from the blog.
- `data/photos_skip.csv`: photos left out.
- `data/media.csv`: 360 photos, videos and others from Google Photos. `tools/media.py`
  and `tools/shrink.swift` turn the originals into `spheres/`, `clips/` and `small/`.
- The export is private and stays out of this repo, with `report_cuts.csv`
  beside it: passages left out of the reports.

    trip.js (model) --> map.js (MapLibre), mini.js, float.js, charts.js --> app.js (page)

Links: `#2018-05-27` opens a day, `#2018-05-27/ride/40` its replay at km 40.

"Take the tour" walks through each control (`tour.js`, shared by every GIS
for Equity app; steps in `tour-steps.js`).

## Serbian

`?lang=sr`, or the blue button. Latin script. Plain links, the homepage's included, open in English.

    data/sr/*.md + i18n-sr.js --> tools/build_sr.py (checks) --> data-sr.js

- `data/sr/`: the reports, one file a day, title on the first line. Run
  `python3 tools/build_sr.py` after editing one. It fails if anything has no Serbian,
  or a quote isn't in its report.
- `i18n-sr.js`: everything else, as `"English": "Serbian"`.
- `i18n.js`: `tr('English')` gives the Serbian. New text in the code goes through it.
