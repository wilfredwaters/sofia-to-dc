// Works out where the ride crosses each border: writes data/borders.csv.
//
//     node tools/borders.js
//
// Reads data.js and Natural Earth 1:10m countries (world-atlas, kept in
// memory). Run it again only if the tracks change, then run build.py.
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const ATLAS = 'https://cdn.jsdelivr.net/npm/world-atlas@2.0.2/countries-10m.json';
const NAMES = {'Macedonia':'North Macedonia', 'Bosnia and Herz.':'Bosnia and Herzegovina', 'United States of America':'United States'};
const LEAST_KM = 2;     // shorter visits are noise along a border river

// TopoJSON arcs to [{name, rings, box}]
function countries(topo){
  const {scale, translate} = topo.transform;
  const arcs = topo.arcs.map(arc => {
    let x = 0, y = 0;
    return arc.map(p => [(x += p[0]) * scale[0] + translate[0], (y += p[1]) * scale[1] + translate[1]]);
  });
  const ring = ids => ids.flatMap(i => i < 0 ? arcs[~i].slice().reverse() : arcs[i]);

  return topo.objects.countries.geometries.filter(g => g.arcs).flatMap(g => {
    const polygons = g.type === 'Polygon' ? [g.arcs] : g.arcs;
    return polygons.map(p => {
      const rings = p.map(ring), box = [180, 90, -180, -90];
      rings[0].forEach(([x, y]) => { box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y); });
      return {name:NAMES[g.properties.name] || g.properties.name, rings, box};
    });
  });
}

function inside([x, y], ring){
  let odd = false;
  for(let i = 0, j = ring.length - 1; i < ring.length; j = i++){
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi){ odd = !odd; }
  }
  return odd;
}

function countryAt(p, shapes){
  const hit = shapes.find(s => p[0] >= s.box[0] && p[0] <= s.box[2] && p[1] >= s.box[1] && p[1] <= s.box[3]
    && s.rings.filter(r => inside(p, r)).length % 2 === 1);
  return hit ? hit.name : null;
}

// Natural Earth is a few km off along the Danube. These days follow Wil's
// report (7 km into Slovakia) and the border at Achleiten, below Passau.
const FIXES = {
  '2018-06-14':[{km:0, name:'Hungary'}, {km:173, name:'Slovakia'}],
  '2018-06-15':[{km:0, name:'Slovakia'}],
  '2018-06-25':[{km:0, name:'Austria'}, {km:142, name:'Germany'}]
};

// One day as [{km, name}]: where each country starts. Points at sea keep the last country.
function crossings(day, shapes){
  let x = 0, y = 0, runs = [];
  const count = day.track.x.length;
  day.track.x.forEach((dx, k) => {
    x += dx;
    y += day.track.y[k];
    const name = countryAt([x / 1e5, y / 1e5], shapes), km = k / (count - 1) * day.km;
    if(name && (!runs.length || runs[runs.length - 1].name !== name)){ runs.push({km, name}); }
  });
  runs = runs.filter((r, k) => (k + 1 < runs.length ? runs[k + 1].km : day.km) - r.km >= Math.min(LEAST_KM, day.km / 2));
  return runs.filter((r, k) => !k || runs[k - 1].name !== r.name);
}

async function main(){
  const trip = JSON.parse(fs.readFileSync(path.join(ROOT, 'data.js'), 'utf8').replace('var TRIP = ', '').replace(/;\s*$/, ''));
  const shapes = countries(await (await fetch(ATLAS)).json()), rows = ['date,km,country'];
  trip.days.forEach(day => (FIXES[day.date] || crossings(day, shapes)).forEach((r, k) => rows.push(`${day.date},${k ? r.km.toFixed(1) : 0},${r.name}`)));
  fs.writeFileSync(path.join(ROOT, 'data', 'borders.csv'), rows.join('\n') + '\n');
}
main();
