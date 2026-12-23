// 360 viewer: draws an equirectangular picture or video as seen from inside.
// Drag to look around, wheel or pinch to zoom. The view direction carries over
// from one picture to the next, so a time-lapse can be watched facing any way.
//
//   var s = Sphere(canvas, tapped, fixed)   tapped() runs on a press without a drag;
//                         fixed: {w, h} for a canvas that is not on the page
//   s.show(small, full)   the preview, then the full picture if one is given.
//                         Each new picture blends in over the last.
//   s.play(video)         draws a <video> while it plays
//   s.stop()              lets go of both
//   s.look(dx, dy)        turn by degrees; a planet spins and tilts
//   s.zoom(f)             f under 1 comes closer
//   s.still(img, canvas)  draws a picture onto another canvas at once
//   s.planet(on)          tiny planet: the ground as a ball, the sky around it
//   s.busy()              still fetching the preview
function Sphere(canvas, tapped, fixed){
// The start is two zoom steps wider than it was, so riders' heads are not cut off (Wil, 2026-12-23).
// A tiny planet starts zoomed right out, at the level Wil set by hand to see his head over the ball (2026-12-23).
var DEG = Math.PI / 180, WIDE = 130, NARROW = 35, START = {yaw:0, pitch:-8, fov:115}, TILT = 85, TAP_PX = 5, WHEEL = 0.05, MAX_DPR = 2, BLEND_MS = 140;
var DOWN = -90, PLANET = 5, PLANET_LEAST = 0.8, PLANET_MOST = 8;       // half the short side, in planet radii
var CORNERS = [-1, -1, 1, -1, -1, 1, 1, 1];

// Each pixel's ray is turned by the view, then looked up by longitude and latitude.
// A tiny planet is the same view straight down with a stereographic lens, which
// takes in everything: the horizon falls on the circle where length(q) is 1.
var VERTEX = 'attribute vec2 p; varying vec2 at; void main(){ at = p; gl_Position = vec4(p, 0., 1.); }';
var FRAGMENT = 'precision highp float; varying vec2 at; uniform sampler2D picture, before; uniform float blend; uniform vec2 reach, yaw, pitch; uniform bool planet;'
  + 'void main(){ vec2 q = at * reach; vec3 d = planet ? vec3(2. * q, 1. - dot(q, q)) / (1. + dot(q, q)) : normalize(vec3(q, 1.));'
  + 'd = vec3(d.x, d.y * pitch.x + d.z * pitch.y, d.z * pitch.x - d.y * pitch.y);'
  + 'd = vec3(d.x * yaw.x + d.z * yaw.y, d.y, d.z * yaw.x - d.x * yaw.y);'
  + 'vec2 uv = vec2(atan(d.x, d.z) / 6.2831853 + .5, .5 - asin(clamp(d.y, -1., 1.)) / 3.14159265);'
  + 'gl_FragColor = mix(texture2D(before, uv), texture2D(picture, uv), blend); }';

var gl = canvas.getContext('webgl'), at = Object.assign({}, START), spots = {}, ready = false, video = null, small = false, size = PLANET, lean = DOWN, turnNo = 0, waiting = false;
var textures = [], top = 0, since = 0;       // the newest picture is textures[top]

function build(type, text){
  var s = gl.createShader(type);
  gl.shaderSource(s, text);
  gl.compileShader(s);
  return s;
}

function setup(){
  var program = gl.createProgram();
  gl.attachShader(program, build(gl.VERTEX_SHADER, VERTEX));
  gl.attachShader(program, build(gl.FRAGMENT_SHADER, FRAGMENT));
  gl.linkProgram(program);
  gl.useProgram(program);
  ['reach', 'yaw', 'pitch', 'picture', 'before', 'blend', 'planet'].forEach(function(name){ spots[name] = gl.getUniformLocation(program, name); });

  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(CORNERS), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(gl.getAttribLocation(program, 'p'), 2, gl.FLOAT, false, 0, 0);

  [0, 1].forEach(function(unit){
    textures.push(gl.createTexture());
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, textures[unit]);
    [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]
      .forEach(function(x){ gl.texParameteri(gl.TEXTURE_2D, x[0], x[1]); });
  });
}
if(gl){ setup(); }

// A still goes on the other texture and blends in; a video frame replaces the last one.
function put(source, still){
  if(still){ top = 1 - top; since = ready ? performance.now() : 0; }
  gl.activeTexture(gl.TEXTURE0 + top);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, source);
  ready = true;
  draw();
  if(still){ requestAnimationFrame(fade); }
}
function fade(){ draw(); if(performance.now() - since < BLEND_MS){ requestAnimationFrame(fade); } }

function draw(){
  var dpr = Math.min(MAX_DPR, window.devicePixelRatio || 1);
  var w = fixed ? fixed.w : Math.round(canvas.clientWidth * dpr), h = fixed ? fixed.h : Math.round(canvas.clientHeight * dpr);
  if(!ready || !w || !h){ return; }
  if(canvas.width !== w || canvas.height !== h){ canvas.width = w; canvas.height = h; }
  // A flat view fits its angle to the long side, a planet its ball to the short side.
  var side = small ? size : Math.tan(at.fov * DEG / 2), long = small ? Math.min(w, h) : Math.max(w, h), pitch = small ? lean : at.pitch;
  gl.viewport(0, 0, w, h);
  gl.uniform2f(spots.reach, side * w / long, side * h / long);
  gl.uniform2f(spots.yaw, Math.cos(at.yaw * DEG), Math.sin(at.yaw * DEG));
  gl.uniform2f(spots.pitch, Math.cos(pitch * DEG), Math.sin(pitch * DEG));
  gl.uniform1i(spots.planet, small ? 1 : 0);
  gl.uniform1i(spots.picture, top);
  gl.uniform1i(spots.before, 1 - top);
  gl.uniform1f(spots.blend, Math.min(1, (performance.now() - since) / BLEND_MS));
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
}

// Ignores a picture that arrives after the viewer has moved on.
function load(src, mine, then){
  var img = new Image();
  img.onload = function(){ if(mine === turnNo){ put(img, true); } then(); };
  img.onerror = then;
  img.src = src;
}

function stop(){ turnNo++; video = null; waiting = false; }

function show(small, full){
  stop();
  if(!gl){ return; }
  var mine = turnNo;
  waiting = true;
  load(small, mine, function(){
    if(mine !== turnNo){ return; }
    waiting = false;
    if(full){ load(full, mine, function(){}); }
  });
}

function play(v){
  stop();
  if(!gl){ return; }
  video = v;
  function next(){
    if(video !== v){ return; }
    if(v.readyState >= v.HAVE_CURRENT_DATA){ put(v); }
    requestAnimationFrame(next);
  }
  next();
}

function still(img, target){
  if(!gl){ return; }
  ready = false;       // no blend
  put(img, true);
  target.getContext('2d').drawImage(canvas, 0, 0, target.width, target.height);
}

function look(dx, dy){
  at.yaw = (at.yaw + dx) % 360;
  if(small){ lean = Math.max(DOWN, Math.min(-DOWN, lean + dy)); draw(); return; }
  at.pitch = Math.max(-TILT, Math.min(TILT, at.pitch + dy));
  draw();
}
function zoom(f){
  if(small){ size = Math.max(PLANET_LEAST, Math.min(PLANET_MOST, size * f)); draw(); return; }
  at.fov = Math.max(NARROW, Math.min(WIDE, at.fov * f));
  draw();
}

// Degrees a finger has gone round the middle of the canvas.
function spin(e, f){
  var r = canvas.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
  var turned = (Math.atan2(e.clientY - y, e.clientX - x) - Math.atan2(f.y - y, f.x - x)) / DEG;
  return (turned + 540) % 360 - 180;
}

// ---- Hands ----

var fingers = {}, moved = 0;
function spread(){
  var f = Object.keys(fingers).map(function(id){ return fingers[id]; });
  return f.length < 2 ? 0 : Math.hypot(f[0].x - f[1].x, f[0].y - f[1].y);
}
canvas.addEventListener('pointerdown', function(e){
  canvas.setPointerCapture(e.pointerId);
  if(!Object.keys(fingers).length){ moved = 0; }
  fingers[e.pointerId] = {x:e.clientX, y:e.clientY};
});
canvas.addEventListener('pointermove', function(e){
  var f = fingers[e.pointerId], was = spread();
  if(!f){ return; }
  var dx = e.clientX - f.x, dy = e.clientY - f.y, perPx = at.fov / Math.max(canvas.clientWidth, canvas.clientHeight), round = spin(e, f);
  f.x = e.clientX;
  f.y = e.clientY;
  moved += Math.abs(dx) + Math.abs(dy);
  if(was){ zoom(was / Math.max(1, spread())); return; }
  if(small){ look(-round, 0); return; }
  look(-dx * perPx, dy * perPx);
});
canvas.addEventListener('pointerup', function(e){
  var last = fingers[e.pointerId] && Object.keys(fingers).length === 1;
  delete fingers[e.pointerId];
  if(last && moved < TAP_PX){ tapped(); }
});
canvas.addEventListener('pointercancel', function(e){ delete fingers[e.pointerId]; });
canvas.addEventListener('wheel', function(e){ e.preventDefault(); zoom(Math.exp(Math.max(-1, Math.min(1, e.deltaY * WHEEL)) * .1)); }, {passive:false});
new ResizeObserver(draw).observe(canvas);

return {planet:function(on){ small = on; lean = DOWN; draw(); }, zoom:zoom, still:still, show:show, play:play, stop:stop, look:look, busy:function(){ return waiting; }};
}
