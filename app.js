// The page: playback, the day panel, tabs, layers and photos.
//
// Two modes. TOUR plays the whole trip from Trip.acts; RIDE replays one day
// close up. A link like #2018-05-27 opens a day, and #2018-05-27/ride/40
// opens its replay at km 40. #met opens the moment Wil met their wife.
(function(){
var TOUR = 'tour', RIDE = 'ride';

// Cameras. All oblique except the ocean crossing, which needs the globe.
var GLOBE_CAM = {zoom:2.6, pitch:20, bearing:0}, SEA_CAM = {zoom:7.4, pitch:58, bearing:0}, ERRAND_CAM = {zoom:8.8, pitch:62, bearing:-60};
var TOUR_CAM = {zoom:9, pitch:66, turn:.3}, HOLD_CAM = {zoom:9.8, pitch:68, turn:.3}, MARK_CAM = {zoom:12.5, pitch:60, turn:.3}, RIDE_CAM = {zoom:12.2, pitch:62, turn:.35}, FILM_CAM = {zoom:16.2, pitch:60, turn:.5};
var MARK_COLOR = '#e8203f', FINALE_GLIDE = .9;                          // slower than the rest
var TOUR_LOOK_KM = 25, RIDE_LOOK_KM = 1.2, FILM_LOOK_KM = .06;      // how far ahead the camera faces

var RIDE_SECS_PER_KM = 0.35, RIDE_LEAST = 18, RIDE_MOST = 50, RIDE_PHOTO = 1.6, MAX_FRAME = 0.1;
var AMERICAN_LEG = 2, photosOn = true;
var JUMP = Infinity, STAY = 0;                  // camera time: go at once, or don't move

function $(id){ return document.getElementById(id); }
var num = Charts.num, days = Trip.days;
var mode = TOUR, playing = false, clock = 0, ride = null, metric = 'km', last = 0;
var shownDay = null, shownPhotos = null;
var box = $('box'), bigVideo = box.querySelector('video');

var speed = dock.speed($('play'));
dock.panel({id:'panel', side:'right', width:400, bottom:'var(--strip)'});

function add(html){ var t = document.createElement('template'); t.innerHTML = html; return view.el.appendChild(t.content.firstChild); }
var hud = add('<div id="hud" hidden></div>');
var place = add('<div id="place" hidden><b></b><span></span></div>');
var mini = Mini(view.el);
var card = add('<div id="card" hidden><div class="bar"><button type="button" class="grip" title="Drag to move" aria-label="Photo panel. Arrow keys move it.">Photos</button><button type="button" class="sound" hidden></button></div>'
  + '<button type="button" class="shot" aria-label="Enlarge the photo"><img alt=""></button>'
  + '<canvas class="sphere" tabindex="0" role="button" aria-label="360 photo. Arrow keys look around, Enter enlarges." hidden></canvas><p></p></div>');
floating(card, card.querySelector('.grip'), view.el, function(){});
var follow = add('<button id="follow" type="button" hidden>Follow the rider</button>');
var intro = add('<div id="intro"><h1>Sofia to Washington DC by bicycle</h1>'
  + '<p>I worked in Kuwait, then in Qatar. Significant moral injuries built up there. In May 2018 I started riding west.</p>'
  + '<p>92 days. 17 countries. No training.</p><button type="button">▶ Ride along</button></div>');

function esc(s){ return s.replace(/[&<>"]/g, function(c){ return {'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;'}[c]; }); }
function color(d){ return Trip.LEGS[d.leg].color; }

// ---- What is happening at the current moment ----

// {act, n: day of the trip, day, share: of the act, km: ridden so far that day, seen: photos passed, film: see Trip.pace}
function moment(){
  if(mode === RIDE){
    var r = ride.pace.at(ride.t);
    return {act:{type:RIDE}, n:days[ride.i].n, day:days[ride.i], share:0, km:filmAt(r, days[ride.i]), seen:r.seen, film:r.film};
  }
  var a = Trip.acts.filter(function(x){ return x.t <= clock; }).pop(), d = days[a.i], share = Math.min(1, (clock - a.t) / a.secs);
  var now = a.pace ? a.pace.at(clock - a.t) : null;
  var km = {start:0, ride:now && filmAt(now, d), hold:a.a, move:a.move && a.move.when === 'after' ? d.km : 0, rest:d.km, finale:d.km}[a.type];
  // A long transfer runs over several days.
  var n = a.last ? Math.min(a.last, a.n + Math.floor((a.last - a.n + 1) * share)) : a.n;
  var seen = {start:0, ride:now && now.seen, hold:a.a ? d.beats.filter(function(x){ return x.n === d.n && x.km <= a.a; }).length : 0, move:km ? Trip.until(d, d.n) : 0,
    rest:a.far ? 0 : Trip.until(d, a.n - 1) + Math.ceil((a.shots || 0) * share), finale:0}[a.type];
  return {act:a, n:n, day:d, share:share, km:km, seen:seen, film:now && now.film};
}

// In a film the video sets the rider's place, so the two stay together.
function onScreen(d, film){ return !!cardNow && cardNow.d === d && cardNow.k === film.k; }
function filmAt(now, d){ return now.film ? Trip.filmKm(now.film, onScreen(d, now.film) ? cardVideo.currentTime : 0) : now.km; }

// ---- Drawing ----

function rideCells(m){
  var s = Trip.spot(m.day, m.km), slope = Math.round(s.slope);
  var cells = [[num(m.km, 1), 'km of ' + num(m.day.km)], [num(s.z), 'm elevation'], [(slope > 0 ? '+' : '') + slope + '%', 'slope']];
  return m.day.hours ? cells.concat([[num(s.v), 'km/h']]) : cells;
}

// During a transfer to a new ride: the ride before it.
function leaving(m){ return m.act.type === 'move' && m.act.move.when === 'before' ? days[m.day.i - 1] : null; }

function tourCells(m){
  var f = m.km / m.day.km, d = leaving(m) || m.day, lands = Trip.landCount(d, leaving(m) ? d.km : m.km);
  function total(key){ return days.slice(0, m.day.i).reduce(function(s, d){ return s + (d[key] || 0); }, 0) + (m.day[key] || 0) * f; }
  return [[m.n, 'of ' + Trip.length + ' days'], [num(total('km')), 'km'], [num(total('up')), 'm up, ' + num(total('up') / Trip.EVEREST_M, 1) + ' Everests'],
    [num(total('hours')), 'hours moving'], [lands, lands === 1 ? 'country' : 'countries']];
}

function drawHud(m){
  hud.innerHTML = (mode === RIDE ? rideCells(m) : tourCells(m)).map(function(c){ return '<div><b>' + c[0] + '</b>' + c[1] + '</div>'; }).join('');
}

// Country now, and where the night is spent.
function drawPlace(m){
  var from = leaving(m), here = Trip.land(m.day, m.km), old = from ? Trip.land(from, from.km) : here;
  place.style.setProperty('--leg', color(m.day));
  place.firstChild.textContent = old === here ? here : old + ' to ' + here;
  place.lastChild.textContent = 'Tonight: ' + Trip.night(m.n).name;
}

// Compass direction of travel around a point of the day.
function heading(d, at, look){
  var a = Trip.spot(d, Math.max(0, Math.min(at, d.km - look))).p, b = Trip.spot(d, Math.min(d.km, at + look)).p;
  return Math.atan2((b[0] - a[0]) * Math.cos(a[1] * Math.PI / 180), b[1] - a[1]) * 180 / Math.PI;
}

function drawMove(m, dt){
  var t = m.act.move, p = t.line[Math.min(t.line.length - 1, Math.floor(t.line.length * m.share))], M = Trip.MODES[t.mode];
  var cam = {flight:GLOBE_CAM, errand:ERRAND_CAM}[t.mode] || SEA_CAM;
  view.route(m.day, t.when === 'after' ? Trip.spot(m.day, m.day.km) : null);
  view.moves(t.show, t, m.share);
  view.rider(p, M.name, M.color);
  view.aim(Object.assign({center:p}, cam), dt);
}

function drawMap(m, dt){
  var d = m.day, type = m.act.type;
  if(type === 'move'){ drawMove(m, dt); return; }
  if(type === 'finale'){
    view.route(d, Trip.spot(d, d.km));
    view.moves(d.i + 1, null, 0);
    view.rider(d.line[d.line.length - 1], 'DC', color(d));
    view.aim(Object.assign({glide:FINALE_GLIDE}, view.whole()), dt);
    return;
  }

  var s = Trip.spot(d, m.km), cam = m.film ? FILM_CAM : m.act.mark ? MARK_CAM : mode === RIDE ? RIDE_CAM : type === 'hold' ? HOLD_CAM : m.act.far ? GLOBE_CAM : TOUR_CAM;
  var text = mode === RIDE ? num(m.km, m.film ? 2 : 1) + ' km' : m.act.mark ? Trip.mark.text : type === 'rest' ? 'Off the bike' : type === 'start' ? d.from : 'Day ' + d.n + ': ' + num(m.km) + ' km';
  // A day off with photos shows the town Wil was in.
  var here = m.act.shots && Trip.night(m.n).p || s.p;
  view.route(d, s);
  view.moves(d.i + 1, null, 0);
  view.rider(here, text, m.act.mark ? MARK_COLOR : color(d));
  view.aim(Object.assign({center:here, bearing:m.act.far ? 0 : heading(d, m.km, m.film ? FILM_LOOK_KM : mode === RIDE ? RIDE_LOOK_KM : TOUR_LOOK_KM)}, cam), dt);
}

// What a photo is: a plain one has no kind.
var SPHERE = 'sphere', CLIP = 'clip', SPHERE_CLIP = 'sphere clip';
var KINDS = {};
KINDS[SPHERE] = {badge:'360°', note:'360°: drag to look around'};
KINDS[CLIP] = {badge:'▶', note:'Video'};
KINDS[SPHERE_CLIP] = {badge:'▶ 360°', note:'360° video: drag to look around'};
function kind(p){ return p[4] && p[4].kind; }
function round(p){ return kind(p) === SPHERE || kind(p) === SPHERE_CLIP; }
function clip(p){ return kind(p) === CLIP || kind(p) === SPHERE_CLIP; }
function file(folder, p, type){ return folder + '/' + p[0].replace('.jpg', type || '.jpg'); }

// Caption and place of a photo. place: '' is an exact time, null approximate.
function caption(p){
  return [p[1], p[3], p[3] === null ? 'Place approximate' : '', p[4] && p[4].time, kind(p) && KINDS[kind(p)].note].filter(Boolean).join('. ');
}
// The day a photo was taken: it may be a day off after the ride.
function dayOf(d, p){ return p[4] && p[4].n || d.n; }

// The photo panel: the last photo passed, or a quote with its picture. At most
// three changes a second, whatever the playback speed: faster would flash.
// Time-lapse frames look alike and blend, so they may run faster.
// A 360 photo that stays gets its full picture.
var CARD_MS = 333, LAPSE_MS = 140, AHEAD = 12, FULL_MS = 700, cardAt = 0, cardNow = null, fullTimer = 0;
var cardSphere = Sphere(card.querySelector('.sphere'), enlarge);
var cardVideo = document.createElement('video'), early = [];
cardVideo.loop = cardVideo.playsInline = true;

// Sound is on until switched off. A browser that refuses sound before the first
// press gets a silent video instead.
var soundOn = true;
function start(v){
  v.play().catch(function(e){
    if(e.name !== 'NotAllowedError' || v.muted){ return; }
    v.muted = true;
    v.play().catch(function(){});
  });
}
function setSound(on){
  soundOn = on;
  cardVideo.muted = bigVideo.muted = !on;
  document.querySelectorAll('.sound').forEach(function(b){
    b.textContent = on ? 'Sound on' : 'Sound off';
    b.title = on ? 'Turn sound off' : 'Turn sound on';
    b.setAttribute('aria-label', b.title);
  });
}
document.querySelectorAll('.sound').forEach(function(b){ b.onclick = function(){ setSound(!soundOn); }; });
cardVideo.hidden = true;
card.querySelector('.shot').appendChild(cardVideo);     // shown for a plain video; a 360 one is drawn by cardSphere

function lapse(p){ return !!(p && p[4] && p[4].lapse); }
// Fetch the next frames of a time-lapse early.
function fetchAhead(d, k, folder, count){
  early = d.photos.slice(k + 1).filter(lapse).slice(0, count).map(function(p){ var img = new Image(); img.src = file(folder, p); return img; });
}

function drawSphere(d, k){
  var p = d.photos[k];
  clearTimeout(fullTimer);
  cardVideo.pause();
  cardVideo.hidden = kind(p) !== CLIP;
  card.querySelector('.sound').hidden = !clip(p);
  card.querySelector('img').hidden = kind(p) === CLIP;
  if(clip(p)){
    cardVideo.poster = file('small', p);
    cardVideo.src = file('clips', p, '.mp4');
    cardVideo.muted = !soundOn;
    if(playing){ start(cardVideo); }
  }
  if(!round(p)){ cardSphere.stop(); return; }
  cardSphere.show(file('small', p));
  if(lapse(p) && playing){ fetchAhead(d, k, 'small', AHEAD); }
  if(kind(p) === SPHERE_CLIP){
    // Until it plays, its first frame stands in.
    cardVideo.onplaying = function(){ if(cardNow && cardNow.p === p){ cardSphere.play(cardVideo); } };
  }
  if(kind(p) === SPHERE){ fullTimer = setTimeout(function(){ cardSphere.show(file('small', p), file('spheres', p)); }, FULL_MS); }
}
function drawCard(m){
  var d = m.day, beat = d.beats[m.seen - 1], quoting = m.act.type === 'hold', met = !!m.act.mark;
  var k = quoting ? d.photos.findIndex(function(p){ return p[0] === d.lead; }) : beat ? beat.k : -1, p = d.photos[k];
  card.hidden = !p || !photosOn;
  if(card.hidden){ cardVideo.pause(); cardSphere.stop(); clearTimeout(fullTimer); cardNow = null; }
  if(!p || (cardNow && cardNow.p === p && cardNow.quoting === quoting)){ return; }
  if(playing && (performance.now() - cardAt < (lapse(p) && lapse(cardNow && cardNow.p) ? LAPSE_MS : CARD_MS) || cardSphere.busy())){ return; }
  cardAt = performance.now();
  cardNow = {d:d, k:k, p:p, quoting:quoting};
  card.querySelector('.shot').hidden = round(p);
  card.querySelector('.sphere').hidden = !round(p);
  drawSphere(d, k);
  if(!round(p)){ card.querySelector('img').src = file('small', p); }
  card.querySelector('.grip').textContent = 'Day ' + dayOf(d, p) + ', photo ' + (k + 1) + ' of ' + d.photos.length;
  card.querySelector('p').textContent = met ? Trip.mark.text : quoting ? '“' + d.quote + '”' : caption(p);
  card.classList.toggle('quoting', quoting || met);
  card.classList.toggle('met', met);
}

// During a film the clock waits for the video to load, and the video keeps the
// clock's speed. Every video in the panel stops when playback does.
var WAIT_MOST = 8, waited = 0;
function holdFilm(m, dt){
  if(!m.film){ waited = 0; return false; }
  var ready = onScreen(m.day, m.film) && cardVideo.readyState >= cardVideo.HAVE_FUTURE_DATA;
  waited = ready ? 0 : waited + dt;
  return !ready && waited < WAIT_MOST && photosOn;
}
function syncVideo(m){
  if(!cardNow || !clip(cardNow.p)){ return; }
  cardVideo.playbackRate = m.film ? speed() : 1;
  if(!playing){ cardVideo.pause(); return; }
  if(cardVideo.paused){ start(cardVideo); }
}

function stat(v, label){ return '<div><b>' + v + '</b>' + label + '</div>'; }
function moved(text){ return '<p class="moved">' + esc(text) + '</p>'; }

function dayHtml(d){
  var stats = stat(num(d.km), 'km ridden') + stat(num(d.up), 'm climbed');
  if(d.hours){
    stats += stat(num(d.speed, 1), 'km/h average') + stat(num(d.hours, 1), 'hours moving, ' + num(d.out, 1) + ' out')
      + stat(num(d.kcal), 'kcal (estimate)') + stat(num(d.watts), 'watts (estimate)');
  }
  return '<div class="when"><span>Day ' + d.n + ', ' + Trip.dateOf(d.n) + '</span><button type="button" data-step="-1" aria-label="Previous ride">‹</button><button type="button" data-step="1" aria-label="Next ride">›</button></div>'
    + '<h2>' + esc(d.title) + '</h2><p class="where">' + esc(d.from === d.to ? 'Around ' + d.to : d.from + ' to ' + d.to) + '<br><span class="night">Night: ' + esc(Trip.night(d.n).name) + '</span></p>'
    + '<div class="stats">' + stats + '</div>' + Charts.profile(d)
    + '<div class="scale"><span>0 km</span><span>Highest point ' + num(d.top) + ' m</span><span>' + num(d.km) + ' km</span></div>'
    + '<button type="button" class="ride3d">▶ Ride this day up close</button>'
    + (d.hours ? '' : moved('I didn\'t record this day. The line is a placeholder route, added later for the distance.'))
    + (d === Trip.mark.day ? '<button type="button" class="wife" data-met="1">\u2665\uFE0E ' + Trip.mark.text + ' in ' + esc(d.to) + '</button>' : '')
    + Trip.transfers(d.i).map(function(t){ return moved(t.text); }).join('')
    + '<div class="photos"></div><div class="report">' + d.text.split(/\n+/).filter(function(p){ return p.trim(); }).map(function(p){ return '<p>' + esc(p) + '</p>'; }).join('') + '</div>';
}

function drawDay(m){
  var d = m.day;
  if(shownDay !== d.n){
    shownDay = d.n;
    shownPhotos = null;
    $('day').style.setProperty('--leg', color(d));
    $('day').innerHTML = dayHtml(d);
    if(!$('day').hidden){ $('panel').scrollTop = 0; }
  }
  Charts.progress(m.km / d.km);

  // Photos wait for a pause, or a full play would fetch all of them.
  if((playing && mode === TOUR) || shownPhotos === d.n){ return; }
  shownPhotos = d.n;
  $('day').querySelector('.photos').innerHTML = d.photos.map(function(p, k){
    return '<button type="button" data-photo="' + k + '"><img loading="lazy" src="small/' + p[0] + '" alt="' + esc(p[1] || 'Photo ' + (k + 1) + ' from day ' + dayOf(d, p)) + '">' + (kind(p) ? '<i>' + KINDS[kind(p)].badge + '</i>' : '') + '</button>';
  }).join('');
}

function tipText(n){
  var M = Charts.METRICS[metric], v = Charts.value(n, metric), avg = Charts.weekly(n, metric);
  var today = v !== null ? num(v, M.digits) + ' ' + M.unit : Trip.byN(n) ? 'no data' : 'no ride';
  var week = avg === null ? '' : '. 7-day average (white line): ' + num(avg, M.digits) + ' ' + M.unit + (M.each === 'riding' ? ', riding days only' : ', rest days included');
  return 'Day ' + n + ', ' + Trip.dateOf(n) + ': ' + today + week;
}

function draw(dt){
  var m = moment(), n = m.n;
  drawHud(m);
  drawPlace(m);
  view.photos(m.day, m.act.mark ? 0 : m.seen);
  view.mark(n > Trip.mark.n);
  mini.frame(m.act.type === 'finale' || (m.act.move && m.act.move.mode === 'flight') ? Mini.ALL : m.day.leg === AMERICAN_LEG ? Mini.AMERICA : Mini.EUROPE);
  drawMap(m, dt);
  drawCard(m);
  syncVideo(m);
  drawDay(m);
  Charts.timeline($('chart'), metric, n, m.km / m.day.km);
  $('tip').textContent = tipText(n);
  $('chart').setAttribute('aria-valuenow', n);
  $('chart').setAttribute('aria-valuetext', tipText(n));
  $('tour').hidden = mode === TOUR;
}

// ---- Playback ----

function play(){
  if(playing){ return; }
  playing = true;
  $('play').textContent = '❚❚ Pause';
  intro.hidden = true;
  hud.hidden = place.hidden = false;
  last = performance.now();
  requestAnimationFrame(frame);
}

function pause(){
  playing = false;
  $('play').textContent = '▶ Play';
}

function frame(now){
  if(!playing){ return; }
  var dt = Math.max(0, Math.min(MAX_FRAME, (now - last) / 1000)), end;
  last = now;

  if(holdFilm(moment(), dt)){ draw(dt); requestAnimationFrame(frame); return; }
  if(mode === RIDE){
    ride.t = Math.min(ride.pace.secs, ride.t + dt * speed());
    end = ride.t >= ride.pace.secs;
  } else {
    clock = Math.min(Trip.secs, clock + dt * speed());
    end = clock >= Trip.secs;
  }

  if(end){ pause(); }
  draw(dt * Math.max(1, speed()));
  if(playing){ requestAnimationFrame(frame); }
}

// Show a new place at once and take the camera back.
function settle(){
  intro.hidden = true;
  hud.hidden = place.hidden = false;
  follow.hidden = true;
  view.follow();
  draw(JUMP);
}

// The last ride on or before day n. Paused, the whole day shows; playing, it starts.
function goTo(n){
  var d = days.filter(function(x){ return x.n <= n; }).pop();
  var acts = Trip.acts.filter(function(x){ return x.b !== undefined && x.i === d.i; });
  var rides = acts.filter(function(x){ return x.type === 'ride'; }), a = rides[rides.length - 1];
  mode = TOUR;
  clock = playing ? acts[0].t : a.t + a.secs * .9999;
  settle();
}

// The moment of the trip. Paused, it stays on the photo.
function goMark(){
  var a = Trip.acts.find(function(x){ return x.mark; });
  mode = TOUR;
  clock = a.t + (playing ? 0 : a.secs / 2);
  settle();
}

function startRide(i, atKm){
  mode = RIDE;
  var d = days[i], secs = Math.max(RIDE_LEAST, Math.min(RIDE_MOST, d.km * RIDE_SECS_PER_KM)), pace = Trip.pace(d, 0, d.km, secs / d.km, RIDE_PHOTO, Trip.ALL);
  ride = {i:i, t:pace.when(atKm), pace:pace};
  settle();
}

// Plays a video shot while riding: the map follows the rider through it.
function startFilm(d, k){
  startRide(d.i, 0);
  ride.t = ride.pace.start(k);
  cardNow = null;
  settle();
  play();
}

// A video with a track plays beside the map; anything else opens large.
function pick(d, k){
  pause();
  if(d.beats.some(function(x){ return x.k === k && x.film; })){ startFilm(d, k); return; }
  draw(STAY);
  openPhoto(d, k);
}

function toggle(){
  if(playing){ pause(); draw(STAY); return; }
  if(mode === TOUR && clock >= Trip.secs){ clock = 0; }
  if(mode === RIDE && ride.t >= ride.pace.secs){ ride.t = 0; }
  play();
}

// ---- Controls ----

$('play').onclick = toggle;
intro.querySelector('button').onclick = toggle;
$('tour').onclick = function(){ pause(); goTo(days[ride.i].n); };
follow.onclick = function(){ follow.hidden = true; view.follow(); if(!playing){ draw(JUMP); } };

function north(on){
  $('north').setAttribute('aria-pressed', on);
  view.north(on, function(){ $('north').setAttribute('aria-pressed', false); });
  if(!on && !playing && !hud.hidden){ draw(JUMP); }
}
view.onPhoto(pick);
function enlarge(){ pause(); draw(STAY); openPhoto(cardNow.d, cardNow.k); }
card.querySelector('.shot').onclick = enlarge;
var LOOK = 12, LOOKS = {ArrowLeft:[-LOOK, 0], ArrowRight:[LOOK, 0], ArrowUp:[0, LOOK], ArrowDown:[0, -LOOK]};
card.querySelector('.sphere').onkeydown = function(e){
  if(LOOKS[e.key]){ e.preventDefault(); cardSphere.look(LOOKS[e.key][0], LOOKS[e.key][1]); }
  if(e.key === 'Enter'){ enlarge(); }
};
$('north').onclick = function(){ north($('north').getAttribute('aria-pressed') !== 'true'); };
view.free(function(){ if(!hud.hidden){ follow.hidden = false; } });

$('metric').innerHTML = Object.keys(Charts.METRICS).map(function(k){ return '<option value="' + k + '">' + Charts.METRICS[k].name + '</option>'; }).join('');
$('metric').onchange = function(){ metric = this.value; redraw(); };

function step(by){ goTo(days[Math.max(0, Math.min(days.length - 1, moment().day.i + by))].n); }
$('chart').setAttribute('aria-valuemin', 1);
$('chart').setAttribute('aria-valuemax', Trip.length);
$('chart').onclick = function(e){
  var n = Charts.nAt(this, e.offsetX);
  if(n >= Trip.mark.from && n <= Trip.mark.to){ goMark(); } else { goTo(n); }
};
$('chart').onmousemove = function(e){ if(!playing){ $('tip').textContent = tipText(Charts.nAt(this, e.offsetX)); } };
$('chart').onkeydown = function(e){
  var by = {ArrowLeft:-1, ArrowRight:1}[e.key];
  if(by){ e.preventDefault(); step(by); }
};

function openTab(name){
  document.querySelectorAll('#tabs button').forEach(function(b){
    b.setAttribute('aria-pressed', b.dataset.tab === name);
    $(b.dataset.tab).hidden = b.dataset.tab !== name;
  });
  $('panel').scrollTop = 0;
}
$('tabs').onclick = function(e){ if(e.target.dataset.tab){ openTab(e.target.dataset.tab); } };

$('day').onclick = function(e){
  var b = e.target.closest('button'), svg = e.target.closest('.profile'), d = moment().day;
  if(svg){
    var r = svg.getBoundingClientRect();
    startRide(d.i, d.km * (e.clientX - r.left) / r.width);
    return;
  }
  if(!b){ return; }
  if(b.dataset.met){ goMark(); return; }
  if(b.dataset.step){ step(Number(b.dataset.step)); return; }
  if(b.dataset.photo){ pick(d, Number(b.dataset.photo)); return; }
  startRide(d.i, 0);
  play();
};

function pickDay(e){
  var t = e.target.closest('[data-n]');
  if(!t || (e.type === 'keydown' && e.key !== 'Enter')){ return; }
  pause();
  goTo(Number(t.dataset.n));
  openTab('day');
}
$('trends').innerHTML = Charts.trends();
$('trends').onclick = pickDay;
$('trends').querySelector('.ridge').onkeydown = pickDay;

// ---- Layers ----

// Tappable categories under a layer. A hidden category stays hidden everywhere.
function cats(layer, items, line){
  var box = document.querySelector('[data-of=' + layer + ']');
  box.innerHTML = items.map(function(x){ return '<button type="button" aria-pressed="true"><i class="' + line + '" style="--c:' + x.color + '"></i>' + x.name + '</button>'; }).join('');
  box.onclick = function(e){
    var b = e.target.closest('button');
    if(!b){ return; }
    b.setAttribute('aria-pressed', b.getAttribute('aria-pressed') !== 'true');
    view.only(layer, items.filter(function(x, k){ return box.children[k].getAttribute('aria-pressed') === 'true'; }).map(function(x){ return x.key; }));
  };
}
cats('route', Trip.LEGS.map(function(l, k){ return {key:k, name:l.name, color:l.color}; }), 'solid');
cats('moves', Object.keys(Trip.MODES).map(function(k){ return {key:k, name:Trip.MODES[k].name, color:Trip.MODES[k].color}; }), 'dash');

document.querySelectorAll('[data-layer]').forEach(function(input){
  input.onchange = function(){
    var box = input.closest('.lay').querySelector('.cats');
    view.show(input.dataset.layer, input.checked);
    if(input.dataset.layer === 'photos'){ photosOn = input.checked; redraw(); }
    if(box){ box.hidden = !input.checked; }
  };
});
$('base').onchange = function(){ view.base(this.value); };
$('shape').onchange = function(){ view.shape(this.value); };
$('height').oninput = function(){ $('times').textContent = this.value + '×'; view.height(Number(this.value)); };

// ---- Photos ----

var open = null;
var bigSphere = Sphere(box.querySelector('canvas'), function(){ if(clip(open.d.photos[open.k])){ if(bigVideo.paused){ bigVideo.play(); } else { bigVideo.pause(); } } });

// Puts a photo, video, 360 photo or 360 video in the box.
function fill(p){
  bigSphere.stop();
  bigVideo.pause();
  box.querySelector('img').hidden = !!kind(p);
  box.querySelector('canvas').hidden = !round(p);
  box.querySelector('.sound').hidden = kind(p) !== SPHERE_CLIP;     // a plain video has its own controls
  bigVideo.hidden = kind(p) !== CLIP;
  if(!kind(p)){ box.querySelector('img').src = file('photos', p); return; }
  if(running){ bigSphere.show(file('spheres', p)); return; }
  if(kind(p) === SPHERE){ bigSphere.show(file('small', p), file('spheres', p)); return; }
  bigVideo.poster = file('small', p);
  // Its own address: Chrome won't load a file the panel has half-loaded.
  bigVideo.src = file('clips', p, '.mp4?large');
  bigVideo.onplaying = null;
  bigVideo.muted = !soundOn;
  start(bigVideo);
  if(kind(p) === SPHERE_CLIP){
    bigSphere.show(file('small', p));
    bigVideo.onplaying = function(){ bigSphere.play(bigVideo); };
  }
}
box.addEventListener('close', function(){ run(false); bigSphere.stop(); bigVideo.pause(); });

// Plays a day's time-lapse at full size, as fast as the pictures arrive.
var RUN_MS = 300, RUN_AHEAD = 6, running = 0, runButton = box.querySelector('.run');
function run(on){
  clearInterval(running);
  running = on ? setInterval(nextFrame, RUN_MS) : 0;
  runButton.textContent = on ? '❚❚ Pause time-lapse' : '▶ Play time-lapse';
}
function nextFrame(){
  if(bigSphere.busy()){ return; }
  var k = open.d.photos.findIndex(function(p, j){ return j > open.k && lapse(p); });
  if(k < 0){ run(false); return; }
  fetchAhead(open.d, k, 'spheres', RUN_AHEAD);
  openPhoto(open.d, k);
}
runButton.onclick = function(){ run(!running); };

function openPhoto(d, k){
  open = {d:d, k:(k + d.photos.length) % d.photos.length};
  var p = d.photos[open.k];
  runButton.hidden = !lapse(p);
  fill(p);
  box.querySelector('p').textContent = 'Day ' + dayOf(d, p) + '. ' + caption(d.photos[open.k]) + ' (' + (open.k + 1) + ' of ' + d.photos.length + ')';
  if(!box.open){ box.showModal(); }
}
box.onclick = function(e){
  var go = e.target.dataset.go;
  if(go === '0' || e.target === box){ box.close(); return; }
  if(go){ run(false); openPhoto(open.d, open.k + Number(go)); }
};
box.onkeydown = function(e){
  var by = {ArrowLeft:-1, ArrowRight:1}[e.key];
  if(by){ run(false); openPhoto(open.d, open.k + by); }
};

setSound(true);

// ---- Start ----

function redraw(){
  if(hud.hidden){ Charts.timeline($('chart'), metric, 0, 0); return; }
  draw(STAY);
}

function fromLink(){
  var part = location.hash.slice(1).split('/'), d = days.find(function(x){ return x.date === part[0]; });
  if(part[0] === 'met'){ pause(); goMark(); return true; }
  if(!d){ return false; }
  pause();
  if(part[1] === RIDE){ startRide(d.i, Math.min(d.km, Number(part[2]) || 0)); } else { goTo(d.n); }
  return true;
}

// The page waits for the map: every control draws on it.
document.body.inert = true;
view.ready(function(){
  document.body.inert = false;
  view.onMove(mini.draw);
  if(!fromLink()){ drawDay(moment()); redraw(); }
  window.addEventListener('hashchange', fromLink);
  window.addEventListener('resize', redraw);
});
})();
