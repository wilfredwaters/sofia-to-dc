// Names the countries of the route on the overview map, clear of the route and
// of each other. A name that doesn't fit by its country goes to the nearest
// free spot, with a thin line back to it.
//
//   countryLabels(g, {w, h, lands, taken, least, inside})
//   lands: [{name, points: the route there, in pixels}]
//   taken: [[x0, y0, x1, y1]]   places already in use
//   least: skip a country where the route is shorter than this, in pixels
//   inside(name, x, y)   is this pixel in that country?
//   key: names the view. Placing takes a while, so a view is only worked out once.
var placedLabels = {};
function countryLabels(g, o){
var CELL = 3, STEP = 4, EDGE = 2, FAR = 110, ROUTE = 1, TEXT = 2;
var ROOMY = 330, big = o.w > ROOMY, FONT = big ? 10.5 : 9, TALL = big ? 12 : 10, GAP = big ? 3 : 2;
// Costs in pixels: a name outside its country, a line over the route, a line over a name, no name at all.
var OUTSIDE = 28, OVER_ROUTE = 25, OVER_TEXT = 12, MISSING = 250;
var ORDERS = 16, ENDS = 6, CHOICES = 260;       // arrangements tried; stretches a line can start from; spots kept for each name
var cols = Math.ceil(o.w / CELL), rows = Math.ceil(o.h / CELL), used = new Uint8Array(cols * rows);

function fill(x0, y0, x1, y1, what){
  for(var r = Math.max(0, Math.floor(y0 / CELL)); r <= Math.min(rows - 1, Math.floor(y1 / CELL)); r++){
    for(var c = Math.max(0, Math.floor(x0 / CELL)); c <= Math.min(cols - 1, Math.floor(x1 / CELL)); c++){ used[r * cols + c] |= what; }
  }
}
function busy(x0, y0, x1, y1){
  for(var r = Math.floor(y0 / CELL); r <= Math.floor(y1 / CELL); r++){
    for(var c = Math.floor(x0 / CELL); c <= Math.floor(x1 / CELL); c++){ if(used[r * cols + c]){ return true; } }
  }
  return false;
}
function walk(a, b, fn){
  var n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / CELL));
  for(var i = 0; i <= n; i++){ fn(a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n); }
}
// What a line from the route at a to a name at b runs over, past its own start.
function crossing(a, b){
  var route = 0, text = 0;
  walk(a, b, function(x, y){
    if(Math.hypot(x - a[0], y - a[1]) < 7){ return; }
    var v = used[Math.floor(y / CELL) * cols + Math.floor(x / CELL)];
    if(v & ROUTE){ route = 1; }
    if(v & TEXT){ text = 1; }
  });
  return route * OVER_ROUTE + text * OVER_TEXT;
}
// Do segments a and b cross? Does segment g pass through box b?
function segX(a, b){
  function o(px, py, qx, qy, rx, ry){ return Math.sign((qx - px) * (ry - py) - (qy - py) * (rx - px)); }
  return o(a[0], a[1], a[2], a[3], b[0], b[1]) !== o(a[0], a[1], a[2], a[3], b[2], b[3]) && o(b[0], b[1], b[2], b[3], a[0], a[1]) !== o(b[0], b[1], b[2], b[3], a[2], a[3]);
}
function segHitsBox(g, b){
  function inside(x, y){ return x > b[0] && x < b[2] && y > b[1] && y < b[3]; }
  return inside(g[0], g[1]) || inside(g[2], g[3]) || segX(g, [b[0], b[1], b[2], b[1]]) || segX(g, [b[2], b[1], b[2], b[3]]) || segX(g, [b[2], b[3], b[0], b[3]]) || segX(g, [b[0], b[3], b[0], b[1]]);
}
function nearest(l, x, y){
  return l.ends.reduce(function(a, b){ return Math.hypot(b[0] - x, b[1] - y) < Math.hypot(a[0] - x, a[1] - y) ? b : a; });
}

g.font = '600 ' + FONT + 'px sans-serif';
g.textAlign = 'center';
g.textBaseline = 'middle';
var saved = placedLabels[o.key] = placedLabels[o.key] || place();
draw(saved.lands, saved.put);
g.textBaseline = 'alphabetic';

function place(){

var lands = o.lands.map(function(l){
  l.points.forEach(function(p, k){ if(k){ walk(l.points[k - 1], p, function(x, y){ if(x >= 0 && y >= 0 && x < o.w && y < o.h){ fill(x - 3, y - 3, x + 3, y + 3, ROUTE); } }); } });
  var seen = l.points.filter(function(p){ return p[0] > 0 && p[1] > 0 && p[0] < o.w && p[1] < o.h; });
  var xs = seen.map(function(p){ return p[0]; }), ys = seen.map(function(p){ return p[1]; });
  return {name:l.name, half:g.measureText(l.name).width / 2 + GAP, at:seen[seen.length >> 1],
    ends:seen.filter(function(p, k){ return k % Math.ceil(seen.length / ENDS) === 0; }),
    size:seen.length ? Math.hypot(Math.max.apply(null, xs) - Math.min.apply(null, xs), Math.max.apply(null, ys) - Math.min.apply(null, ys)) : 0};
}).filter(function(l){ return l.ends.length && l.size >= o.least; });
o.taken.forEach(function(t){ fill(t[0], t[1], t[2], t[3], TEXT); });

// Free spots of each country, cheapest first. Only other names can take them away.
lands.forEach(function(l){
  l.spots = [];
  for(var y = EDGE + TALL / 2; y < o.h - EDGE - TALL / 2; y += STEP){
    for(var x = EDGE + l.half; x < o.w - EDGE - l.half; x += STEP){
      var a = nearest(l, x, y), away = Math.hypot(x - l.at[0], y - l.at[1]) / 2 + Math.hypot(x - a[0], y - a[1]) / 2;
      if(away > FAR || busy(x - l.half, y - TALL / 2, x + l.half, y + TALL / 2)){ continue; }
      l.spots.push({x:x, y:y, a:a, cost:away});
    }
  }
  // Rough cost first; the slow checks only for the likeliest spots.
  l.spots = l.spots.sort(function(a, b){ return a.cost - b.cost; }).slice(0, 2 * CHOICES);
  l.spots.forEach(function(s){
    s.home = o.inside(l.name, s.x, s.y);
    if(!s.home){ s.cost += OUTSIDE + crossing(s.a, [s.x, s.y]); }
  });
  l.spots = l.spots.sort(function(a, b){ return a.cost - b.cost; }).slice(0, CHOICES);
});

// Place the names in one order, each in its best spot still free. No name
// sits on another's line; no line crosses another line or runs under a name.
var clean = used.slice();
function arrange(order){
  used.set(clean);
  var sum = 0, put = {}, leads = [];
  order.forEach(function(l){
    for(var i = 0, best = null; i < l.spots.length && !(best && l.spots[i].cost >= best.cost); i++){
      var s = l.spots[i], box = [s.x - l.half, s.y - TALL / 2, s.x + l.half, s.y + TALL / 2];
      if(busy(box[0], box[1], box[2], box[3]) || leads.some(function(g){ return segHitsBox(g, box); })){ continue; }
      var lead = s.home ? null : [s.a[0], s.a[1], s.x, s.y], over = lead ? crossing(s.a, [s.x, s.y]) % OVER_ROUTE : 0;
      if(over || (lead && leads.some(function(g){ return segX(lead, g); }))){ continue; }
      var cost = s.cost;   // the route was counted already
      if(!best || cost < best.cost){ best = {x:s.x, y:s.y, a:s.a, home:s.home, cost:cost}; }
    }
    sum += best ? best.cost : MISSING;
    if(!best){ return; }
    put[l.name] = best;
    if(!best.home){ leads.push([best.a[0], best.a[1], best.x, best.y]); }
    fill(best.x - l.half, best.y - TALL / 2, best.x + l.half, best.y + TALL / 2, TEXT);
  });
  return {sum:sum, put:put};
}

// Small countries first, then variations of that: the one that failed worst moves up.
var order = lands.slice().sort(function(a, b){ return a.size - b.size; }), best = null;
for(var n = 0; n < ORDERS; n++){
  var now = arrange(order);
  if(!best || now.sum < best.sum){ best = now; }
  var worst = order.reduce(function(a, b){ return loss(b) > loss(a) ? b : a; }, order[0]);
  order = [worst].concat(order.filter(function(l){ return l !== worst; }));
}
function loss(l){ return (now.put[l.name] ? now.put[l.name].cost : MISSING) - (l.spots.length ? l.spots[0].cost : 0); }
return {lands:lands.map(function(l){ return {name:l.name, half:l.half}; }), put:best.put};
}

function draw(lands, put){

lands.forEach(function(l){
  var p = put[l.name];
  if(!p || p.home){ return; }
  // The line stops at the edge of the name.
  var dx = p.a[0] - p.x, dy = p.a[1] - p.y, f = Math.min(1, l.half / Math.abs(dx || 1e-6), TALL / 2 / Math.abs(dy || 1e-6));
  // White on a dark edge, to stand out from the borders.
  [['#14161a', 4], ['#fff', 2]].forEach(function(pen){
    g.strokeStyle = pen[0];
    g.lineWidth = pen[1];
    g.beginPath();
    g.moveTo(p.a[0], p.a[1]);
    g.lineTo(p.x + dx * f, p.y + dy * f);
    g.stroke();
  });
});
lands.forEach(function(l){
  var p = put[l.name];
  if(!p){ return; }
  g.strokeStyle = '#23262d';
  g.lineWidth = 3.5;
  g.strokeText(l.name, p.x, p.y);
  g.fillStyle = '#fff';
  g.fillText(l.name, p.x, p.y);
});
}
}
