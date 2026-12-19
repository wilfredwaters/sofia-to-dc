// Trip model: decodes data.js, answers questions about days and legs, and
// lays the trip out as a list of acts for playback. No map, no page.
//
//   start -> rest -> move (ferry) -> ride -> hold (quote) -> rest -> ... -> finale
var Trip = (function(){
var LEGS = [
  {name:tr('Sofia to Vienna'), last:'2018-06-16', color:'#ffb703'},
  {name:tr('Vienna to London'), last:'2018-07-10', color:'#ff6b9a'},
  {name:tr('Newfoundland to DC'), last:'2018-08-19', color:'#4cc9f0'}
];
var MODES = {
  ferry:{name:tr('Ferry'), color:'#9ad1ff'}, train:{name:tr('Train'), color:'#ffffff'}, flight:{name:tr('Flight'), color:'#d9b8ff'},
  errand:{name:tr('Bus to Sofia for a tube'), color:'#ff6a5c'},
  lift:{name:tr('Car lift'), color:'#b7f397'}, gap:{name:tr('Ridden, not recorded'), color:'#ffcf8a'}
};
var EVEREST_M = 8849, EARTH_KM = 6371, DAY_MS = 864e5, DEG = Math.PI / 180;

// Seconds at 1x
var SEC_PER_100KM = 1, RIDE_MIN = 0.4, FIRST_RIDE = 4, REST = 0.14, HOLD = 2.8, START = 2.6, FINALE = 8, PHOTO = 0.35;
var LAPSE = 0.15, VIDEO = 2, MARK = 6;        // a frame of a time-lapse; a video; a video the rider moves with
// While a video plays the ride covers `least` to `most` km at about `speed` km a second, for at least `secs`.
var TOUR_ROLL = {least:20, most:100, speed:14, secs:4}, RIDE_ROLL = {least:4, most:16, speed:2, secs:4};
var SLOPE_KM = 0.5, AFTER_START = 1e-6;
var MOVE = {ferry:1, train:4, flight:5, errand:7, journal:1.2, lift:0.4, gap:0.3};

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
    return {k:k, file:p[0], km:p[2], n:x.n || day.n, lapse:!!x.lapse, secs:x.mark ? MARK : x.lapse ? LAPSE : x.kind && x.kind !== 'sphere' ? VIDEO : 0, film:x.film ? x.secs : 0};
  }).sort(function(a, b){ return a.n - b.n || a.km - b.km || a.k - b.k; });
  day.speed = day.hours ? day.km / day.hours : null;

  day.at = day.line.map(function(p, k){
    if(k && t.cuts.indexOf(k) < 0){ sum += km(day.line[k - 1], p); }
    return sum;
  });
  // Stretch to the recorded distance: thinning and trimming shorten the line.
  day.at = day.at.map(function(d){ return d * day.km / sum; });
}

TRIP.days.forEach(unpack);

// Timing of a ride from km a to km b. It pauses a moment at each photo. A video
// shot while riding doesn't stop the map: it plays while the ride goes on.
//
//   ride | photo | ride | video starts ~~~~ ride on ~~~~ | ride | photo
//
// at(t) gives {km, seen: photos passed, film: the beat whose video is playing};
// when(km) is the time it gets there, start(k) the time it reaches photo k.
// rolls: TOUR_ROLL or RIDE_ROLL. whole: a photo k whose video plays to its end.
function pace(day, a, b, perKm, perPhoto, rolls, whole){
  var seen = day.beats.filter(function(x){ return a > 0 && x.n === day.n && x.km <= a; }).length;
  var beats = day.beats.slice(seen).filter(function(x){ return x.n === day.n && x.km <= b; });
  var pieces = [], starts = {}, t = 0, at = a, roll = null;

  function add(to, secs){ pieces.push({t:t, secs:secs, from:at, to:to, seen:seen, film:roll && roll.beat}); t += secs; at = to; }
  function rideTo(to){
    if(roll && roll.to <= to){ add(roll.to, (roll.to - at) * roll.perKm); roll = null; }
    if(to > at){ add(to, (to - at) * (roll ? roll.perKm : perKm)); }
  }
  // How far the ride goes on while a video plays: up to the next video or time-lapse.
  function rollFrom(x, i){
    if(!x.film){ return null; }
    var all = x.k === whole, next = beats.slice(i + 1).find(function(y){ return y.lapse || (y.film && !all); });
    var most = all ? x.film * rolls.speed : rolls.most, km = Math.min(x.km + most, b, next ? next.km : b) - x.km;
    if(km < rolls.least && !all){ return null; }
    var secs = all ? x.film : Math.max(rolls.secs, km / rolls.speed);
    return {beat:x, to:x.km + km, perKm:secs / km};
  }

  beats.forEach(function(x, i){
    rideTo(x.km);
    starts[x.k] = t;
    seen++;
    if(roll){ return; }
    roll = rollFrom(x, i);
    if(roll){ return; }
    // Videos shot close together: the last one plays, the others go by like photos.
    var another = x.film && beats.slice(i + 1).some(function(y){ return y.film && y.km - x.km < rolls.least; });
    add(at, another ? perPhoto : x.secs || perPhoto);
  });
  rideTo(b);

  return {
    secs:t,
    start:function(k){ return starts[k]; },
    when:function(km){
      var p = pieces.find(function(x){ return x.to >= km; });
      return p ? p.t + (p.to > p.from ? p.secs * Math.max(0, km - p.from) / (p.to - p.from) : 0) : t;
    },
    at:function(now){
      var p = pieces.find(function(x){ return now < x.t + x.secs; }) || pieces[pieces.length - 1];
      return {km:p.from + (p.to - p.from) * Math.min(1, p.secs ? (now - p.t) / p.secs : 1), seen:p.seen, film:p.film};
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
  // One in the middle of a ride shows from there on: rides ask for i + 0.5 before it, i + 1 after.
  if(t.when === 'during'){ t.show = day.i + .5; t.km = day.at[day.cuts[0]]; }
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

// Transfers to list with a ride: one taken that evening belongs to it, not to the next ride.
function notes(i){
  function evening(t){ return t.when === 'before' && t.since === TRIP.days[t.i - 1].date; }
  return transfers(i).filter(function(t){ return !evening(t); }).concat(transfers(i + 1).filter(evening));
}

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

// What Wil wrote on a day off, if anything: {n, date, title, text}.
function rest(n){ return TRIP.rests.find(function(r){ return r.n === n; }); }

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
act({type:'start', i:0, n:1, secs:START});     // fly from the whole route to Sofia
TRIP.days.forEach(function(day, i){
  var before = i ? TRIP.days[i - 1].n : 0;
  var errand = i ? transfers(i - 1, 'after')[0] : null;
  // Before a flight the camera pulls out, so the globe's tiles load in time.
  var flying = transfers(i, 'before').some(function(t){ return t.mode === 'flight'; });
  var lastShot = i ? Math.max.apply(null, TRIP.days[i - 1].beats.map(function(x){ return x.n; }).concat(0)) : 0;
  var since = transfers(i, 'before').reduce(function(s, t){ return t.since ? dayN(t.since) : s; }, day.n);
  // A transfer on the evening of the last ride comes before the days off.
  var evening = i > 0 && since === before;
  function travel(n, last){
    transfers(i, 'before').forEach(function(t){ act({type:'move', i:i, n:n, last:last, evening:evening, move:t, secs:MOVE[t.mode]}); });
  }
  if(evening){ travel(before, before); }
  for(var n = before + 1; n < (evening ? day.n : since); n++){
    if(errand && n === before + 1){ act({type:'move', i:i - 1, n:n, move:errand, secs:MOVE.errand}); continue; }
    // A day off with photos stops for them.
    var ridden = TRIP.days[i - 1], shots = until(ridden, n) - until(ridden, n - 1);
    act({type:'rest', i:i - 1, n:n, secs:ridden.beats.reduce(function(t, x){ return x.n === n ? t + (x.secs || PHOTO) : t; }, 0) || (TRIP.rests.some(function(r){ return r.n === n; }) ? MOVE.journal : REST), shots:shots, moved:evening, mark:n === mark.n, far:flying && n > lastShot});
  }
  if(!evening){ travel(since, day.n); }

  var stop = day.quoteKm === null ? day.km : day.quoteKm;
  function go(a, b){
    if(b <= a){ return; }
    var p = pace(day, a, b, Math.max((i ? RIDE_MIN : FIRST_RIDE) / (b - a), SEC_PER_100KM / 100), PHOTO, TOUR_ROLL);
    act({type:'ride', i:i, n:day.n, a:a, b:b, secs:p.secs, pace:p});
  }
  // The ride stops for its quote, and for a train or ferry on the way.
  var stops = transfers(i, 'during').map(function(t){ return {km:t.km, act:{type:'move', i:i, n:day.n, move:t, secs:MOVE[t.mode]}}; });
  if(day.quote){ stops.push({km:stop, act:{type:'hold', i:i, n:day.n, a:stop, b:stop, secs:HOLD}}); }
  // Day 1 sets off with its Sofia photos already shown.
  var from = i ? 0 : AFTER_START;
  stops.sort(function(a, b){ return a.km - b.km; }).forEach(function(s){ go(from, s.km); act(s.act); from = s.km; });
  go(from, day.km);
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
  return new Date(first + (n - 1) * DAY_MS).toLocaleDateString(LOCALE, {timeZone:'UTC', weekday:'short', month:'short', day:'numeric', year:'numeric'});
}

// A hill's angle when the terrain is drawn `times` as tall, and the pitch that looks over it.
var PLANNED = 3, CLEAR = 2, STEEPEST = 20;
function taller(hill, times){ return Math.atan(Math.tan(hill * DEG) * times / PLANNED) / DEG; }
function tilt(hill, times, most){ return Math.max(STEEPEST, Math.min(most, 90 - taller(hill, times) - CLEAR)); }

// Camera at a distance into a day, from views.js: {bearing, hill: degrees, at 3x height}. name: 'tour' or 'ride'.
var VIEW_KM = {tour:5, ride:1};
function camera(day, dist, name){
  return mixView(VIEWS[day.date][name], dist / VIEW_KM[name]);
}
function mixView(list, at){
  var x = Math.max(0, Math.min(list.length - 1, at));
  var a = list[Math.floor(x)], b = list[Math.ceil(x)], f = x - Math.floor(x), swing = (b[0] - a[0] + 540) % 360 - 180;
  return {bearing:a[0] + swing * f, hill:a[1] + (b[1] - a[1]) * f};
}
return {taller:taller, tilt:tilt, camera:camera, days:TRIP.days, length:TRIP.length, moves:TRIP.transfers, acts:acts, secs:clock, LEGS:LEGS, MODES:MODES, EVEREST_M:EVEREST_M,
  rest:rest, rests:TRIP.rests, mark:mark, night:night, until:until, land:land, landCount:landCount, middle:function(){ return arc(TRIP.days[0].line[0], TRIP.days[TRIP.days.length - 1].line[0])[60]; },
  pace:pace, RIDE_ROLL:RIDE_ROLL, spot:spot, pieces:pieces, transfers:transfers, notes:notes, totals:totals, dateOf:dateOf,
  leg:function(k){ return TRIP.days.filter(function(d){ return d.leg === k; }); },
  byN:function(n){ return TRIP.days.find(function(d){ return d.n === n; }); }};
})();
