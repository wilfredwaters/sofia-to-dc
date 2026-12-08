// Trip model: decodes data.js, answers questions about days and legs, and
// lays the trip out as a list of acts for playback. No map, no page.
//
//   start -> rest -> move (ferry) -> ride -> hold (quote) -> rest -> ... -> finale
var Trip = (function(){
var LEGS = [
  {name:'Sofia to Vienna', last:'2018-06-16', color:'#ffb703'},
  {name:'Vienna to London', last:'2018-07-10', color:'#ff6b9a'},
  {name:'Newfoundland to DC', last:'2018-08-19', color:'#4cc9f0'}
];
var MODES = {
  ferry:{name:'Ferry', color:'#9ad1ff'}, train:{name:'Train', color:'#ffffff'}, flight:{name:'Flight', color:'#d9b8ff'},
  errand:{name:'Bus to Sofia for a tube', color:'#ff6a5c'},
  lift:{name:'Car lift', color:'#b7f397'}, gap:{name:'Ridden, not recorded', color:'#ffcf8a'}
};
var LEAD = 'lead', ALL = 'all';
var EVEREST_M = 8849, EARTH_KM = 6371, DAY_MS = 864e5, DEG = Math.PI / 180;

// Seconds at 1x
var SEC_PER_100KM = 1, RIDE_MIN = 0.4, REST = 0.14, HOLD = 2.8, START = 4, FINALE = 8, PHOTO = 0.35;
var LAPSE = 0.15, VIDEO = 2, FILM = 8, MARK = 6;        // a frame of a time-lapse; a video; a video the rider moves with
var NEAR_KM = 3, SLOPE_KM = 0.5;
var MOVE = {ferry:1, train:0.7, flight:5, errand:3, lift:0.4, gap:0.3};

var first = Date.parse(TRIP.first);

function undelta(a){ var sum = 0; return a.map(function(d){ return sum += d; }); }

function km(a, b){
  var h = Math.pow(Math.sin((b[1] - a[1]) * DEG / 2), 2)
    + Math.cos(a[1] * DEG) * Math.cos(b[1] * DEG) * Math.pow(Math.sin((b[0] - a[0]) * DEG / 2), 2);
  return 2 * EARTH_KM * Math.asin(Math.sqrt(h));
}

// Adds line: [[lon, lat]], z: m, v: km/h, at: km from the start at each point.
function unpack(day, i){
  var t = day.track, x = undelta(t.x), y = undelta(t.y), sum = 0;
  day.i = i;
  day.leg = LEGS.findIndex(function(l){ return day.date <= l.last; });
  day.z = undelta(t.z);
  day.v = undelta(t.v);
  day.cuts = t.cuts;
  day.line = x.map(function(lon, k){ return [lon / 1e5, y[k] / 1e5]; });
  // Photos in the order the rider passes them, then those from the days off that follow.
  day.beats = day.photos.map(function(p, k){
    var x = p[4] || {};
    return {k:k, file:p[0], km:p[2], n:x.n || day.n, lapse:!!x.lapse, secs:x.mark ? MARK : x.lapse ? LAPSE : x.kind && x.kind !== 'sphere' ? VIDEO : 0, path:x.path};
  }).sort(function(a, b){ return a.n - b.n || a.km - b.km || a.k - b.k; });
  day.speed = day.hours ? day.km / day.hours : null;

  day.at = day.line.map(function(p, k){
    if(k && t.cuts.indexOf(k) < 0){ sum += km(day.line[k - 1], p); }
    return sum;
  });
  // Stretch to the recorded distance: thinning and trimming shorten the line.
  day.at = day.at.map(function(d){ return d * day.km / sum; });
  setFilms(day);
}

// A video shot while riding gets film: the rider's km at each of its seconds.
// The whole-trip playback moves with one a day, the one that covers most ground.
function setFilms(day){
  var made = day.beats.filter(function(x){ return x.path; });
  made.forEach(function(x){
    var from = x.km - NEAR_KM;
    x.film = x.path.map(function(p){
      var best = {d:Infinity, at:from};
      day.line.forEach(function(q, k){
        var d = Math.abs(day.at[k] - x.km) < NEAR_KM && day.at[k] >= from ? km(p, q) : Infinity;
        if(d < best.d){ best = {d:d, at:day.at[k]}; }
      });
      return from = best.at;
    });
  });
  function span(x){ return x.film[x.film.length - 1] - x.film[0]; }
  made.forEach(function(x){
    x.km = x.film[0];
    x.lead = made.every(function(y){ return span(y) <= span(x); });
  });
  day.beats.sort(function(a, b){ return a.n - b.n || a.km - b.km || a.k - b.k; });
}

// Rider's km at a moment of a film.
function filmKm(x, secs){
  var end = x.film.length - 1, k = Math.min(end, Math.floor(secs)), n = Math.min(end, k + 1);
  return x.film[k] + (x.film[n] - x.film[k]) * (secs - Math.floor(secs));
}
TRIP.days.forEach(unpack);

// Timing of a ride from km a to km b that pauses a moment at each photo.
// at(t) gives {km, seen: photos passed, film: the beat whose video moves the rider};
// when(km) is the time it gets there, start(k) the time it reaches photo k.
// films: LEAD plays a few seconds of one video a day, ALL plays each in full.
function pace(day, a, b, perKm, perPhoto, films){
  var before = day.beats.filter(function(x){ return a > 0 && x.n === day.n && x.km <= a; }).length;
  var beats = day.beats.slice(before).filter(function(x){ return x.n === day.n && x.km <= b; });
  function filmed(x){ return !!x.film && (films === ALL || x.lead); }
  function pause(x){ return !filmed(x) ? x.secs || perPhoto : films === ALL ? x.film.length - 1 : Math.min(FILM, x.film.length - 1); }
  function pauses(list){ return list.reduce(function(s, x){ return s + pause(x); }, 0); }
  function when(km){ return (km - a) * perKm + pauses(beats.filter(function(x){ return x.km < km; })); }

  return {
    secs:(b - a) * perKm + pauses(beats),
    when:when,
    start:function(k){
      var i = beats.findIndex(function(x){ return x.k === k; });
      return (beats[i].km - a) * perKm + pauses(beats.slice(0, i));
    },
    at:function(t){
      var paused = 0;
      for(var i = 0; i < beats.length; i++){
        var reach = (beats[i].km - a) * perKm + paused, stop = pause(beats[i]);
        if(t < reach){ break; }
        if(t < reach + stop){ return {km:beats[i].km, seen:before + i + 1, film:filmed(beats[i]) ? beats[i] : null}; }
        paused += stop;
      }
      return {km:Math.min(b, a + (t - paused) / perKm), seen:before + i};
    }
  };
}

// Index of the last point at or before a distance.
function index(day, dist){
  var lo = 0, hi = day.at.length - 1;
  while(lo < hi){
    var mid = (lo + hi + 1) >> 1;
    if(day.at[mid] <= dist){ lo = mid; } else { hi = mid - 1; }
  }
  return lo;
}

// Place, height, speed and slope (%) at a distance into a day.
function spot(day, dist){
  var end = day.line.length - 1, k = index(day, dist), n = Math.min(k + 1, end);
  var span = day.at[n] - day.at[k], f = span > 0 ? Math.max(0, Math.min(1, (dist - day.at[k]) / span)) : 0;
  var back = index(day, dist - SLOPE_KM), on = Math.min(end, index(day, dist + SLOPE_KM) + 1), run = day.at[on] - day.at[back];
  function mix(a, b){ return a + (b - a) * f; }

  return {k:k, p:[mix(day.line[k][0], day.line[n][0]), mix(day.line[k][1], day.line[n][1])],
    z:mix(day.z[k], day.z[n]), v:day.v[n], slope:run > 0 ? (day.z[on] - day.z[back]) / run / 10 : 0};
}

// The line split at its cuts, up to point `end`, closing on `tip` if given.
function pieces(day, end, tip){
  var edges = [0].concat(day.cuts.filter(function(c){ return c <= end; }), end + 1), out = [];
  for(var i = 1; i < edges.length; i++){ out.push(day.line.slice(edges[i - 1], edges[i])); }
  if(tip){ out[out.length - 1].push(tip); }
  return out.filter(function(p){ return p.length > 1; });
}

// Great circle, so flights curve on the flat map and hug the globe.
function arc(a, b){
  var STEPS = 120, SHORT = 1e-4, d = km(a, b) / EARTH_KM, out = [];
  if(d < SHORT){ return [a, b]; }
  for(var i = 0; i <= STEPS; i++){
    var f = i / STEPS, A = Math.sin((1 - f) * d) / Math.sin(d), B = Math.sin(f * d) / Math.sin(d);
    var X = A * Math.cos(a[1] * DEG) * Math.cos(a[0] * DEG) + B * Math.cos(b[1] * DEG) * Math.cos(b[0] * DEG);
    var Y = A * Math.cos(a[1] * DEG) * Math.sin(a[0] * DEG) + B * Math.cos(b[1] * DEG) * Math.sin(b[0] * DEG);
    var Z = A * Math.sin(a[1] * DEG) + B * Math.sin(b[1] * DEG);
    out.push([Math.atan2(Y, X) / DEG, Math.atan2(Z, Math.hypot(X, Y)) / DEG]);
  }
  return out;
}

// `via` holds stops between the two ends, as "lon lat|lon lat". An errand
// ('after') goes back along the day's line and returns. `show`: first ride
// with the finished line on the map.
TRIP.transfers.forEach(function(t){
  var day = TRIP.days.find(function(d){ return d.date === t.date; });
  t.i = t.show = day.i;
  if(t.when === 'after'){
    t.show = day.i + 1;
    t.line = day.line.slice().reverse().concat(day.line);
    return;
  }

  var ends = t.when === 'during'
    ? [day.line[day.cuts[0] - 1], day.line[day.cuts[0]]]
    : [TRIP.days[day.i - 1].line.slice(-1)[0], day.line[0]];
  var via = t.via ? t.via.split('|').map(function(s){ return s.split(' ').map(Number); }) : [];
  var stops = [ends[0]].concat(via, [ends[1]]);
  t.line = stops.slice(1).reduce(function(all, s, k){ return all.concat(arc(stops[k], s)); }, []);
});

function transfers(i, when){ return TRIP.transfers.filter(function(t){ return t.i === i && (!when || t.when === when); }); }

function dayN(date){ return Math.round((Date.parse(date) - first) / DAY_MS) + 1; }

// Where Wil slept on day n, as {name, p}. p is null on a ferry or in transit.
function night(n){
  var day = TRIP.days.filter(function(d){ return d.n <= n; }).pop(), end = day.line[day.line.length - 1];
  var other = TRIP.nights.find(function(x){ return dayN(x.first) <= n && n <= dayN(x.last); });
  if(!other){ return {name:day.to, p:end}; }
  return {name:other.name, p:{here:end, next:(TRIP.days[day.i + 1] || day).line[0], moving:null}[other.where]};
}

// The moment of the trip, in the days off after a ride: {n, text, day, k, p,
// from and to: the days off}.
function findMark(){
  var day = TRIP.days.find(function(d){ return d.photos.some(marked); }), k = day.photos.findIndex(marked), x = day.photos[k][4];
  return {n:x.n, text:x.mark, day:day, k:k, p:night(x.n).p, from:day.n + 1, to:TRIP.days[day.i + 1].n - 1};
}
function marked(p){ return !!(p[4] && p[4].mark); }

// Photos of a ride taken up to the end of day n.
function until(day, n){ return day.beats.filter(function(x){ return x.n <= n; }).length; }

// Country at a distance into a day, and how many so far.
function land(day, dist){ return day.lands.filter(function(l){ return l[0] <= dist; }).pop()[1]; }
function landCount(day, dist){
  var seen = {};
  TRIP.days.slice(0, day.i).forEach(function(d){ d.lands.forEach(function(l){ seen[l[1]] = 1; }); });
  day.lands.forEach(function(l){ if(l[0] <= dist){ seen[l[1]] = 1; } });
  return Object.keys(seen).length;
}

var mark = findMark();

// Playback list. `t` is each act's start in seconds, `n` its day of the trip.
// A ride runs from km `a` to km `b`: a quote can stop it on the way.
var acts = [], clock = 0;
function act(a){ a.t = clock; clock += a.secs; acts.push(a); }
act({type:'start', i:0, n:1, secs:START});     // fly in to Sofia while its tiles load
TRIP.days.forEach(function(day, i){
  var before = i ? TRIP.days[i - 1].n : 0;
  var errand = i ? transfers(i - 1, 'after')[0] : null;
  // Before a flight the camera pulls out, so the globe's tiles load in time.
  var flying = transfers(i, 'before').some(function(t){ return t.mode === 'flight'; });
  var lastShot = i ? Math.max.apply(null, TRIP.days[i - 1].beats.map(function(x){ return x.n; }).concat(0)) : 0;
  var since = transfers(i, 'before').reduce(function(s, t){ return t.since ? dayN(t.since) : s; }, day.n);
  for(var n = before + 1; n < since; n++){
    if(errand && n === before + 1){ act({type:'move', i:i - 1, n:n, move:errand, secs:MOVE.errand}); continue; }
    // A day off with photos stops for them.
    var ridden = TRIP.days[i - 1], shots = until(ridden, n) - until(ridden, n - 1);
    act({type:'rest', i:i - 1, n:n, secs:ridden.beats.reduce(function(t, x){ return x.n === n ? t + (x.secs || PHOTO) : t; }, 0) || REST, shots:shots, mark:n === mark.n, far:flying && n > lastShot});
  }
  transfers(i, 'before').forEach(function(t){ act({type:'move', i:i, n:since, last:day.n, move:t, secs:MOVE[t.mode]}); });

  var stop = day.quoteKm === null ? day.km : day.quoteKm;
  function go(a, b){
    if(b <= a){ return; }
    var p = pace(day, a, b, Math.max(RIDE_MIN / (b - a), SEC_PER_100KM / 100), PHOTO, LEAD);
    act({type:'ride', i:i, n:day.n, a:a, b:b, secs:p.secs, pace:p});
  }
  go(0, stop);
  if(day.quote){ act({type:'hold', i:i, n:day.n, a:stop, b:stop, secs:HOLD}); }
  go(stop, day.km);
});
act({type:'finale', i:TRIP.days.length - 1, n:TRIP.length, secs:FINALE});     // pull out to the whole route

function sum(list, key){ return list.reduce(function(s, d){ return s + (d[key] || 0); }, 0); }

// Totals for a set of days. Speed and watts use only days with a real clock.
function totals(days){
  var timed = days.filter(function(d){ return d.hours; }), hours = sum(timed, 'hours'), dist = sum(days, 'km');
  return {rides:days.length, kmRide:dist / days.length, upPer100:sum(days, 'up') / dist * 100,
    hoursRide:hours / timed.length, speed:sum(timed, 'km') / hours,
    watts:timed.reduce(function(s, d){ return s + d.watts * d.hours; }, 0) / hours};
}

function dateOf(n){
  return new Date(first + (n - 1) * DAY_MS).toLocaleDateString('en-US', {timeZone:'UTC', weekday:'short', month:'long', day:'numeric'});
}

return {days:TRIP.days, length:TRIP.length, moves:TRIP.transfers, acts:acts, secs:clock, LEGS:LEGS, MODES:MODES, EVEREST_M:EVEREST_M,
  mark:mark, night:night, until:until, land:land, landCount:landCount, middle:function(){ return arc(TRIP.days[0].line[0], TRIP.days[TRIP.days.length - 1].line[0])[60]; },
  pace:pace, filmKm:filmKm, ALL:ALL, spot:spot, pieces:pieces, transfers:transfers, totals:totals, dateOf:dateOf,
  leg:function(k){ return TRIP.days.filter(function(d){ return d.leg === k; }); },
  byN:function(n){ return TRIP.days.find(function(d){ return d.n === n; }); }};
})();
