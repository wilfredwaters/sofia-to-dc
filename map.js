// Map driver: the only file that talks to MapLibre.
//
//   view.ready(fn)            runs once the layers exist
//   view.route(day, spot)     draw the days before this one, and it up to a spot
//   view.moves(i, live, f)    transfers before ride i, plus a share f of `live`
//   view.rider(p, text, color, vehicle, next)   vehicle: 'train', 'bus' or none; it faces the point `next`
//   view.aim(target, dt)      glide the camera: {center, zoom, pitch, bearing, turn}
//   view.photos(day, seen)    a dot where each of the first `seen` photos was taken
//   view.onPhoto(fn)          fn(day, k) when a pinned photo is pressed
//   view.mark(on)             the heart where Wil met their wife
//   view.whole()              camera that fits the whole route on the globe
//   view.north(on, changed)   keep north up; changed() runs when a hand turns the map
//   view.onMove(fn)           fn(center, bearing)
//   view.show(layer, on)      view.only(layer, keys)
//   view.base(name)  view.shape(type)  view.height(times)
var view = (function(){
var TERRAIN_ZOOM = 6, GLIDE = 3.2, NO_DAY = -1;
var ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services/';
var LAYERS = {route:['done', 'now', 'unrecorded'], moves:['moves', 'live'], ahead:['ahead'], towns:['towns', 'town-dots']};
var SOFIA = [23.322, 42.697], DC = [-77.037, 38.9];            // where it starts and ends
var EMPTY = {type:'FeatureCollection', features:[]};

function raster(url, credit, max){ return {type:'raster', tiles:[url], tileSize:256, maxzoom:max, attribution:credit}; }
function feature(type, coordinates, properties){ return {type:'Feature', properties:properties, geometry:{type:type, coordinates:coordinates}}; }
function points(features){ return {type:'geojson', data:{type:'FeatureCollection', features:features}}; }
function match(key, pairs){ return ['match', ['get', key]].concat(pairs, '#fff'); }

var legColor = match('leg', Trip.LEGS.reduce(function(a, l, k){ return a.concat(k, l.color); }, []));
var modeColor = match('mode', Object.keys(Trip.MODES).reduce(function(a, m){ return a.concat(m, Trip.MODES[m].color); }, []));
var width = ['interpolate', ['linear'], ['zoom'], 2, 2.2, 7, 4, 12, 7];
var round = {'line-cap':'round', 'line-join':'round'};
var none = ['<', ['get', 'i'], NO_DAY];
var dashes = {'line-color':modeColor, 'line-width':3, 'line-dasharray':[2, 1.5],
  // Puts the two directions of the errand on either side of the route.
  'line-offset':['match', ['get', 'mode'], 'errand', 6, 0]};

var map = new maplibregl.Map({
  locale:{'Map.Title':tr('Map'), 'AttributionControl.ToggleAttribution':tr('Toggle attribution'),
    'NavigationControl.ZoomIn':tr('Zoom in'), 'NavigationControl.ZoomOut':tr('Zoom out'), 'GeolocateControl.FindMyLocation':tr('Show your location')},
  container:'map', pixelRatio:Math.min(window.devicePixelRatio || 1, 1.5), center:Trip.middle(), zoom:1.9, maxPitch:78, attributionControl:{compact:true},
  style:{
    version:8,
    projection:{type:'globe'},
    glyphs:'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    sky:{'sky-color':'#5b9bd5', 'horizon-color':'#dfe9f2', 'fog-color':'#cfdde8', 'sky-horizon-blend':.6, 'horizon-fog-blend':.6, 'fog-ground-blend':.8,
      'atmosphere-blend':['interpolate', ['linear'], ['zoom'], 0, 1, 5, .6, 7, 0]},
    sources:{
      sat:raster(ESRI + 'World_Imagery/MapServer/tile/{z}/{y}/{x}?blankTile=false', 'Imagery: Esri, Maxar, Earthstar Geographics', 19),
      names:raster(ESRI + 'Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}', '', 13),
      plain:raster('https://basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png', '© OpenStreetMap contributors © CARTO', 19),
      dem:{type:'raster-dem', tiles:['dem://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'], encoding:'terrarium', tileSize:256, maxzoom:13, attribution:'Terrain: Mapzen, AWS'},
      shade:{type:'raster-dem', tiles:['dem://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'], encoding:'terrarium', tileSize:256, maxzoom:13},
      route:points(Trip.days.map(function(d){ return feature('MultiLineString', Trip.pieces(d, d.line.length - 1), {i:d.i, leg:d.leg}); })),
      moves:points(Trip.moves.map(function(t){ return feature('LineString', t.line, {i:t.show, mode:t.mode}); })),
      mark:points([feature('Point', Trip.mark.p, {name:Trip.mark.text})]),
      ends:points([feature('Point', SOFIA, {name:tr('Sofia'), color:Trip.LEGS[0].color}), feature('Point', DC, {name:tr('DC'), color:Trip.LEGS[2].color})]),
      towns:points(Trip.days.map(function(d){ return {d:d, night:Trip.night(d.n)}; }).filter(function(x){ return x.night.p; })
        .map(function(x){ return feature('Point', x.night.p, {i:x.d.i, leg:x.d.leg, name:x.night.name}); })
        .concat(feature('Point', SOFIA, {i:0, leg:0, name:tr('Sofia')}))),
      now:{type:'geojson', data:EMPTY},
      live:{type:'geojson', data:EMPTY}
    },
    layers:[
      {id:'back', type:'background', paint:{'background-color':'#0b1a2b'}},
      {id:'sat', type:'raster', source:'sat'},
      {id:'plain', type:'raster', source:'plain', layout:{visibility:'none'}},
      {id:'shade', type:'hillshade', source:'shade', minzoom:5, paint:{'hillshade-exaggeration':.45, 'hillshade-shadow-color':'#0a0f1a'}},
      {id:'names', type:'raster', source:'names', maxzoom:7, paint:{'raster-opacity':.7}},
      {id:'ahead', type:'line', source:'route', layout:round, paint:{'line-color':'#fff', 'line-opacity':.55, 'line-width':2.5}},
      {id:'moves', type:'line', source:'moves', filter:none, paint:dashes},
      {id:'live', type:'line', source:'live', paint:dashes},
      {id:'done', type:'line', source:'route', layout:round, filter:none, paint:{'line-color':legColor, 'line-width':width}},
      {id:'now', type:'line', source:'now', layout:round, paint:{'line-color':legColor, 'line-width':width}},
      // Day 1 is a placeholder route, so it reads as dashed.
      {id:'unrecorded', type:'line', source:'route', filter:['==', ['get', 'i'], 0], paint:{'line-color':'#14161a', 'line-width':2, 'line-dasharray':[2, 2]}},
      // From far out, only the two ends of the trip are named.
      {id:'end-dots', type:'circle', source:'ends', maxzoom:6, paint:{'circle-radius':6, 'circle-color':'#fff', 'circle-stroke-width':3, 'circle-stroke-color':['get', 'color']}},
      {id:'ends', type:'symbol', source:'ends', maxzoom:6,
        layout:{'text-field':['get', 'name'], 'text-font':['Noto Sans Bold'], 'text-size':17, 'text-offset':[0, .7], 'text-anchor':'top', 'text-allow-overlap':true},
        paint:{'text-color':'#fff', 'text-halo-color':'#000', 'text-halo-width':2}},
      {id:'town-dots', type:'circle', source:'towns', minzoom:5, filter:none, paint:{'circle-radius':4, 'circle-color':'#fff', 'circle-stroke-width':2, 'circle-stroke-color':legColor}},
      {id:'towns', type:'symbol', source:'towns', minzoom:6, filter:none,
        layout:{'text-field':['get', 'name'], 'text-font':['Noto Sans Bold'], 'text-size':13, 'text-offset':[0, .8], 'text-anchor':'top'},
        paint:{'text-color':'#fff', 'text-halo-color':'#000', 'text-halo-width':1.6}}
    ]
  }
});
map.addControl(new maplibregl.NavigationControl({showCompass:false}), 'bottom-right');
map.addControl(new maplibregl.GeolocateControl({fitBoundsOptions:{maxZoom:10}}), 'bottom-right');

// A red heart with a white edge, drawn here because map fonts lack one.
var HEART_PX = 64;
function heart(){
  var c = document.createElement('canvas'), g = c.getContext('2d');
  c.width = c.height = HEART_PX;
  g.scale(HEART_PX / 32, HEART_PX / 32);
  g.beginPath();
  g.moveTo(16, 28);
  g.bezierCurveTo(-4, 14, 5, 2, 16, 9);
  g.bezierCurveTo(27, 2, 36, 14, 16, 28);
  g.lineWidth = 3;
  g.strokeStyle = '#fff';
  g.fillStyle = '#e8203f';
  g.stroke();
  g.fill();
  return g.getImageData(0, 0, HEART_PX, HEART_PX);
}
map.once('load', function(){
  map.addImage('heart', heart(), {pixelRatio:2});
  map.addLayer({id:'mark', type:'symbol', source:'mark',
    layout:{visibility:'none', 'icon-image':'heart', 'icon-anchor':'bottom', 'icon-allow-overlap':true, 'text-allow-overlap':true,
      'text-field':['get', 'name'], 'text-font':['Noto Sans Bold'], 'text-size':14, 'text-anchor':'bottom', 'text-offset':[0, -2.4]},
    paint:{'text-color':'#fff', 'text-halo-color':'#b0122c', 'text-halo-width':2}});
  map.on('click', 'mark', function(){ onPhoto(Trip.mark.day, Trip.mark.k); });
  map.on('mouseenter', 'mark', function(){ map.getCanvas().style.cursor = 'pointer'; });
  map.on('mouseleave', 'mark', function(){ map.getCanvas().style.cursor = ''; });
});
var markOn = false;

// Terrain height and North up sit in the same stack. app.js handles the presses.
var northBox = document.createElement('div');
northBox.className = 'maplibregl-ctrl maplibregl-ctrl-group';
northBox.innerHTML = '<button id="relief" type="button" title="' + tr('Terrain height {n}×. Press to change', {n:5}) + '" aria-label="' + tr('Terrain height {n}×. Press to change', {n:5}) + '"><svg viewBox="0 0 20 10" width="18" height="9" aria-hidden="true"><path d="M0 10l6-8 4 5 3-4 7 7z"/></svg><b>5×</b></button><button id="north" type="button" title="' + tr('North up') + '" aria-label="' + tr('North up') + '" aria-pressed="false">'
  + '<svg viewBox="0 0 20 24" width="17" height="21" aria-hidden="true"><path d="M10 0l5 9h-10z"/><text x="10" y="22.5" text-anchor="middle">N</text></svg></button>';
map.addControl({onAdd:function(){ return northBox; }, onRemove:function(){ northBox.remove(); }}, 'bottom-right');

// The credits start folded: open, they cover a phone's map.
map.once('load', function(){ map.getContainer().querySelector('.maplibregl-ctrl-attrib').classList.remove('maplibregl-compact-show'); });

var el = document.createElement('div');
el.className = 'rider';
el.innerHTML = '<i></i><div class="vehicle"></div><span></span>';
var riderAt = null, facing = null, vehicleNow = null;

// Side views, heading right.
var WHEELS = '<g fill="#14161a" stroke="#fff" stroke-width="1">';
var VEHICLES = {
  train:'<svg viewBox="0 0 92 22" width="92" height="22"><g stroke="#fff" stroke-width="1.2"><path d="M62 3h17q8 0 11 13h-28z" fill="#d7263d"/><path d="M32 3h28v13h-28zM2 3h28v13h-28z" fill="#2f6fb5"/></g>'
    + '<path d="M78 6h4l3 5h-7zM66 6h8v5h-8zM35 6h6v5h-6zM43 6h6v5h-6zM51 6h6v5h-6zM5 6h6v5h-6zM13 6h6v5h-6zM21 6h6v5h-6z" fill="#dff1ff"/>' + WHEELS
    + '<circle cx="9" cy="18" r="3"/><circle cx="24" cy="18" r="3"/><circle cx="38" cy="18" r="3"/><circle cx="54" cy="18" r="3"/><circle cx="68" cy="18" r="3"/><circle cx="82" cy="18" r="3"/></g></svg>',
  bus:'<svg viewBox="0 0 52 26" width="52" height="26"><path d="M5 2h38q5 0 6 9v10h-47v-15q0-4 3-4z" fill="#ff6a5c" stroke="#fff" stroke-width="1.2"/>'
    + '<path d="M40 6h4q2 0 3 7h-7zM6 6h7v6h-7zM15 6h7v6h-7zM24 6h7v6h-7zM33 6h5v6h-5z" fill="#dff1ff"/>' + WHEELS + '<circle cx="13" cy="21" r="4"/><circle cx="39" cy="21" r="4"/></g></svg>',
  // Car ferry: red hull with a bow at the right, white decks, one funnel.
  ferry:'<svg viewBox="0 0 74 28" width="74" height="28"><g stroke="#fff" stroke-width="1.2">'
    + '<path d="M2 17h70l-7 9h-58z" fill="#d7263d"/><path d="M12 9h44l6 8h-50z" fill="#f4f4f4"/><path d="M22 3h8v6h-8z" fill="#d7263d"/></g>'
    + '<path d="M16 12h5v3h-5zM24 12h5v3h-5zM32 12h5v3h-5zM40 12h5v3h-5zM48 12h5v3h-5z" fill="#2f6fb5"/></svg>',
  // Jet, nose at the right: fuselage, tail fin at the left, near wing below.
  flight:'<svg viewBox="0 0 76 26" width="76" height="26"><g stroke="#fff" stroke-width="1.2">'
    + '<path d="M3 3h7l8 9h-15z" fill="#2f6fb5"/><path d="M4 11h60q9 0 11 4q-2 4-11 4h-58q-3 0-3-4z" fill="#f4f4f4"/>'
    + '<path d="M30 16h12l-10 9h-7z" fill="#2f6fb5"/></g>'
    + '<path d="M64 13h5l3 2h-8zM20 14h3v2h-3zM26 14h3v2h-3zM32 14h3v2h-3zM44 14h3v2h-3zM50 14h3v2h-3zM56 14h3v2h-3z" fill="#2f6fb5"/></svg>'
};

// Turns the vehicle along its line as drawn, and keeps its wheels down.
function turnVehicle(r){
  if(!vehicleNow || !facing){ return; }
  var q = map.project(facing), dx = q.x - r.x, dy = q.y - r.y;
  if(Math.hypot(dx, dy) < 1){ return; }
  el.children[1].style.transform = 'translate(-50%,-50%) rotate(' + (Math.atan2(dy, dx) * 180 / Math.PI).toFixed(1) + 'deg) scaleY(' + (dx < 0 ? -1 : 1) + ')';
}

var day = NO_DAY, moved = NO_DAY;          // what the filters show now
var keep = {route:null, moves:null};       // categories shown; null: all
var terrainOn = true, times = 5, drawnTimes = 0;   // 5x by default (Wil, 2026-12-23)
var northUp = false, onTurn = function(){};
var following = true, onFree = function(){};

// New line data makes the terrain redraw its textures, so send it a few times
// a second at most. The last call always goes through. tip() covers the delay.
var LINE_MS = {now:500, live:120}, sent = {};
function send(id, data){
  var s = sent[id] = sent[id] || {at:0, data:null, timer:0};
  if(data === EMPTY && s.data === EMPTY){ return; }
  clearTimeout(s.timer);
  s.data = data;
  function go(){ s.at = performance.now(); if(id === 'now'){ tipFrom = tipNext; tipNext = tipSpot ? tipSpot.k : 0; } map.getSource(id).setData(data); }
  var wait = s.at + LINE_MS[id] - performance.now();
  if(wait <= 0 || data === EMPTY){ go(); } else { s.timer = setTimeout(go, wait); }
}

// The newest stretch of the line, drawn over the map. It starts one update
// back, because new line data takes a moment to show.
var tipLine = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
tipLine.id = 'tip-line';
tipLine.innerHTML = '<path fill="none" stroke-linecap="round" stroke-linejoin="round"/>';
map.getCanvasContainer().appendChild(tipLine);
var tipFrom = 0, tipNext = 0, tipSpot = null, tipDay = null, tipShown = true;

// Points farther back than this may sit behind the camera, where they project wrongly.
var TIP_KM = 45, TIP_ZOOM = 9;
function tip(){
  var path = '', k, q, reach = TIP_KM * Math.pow(2, TIP_ZOOM - map.getZoom());
  var on = tipSpot && tipShown && (!keep.route || keep.route.indexOf(tipDay.leg) >= 0);
  for(k = Math.min(tipFrom, on ? tipSpot.k : 0); on && k <= tipSpot.k + 1; k++){
    if(tipDay.at[tipSpot.k] - tipDay.at[Math.min(k, tipSpot.k)] > reach){ continue; }
    q = map.project(k <= tipSpot.k ? tipDay.line[k] : tipSpot.p);
    path += (path && tipDay.cuts.indexOf(k) < 0 ? 'L' : 'M') + q.x.toFixed(1) + ',' + q.y.toFixed(1);
  }
  tipLine.firstChild.setAttribute('d', path);
}
map.on('render', tip);

function filters(){
  var past = ['<', ['get', 'i'], day];
  var leg = keep.route ? ['in', ['get', 'leg'], ['literal', keep.route]] : true;
  var mode = keep.moves ? ['in', ['get', 'mode'], ['literal', keep.moves]] : true;

  map.setFilter('done', ['all', past, leg]);
  // Tonight's stop shows from the start of the day.
  ['towns', 'town-dots'].forEach(function(id){ map.setFilter(id, ['all', ['<=', ['get', 'i'], day], leg]); });
  map.setFilter('now', ['all', leg]);
  map.setFilter('unrecorded', ['all', ['==', ['get', 'i'], 0], leg]);
  map.setFilter('ahead', ['all', ['>=', ['get', 'i'], day], leg]);
  map.setFilter('moves', ['all', ['<', ['get', 'i'], moved], mode]);
  map.setFilter('live', ['all', mode]);
}

// Terrain is off for the whole-globe view: it costs frames and shows nothing.
function syncTerrain(){
  var want = terrainOn && map.getZoom() >= TERRAIN_ZOOM ? times : 0;
  if(want === drawnTimes){ return; }
  drawnTimes = want;
  map.setTerrain(want ? {source:'dem', exaggeration:want} : null);
}
map.on('zoomend', syncTerrain);

// A hand on the map frees the camera until Follow is pressed.
['dragstart', 'rotatestart', 'pitchstart', 'zoomstart'].forEach(function(type){
  map.on(type, function(e){
    if(!e.originalEvent){ return; }
    following = false;
    onFree();
    if(type === 'rotatestart' && northUp){ northUp = false; onTurn(); }
  });
});

// Shortest way round from one angle to another.
function turn(from, to){ return ((to - from + 540) % 360 + 360) % 360 - 180; }

function aim(to, dt){
  if(!following){ return; }
  var f = 1 - Math.exp(-dt * (to.glide || GLIDE)), c = map.getCenter();
  var swing = 1 - Math.exp(-dt * GLIDE * (to.turn || 1));
  map.jumpTo({
    center:[c.lng + turn(c.lng, to.center[0]) * f, c.lat + (to.center[1] - c.lat) * f],
    zoom:map.getZoom() + (to.zoom - map.getZoom()) * f,
    pitch:map.getPitch() + (to.pitch - map.getPitch()) * f,
    bearing:map.getBearing() + turn(map.getBearing(), northUp ? 0 : to.bearing) * swing
  });
}

// Photo pins have their own layer: MapLibre's markers test each one against
// the terrain on every move, which halves the frame rate. A dot is solid where
// the place is known and hollow where it is approximate. Dots at one stop fan
// out in rows. Capture direction is unknown: Strava strips it.
var FAN = 5, FAN_PX = 13, SAME_KM = 0.5;
var pinLayer = document.createElement('div');
pinLayer.id = 'pins';
map.getCanvasContainer().appendChild(pinLayer);
var pins = [], pinDay = null, photosOn = true, onPhoto = function(){};

function pin(d, j){
  var beat = d.beats[j], b = document.createElement('button'), first = j;
  var lapse = beat.lapse, kind = (d.photos[beat.k][4] || {}).kind;
  while(first > 0 && d.beats[first - 1].n === beat.n && beat.km - d.beats[first - 1].km < SAME_KM){ first--; }
  var nth = j - first;
  b.type = 'button';
  b.className = d.photos[beat.k][3] === null ? 'pin rough' : 'pin';
  if(kind){ b.classList.add('special'); }
  b.setAttribute('aria-label', tr('Photo {k} from day {n}', {k:beat.k + 1, n:d.n}));
  b.style.setProperty('--leg', Trip.LEGS[d.leg].color);
  b.onclick = function(e){ e.stopPropagation(); onPhoto(d, beat.k); };
  pinLayer.appendChild(b);
  // Time-lapse frames sit on the route; days off have a town, not a spot.
  var p = beat.n > d.n && Trip.night(beat.n).p || Trip.spot(d, beat.km).p;
  if(lapse){ return {el:b, p:p, x:0, y:0}; }
  return {el:b, p:p, x:((nth + 2) % FAN - 2) * FAN_PX, y:-14 - Math.floor(nth / FAN) * FAN_PX};
}

// Placed after each render: before it, the terrain height is a frame old and
// things float above the route.
function placePins(){
  if(riderAt){ var r = map.project(riderAt); el.style.transform = 'translate(' + r.x.toFixed(1) + 'px,' + r.y.toFixed(1) + 'px) translate(-50%,-50%)'; turnVehicle(r); }
  pins.forEach(function(m){
    var at = map.project(m.p);
    m.el.style.transform = 'translate(' + Math.round(at.x + m.x) + 'px,' + Math.round(at.y + m.y) + 'px) translate(-50%,-50%)';
  });
}
map.on('render', placePins);

function photos(d, seen){
  if(!photosOn){ seen = 0; }
  if(pinDay !== d.i){
    pins.forEach(function(m){ m.el.remove(); });
    pins = [];
    pinDay = d.i;
    // Fetch the next day's pictures early.
    (Trip.days[d.i + 1] || d).beats.filter(function(x){ return !x.lapse; }).forEach(function(x){ new Image().src = 'small/' + x.file; });
  }
  if(pins.length === seen){ return; }
  while(pins.length > seen){ pins.pop().el.remove(); }
  while(pins.length < seen){ pins.push(pin(d, pins.length)); }
  pins.forEach(function(m, j){ m.el.classList.toggle('now', j === seen - 1); });
  placePins();
}

// Pixels from the middle of the route to its ends at zoom 0 on the globe,
// and the share of the map's half width they may fill.
var WORLD_M = 78271.5, FIT_SHARE = .72, FIT_PITCH = 40;       // meters a pixel at zoom 0
var REACH_PX = 74, FILL = .84;
function whole(){
  var c = map.getContainer(), half = Math.min(c.offsetWidth, c.offsetHeight * 1.7) / 2;
  return {center:Trip.middle(), zoom:Math.log2(half * FILL / REACH_PX), pitch:0, bearing:0};
}

return {
  whole:whole,
  // Camera that fits a line of [lon, lat] across the map.
  fit:function(line, bearing){
    var xs = line.map(function(p){ return p[0]; }), ys = line.map(function(p){ return p[1]; });
    var w = Math.min.apply(null, xs), e = Math.max.apply(null, xs), s = Math.min.apply(null, ys), n = Math.max.apply(null, ys), c = map.getContainer();
    var lat = (s + n) / 2, km = Math.hypot((e - w) * Math.cos(lat * Math.PI / 180), n - s) * 111.2;
    var room = Math.min(c.offsetWidth, c.offsetHeight) * FIT_SHARE;
    return {center:[(w + e) / 2, lat], zoom:Math.log2(WORLD_M * Math.cos(lat * Math.PI / 180) * room / (km * 1000)), pitch:FIT_PITCH, bearing:bearing};
  },
  photos:photos,
  mark:function(on){
    if(on === markOn){ return; }
    markOn = on;
    map.setLayoutProperty('mark', 'visibility', on ? 'visible' : 'none');
  },
  onPhoto:function(fn){ onPhoto = fn; },
  north:function(on, changed){ northUp = on; onTurn = changed; if(on){ map.easeTo({bearing:0, duration:400}); } },
  onMove:function(fn){
    function tell(){ var c = map.getCenter(); fn([turn(0, c.lng), c.lat], map.getBearing()); }
    map.on('move', tell);
    tell();
  },
  el:map.getContainer(),
  // The map can miss the side panel taking its space while it loads.
  ready:function(fn){ map.once('load', function(){ map.resize(); fn(); }); },
  aim:aim,
  follow:function(){ following = true; },
  free:function(fn){ onFree = fn; },
  route:function(d, spot){
    if(day !== d.i){ day = d.i; filters(); tipFrom = tipNext = 0; }
    // Going back, or a paused jump, has no tip to draw.
    if(spot && spot.k < tipNext){ tipFrom = tipNext = spot.k; }
    tipDay = d;
    tipSpot = spot;
    tipLine.firstChild.setAttribute('stroke', Trip.LEGS[d.leg].color);
    tipLine.firstChild.setAttribute('stroke-width', map.getZoom() > 11 ? 6 : 4.5);
    var lines = spot ? Trip.pieces(d, spot.k, spot.p) : [];
    send('now', lines.length ? feature('MultiLineString', lines, {i:d.i, leg:d.leg}) : EMPTY);
  },
  moves:function(upTo, live, share){
    if(moved !== upTo){ moved = upTo; filters(); }
    send('live', live ? feature('LineString', live.line.slice(0, Math.max(2, Math.ceil(live.line.length * share))), {mode:live.mode}) : EMPTY);
  },
  rider:function(p, text, color, vehicle, next){
    riderAt = p;
    facing = next;
    if(vehicleNow !== (vehicle || null)){
      vehicleNow = vehicle || null;
      el.children[1].innerHTML = VEHICLES[vehicle] || '';
      el.classList.toggle('driving', !!vehicle);
    }
    if(!el.parentNode){ pinLayer.appendChild(el); }
    el.lastChild.textContent = text;
    el.style.setProperty('--leg', color);
  },
  show:function(layer, on){
    if(layer === 'photos'){ photosOn = on; return; }
    if(layer === 'terrain'){ terrainOn = on; syncTerrain(); return; }
    if(layer === 'route'){ tipShown = on; }
    LAYERS[layer].forEach(function(id){ map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none'); });
  },
  only:function(layer, keys){ keep[layer] = keys; filters(); },
  height:function(t){ times = t; syncTerrain(); },
  base:function(name){
    var sat = name === 'sat';
    ['sat', 'names'].forEach(function(id){ map.setLayoutProperty(id, 'visibility', sat ? 'visible' : 'none'); });
    map.setLayoutProperty('plain', 'visibility', sat ? 'none' : 'visible');
    map.setPaintProperty('ahead', 'line-color', sat ? '#fff' : '#333');
  },
  shape:function(type){ map.setProjection({type:type}); }
};
})();
