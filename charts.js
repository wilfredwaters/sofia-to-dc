// Charts: the timeline bars, a day's elevation profile, and the Trends tab.
var Charts = (function(){
var WEEK = 7, PAD = {left:44, right:8, top:8, bottom:18};
var MONTHS = [[tr('May 2018'), 1], [tr('June'), 13], [tr('July'), 43], [tr('August'), 74]];   // name, first day of the trip in it

// each: 'calendar' counts rest days as zero in the 7-day average; 'riding' skips them.
var METRICS = {
  km:{name:tr('Distance'), unit:'km', digits:0, each:'calendar'},
  up:{name:tr('Climbing'), unit:'m', digits:0, each:'calendar'},
  hours:{name:tr('Hours moving'), unit:'h', digits:1, each:'calendar'},
  speed:{name:tr('Average speed'), unit:'km/h', digits:1, each:'riding'},
  kcal:{name:tr('Calories (estimate)'), unit:'kcal', digits:0, each:'calendar'},
  watts:{name:tr('Power (estimate)'), unit:'W', digits:0, each:'riding'}
};

function num(v, digits){ return v.toLocaleString(LOCALE, {minimumFractionDigits:digits || 0, maximumFractionDigits:digits || 0}); }
function value(n, key){ var d = Trip.byN(n); return d && d[key] != null ? d[key] : null; }
function most(list){ return Math.max.apply(null, list); }

// Average of the 7 days ending on day n. A ride with no data is skipped.
function weekly(n, key){
  var sum = 0, count = 0, riding = METRICS[key].each === 'riding';
  for(var k = Math.max(1, n - WEEK + 1); k <= n; k++){
    var v = value(k, key);
    if(v === null && (riding || Trip.byN(k))){ continue; }
    sum += v || 0;
    count++;
  }
  return count ? sum / count : null;
}

function nAt(canvas, x){
  var step = (canvas.clientWidth - PAD.left - PAD.right) / Trip.length;
  return Math.max(1, Math.min(Trip.length, Math.floor((x - PAD.left) / step) + 1));
}

// Bars up to the current day are solid, later days faint. The line is the 7-day average.
function timeline(canvas, key, now, part){
  var W = canvas.clientWidth, H = canvas.clientHeight, dpr = window.devicePixelRatio || 1, g = canvas.getContext('2d');
  var w = Math.round(W * dpr), h = Math.round(H * dpr);
  if(canvas.width !== w || canvas.height !== h){ canvas.width = w; canvas.height = h; }
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, W, H);

  var max = most(Trip.days.map(function(d){ return d[key] || 0; }));
  var step = (W - PAD.left - PAD.right) / Trip.length, base = H - PAD.bottom, tall = base - PAD.top;
  function y(v){ return base - v / max * tall; }

  g.font = '11px sans-serif';
  g.fillStyle = '#a5a8ae';
  g.strokeStyle = '#343840';
  g.lineWidth = 1;
  g.textAlign = 'right';
  [0, max / 2, max].forEach(function(v){
    g.fillText(num(v, METRICS[key].digits), PAD.left - 6, y(v) + 4);
    g.beginPath();
    g.moveTo(PAD.left, y(v));
    g.lineTo(W - PAD.right, y(v));
    g.stroke();
  });
  g.textAlign = 'left';
  MONTHS.forEach(function(m){ g.fillText(m[0], PAD.left + (m[1] - 1) * step, H - 4); });

  Trip.days.forEach(function(d){
    if(d[key] == null){ return; }
    var x = PAD.left + (d.n - 1) * step, wide = Math.max(1, step - 1.5), full = base - y(d[key]);
    var grown = d.n < now ? full : d.n === now ? full * part : 0;
    g.fillStyle = Trip.LEGS[d.leg].color;
    g.globalAlpha = .22;
    g.fillRect(x, base - full, wide, full);
    g.globalAlpha = 1;
    g.fillRect(x, base - grown, wide, grown);
  });

  mark(g, step, base);

  var pen = false;
  g.strokeStyle = '#fff';
  g.lineWidth = 2;
  g.beginPath();
  for(var n = 1; n <= now; n++){
    var v = weekly(n, key), x = PAD.left + (n - .5) * step;
    if(v === null){ pen = false; continue; }
    if(pen){ g.lineTo(x, y(v)); } else { g.moveTo(x, y(v)); }
    pen = true;
  }
  g.stroke();
}

// The days off in Vienna: a red band with a heart. A phone's chart has no room for the words.
var MARK_ROOM = 84, MARK_TIGHT = 44;        // pixels for the words on one line, and on two
function mark(g, step, base){
  var m = Trip.mark, x = PAD.left + (m.from - 1) * step, wide = (m.to - m.from + 1) * step, mid = x + wide / 2, roomy = wide > MARK_ROOM, words = m.text.split(' '), half = words.length / 2;
  g.fillStyle = 'rgba(232,32,63,.28)';
  g.fillRect(x, PAD.top, wide, base - PAD.top);
  g.textAlign = 'center';
  g.fillStyle = '#ff4d67';
  g.font = '700 ' + (roomy ? 24 : 18) + 'px sans-serif';
  g.fillText('\u2665\uFE0E', mid, PAD.top + 22);
  if(wide <= MARK_TIGHT){ return; }
  g.fillStyle = '#fff';
  g.font = '700 ' + (roomy ? 12 : 11) + 'px sans-serif';
  if(roomy){ g.fillText(m.text, mid, PAD.top + 38); return; }
  g.fillText(words.slice(0, half).join(' '), mid, PAD.top + 37);
  g.fillText(words.slice(half).join(' '), mid, PAD.top + 50);
}

// Filled elevation outline of a day, scaled to a W x H box.
function area(d, W, H, maxKm, maxZ, low){
  var path = 'M0,' + H, every = Math.max(1, Math.floor(d.at.length / W));
  for(var k = 0; k < d.at.length; k += every){
    path += 'L' + (d.at[k] / maxKm * W).toFixed(1) + ',' + (H - Math.max(0, d.z[k] - low) / (maxZ - low) * H).toFixed(1);
  }
  return path + 'L' + (d.km / maxKm * W).toFixed(1) + ',' + H + 'Z';
}

// Elevation of one day. The ridden part is solid: progress() moves its edge.
var PROFILE_W = 400, PROFILE_H = 96, LEAST_M = 100;
function profile(d){
  var low = Math.min(0, Math.min.apply(null, d.z)), color = Trip.LEGS[d.leg].color;
  var path = area(d, PROFILE_W, PROFILE_H, d.km, Math.max(LEAST_M, most(d.z) * 1.05), low);
  return '<svg class="profile" viewBox="0 0 ' + PROFILE_W + ' ' + PROFILE_H + '" preserveAspectRatio="none" role="img" aria-label="' + tr('Elevation profile') + '">'
    + '<clipPath id="ridden"><rect width="0" height="' + PROFILE_H + '"/></clipPath>'
    + '<path d="' + path + '" fill="' + color + '" fill-opacity=".25"/><path d="' + path + '" fill="' + color + '" clip-path="url(#ridden)"/></svg>';
}
function progress(share){ document.querySelector('#ridden rect').setAttribute('width', PROFILE_W * share); }

function bars(title, unit, digits, values){
  return '<div class="bars"><h3>' + title + '</h3>' + values.map(function(v, k){
    return '<div><span>' + Trip.LEGS[k].name + '</span><i style="--c:' + Trip.LEGS[k].color + ';width:' + v / most(values) * 100 + '%"></i><b>' + num(v, digits) + ' ' + unit + '</b></div>';
  }).join('') + '</div>';
}

function records(){
  var rows = [
    {name:tr('Longest day'), key:'km', unit:'km', digits:0}, {name:tr('Most climbing'), key:'up', unit:'m', digits:0},
    {name:tr('Longest time moving'), key:'hours', unit:'h', digits:1}, {name:tr('Highest point'), key:'top', unit:'m', digits:0},
    {name:tr('Most energy (estimate)'), key:'kcal', unit:'kcal', digits:0}, {name:tr('Fastest average over 50 km'), key:'speed', unit:'km/h', digits:1, least:50}
  ];
  return rows.map(function(r){
    var d = Trip.days.filter(function(x){ return x[r.key] != null && x.km >= (r.least || 0); }).reduce(function(a, b){ return b[r.key] > a[r.key] ? b : a; });
    return '<button type="button" data-n="' + d.n + '"><span>' + r.name + '</span><b>' + num(d[r.key], r.digits) + ' ' + r.unit + '</b><small>' + tr('Day {n}: {a} to {b}', {n:d.n, a:d.from, b:d.to}) + '</small></button>';
  }).join('');
}

// Every day's profile on one scale, stacked from Sofia down to DC.
function ridge(){
  var W = 360, ROW = 13, TALL = 46, LEFT = 24, H = TALL + ROW * Trip.days.length + 4;
  var maxKm = most(Trip.days.map(function(d){ return d.km; })), maxZ = most(Trip.days.map(function(d){ return most(d.z); }));
  return '<svg class="ridge" viewBox="0 0 ' + W + ' ' + H + '">' + Trip.days.map(function(d, k){
    var name = tr('Day {n}: {a} to {b}, {k} km', {n:d.n, a:d.from, b:d.to, k:num(d.km)});
    return '<g data-n="' + d.n + '" tabindex="0" role="button" aria-label="' + name + '" transform="translate(' + LEFT + ',' + ROW * k + ')"><title>' + name + '</title>'
      + '<path d="' + area(d, W - LEFT, TALL, maxKm, maxZ, 0) + '" fill="' + Trip.LEGS[d.leg].color + '" fill-opacity=".9" stroke="#14161a" stroke-width=".8"/>'
      + '<text x="-4" y="' + TALL + '" text-anchor="end" font-size="9" fill="#a5a8ae">' + d.n + '</text></g>';
  }).join('') + '</svg>';
}

function trends(){
  var L = Trip.LEGS.map(function(l, k){ return Trip.totals(Trip.leg(k)); });
  function all(key){ return L.map(function(t){ return t[key]; }); }
  return '<h2>' + tr('I went longer, not faster') + '</h2>'
    + '<p>' + tr('After Vienna I rode {more}% farther each riding day, {rides} days in a row. My average speed barely moved. The road was also flatter: {b} m of climbing per 100 km, down from {a} m.',
      {more:num((L[1].kmRide / L[0].kmRide - 1) * 100), rides:L[1].rides, b:num(L[1].upPer100), a:num(L[0].upPer100)}) + '</p>'
    + bars(tr('Distance per riding day'), 'km', 0, all('kmRide')) + bars(tr('Hours moving per riding day'), 'h', 1, all('hoursRide'))
    + bars(tr('Average speed'), 'km/h', 1, all('speed')) + bars(tr('Climbing per 100 km'), 'm', 0, all('upPer100')) + bars(tr('Power (estimate)'), 'W', 0, all('watts'))
    + '<p>' + tr('My Strava weight was 85 kg at the start. In London I wrote that I was under 80 kg.') + '</p>'
    + '<h2>' + tr('Records') + '</h2><div class="records">' + records() + '</div>'
    + '<h2>' + tr('Every climb') + '</h2><p class="note">' + tr('Each row is a riding day, all at the same scale: length is distance, height is elevation. Tap one to open it.') + '</p>' + ridge();
}

return {METRICS:METRICS, num:num, value:value, weekly:weekly, nAt:nAt, timeline:timeline, profile:profile, progress:progress, trends:trends};
})();
