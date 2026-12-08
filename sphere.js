// 360 viewer: draws an equirectangular picture or video as seen from inside.
// Drag to look around, wheel or pinch to zoom. The view direction carries over
// from one picture to the next, so a time-lapse can be watched facing any way.
//
//   var s = Sphere(canvas, tapped)   tapped() runs on a press without a drag
//   s.show(small, full)   the preview, then the full picture if one is given.
//                         Each new picture blends in over the last.
//   s.play(video)         draws a <video> while it plays
//   s.stop()              lets go of both
//   s.look(dx, dy)        turn by degrees
//   s.busy()              still fetching the preview
function Sphere(canvas, tapped){
var DEG = Math.PI / 180, WIDE = 110, NARROW = 35, START = {yaw:0, pitch:-8, fov:95}, TILT = 85, TAP_PX = 5, WHEEL = 0.05, MAX_DPR = 2, BLEND_MS = 140;
var CORNERS = [-1, -1, 1, -1, -1, 1, 1, 1];

// Each pixel's ray is turned by the view, then looked up by longitude and latitude.
var VERTEX = 'attribute vec2 p; varying vec2 at; void main(){ at = p; gl_Position = vec4(p, 0., 1.); }';
var FRAGMENT = 'precision highp float; varying vec2 at; uniform sampler2D picture, before; uniform float blend; uniform vec2 reach, yaw, pitch;'
  + 'void main(){ vec3 d = normalize(vec3(at * reach, 1.));'
  + 'd = vec3(d.x, d.y * pitch.x + d.z * pitch.y, d.z * pitch.x - d.y * pitch.y);'
  + 'd = vec3(d.x * yaw.x + d.z * yaw.y, d.y, d.z * yaw.x - d.x * yaw.y);'
  + 'vec2 uv = vec2(atan(d.x, d.z) / 6.2831853 + .5, .5 - asin(clamp(d.y, -1., 1.)) / 3.14159265);'
  + 'gl_FragColor = mix(texture2D(before, uv), texture2D(picture, uv), blend); }';

var gl = canvas.getContext('webgl'), at = Object.assign({}, START), spots = {}, ready = false, video = null, turnNo = 0, waiting = false;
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
  ['reach', 'yaw', 'pitch', 'picture', 'before', 'blend'].forEach(function(name){ spots[name] = gl.getUniformLocation(program, name); });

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
  var dpr = Math.min(MAX_DPR, window.devicePixelRatio || 1), w = Math.round(canvas.clientWidth * dpr), h = Math.round(canvas.clientHeight * dpr);
  if(!ready || !w || !h){ return; }
  if(canvas.width !== w || canvas.height !== h){ canvas.width = w; canvas.height = h; }
  var side = Math.tan(at.fov * DEG / 2), long = Math.max(w, h);
  gl.viewport(0, 0, w, h);
  gl.uniform2f(spots.reach, side * w / long, side * h / long);
  gl.uniform2f(spots.yaw, Math.cos(at.yaw * DEG), Math.sin(at.yaw * DEG));
  gl.uniform2f(spots.pitch, Math.cos(at.pitch * DEG), Math.sin(at.pitch * DEG));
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

function look(dx, dy){
  at.yaw = (at.yaw + dx) % 360;
  at.pitch = Math.max(-TILT, Math.min(TILT, at.pitch + dy));
  draw();
}
function zoom(f){ at.fov = Math.max(NARROW, Math.min(WIDE, at.fov * f)); draw(); }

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
  var dx = e.clientX - f.x, dy = e.clientY - f.y, perPx = at.fov / Math.max(canvas.clientWidth, canvas.clientHeight);
  f.x = e.clientX;
  f.y = e.clientY;
  moved += Math.abs(dx) + Math.abs(dy);
  if(was){ zoom(was / Math.max(1, spread())); return; }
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

return {show:show, play:play, stop:stop, look:look, busy:function(){ return waiting; }};
}
