// The page: playback, the day panel, tabs, layers and photos.
//
// Two modes. TOUR plays the whole trip from Trip.acts; RIDE replays one day
// close up. A link like #2018-05-27 opens a day, and #2018-05-27/ride/40
// opens its replay at km 40. #met opens the moment Wil met their wife.
(function(){
var TOUR = 'tour', RIDE = 'ride';

// Cameras. All oblique except the ocean crossing, which needs the globe.
var GLOBE_CAM = {zoom:2.6, pitch:20, bearing:0}, SEA_CAM = {zoom:7.4, pitch:58, bearing:0}, VEHICLES = {train:'train', errand:'bus', ferry:'ferry', flight:'flight'};
var STILL = {train:true, errand:true};   // crossed in a still view; ferries and flights are followed
var TOUR_CAM = {zoom:9, pitch:66, turn:.3}, HOLD_CAM = {zoom:9.8, pitch:68, turn:.3}, MARK_CAM = {zoom:12.5, pitch:60, turn:.3}, RIDE_CAM = {zoom:12.2, pitch:62, turn:.35};
var LOVE = Trip.mark.text + ' \u2764\uFE0F', MARK_COLOR = '#e8203f', FINALE_GLIDE = .9;                          // slower than the rest

var RIDE_SECS_PER_KM = 0.35, RIDE_LEAST = 18, RIDE_MOST = 50, RIDE_PHOTO = 1.6, MAX_FRAME = 0.1;
var relief = 5, RELIEF_MOST = 5;                // 5x by default (Wil, 2026-12-23)                // how many times taller the terrain is drawn
var AMERICAN_LEG = 2, photosOn = true;
var JUMP = Infinity, STAY = 0;                  // camera time: go at once, or don't move

function $(id){ return document.getElementById(id); }
var num = Charts.num, days = Trip.days;
var mode = TOUR, playing = false, clock = 0, ride = null, metric = 'km', last = 0;
var shownDay = null, shownPhotos = null;
var box = $('box'), bigVideo = box.querySelector('video');

var speed = dock.speed($('play'), 2, {demo:false});   // 2x by default (Wil, 2026-12-23); its own onboarding, panelDemo
// A phone on its side (wide but short): the map first. Both panels start shut, each opens from its tab, and
// only one is open at a time; the live photo floats on the map (Wil, 2026-12-23).
var flat = matchMedia('(min-width:701px) and (max-height:500px)');
if(flat.matches){ document.body.classList.add('no-left', 'no-right'); }
dock.panel({id:'panel', side:'right', width:360, bottom:'0px'});
dock.panel({id:'feed', side:'left', width:320, bottom:'0px'});
// Desktop opens with photos on 30% (more would blow up the low-resolution photos) and the rest shared evenly by
// the map and the day panel (Wil, 2026-12-23).
var PANEL_L = flat.matches ? 0.4 : 0.3, PANEL_R = flat.matches ? 0.45 : 0.35;   // sideways phones open one at a time, wider
document.documentElement.style.setProperty('--dock-left', PANEL_L * 100 + 'vw');
document.documentElement.style.setProperty('--dock-right', PANEL_R * 100 + 'vw');
var phone = matchMedia('(max-width:700px)');
function dockTab(side){ return Array.prototype.find.call(document.querySelectorAll('.dock-tab'), function(b){ return !!b.style[side]; }); }
function shut(side){ if(!document.body.classList.contains('no-' + side)){ dockTab(side).click(); } }
document.addEventListener('click', function(e){
  var b = e.target.closest && e.target.closest('.dock-tab');
  if(b && flat.matches){ shut(b.style.left ? 'right' : 'left'); dockFeed(); }   // after the tab's own toggle: shut the other one
});
flat.addEventListener('change', function(){ if(flat.matches){ shut('left'); shut('right'); } dockFeed(); });

function add(html){ var t = document.createElement('template'); t.innerHTML = html; return view.el.appendChild(t.content.firstChild); }
var hud = add('<div id="hud" hidden></div>');
var place = add('<div id="place" hidden><b></b><span></span></div>');
var mini = Mini(view.el);
var card = add('<div id="card" hidden><div class="bar"><button type="button" class="grip" title="' + tr('Drag to move') + '" aria-label="' + tr('Photo panel. Arrow keys move it.') + '">' + tr('Photos') + '</button><button type="button" class="planet" hidden></button><button type="button" class="sound" hidden></button></div>'
  + '<button type="button" class="shot" aria-label="' + tr('Enlarge the photo') + '"><img alt=""></button>'
  + '<canvas class="sphere" tabindex="0" role="button" aria-label="' + tr('360 photo. Arrow keys look around, Enter enlarges.') + '" hidden></canvas><p></p></div>');
floating(card, card.querySelector('.grip'), view.el, function(){});
var follow = add('<button id="follow" type="button" hidden>' + tr('Follow the rider') + '</button>');
// Sideways phones: the strip under the map hides behind a toggle, with Play on the map while it is away (Wil, 2026-12-23).
var stripBar = add('<div id="stripBar"><button type="button" class="mini"></button><button type="button" class="more"></button></div>');
function nameStrip(){
  var on = document.body.classList.contains('strip-on'), more = stripBar.querySelector('.more');
  more.textContent = on ? '▾' : '▴';
  more.title = tr(on ? 'Hide the controls' : 'Show the controls');
  more.setAttribute('aria-label', more.title);
  more.setAttribute('aria-expanded', on);
  stripBar.querySelector('.mini').textContent = playing ? '❚❚' : '▶';
  stripBar.querySelector('.mini').setAttribute('aria-label', $('play').textContent);
}
stripBar.querySelector('.more').onclick = function(){ document.body.classList.toggle('strip-on'); nameStrip(); window.dispatchEvent(new Event('resize')); };
stripBar.querySelector('.mini').onclick = function(){ $('play').click(); };
new MutationObserver(nameStrip).observe($('play'), {childList:true, characterData:true, subtree:true});
nameStrip();
var intro = add('<div id="intro"><h1>' + tr('Sofia to Washington DC by bicycle') + '</h1>'
  + '<p>' + tr('I worked in Kuwait, then in Qatar. Significant moral injuries built up there. In May 2018 I started riding west.') + '</p>'
  + '<p>' + tr('92 days. 17 countries. No training.') + '</p><button type="button" class="start">' + tr('▶ Ride along') + '</button> <button type="button" class="lang" lang="sr-Latn" title="Srpski / English">Srpski</button></div>');

function esc(s){ return s.replace(/[&<>"]/g, function(c){ return {'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;'}[c]; }); }
function color(d){ return Trip.LEGS[d.leg].color; }

// ---- What is happening at the current moment ----

// {act, n: day of the trip, day, share: of the act, km: ridden so far that day, seen: photos passed, film: see Trip.pace}
function moment(){
  if(mode === RIDE){
    var r = ride.pace.at(ride.t);
    return {act:{type:RIDE}, n:days[ride.i].n, day:days[ride.i], share:0, km:r.km, seen:r.seen, film:r.film};
  }
  var a = Trip.acts.filter(function(x){ return x.t <= clock; }).pop(), d = days[a.i], share = Math.min(1, (clock - a.t) / a.secs);
  var now = a.pace ? a.pace.at(clock - a.t) : null;
  var km = {start:0, ride:now && now.km, hold:a.a, move:a.move && {after:d.km, during:a.move.km, before:0}[a.move.when], rest:d.km, finale:d.km}[a.type];
  // A long transfer runs over several days.
  var n = a.last ? Math.min(a.last, a.n + Math.floor((a.last - a.n + 1) * share)) : a.n;
  var first = d.beats.filter(function(x){ return !x.km; }).length;
  var seen = {start:Math.min(first, 1 + Math.floor(share * first)), ride:now && now.seen, hold:a.a ? d.beats.filter(function(x){ return x.n === d.n && x.km <= a.a; }).length : 0, move:km ? d.beats.filter(function(x){ return x.n === d.n && x.km <= km; }).length : 0,
    rest:a.far ? 0 : Trip.until(d, a.n - 1) + Math.ceil((a.shots || 0) * share), finale:0}[a.type];
  return {act:a, n:n, day:d, share:share, km:km, seen:seen, film:now && now.film};
}

// ---- Drawing ----

function rideCells(m){
  var s = Trip.spot(m.day, m.km), slope = Math.round(s.slope);
  var cells = [[num(m.km, 1), tr('km of {n}', {n:num(m.day.km)})], [num(s.z), tr('m elevation')], [(slope > 0 ? '+' : '') + slope + '%', tr('slope')]];
  return m.day.hours ? cells.concat([[num(s.v), 'km/h']]) : cells;
}

// During a transfer to a new ride: the ride before it.
function leaving(m){ return m.act.type === 'move' && m.act.move.when === 'before' ? days[m.day.i - 1] : null; }

function tourCells(m){
  var f = m.km / m.day.km, d = leaving(m) || m.day, lands = Trip.landCount(d, leaving(m) ? d.km : m.km);
  function total(key){ return days.slice(0, m.day.i).reduce(function(s, d){ return s + (d[key] || 0); }, 0) + (m.day[key] || 0) * f; }
  return [[m.n, tr('of {n} days', {n:Trip.length})], [num(total('km')), 'km'], [num(total('up')), tr('m up, {n} Everests', {n:num(total('up') / Trip.EVEREST_M, 1)})],
    [num(total('hours')), tr('hours moving')], [lands, countries(lands)]];
}

function drawHud(m){
  hud.innerHTML = (mode === RIDE ? rideCells(m) : tourCells(m)).map(function(c){ return '<div><b>' + c[0] + '</b>' + c[1] + '</div>'; }).join('');
}

// Country now, and where the night is spent.
function drawPlace(m){
  var from = leaving(m), here = Trip.land(m.day, m.km), old = from ? Trip.land(from, from.km) : here;
  place.style.setProperty('--leg', color(m.day));
  place.firstChild.textContent = old === here ? tr(here) : tr('{a} to {b}', {a:tr(old), b:tr(here)});
  place.lastChild.textContent = m.act.type === 'start' || (m.day.i === 0 && !m.km) ? tr('Starting in {p}', {p:m.day.from}) : tr('Tonight: {p}', {p:Trip.night(m.n).name});
}

// Where to look from, clear of the hills. The camera's own pitch is the most it tilts.
function aimAt(m, cam){
  var v = Trip.camera(m.day, m.km, mode === RIDE ? 'ride' : 'tour');
  return {bearing:v.bearing, pitch:Trip.tilt(v.hill, relief, cam.pitch)};
}

function drawMove(m, dt){
  var t = m.act.move, p = t.line[Math.min(t.line.length - 1, Math.floor(t.line.length * m.share))], M = Trip.MODES[t.mode];
  var vehicle = VEHICLES[t.mode], next = t.line[Math.min(t.line.length - 1, Math.floor(t.line.length * Math.min(1, m.share + .04)))];
  // The errand goes to Sofia and back: half the line each way.
  var text = t.mode === 'errand' ? (m.share < .5 ? tr('Bus to Sofia for a tube') : tr('Minibus back to Tran')) : M.name;
  // A train or bus crosses a still view; the rest are followed. Every one but a lift or gap is drawn as a vehicle.
  var cam = STILL[t.mode] ? view.fit(t.line, 0) : Object.assign({center:p}, t.mode === 'flight' ? GLOBE_CAM : SEA_CAM);
  view.route(m.day, t.when === 'before' ? null : Trip.spot(m.day, m.km));
  view.moves(t.show, t, m.share);
  view.rider(p, text, M.color, vehicle, next);
  view.aim(cam, dt);
}

// The whole route, as the trip leaves it.
function drawWhole(){
  var d = days[days.length - 1];
  view.route(d, Trip.spot(d, d.km));
  view.moves(d.i + 1, null, 0);
}

// The opening: from the whole route to Sofia. It turns to Sofia first, then
// drops in, so the city never leaves the view.
var TURNED = .6, DROP = .2;
function ease(x){ x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); }
function flyIn(m){
  var d = m.day, home = Trip.spot(d, 0), far = view.whole(), near = Object.assign({}, TOUR_CAM, aimAt(m, TOUR_CAM));
  var over = ease(m.share / TURNED), down = ease((m.share - DROP) / (1 - DROP));
  function mix(a, b, f){ return a + (b - a) * f; }
  if(m.share < TURNED){ drawWhole(); } else { view.route(d, home); view.moves(d.i + 1, null, 0); }
  view.rider(home.p, tr('Day {n}', {n:1}), color(d));
  view.aim({center:[mix(far.center[0], home.p[0], over), mix(far.center[1], home.p[1], over)], zoom:mix(far.zoom, near.zoom, down),
    pitch:mix(0, near.pitch, down), bearing:mix(0, (near.bearing + 540) % 360 - 180, down)}, JUMP);
}

function drawMap(m, dt){
  var d = m.day, type = m.act.type;
  if(type === 'move'){ drawMove(m, dt); return; }
  if(type === 'start'){ flyIn(m); return; }
  if(type === 'finale'){
    drawWhole();
    view.rider(d.line[d.line.length - 1], tr('Day {n}', {n:d.n}), color(d));
    view.aim(Object.assign({glide:FINALE_GLIDE}, view.whole()), dt);
    return;
  }

  var s = Trip.spot(d, m.km), cam = m.act.mark ? MARK_CAM : mode === RIDE ? RIDE_CAM : type === 'hold' ? HOLD_CAM : m.act.far ? GLOBE_CAM : TOUR_CAM;
  var text = mode === RIDE ? tr('{n} km', {n:num(m.km, 1)}) : m.act.mark ? LOVE : type === 'rest' ? tr('Off the bike') : type === 'start' ? tr('Day {n}', {n:1}) : tr('Day {n}: {k} km', {n:d.n, k:num(m.km)});
  // A day off with photos, or after a transfer, shows the town Wil was in.
  var here = (m.act.shots || m.act.moved) && Trip.night(m.n).p || s.p;
  view.route(d, s);
  view.moves(d.i + (m.act.moved ? 2 : Trip.transfers(d.i, 'during').some(function(t){ return m.km < t.km; }) ? .5 : 1), null, 0);
  view.rider(here, text, m.act.mark ? MARK_COLOR : color(d));
  view.aim(Object.assign({center:here}, cam, m.act.far ? {} : aimAt(m, cam)), dt);
}

// What a photo is: a plain one has no kind.
var SPHERE = 'sphere', CLIP = 'clip', SPHERE_CLIP = 'sphere clip';
var KINDS = {};
KINDS[SPHERE] = {badge:'360°', note:tr('360°: drag or use the arrow keys'), short:'360°'};
KINDS[CLIP] = {badge:'▶', note:tr('Video'), short:tr('Video')};
KINDS[SPHERE_CLIP] = {badge:'▶ 360°', note:tr('360° video: drag or use the arrow keys'), short:tr('360° video')};
function kind(p){ return p[4] && p[4].kind; }
function round(p){ return kind(p) === SPHERE || kind(p) === SPHERE_CLIP; }
function clip(p){ return kind(p) === CLIP || kind(p) === SPHERE_CLIP; }
function file(folder, p, type){ return folder + '/' + p[0].replace('.jpg', type || '.jpg'); }

// Caption and place of a photo. place: '' is an exact time, null approximate.
var SHORT = 'short', FULL = 'note';
function caption(p, length){
  return [p[1], p[3], p[3] === null ? tr('Place approximate') : '', p[4] && p[4].time, kind(p) && KINDS[kind(p)][length || (phone.matches ? SHORT : FULL)]].filter(Boolean).reduce(function(a, b){ return a ? a + (/[.!?]$/.test(a) ? ' ' : '. ') + b : b; }, '');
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
// Tiny planet goes on or off for the panel and the large view together.
function setPlanet(on){
  cardSphere.planet(on);
  bigSphere.planet(on);
  feed.planet(on);
  document.querySelectorAll('.planet').forEach(function(b){
    b.innerHTML = '\u25C9<span> ' + tr('Tiny planet') + '</span>';
    b.title = tr(on ? 'Back to the normal view' : 'Show as a tiny planet');
    b.setAttribute('aria-label', tr('Tiny planet'));
    b.setAttribute('aria-pressed', on);
  });
}
document.querySelectorAll('.planet').forEach(function(b){ b.onclick = function(){ setPlanet(b.getAttribute('aria-pressed') !== 'true'); }; });

function setSound(on){
  soundOn = on;
  cardVideo.muted = bigVideo.muted = !on;
  document.querySelectorAll('.sound').forEach(function(b){
    b.textContent = tr(on ? 'Sound on' : 'Sound off');
    b.title = tr(on ? 'Turn sound off' : 'Turn sound on');
    b.setAttribute('aria-label', b.title);
  });
}
document.querySelectorAll('.sound').forEach(function(b){ b.onclick = function(){ setSound(!soundOn); }; });
cardVideo.hidden = true;
card.querySelector('.shot').appendChild(cardVideo);     // shown for a plain video; a 360 one is drawn by cardSphere

function quoted(d){ return (LANG === 'sr' ? '„' : '“') + d.quote + (LANG === 'sr' ? '“' : '”'); }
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
  card.querySelector('.planet').hidden = !round(p);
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
  var d = m.day, quoting = m.act.type === 'hold', met = !!m.act.mark, last = passed(m);
  var lead = quoting ? shots.findIndex(function(s){ return s.d.photos[s.k][0] === d.lead; }) : -1;
  var item = shots[lead >= 0 ? lead : last];
  card.hidden = !item || (phone.matches && (!photosOn || (!m.seen && lead < 0)));
  if(!item || card.hidden){ cardVideo.pause(); cardSphere.stop(); clearTimeout(fullTimer); cardNow = null; feed.upTo(last + 1); return; }
  var p = item.d.photos[item.k];
  if(cardNow && cardNow.p === p && cardNow.quoting === quoting && cardNow.met === met){ return; }
  if(playing && (performance.now() - cardAt < (lapse(p) && lapse(cardNow && cardNow.p) ? LAPSE_MS : CARD_MS) || cardSphere.busy())){ return; }

  var same = cardNow && cardNow.p === p;
  cardAt = performance.now();
  cardNow = {d:item.d, k:item.k, p:p, quoting:quoting, met:met};
  feed.upTo(lead >= 0 ? last + 1 : last);
  if(!same){ drawShot(item.d, item.k); }
  card.querySelector('.grip').textContent = tr(phone.matches ? 'Day {d}, photo {n} of {all}' : 'Photo {n} of {all}', {d:dayOf(item.d, p), n:item.k + 1, all:item.d.photos.length});
  card.querySelector('p').textContent = met ? LOVE : quoting ? quoted(d) : caption(p);
  card.classList.toggle('quoting', quoting || met);
  card.classList.toggle('met', met);
}

function drawShot(d, k){
  var p = d.photos[k];
  card.querySelector('.shot').hidden = round(p);
  card.querySelector('.sphere').hidden = !round(p);
  drawSphere(d, k);
  if(!round(p)){ card.querySelector('img').src = file('small', p); }
}

// ---- The feed on the left; on phones, the Photos tab ----

// Every photo of the trip in the order the rider passes them. firstShot[i]: where ride i starts.
var shots = [], firstShot = days.map(function(d){
  return shots.push.apply(shots, d.beats.map(function(b){ return {d:d, k:b.k}; })) - d.beats.length;
});

// Place in `shots` of the last one passed, whatever the moment.
function passed(m){
  var d = m.act.evening ? leaving(m) : m.day;
  var all = m.act.evening || m.act.far || m.act.type === 'finale';
  // Photos passed during a video wait for it to end.
  if(m.film){ return firstShot[d.i] + d.beats.indexOf(m.film); }
  return firstShot[d.i] + (all ? Trip.until(d, m.n) : m.seen) - 1;
}

// A day's time-lapse is one entry, at its first frame.
function entries(){
  var run = null;
  return shots.map(function(s, at){ return {at:at, d:s.d, k:s.k, p:s.d.photos[s.k]}; }).filter(function(e){
    if(!lapse(e.p)){ return true; }
    var first = run !== e.d;
    run = e.d;
    return first;
  });
}

function entryHtml(e){
  var p = e.p, d = e.d, frames = lapse(p) ? d.photos.filter(lapse).length : 0;
  var text = frames ? tr('Time-lapse, {n} frames', {n:frames}) : (p[4] && p[4].mark && LOVE) || (p[0] === d.lead && d.quote ? quoted(d) : caption(p, SHORT));
  var picture = round(p) ? '<canvas data-sphere="' + file('small', p) + '"></canvas>' : '<img loading="lazy" src="' + file('small', p) + '" alt="">';
  return '<span class="frame">' + picture + (kind(p) ? '<i>' + KINDS[kind(p)].badge + '</i>' : '') + '</span>' + (text ? '<span>' + esc(text) + '</span>' : '');
}
var list = entries(), feed = Feed($('feed'), $('past'), list, entryHtml);
$('past').onclick = function(e){
  var b = e.target.closest('.entry'), x = b && list[b.dataset.entry];
  if(x){ pick(x.d, x.k); }
};

// The day of the photos at the top of the view, kept in sight while they scroll.
function headFeed(){
  var head = $('feedday'), y = head.getBoundingClientRect().bottom + 1;
  var first = !phone.matches && !flat.matches && !card.hidden && card.getBoundingClientRect().bottom > y ? cardNow : null;
  var b = !first && Array.prototype.find.call($('past').children, function(x){ return x.getBoundingClientRect().bottom > y; });
  var x = first || (b && list[b.dataset.entry]);
  head.hidden = !x;
  if(!x){ return; }
  var d = x.d, n = dayOf(d, x.d.photos[x.k]), where = n > d.n ? Trip.night(n).name : d.from === d.to ? d.to : tr('{a} to {b}', {a:d.from, b:d.to});
  var text = tr('Day {n}, {d}', {n:n, d:Trip.dateOf(n)});
  head.style.setProperty('--leg', color(d));
  if(head.dataset.now === text){ return; }
  head.dataset.now = text;
  head.innerHTML = '<b>' + esc(text) + '</b><span>' + esc(where) + '</span>';
}
document.addEventListener('scroll', headFeed, {capture:true, passive:true});

// On phones the live photo and the overview float on the map, and the feed is a tab.
function dockFeed(){
  if(phone.matches){ $('daytext').after($('dayinfo')); view.el.appendChild($('overview')); view.el.appendChild(card); $('panel').appendChild($('feed')); $('feed').classList.add('tab'); $('feed').hidden = true; return; }
  var tab = $('tabs').querySelector('[data-tab=feed]');
  if(tab.getAttribute('aria-pressed') === 'true'){ tab.setAttribute('aria-pressed', false); openTab('day'); }
  $('sheet').prepend($('feed'));
  $('feed').classList.remove('tab');
  $('feed').hidden = false;
  $('feedday').after(card);
  $('frame').append($('overview'), $('dayinfo'));
  // Sideways: the overview frame is hidden; the live photo floats on the map unless the photo panel is open.
  if(flat.matches){ $('daytext').after($('dayinfo')); if(document.body.classList.contains('no-left')){ view.el.appendChild(card); } }
}

// Every video in the panel stops when playback does.
function syncVideo(m){
  if(!cardNow || !clip(cardNow.p)){ return; }
  // A video the rider has left behind stops.
  if(!playing || !m.seen){ cardVideo.pause(); return; }
  if(cardVideo.paused){ start(cardVideo); }
}

function stat(v, label){ return '<div><b>' + v + '</b>' + label + '</div>'; }
function moved(text){ return '<p class="moved">' + esc(text) + '</p>'; }

function statsHtml(d){
  return stat(num(d.km), 'km') + stat(num(d.up), tr('m climbed')) + (d.hours ? stat(num(d.speed, 1), tr('km/h average')) + stat(num(d.hours, 1), tr('h moving of {n}', {n:num(d.out, 1)}))
    + stat(num(d.kcal), tr('kcal (est.)')) + stat(num(d.watts), tr('watts (est.)')) : '');
}
function elevHtml(d){
  return Charts.profile(d) + '<div class="scale"><span>0 km</span><span>' + tr('Highest point {n} m', {n:num(d.top)}) + '</span><span>' + num(d.km) + ' km</span></div>';
}

function whenHtml(n, button){
  return '<div class="when"><span>' + tr('Day {n}, {d}', {n:n, d:Trip.dateOf(n)}) + '</span>' + button
    + '<button type="button" data-step="-1" aria-label="' + tr('Previous day') + '">‹</button><button type="button" data-step="1" aria-label="' + tr('Next day') + '">›</button></div>';
}
// A short line in capitals is a heading in the journal.
function reportHtml(text){
  return '<div class="report">' + text.split(/\n+/).filter(function(p){ return p.trim(); }).map(function(p){
    return /^[A-ZČĆĐŠŽ0-9 ]{4,40}$/.test(p) ? '<h3>' + esc(p) + '</h3>' : '<p>' + esc(p) + '</p>';
  }).join('') + '</div>';
}

// Heading, report, then how the day was joined to the next.
function dayHtml(d){
  return whenHtml(d.n, '<button type="button" class="ride3d" title="' + tr('Ride this day up close') + '">' + tr('▶ Up close') + '</button>')
    + '<h2>' + esc(d.title) + '</h2><p class="where">' + esc(d.from === d.to ? tr('Around {p}', {p:d.to}) : tr('{a} to {b}', {a:d.from, b:d.to})) + '<br><span class="night">' + esc(tr('Night: {p}', {p:Trip.night(d.n).name})) + '</span></p>'
    + reportHtml(d.text)
    + (d.hours ? '' : moved(tr('I didn\'t record this day. The line is a placeholder route, added later for the distance.')))
    + (d === Trip.mark.day ? '<button type="button" class="wife" data-met="1">' + LOVE + '</button>' : '')
    + Trip.notes(d.i).map(function(t){ return moved(t.text); }).join('');
}
function restHtml(r){ return whenHtml(r.n, '') + '<h2>' + esc(r.title) + '</h2><p class="where">' + esc(tr('Off the bike in {p}', {p:Trip.night(r.n).name})) + '</p>' + reportHtml(r.text); }

// The journal of a day off has the panel to itself, with that day's photos.
function drawDay(m){
  var d = m.day, r = m.n > d.n ? Trip.rest(m.n) : null, n = r ? r.n : d.n;
  if(shownDay !== n){
    shownDay = n;
    shownPhotos = null;
    $('panel').style.setProperty('--leg', color(d));
    $('daytext').innerHTML = r ? restHtml(r) : dayHtml(d);
    $('dayinfo').firstChild.innerHTML = statsHtml(d);
    $('dayinfo').lastChild.innerHTML = elevHtml(d);
    $('day').querySelector('.photos').textContent = '';
    if(!$('day').hidden){ $('panel').scrollTop = 0; }
  }
  Charts.progress(m.km / d.km);

  // Photos wait for a pause, or a full play would fetch all of them.
  if((playing && mode === TOUR) || shownPhotos === n){ return; }
  shownPhotos = n;
  $('day').querySelector('.photos').innerHTML = d.photos.map(function(p, k){
    var on = dayOf(d, p);
    if(r ? on !== n : on !== n && Trip.rest(on)){ return ''; }
    return '<button type="button" data-photo="' + k + '"><img loading="lazy" src="small/' + p[0] + '" alt="' + esc(p[1] || tr('Photo {k} from day {n}', {k:k + 1, n:on})) + '">' + (kind(p) ? '<i>' + KINDS[kind(p)].badge + '</i>' : '') + '</button>';
  }).join('');
}

function tipText(n){
  var M = Charts.METRICS[metric], v = Charts.value(n, metric), avg = Charts.weekly(n, metric);
  var today = v !== null ? num(v, M.digits) + ' ' + M.unit : tr(Trip.byN(n) ? 'no data' : 'no ride');
  var week = avg === null ? '' : tr(M.each === 'riding' ? '. 7-day average (white line): {v}, riding days only' : '. 7-day average (white line): {v}, rest days included', {v:num(avg, M.digits) + ' ' + M.unit});
  return tr('Day {n}, {d}: {v}', {n:n, d:Trip.dateOf(n), v:today}) + week;
}

// The ride in the side panel and the bars. On the evening of a ride it is still that one.
function shown(m){ var d = m.act.evening && leaving(m); return d ? {day:d, km:d.km} : m; }

function draw(dt){
  var m = moment(), n = m.n, now = shown(m);
  drawHud(m);
  drawPlace(m);
  var opening = m.act.type === 'start' && m.share < TURNED;
  view.photos(m.day, m.act.mark || opening ? 0 : m.seen);
  view.mark(opening || n > Trip.mark.n);
  mini.frame(m.act.type === 'finale' || (m.act.move && m.act.move.mode === 'flight') ? Mini.ALL : m.day.leg === AMERICAN_LEG ? Mini.AMERICA : Mini.EUROPE);
  drawMap(m, dt);
  drawCard(m);
  headFeed();
  syncVideo(m);
  drawDay(now);
  Charts.timeline($('chart'), metric, n, now.km / now.day.km);
  $('tip').textContent = tipText(n);
  $('chart').setAttribute('aria-valuenow', n);
  $('chart').setAttribute('aria-valuetext', tipText(n));
  $('tour').hidden = mode === TOUR;
}

// ---- Playback ----

var shownGrab = false;
function play(){
  if(playing){ return; }
  playing = true;
  $('play').textContent = tr('❚❚ Pause');
  intro.hidden = true;
  hud.hidden = place.hidden = false;
  if(!shownGrab){ shownGrab = true; if(phone.matches){ window.grabDemo(hintDefaults); } else { panelDemo(hintDefaults); } }   // as the ride leaves Sofia; then the notes
  last = performance.now();
  requestAnimationFrame(frame);
}

function pause(){
  playing = false;
  $('play').textContent = tr('▶ Play');
}

function frame(now){
  if(!playing){ return; }
  var dt = Math.max(0, Math.min(MAX_FRAME, (now - last) / 1000)), end;
  last = now;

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

// A day off with a journal entry.
function goRest(n){
  var a = Trip.acts.find(function(x){ return x.n === n && (x.type === 'rest' || x.type === 'move'); });
  mode = TOUR;
  clock = a.t + (playing ? 0 : a.secs * (a.type === 'rest' ? .99 : .3));
  settle();
}

// The last ride on or before day n. Paused, the whole day shows; playing, it starts.
function goTo(n){
  if(Trip.rest(n)){ goRest(n); return; }
  var d = days.filter(function(x){ return x.n <= n; }).pop();
  var acts = Trip.acts.filter(function(x){ return x.b !== undefined && x.i === d.i; });
  var rides = acts.filter(function(x){ return x.type === 'ride'; }), a = rides[rides.length - 1];
  mode = TOUR;
  // Day 1 opens in Sofia.
  clock = playing || !d.i ? acts[0].t : a.t + a.secs * .9999;
  settle();
}

// The moment of the trip. Paused, it stays on the photo.
function goMark(){
  var a = Trip.acts.find(function(x){ return x.mark; });
  mode = TOUR;
  clock = a.t + (playing ? 0 : a.secs / 2);
  settle();
}

function startRide(i, atKm, whole){
  mode = RIDE;
  var d = days[i], secs = Math.max(RIDE_LEAST, Math.min(RIDE_MOST, d.km * RIDE_SECS_PER_KM)), pace = Trip.pace(d, 0, d.km, secs / d.km, RIDE_PHOTO, Trip.RIDE_ROLL, whole);
  ride = {i:i, t:pace.when(atKm), pace:pace};
  settle();
}

// Plays a video shot while riding, to its end, as the map rides on from there.
function startFilm(d, k){
  startRide(d.i, 0, k);
  ride.t = ride.pace.start(k);
  cardNow = null;
  settle();
  play();
}

// A video shot while riding plays beside the map; anything else opens large.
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
$('restart').onclick = function(){
  mode = TOUR;
  clock = 0;
  settle();
  play();
};
intro.querySelector('.start').onclick = toggle;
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
card.querySelector('.sphere').onkeydown = function(e){ if(e.key === 'Enter'){ enlarge(); } };

// Arrow keys turn the 360 photo or video on screen for as long as they are held;
// + and - zoom it. The timeline, the map and the panels' own keys come first.
var LOOKS = {ArrowLeft:[-1, 0], ArrowRight:[1, 0], ArrowUp:[0, 1], ArrowDown:[0, -1]}, LOOK_SPEED = 80, KEY_ZOOM = 1.1;
var OWN_KEYS = '#chart, select, input, .grip, .dock-edge, #grab, #framegrab, .ridge, .maplibregl-canvas';
var held = {}, turning = 0;
function sphereNow(){
  if(box.open){ return round(open.d.photos[open.k]) ? bigSphere : null; }
  return cardNow && !card.hidden && round(cardNow.p) && card.offsetWidth ? cardSphere : null;
}
function turnHeld(now){
  var keys = Object.keys(held), s = sphereNow(), secs = Math.min(MAX_FRAME, (now - turning) / 1000);
  if(!keys.length || !s){ held = {}; turning = 0; return; }
  turning = now;
  keys.forEach(function(k){ s.look(LOOKS[k][0] * LOOK_SPEED * secs, LOOKS[k][1] * LOOK_SPEED * secs); });
  requestAnimationFrame(turnHeld);
}
document.addEventListener('keydown', function(e){
  var s = sphereNow(), nearer = {'+':1 / KEY_ZOOM, '=':1 / KEY_ZOOM, '-':KEY_ZOOM}[e.key];
  if(!s || e.metaKey || e.ctrlKey || e.altKey || (!box.open && e.target.closest && e.target.closest(OWN_KEYS))){ return; }
  if(nearer){ s.zoom(nearer); return; }
  if(!LOOKS[e.key]){ return; }
  e.preventDefault();
  held[e.key] = true;
  if(!turning){ turning = performance.now(); requestAnimationFrame(turnHeld); }
});
document.addEventListener('keyup', function(e){ delete held[e.key]; });
window.addEventListener('blur', function(){ held = {}; });
$('north').onclick = function(){ north($('north').getAttribute('aria-pressed') !== 'true'); };
view.free(function(){ if(!hud.hidden){ follow.hidden = false; } });

$('metric').innerHTML = Object.keys(Charts.METRICS).map(function(k){ return '<option value="' + k + '">' + Charts.METRICS[k].name + '</option>'; }).join('');
$('metric').onchange = function(){ metric = this.value; redraw(); };

// Rides, and days off with a journal entry.
var pages = days.concat(Trip.rests).map(function(x){ return x.n; }).sort(function(a, b){ return a - b; });
function step(by){ goTo(pages[Math.max(0, Math.min(pages.length - 1, pages.indexOf(shownDay) + by))]); }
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
    // Off phones the feed is the left panel, not a tab.
    if(b.dataset.tab === 'feed' && !phone.matches){ return; }
    b.setAttribute('aria-pressed', b.dataset.tab === name);
    $(b.dataset.tab).hidden = b.dataset.tab !== name;
  });
  $('panel').scrollTop = 0;
}
$('tabs').onclick = function(e){ if(e.target.dataset.tab){ openTab(e.target.dataset.tab); } };

function pressDay(e){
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
}
[$('daytext'), $('dayinfo'), $('day').querySelector('.photos')].forEach(function(x){ x.onclick = pressDay; });

// The overview frame's lower edge drags to any height that leaves room below.
var FRAME_LEAST = 170, FRAME_MOST = .72, FRAME_STEP = 20, frameDrag = null;
function setFrame(px){ document.documentElement.style.setProperty('--frameH', Math.max(FRAME_LEAST, Math.min(window.innerHeight * FRAME_MOST, px)) + 'px'); }
$('framegrab').addEventListener('pointerdown', function(e){ this.setPointerCapture(e.pointerId); frameDrag = {y:e.clientY, h:$('frame').offsetHeight}; });
$('framegrab').addEventListener('pointermove', function(e){ if(frameDrag){ setFrame(frameDrag.h + e.clientY - frameDrag.y); } });
['pointerup', 'pointercancel'].forEach(function(t){ $('framegrab').addEventListener(t, function(){ frameDrag = null; }); });
$('framegrab').addEventListener('keydown', function(e){
  var by = {ArrowUp:-FRAME_STEP, ArrowDown:FRAME_STEP}[e.key];
  if(by){ e.preventDefault(); setFrame($('frame').offsetHeight + by); }
});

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

// Each press draws the terrain one step taller, then back to true height.
function setRelief(times){
  relief = times;
  view.height(times);
  $('relief').querySelector('b').textContent = times + '×';
  $('relief').title = tr('Terrain height {n}×. Press to change', {n:times});
  $('relief').setAttribute('aria-label', $('relief').title);
  if(!playing && !hud.hidden){ draw(JUMP); }
}
$('relief').onclick = function(){ setRelief(relief % RELIEF_MOST + 1); };

// ---- Photos ----

var open = null;
var bigSphere = Sphere(box.querySelector('canvas'), function(){ if(clip(open.d.photos[open.k])){ if(bigVideo.paused){ bigVideo.play(); } else { bigVideo.pause(); } } });

// Puts a photo, video, 360 photo or 360 video in the box.
function fill(p){
  bigSphere.stop();
  bigVideo.pause();
  box.querySelector('img').hidden = !!kind(p);
  box.querySelector('canvas').hidden = !round(p);
  box.querySelector('.planet').hidden = !round(p);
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
  runButton.textContent = tr(on ? '❚❚ Pause time-lapse' : '▶ Play time-lapse');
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
  box.querySelector('p').textContent = tr('Day {d}. {text} ({n} of {all})', {d:dayOf(d, p), text:caption(d.photos[open.k]), n:open.k + 1, all:d.photos.length});
  if(!box.open){ box.showModal(); }
}
box.onclick = function(e){
  var go = e.target.dataset.go;
  if(go === '0' || e.target === box){ box.close(); return; }
  if(go){ run(false); openPhoto(open.d, open.k + Number(go)); }
};
box.onkeydown = function(e){
  var by = {ArrowLeft:-1, ArrowRight:1}[e.key];
  // In a 360 photo the arrows look around instead.
  if(by && !round(open.d.photos[open.k])){ run(false); openPhoto(open.d, open.k + by); }
};

// The other language, on the same day. Before the start there is no day to keep.
document.querySelectorAll('.lang').forEach(function(b){
  b.textContent = LANG === 'sr' ? 'English' : 'Srpski';
  b.lang = LANG === 'sr' ? 'en' : 'sr-Latn';
  b.onclick = function(){ setLang(LANG === 'sr' ? 'en' : 'sr', hud.hidden ? '' : pageDate()); };
});
function pageDate(){ var x = days.concat(Trip.rests).find(function(x){ return x.n === shownDay; }); return x ? x.date : ''; }

setSound(true);
setPlanet(true);
dockFeed();
phone.addEventListener('change', dockFeed);

// ---- Start ----

function redraw(){
  // Before the start: the same view as at the end.
  if(hud.hidden){ Charts.timeline($('chart'), metric, 0, 0); drawWhole(); view.mark(true); view.aim(view.whole(), JUMP); return; }
  draw(STAY);
}

function fromLink(){
  var part = location.hash.slice(1).split('/'), d = days.concat(Trip.rests).find(function(x){ return x.date === part[0]; });
  if(part[0] === 'met'){ pause(); goMark(); return true; }
  if(!d){ return false; }
  pause();
  if(part[1] === RIDE && d.km){ startRide(d.i, Math.min(d.km, Number(part[2]) || 0)); } else { goTo(d.n); }
  return true;
}

// The first days' pictures load while the intro is up.
var firstPictures = shots.slice(0, 16).map(function(x){ var img = new Image(); img.src = file('small', x.d.photos[x.k]); return img; });

// For the tour (tour-steps.js): set the scene each step explains.
window.APP = {day:function(date){ var d = days.concat(Trip.rests).find(function(x){ return x.date === date; }); if(d){ pause(); goTo(d.n); } },
  tab:function(t){ var b = document.querySelector('#tabs [data-tab="' + t + '"]'); if(b){ b.click(); } },
  pause:function(){ pause(); }};

// On the first Play on desktop the panels show they resize: both edges glow and swing in and out, then settle at
// 30% and 35%. Then the right panel's tabs light up one by one, ending on Day (Wil, 2026-12-23).
// The two edges swing opposite ways, so the map keeps about a third of the screen. A touch on an edge or a tab stops it.
var DEMO_L = [0.2, 0.4, 0.24, PANEL_L], DEMO_R = [0.42, 0.28, 0.4, PANEL_R], DEMO_TABS = ['trends', 'layers', 'about', 'day'];
var DEMO_S = 0.75, DEMO_HOLD_S = 0.2, DEMO_TAB_S = 1.1, DEMO_ROLL_PX = 1800, DEMO_ROLL_LEAST = 0.6, DEMO_ROLL_MOST = 2.2;   // scroll: px a second, seconds each way
function panelDemo(after){
  var root = document.documentElement, edges = document.querySelectorAll('.dock-edge-left, .dock-edge-right');
  if(document.body.classList.contains('no-left') || document.body.classList.contains('no-right')){ return after(); }
  var vw = innerWidth, l = $('feed').offsetWidth / vw, r = $('panel').offsetWidth / vw, i = 0, t0 = performance.now(), stop = false, lit = null;
  function halt(e){ if(e.target.closest('.dock-edge, #tabs, #panel, #feed')){ stop = true; } }
  function light(b){ if(lit){ lit.classList.remove('tabHint'); } lit = b; if(b){ b.classList.add('tabHint'); } }
  function set(a, b){ root.style.setProperty('--dock-left', a * vw + 'px'); root.style.setProperty('--dock-right', b * vw + 'px'); window.dispatchEvent(new Event('resize')); }
  var over = false;
  function done(){
    if(over){ return; }
    over = true;
    $('feed').classList.remove('scrollHint');
    document.removeEventListener('pointerdown', halt, true);
    edges.forEach(function(e){ e.classList.remove('demo'); });
    $('tabs').classList.remove('demo');
    light(null);
    openTab('day');
    after();
  }
  // Each tab scrolls to its foot and back, so its whole length shows; then the photo panel does the same and
  // ends at its top, where new photos keep arriving (Wil, 2026-12-23).
  function tabs(k){
    if(stop){ return done(); }
    if(k === DEMO_TABS.length){ light(null); $('tabs').classList.remove('demo'); $('feed').classList.add('scrollHint'); return roll($('feed'), function(){ $('feed').classList.remove('scrollHint'); done(); }); }
    openTab(DEMO_TABS[k]);
    light($('tabs').querySelector('[data-tab=' + DEMO_TABS[k] + ']'));
    setTimeout(function(){ roll($('panel'), function(){ tabs(k + 1); }); }, DEMO_TAB_S * 400);
  }
  function roll(el, next){
    var far = Math.max(0, el.scrollHeight - el.clientHeight), s = Math.max(DEMO_ROLL_LEAST, Math.min(DEMO_ROLL_MOST, far / DEMO_ROLL_PX));
    glide(el, 0, far, s, function(){ glide(el, far, 0, s * 0.7, next); });
  }
  function glide(el, from, to, secs, next){
    var t0 = performance.now();
    requestAnimationFrame(function go(now){
      if(stop){ return done(); }
      var u = Math.min(1, (now - t0) / 1000 / secs);
      el.scrollTop = from + (to - from) * u * u * (3 - 2 * u);
      if(u < 1){ return requestAnimationFrame(go); }
      setTimeout(next, 250);
    });
  }
  document.addEventListener('pointerdown', halt, true);
  edges.forEach(function(e){ e.classList.add('demo'); });
  requestAnimationFrame(function step(now){
    if(stop){ return done(); }
    var u = Math.min(1, (now - t0) / 1000 / DEMO_S), e = u * u * (3 - 2 * u);
    set(l + (DEMO_L[i] - l) * e, r + (DEMO_R[i] - r) * e);
    if(u < 1){ return requestAnimationFrame(step); }
    l = DEMO_L[i]; r = DEMO_R[i];
    if(++i < DEMO_L.length){ return setTimeout(function(){ t0 = performance.now(); requestAnimationFrame(step); }, DEMO_HOLD_S * 1000); }
    edges.forEach(function(e){ e.classList.remove('demo'); });
    $('tabs').classList.add('demo');
    setTimeout(function(){ tabs(0); }, 300);
  });
}

// At the start, the two defaults glow for a few seconds with a note beside each, so nobody thinks the hills or the
// pace are real (Wil, 2026-12-23). They wait for the first Play's panel or grab-bar show, so the two don't compete.
var HINT_S = 6;
function hintDefaults(){
  [['relief', tr('Terrain drawn {n}× taller', {n:relief}), 'left'], ['speed', tr('Playing at {n}× speed', {n:speed()}), 'above']].forEach(function(h){
    var b = $(h[0]);
    if(!b || !b.offsetParent){ return; }
    var r = b.getBoundingClientRect(), tip = document.createElement('div');
    tip.className = 'hintTip';
    tip.textContent = h[1];
    document.body.appendChild(tip);
    var tw = tip.offsetWidth, th = tip.offsetHeight, left, top;
    if(h[2] === 'above'){ left = Math.max(8, Math.min(innerWidth - tw - 8, r.left + r.width / 2 - tw / 2)); top = r.top - th - 8; }   // clear of Play beside it
    else { left = r.left - tw - 10 > 8 ? r.left - tw - 10 : r.right + 10; top = r.top + r.height / 2 - th / 2; }
    tip.style.left = Math.round(left) + 'px';
    tip.style.top = Math.round(top) + 'px';
    b.classList.add('hint');
    setTimeout(function(){ b.classList.remove('hint'); tip.classList.add('gone'); setTimeout(function(){ tip.remove(); }, 600); }, HINT_S * 1000);
  });
}
// The page waits for the map: every control draws on it.
document.body.inert = true;
view.ready(function(){
  document.body.inert = false;
  setRelief(relief);
  view.onMove(mini.draw);
  if(!fromLink()){ drawDay(moment()); redraw(); }
  window.addEventListener('hashchange', fromLink);
  window.addEventListener('resize', redraw);
});
})();
