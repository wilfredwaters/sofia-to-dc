#!/usr/bin/env node
// Where the camera stands, so that no hill hides the rider. Writes views.js.
//
//   node tools/views.js <folder for elevation tiles>      run after build.py
//
//        camera *
//                 \   line of sight       A hill that rises above the line
//             /\   \                      hides the rider: try another side,
//        ____/  \___* rider               then look down more steeply.
//
// Each view is a bearing and the steepest hill on that side, in degrees. From the
// hill, trip.js works out how steeply to look down. Heights count three times,
// the middle of what the map offers. Elevation: AWS Terrain Tiles.
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const ROOT = path.join(__dirname, '..'), STORE = process.argv[2];
const TILES = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/';

const DEG = Math.PI / 180, KM_LAT = 111.2, TILE_PX = 256, TALL = 3, SIDES = 24, TURN = 360 / SIDES;
const MAP_PX = 700, WORLD_M = 78271.5;       // map height assumed; meters a pixel at zoom 0
const MARGIN = 7;              // degrees clear of the hill wanted
const HIDDEN = 1, ASIDE = 0.03;               // cost of a degree hidden, and of a degree off the road ahead
const SAMPLES = 26, SPREAD = [[0, 1], [-14, 0.5], [14, 0.5]];   // rays to the camera: degrees aside, weight

// zoom and pitch as in app.js. step: km between views. look: km of road that should show.
// swing: cost of a degree turned since the last view. smooth: neighbors averaged each side.
const CAMS = {
  tour:{zoom:9, pitch:66, step:5, look:25, dem:9, swing:0.5, smooth:4},
  ride:{zoom:12.2, pitch:62, step:1, look:1.6, dem:11, swing:0.9, smooth:5}
};

// ---- Elevation ----

function png(buffer){
  const parts = [];
  let at = 8, width = 0, height = 0, bytes = 3;
  while(at < buffer.length){
    const size = buffer.readUInt32BE(at), type = buffer.toString('latin1', at + 4, at + 8), body = buffer.subarray(at + 8, at + 8 + size);
    if(type === 'IHDR'){ width = body.readUInt32BE(0); height = body.readUInt32BE(4); bytes = body[9] === 6 ? 4 : 3; }
    if(type === 'IDAT'){ parts.push(body); }
    at += size + 12;
  }
  const raw = zlib.inflateSync(Buffer.concat(parts)), row = width * bytes, px = Buffer.alloc(row * height);
  for(let y = 0; y < height; y++){
    const filter = raw[y * (row + 1)];
    for(let x = 0; x < row; x++){
      const a = x >= bytes ? px[y * row + x - bytes] : 0, b = y ? px[(y - 1) * row + x] : 0, c = x >= bytes && y ? px[(y - 1) * row + x - bytes] : 0;
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      const guess = [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][filter];
      px[y * row + x] = raw[y * (row + 1) + 1 + x] + guess;
    }
  }
  const out = new Float32Array(width * height);
  for(let i = 0; i < out.length; i++){ out[i] = px[i * bytes] * 256 + px[i * bytes + 1] + px[i * bytes + 2] / 256 - 32768; }
  return out;
}

const tiles = new Map(), wanted = new Set();
function pixel(p, z){
  const n = 2 ** z, s = Math.sin(p[1] * DEG);
  return [(p[0] + 180) / 360 * n * TILE_PX, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n * TILE_PX];
}

// Sea counts as 0. The first pass only notes which tiles are needed.
function cell(x, y, z){
  const key = `${z}/${Math.floor(x / TILE_PX)}/${Math.floor(y / TILE_PX)}`, tile = tiles.get(key);
  if(!tile){ wanted.add(key); return 0; }
  return Math.max(0, tile[(y % TILE_PX) * TILE_PX + x % TILE_PX]);
}
// Between cells, or the steps from one to the next look like cliffs up close.
function height(p, z){
  const [x, y] = pixel(p, z).map(v => v - 0.5), i = Math.floor(x), j = Math.floor(y), f = x - i, g = y - j;
  return (cell(i, j, z) * (1 - f) + cell(i + 1, j, z) * f) * (1 - g) + (cell(i, j + 1, z) * (1 - f) + cell(i + 1, j + 1, z) * f) * g;
}

async function fetchTile(key){
  const file = path.join(STORE, key.replace(/\//g, '-') + '.png');
  if(!fs.existsSync(file)){
    const reply = await fetch(`${TILES}${key}.png`);
    if(!reply.ok){ throw new Error(`${key}: ${reply.status}`); }
    fs.writeFileSync(file, Buffer.from(await reply.arrayBuffer()));
  }
  tiles.set(key, png(fs.readFileSync(file)));
}
async function fetchAll(){
  const keys = [...wanted].filter(k => !tiles.has(k));
  console.log(keys.length, 'tiles');
  await Promise.all(Array.from({length:16}, async () => { while(keys.length){ await fetchTile(keys.pop()); } }));
}

// ---- Geometry ----

function off(p, bearing, km){
  return [p[0] + km * Math.sin(bearing * DEG) / (KM_LAT * Math.cos(p[1] * DEG)), p[1] + km * Math.cos(bearing * DEG) / KM_LAT];
}
function apart(a, b){ return Math.abs(((a - b + 540) % 360 + 360) % 360 - 180); }
function bearing(a, b){ return Math.atan2((b[0] - a[0]) * Math.cos(a[1] * DEG), b[1] - a[1]) / DEG; }

// Steepest hill, in degrees above level, between a place and a camera facing `side`.
function hill(p, side, cam){
  const far = 1.5 * MAP_PX * WORLD_M * Math.cos(p[1] * DEG) / 2 ** cam.zoom / 1000 * Math.sin(cam.pitch * DEG), low = height(p, cam.dem);
  let top = 0;
  for(let i = 1; i <= SAMPLES; i++){
    const km = far * (i / SAMPLES) ** 2;       // closer together near the rider
    top = Math.max(top, Math.atan2((height(off(p, side + 180, km), cam.dem) - low) * TALL / 1000, km) / DEG);
  }
  return top;
}

// One stop: for each side, the cost and the steepest hill.
function judge(spots, ahead, cam){
  return Array.from({length:SIDES}, (_, i) => {
    const side = i * TURN, level = 90 - cam.pitch;
    let cost = apart(side, ahead) * ASIDE, top = 0;
    spots.forEach((p, k) => SPREAD.forEach(([aside, weight]) => {
      const up = hill(p, side + aside, cam), share = k ? weight / 2 : weight;
      cost += Math.max(0, up + MARGIN - level) * share * HIDDEN;
      if(!aside && k < 2){ top = Math.max(top, up); }
    }));
    return {cost, hill:top};
  });
}

// Cheapest run of sides along a list of stops, counting every swing of the camera.
function cheapest(stops, swing){
  let costs = stops[0].map(s => s.cost);
  const from = [];
  stops.slice(1).forEach(stop => {
    const back = [];
    costs = stop.map((s, i) => {
      let best = Infinity;
      costs.forEach((c, j) => { const sum = c + apart(i * TURN, j * TURN) * swing; if(sum < best){ best = sum; back[i] = j; } });
      return best + s.cost;
    });
    from.push(back);
  });
  const sides = [costs.indexOf(Math.min(...costs))];
  from.reverse().forEach(back => sides.unshift(back[sides[0]]));
  return sides;
}

function near(list, i, reach){ return list.slice(Math.max(0, i - reach), i + reach + 1); }
function mean(list){ return list.reduce((a, b) => a + b, 0) / list.length; }

// Bearings are averaged over their neighbors, so the camera drifts instead of
// stepping. Hills first take the steepest nearby, so averaging never loses one.
function plan(stops, cam){
  const turns = [];
  cheapest(stops, cam.swing).forEach((side, k) => turns.push(k ? turns[k - 1] + (side * TURN - turns[k - 1] + 36540) % 360 - 180 : side * TURN));
  const soft = turns.map((_, k) => mean(near(turns, k, cam.smooth)));
  const hills = soft.map((b, k) => {
    const side = (b / TURN % SIDES + SIDES) % SIDES;
    return Math.max(stops[k][Math.floor(side)].hill, stops[k][Math.ceil(side) % SIDES].hill);
  });
  return pack(soft, hills, cam.smooth >> 1);
}
function pack(turns, hills, reach){
  const steep = hills.map((_, k) => Math.max(...near(hills, k, reach)));
  return turns.map((b, k) => [Math.round((b % 360 + 360) % 360), Math.round(mean(near(steep, k, reach)))]);
}

// ---- The trip ----

function stop(Trip, day, km, cam){
  const at = d => Trip.spot(day, Math.max(0, Math.min(day.km, d))).p;
  return judge([at(km), at(km + cam.look / 3), at(km + cam.look * 2 / 3), at(km - cam.look / 3)], bearing(at(Math.min(km, day.km - cam.look)), at(km + cam.look)), cam);
}

function stopsOf(Trip, day, cam){
  return Array.from({length:Math.ceil(day.km / cam.step) + 1}, (_, i) => stop(Trip, day, i * cam.step, cam));
}

function views(Trip){
  // The whole-trip camera is planned in one go, so it doesn't jump between days.
  const lists = Trip.days.map(day => stopsOf(Trip, day, CAMS.tour)), tour = plan(lists.flat(), CAMS.tour), out = {};
  Trip.days.forEach((day, i) => {
    const one = out[day.date] = {tour:tour.splice(0, lists[i].length), ride:plan(stopsOf(Trip, day, CAMS.ride), CAMS.ride)};
  });
  return out;
}

async function main(){
  fs.mkdirSync(STORE, {recursive:true});
  const Trip = new Function(['data.js', 'trip.js'].map(f => fs.readFileSync(path.join(ROOT, f), 'utf8')).join('\n') + ';return Trip')();
  views(Trip);
  await fetchAll();
  const made = views(Trip);
  fs.writeFileSync(path.join(ROOT, 'views.js'), `// Made by tools/views.js: [bearing, steepest hill] along each day.\nvar VIEWS = ${JSON.stringify(made)};\n`);
  ['tour', 'ride'].forEach(name => report(Trip, made, name));
}

const TIMES = [1, 2, 3, 4, 5];
// How often a hill hides the rider, and how far the camera turns, against simply facing the road ahead.
function report(Trip, made, name){
  const cam = CAMS[name], sum = {count:0, before:0, turned:0, turnedBefore:0, most:0};
  Trip.days.forEach(day => {
    let last = null;
    made[day.date][name].forEach(([side, top], i) => {
      const at = d => Trip.spot(day, Math.max(0, Math.min(day.km, d))).p, km = Math.min(day.km, i * cam.step);
      const ahead = bearing(at(Math.min(km, day.km - cam.look)), at(km + cam.look)), p = at(km);
      sum.count++;
      TIMES.forEach(t => { const up = Trip.taller(hill(p, side, cam), t); sum['hidden' + t] = (sum['hidden' + t] || 0) + (up > 90 - Trip.tilt(top, t, cam.pitch)); });
      sum.before += hill(p, ahead, cam) > 90 - cam.pitch;
      if(last){ sum.turned += apart(side, last.side); sum.turnedBefore += apart(ahead, last.ahead); sum.most = Math.max(sum.most, apart(side, last.side)); }
      last = {side, ahead};
    });
  });
  console.log(name, JSON.stringify(sum, (k, v) => typeof v === 'number' ? Math.round(v) : v));
}
main();
