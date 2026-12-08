// A floating panel inside the map that a hand can move and resize.
//
//   +----------------+
//   | grip           |   drag the grip to move, or use the arrow keys
//   |                |
//   |/              \|   drag a bottom corner to resize
//   +----------------+
//
//   floating(box, grip, parent, changed)   changed() runs after each change
function floating(box, grip, parent, changed){
var MIN_W = 112, MIN_H = 86, NUDGE = 20;

// Place the panel inside the parent, whole.
function put(r){
  var W = parent.clientWidth, H = parent.clientHeight;
  r.w = Math.max(MIN_W, Math.min(W, r.w));
  r.h = Math.max(MIN_H, Math.min(H, r.h));
  box.style.width = r.w + 'px';
  box.style.height = r.h + 'px';
  box.style.left = Math.max(0, Math.min(W - r.w, r.x)) + 'px';
  box.style.top = Math.max(0, Math.min(H - r.h, r.y)) + 'px';
  box.style.right = box.style.bottom = 'auto';
  changed();
}
function rect(){ return {x:box.offsetLeft, y:box.offsetTop, w:box.offsetWidth, h:box.offsetHeight}; }

// change(rect at the start, dx, dy) gives the new rect.
function drag(el, change){
  var from = null;
  el.addEventListener('pointerdown', function(e){ el.setPointerCapture(e.pointerId); from = {x:e.clientX, y:e.clientY, r:rect()}; });
  el.addEventListener('pointermove', function(e){ if(from){ put(change(from.r, e.clientX - from.x, e.clientY - from.y)); } });
  ['pointerup', 'pointercancel'].forEach(function(t){ el.addEventListener(t, function(){ from = null; }); });
}

function corner(side){
  var c = document.createElement('i');
  c.className = 'corner ' + side;
  box.appendChild(c);
  drag(c, function(r, dx, dy){
    var h = Math.min(r.h + dy, parent.clientHeight - r.y);
    if(side === 'right'){ return {x:r.x, y:r.y, w:Math.min(r.w + dx, parent.clientWidth - r.x), h:h}; }
    var w = Math.max(MIN_W, Math.min(r.x + r.w, r.w - dx));
    return {x:r.x + r.w - w, y:r.y, w:w, h:h};
  });
}

box.classList.add('floating');
corner('left');
corner('right');
drag(grip, function(r, dx, dy){ return {x:r.x + dx, y:r.y + dy, w:r.w, h:r.h}; });
grip.addEventListener('keydown', function(e){
  var d = {ArrowLeft:[-NUDGE, 0], ArrowRight:[NUDGE, 0], ArrowUp:[0, -NUDGE], ArrowDown:[0, NUDGE]}[e.key], r = rect();
  if(d){ e.preventDefault(); put({x:r.x + d[0], y:r.y + d[1], w:r.w, h:r.h}); }
});
// A panel nobody has moved keeps its CSS place.
new ResizeObserver(function(){ if(box.style.left && box.offsetWidth){ put(rect()); } else { changed(); } }).observe(parent);
}
