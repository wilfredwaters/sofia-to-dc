// Overview map: where the main map is looking, and which way. North is up.
//
//   +-----------------------+
//   | Overview      - + fit |   drag the bar to move the panel
//   |  DC  ~~~~~~~~~  Sofia |   drag the map to pan; wheel, pinch or - + to zoom
//   |/                     \|   drag a bottom corner to resize
//   +-----------------------+
//
//   var mini = Mini(parent);  mini.draw([lon, lat], bearing)
//   mini.frame(name)   Mini.EUROPE, Mini.AMERICA or Mini.ALL
//
// Equal Earth projection, Natural Earth countries.
function Mini(parent){
var ATLAS = 'https://cdn.jsdelivr.net/npm/world-atlas@2.0.2/countries-50m.json';
var DEG = Math.PI / 180, HALF_WORLD = 2.7066, ANTARCTIC = -1.02;     // projected units
var MARGIN = 0.1;                       // share of the panel outside the frame, each side
var MOST = 25, LEAST = 0.3, STEP = 1.6, WHEEL = 0.002;               // zoom: 1 fits the route
var CONE = 32 * DEG, CONE_PX = 26, THIN = 12, VISIT_THIN = 3, ROUGH = 4;
var WORLD_LEAST = 16, WIDE_PX = 200;         // pixels of route a country needs to be named in the whole-trip frame; panel width for names

var box = document.createElement('div');
box.id = 'overview';
box.innerHTML = '<div class="bar"><button type="button" class="grip" title="' + tr('Drag to move') + '" aria-label="' + tr('Overview map. Arrow keys move it.') + '">' + tr('Overview') + '</button>'
  + '<button type="button" data-zoom="out" aria-label="' + tr('Zoom out') + '">−</button><button type="button" data-zoom="in" aria-label="' + tr('Zoom in') + '">+</button>'
  + '<button type="button" data-zoom="fit" title="' + tr('Fit this part of the ride') + '" aria-label="' + tr('Fit this part of the ride') + '">⤢</button></div>'
  + '<canvas role="img" aria-label="' + tr('The red dot is the main view, the white cone is the way it faces') + '"></canvas>';
parent.appendChild(box);
var canvas = box.querySelector('canvas'), grip = box.querySelector('.grip');

// ---- Projection and data ----

function project(p){
  var M = Math.sqrt(3) / 2, t = Math.asin(M * Math.sin(p[1] * DEG)), t2 = t * t, t6 = t2 * t2 * t2;
  var A = [1.340264, -0.081106, 0.000893, 0.003796];
  return [p[0] * DEG * Math.cos(t) / (M * (A[0] + 3 * A[1] * t2 + t6 * (7 * A[2] + 9 * A[3] * t2))),
    t * (A[0] + A[1] * t2 + t6 * (A[2] + A[3] * t2))];
}

function bounds(points){
  return points.reduce(function(b, q){ return [Math.min(b[0], q[0]), Math.min(b[1], q[1]), Math.max(b[2], q[0]), Math.max(b[3], q[1])]; }, [9, 9, -9, -9]);
}
function shape(points, color){ return {points:points, box:bounds(points), color:color}; }

// The route in each country, in pieces: {name, points}.
var NAMES = {'Macedonia':'North Macedonia', 'Bosnia and Herz.':'Bosnia and Herzegovina', 'United States of America':'United States'};
var SHORT = {'Bosnia and Herzegovina':'Bosnia', 'North Macedonia':'N. Macedonia'};
var visits = {};
Trip.days.forEach(function(d){
  d.line.forEach(function(p, k){
    if(k % VISIT_THIN && k < d.line.length - 1){ return; }
    var name = Trip.land(d, d.at[k]);
    (visits[name] = visits[name] || []).push({p:project(p), i:d.i});
  });
});

var lands = [];
var route = Trip.days.map(function(d){
  return shape(d.line.filter(function(p, k){ return k % THIN === 0 || k === d.line.length - 1; }).map(project), Trip.LEGS[d.leg].color);
});
var last = Trip.days[Trip.days.length - 1];
var start = project(Trip.days[0].line[0]), end = project(last.line[last.line.length - 1]);

// Russia and Fiji cross the date line: let longitude run past 180 instead of jumping back.
function unwrap(line){
  var shift = 0;
  return line.map(function(p, k){
    var step = k ? p[0] - line[k - 1][0] : 0;
    if(Math.abs(step) > 180){ shift -= 360 * Math.sign(step); }
    return [p[0] + shift, p[1]];
  });
}

// TopoJSON countries to projected rings.
function decode(topo){
  var s = topo.transform.scale, o = topo.transform.translate;
  var arcs = topo.arcs.map(function(arc){
    var x = 0, y = 0;
    return arc.map(function(d){ x += d[0]; y += d[1]; return [x * s[0] + o[0], y * s[1] + o[1]]; });
  });
  topo.objects.countries.geometries.forEach(function(g){
    if(!g.arcs){ return; }
    (g.type === 'Polygon' ? [g.arcs] : g.arcs).forEach(function(polygon){
      var line = polygon[0].reduce(function(all, i){ return all.concat(i < 0 ? arcs[~i].slice().reverse() : arcs[i]); }, []);
      var ring = shape(unwrap(line).map(project));
      ring.rough = ring.points.filter(function(q, k){ return k % ROUGH === 0; });       // enough to tell inside from outside
      ring.name = NAMES[g.properties.name] || g.properties.name;
      if(ring.box[3] > ANTARCTIC){ lands.push(ring); }
    });
  });
}

// ---- View: zoom 1 fits the frame, whatever the panel's size ----

function legs(from, to){
  return bounds(Trip.days.filter(function(d){ return d.leg >= from && d.leg <= to; }).reduce(function(all, d){ return all.concat(route[d.i].points); }, []));
}
var FRAMES = {};
FRAMES[Mini.EUROPE] = legs(0, 1);
FRAMES[Mini.AMERICA] = legs(2, 2);
FRAMES[Mini.ALL] = legs(0, 2);          // DC and Sofia at the sides
var frame = Mini.ALL, home = middle();
function middle(){ var b = FRAMES[frame]; return {x:(b[0] + b[2]) / 2, y:(b[1] + b[3]) / 2}; }

var at = {x:home.x, y:home.y, zoom:1}, follows = true, now = null;
var base = document.createElement('canvas'), stale = true;

function scale(){
  var b = FRAMES[frame], room = 1 - 2 * MARGIN;
  return Math.min(canvas.clientWidth * room / (b[2] - b[0]), canvas.clientHeight * room / (b[3] - b[1])) * at.zoom;
}
function px(q){ var k = scale(); return [canvas.clientWidth / 2 + (q[0] - at.x) * k, canvas.clientHeight / 2 - (q[1] - at.y) * k]; }

function zoomBy(f, x, y){
  var k = scale(), dx = x - canvas.clientWidth / 2, dy = y - canvas.clientHeight / 2;
  at.zoom = Math.max(LEAST, Math.min(MOST, at.zoom * f));
  // Keep the place under the pointer still.
  at.x += dx / k - dx / scale();
  at.y -= dy / k - dy / scale();
  refresh();
}

function panBy(dx, dy){
  at.x = Math.max(-HALF_WORLD, Math.min(HALF_WORLD, at.x - dx / scale()));
  at.y = Math.max(ANTARCTIC, Math.min(-ANTARCTIC * 1.3, at.y + dy / scale()));
  follows = false;
  refresh();
}

// A new leg brings a new frame, unless a hand has moved the map.
function setFrame(name){
  if(name === frame){ return; }
  var k = scale();
  frame = name;
  home = middle();
  if(follows){ fit(); return; }
  at.zoom *= k / scale();
  refresh();
}

function fit(){ at = {x:home.x, y:home.y, zoom:1}; follows = true; refresh(); }

// ---- Drawing: land and route are kept as a picture; the dot moves over it ----

function sized(c){
  var dpr = window.devicePixelRatio || 1, g = c.getContext('2d');
  c.width = canvas.clientWidth * dpr;
  c.height = canvas.clientHeight * dpr;
  g.scale(dpr, dpr);
  return g;
}

function trace(g, s){
  s.points.forEach(function(q, k){
    var p = px(q);
    if(k){ g.lineTo(p[0], p[1]); } else { g.moveTo(p[0], p[1]); }
  });
}

// Is this pixel in that country?
function inside(name, x, y){
  var k = scale(), q = [at.x + (x - canvas.clientWidth / 2) / k, at.y - (y - canvas.clientHeight / 2) / k];
  return lands.some(function(s){
    if(s.name !== name || q[0] < s.box[0] || q[0] > s.box[2] || q[1] < s.box[1] || q[1] > s.box[3]){ return false; }
    for(var hit = false, i = 0, j = s.rough.length - 1; i < s.rough.length; j = i++){
      var a = s.rough[i], b = s.rough[j];
      if((a[1] > q[1]) !== (b[1] > q[1]) && q[0] < (b[0] - a[0]) * (q[1] - a[1]) / (b[1] - a[1]) + a[0]){ hit = !hit; }
    }
    return hit;
  });
}

function around(q, up, down){ var p = px(q); return [p[0] - 18, p[1] - up, p[0] + 18, p[1] + down]; }
function nameLands(g){
  if(canvas.clientWidth < WIDE_PX || !lands.length){ return; }
  var full = {};
  countryLabels(g, {key:[canvas.clientWidth, canvas.clientHeight, at.x, at.y, at.zoom, frame].join(), w:canvas.clientWidth, h:canvas.clientHeight, least:frame === Mini.ALL ? WORLD_LEAST : 0,
    taken:[around(start, 2, 20), around(end, 2, 20), around(project(Trip.mark.p), 16, 2)],
    lands:Object.keys(visits).map(function(name){ var put = tr(SHORT[name] || name); full[put] = name; return {name:put, points:visits[name].map(function(v){ return px(v.p); })}; }),
    inside:function(name, x, y){ return inside(full[name], x, y); }});
}

function paintBase(){
  var g = sized(base), W = canvas.clientWidth, H = canvas.clientHeight;
  function seen(s){ return px([s.box[2], 0])[0] > 0 && px([s.box[0], 0])[0] < W && px([0, s.box[1]])[1] > 0 && px([0, s.box[3]])[1] < H; }
  g.fillStyle = '#525862';
  g.strokeStyle = '#23262d';
  g.lineWidth = .7;
  lands.filter(seen).forEach(function(s){ g.beginPath(); trace(g, s); g.fill(); g.stroke(); });

  // The countries Wil rode through have white borders.
  g.strokeStyle = '#fff';
  g.lineWidth = .9;
  lands.filter(function(s){ return visits[s.name] && seen(s); }).forEach(function(s){ g.beginPath(); trace(g, s); g.stroke(); });

  // The route is the thickest line, on a dark edge so every color stands out.
  g.lineCap = g.lineJoin = 'round';
  [[6, '#0b0d11'], [3.5, null]].forEach(function(pen){
    g.lineWidth = pen[0];
    route.filter(seen).forEach(function(s){ g.strokeStyle = pen[1] || s.color; g.beginPath(); trace(g, s); g.stroke(); });
  });

  g.font = '600 11px sans-serif';
  g.strokeStyle = '#23262d';
  g.lineWidth = 3.5;
  g.fillStyle = '#fff';
  g.textAlign = 'center';
  [[start, tr('Sofia')], [end, tr('DC')]].forEach(function(t){ var p = px(t[0]); g.strokeText(t[1], p[0], p[1] + 17); g.fillText(t[1], p[0], p[1] + 17); });
  if(settled){ nameLands(g); }
  g.textAlign = 'center';
  var met = px(project(Trip.mark.p));
  g.font = '700 15px sans-serif';
  g.strokeStyle = '#fff';
  g.fillStyle = '#e8203f';
  g.lineWidth = 2.5;
  g.strokeText('\u2665\uFE0E', met[0], met[1] - 4);
  g.fillText('\u2665\uFE0E', met[0], met[1] - 4);
  stale = false;
}

function paint(){
  if(!canvas.clientWidth || !now){ return; }
  var q = project(now.center), W = canvas.clientWidth, H = canvas.clientHeight;
  function out(){ var p = px(q); return p[0] < 0 || p[0] > W || p[1] < 0 || p[1] > H; }
  // Keep the dot in view: the frame's own middle first, else the dot's place.
  if(follows && out() && (at.x !== home.x || at.y !== home.y)){ at.x = home.x; at.y = home.y; stale = true; }
  if(follows && out() && at.zoom > 1){ at.x = q[0]; at.y = q[1]; }
  var p = px(q);
  if(stale){ paintBase(); }

  var g = sized(canvas), up = (now.bearing - 90) * DEG;
  g.drawImage(base, 0, 0, W, H);
  g.fillStyle = 'rgba(255,255,255,.7)';
  g.beginPath();
  g.moveTo(p[0], p[1]);
  g.arc(p[0], p[1], CONE_PX, up - CONE, up + CONE);
  g.fill();
  g.fillStyle = '#ff3b30';
  g.strokeStyle = '#fff';
  g.beginPath();
  g.arc(p[0], p[1], 4, 0, 2 * Math.PI);
  g.fill();
  g.stroke();
}
// Names take a while to place, so they wait until the map has come to rest.
var REST_MS = 180, settled = false, resting = 0;
function refresh(){
  settled = false;
  stale = true;
  paint();
  clearTimeout(resting);
  resting = setTimeout(function(){ settled = true; stale = true; paint(); }, REST_MS);
}

// ---- Pan and zoom ----

var fingers = {};
function spread(){
  var f = Object.keys(fingers).map(function(id){ return fingers[id]; });
  return f.length < 2 ? null : {d:Math.hypot(f[0].x - f[1].x, f[0].y - f[1].y), x:(f[0].x + f[1].x) / 2, y:(f[0].y + f[1].y) / 2};
}
canvas.addEventListener('pointerdown', function(e){ canvas.setPointerCapture(e.pointerId); fingers[e.pointerId] = {x:e.offsetX, y:e.offsetY}; });
canvas.addEventListener('pointermove', function(e){
  var f = fingers[e.pointerId], was = spread();
  if(!f){ return; }
  var dx = e.offsetX - f.x, dy = e.offsetY - f.y;
  fingers[e.pointerId] = {x:e.offsetX, y:e.offsetY};
  if(!was){ panBy(dx, dy); return; }
  var is = spread();
  panBy(is.x - was.x, is.y - was.y);
  if(was.d){ zoomBy(is.d / was.d, is.x, is.y); }
});
['pointerup', 'pointercancel'].forEach(function(t){ canvas.addEventListener(t, function(e){ delete fingers[e.pointerId]; }); });
canvas.addEventListener('wheel', function(e){ e.preventDefault(); zoomBy(Math.exp(-e.deltaY * WHEEL), e.offsetX, e.offsetY); }, {passive:false});

box.querySelector('.bar').addEventListener('click', function(e){
  var z = e.target.dataset.zoom;
  if(z === 'fit'){ fit(); return; }
  if(z){ zoomBy(z === 'in' ? STEP : 1 / STEP, canvas.clientWidth / 2, canvas.clientHeight / 2); }
});

floating(box, grip, parent, refresh);
new ResizeObserver(refresh).observe(canvas);
// Works out the names of both legs ahead of time, so playback doesn't stop for them.
function prepare(){
  if(!canvas.clientWidth || !follows){ return; }
  var now = frame, g = document.createElement('canvas').getContext('2d');
  [Mini.EUROPE, Mini.AMERICA, now].forEach(function(name){ frame = name; home = middle(); at = {x:home.x, y:home.y, zoom:1}; nameLands(g); });
}
fetch(ATLAS).then(function(r){ return r.json(); }).then(function(topo){ decode(topo); refresh(); setTimeout(prepare, 2 * REST_MS); });
return {frame:setFrame, draw:function(center, bearing){ now = {center:center, bearing:bearing}; paint(); }};
}
Mini.EUROPE = 'europe';
Mini.AMERICA = 'america';
Mini.ALL = 'all';
