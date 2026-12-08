// The photo feed: what the rider has passed, newest first, over the whole trip.
// The newest one sits above it, live, in #card. A time-lapse is one entry.
//
//   +-----------+
//   | #card     |   the newest, live
//   +-----------+
//   | entry     |   older ones; a scrolled reader keeps their place
//   | entry     |   as new ones arrive
//
//   var feed = Feed(panel, list, entries, html)
//   entries: [{at: place in the trip's photos, sphere: preview of a 360 one}]
//   html(entry) gives an entry's contents
//   feed.upTo(at)      show the entries before this place
//   feed.planet(on)    draw 360 previews as tiny planets
function Feed(panel, list, entries, html){
var PAGE = 40, NEAR_PX = 900, READING_PX = 40, STILL = {w:480, h:360};
var count = 0, oldest = 0;               // entries[oldest .. count - 1] are on the page
var brush = Sphere(document.createElement('canvas'), function(){}, STILL);

// 360 previews are drawn one at a time, when they come near the screen.
var queue = [], drawing = false;
var watch = new IntersectionObserver(function(seen){
  seen.forEach(function(x){ if(x.isIntersecting){ watch.unobserve(x.target); queue.push(x.target); } });
  next();
}, {root:null, rootMargin:'300px'});

function next(){
  var canvas = queue.shift(), img = new Image();
  if(drawing || !canvas){ if(canvas){ queue.unshift(canvas); } return; }
  drawing = true;
  function done(){ drawing = false; next(); }
  img.onload = function(){ brush.still(img, canvas); done(); };
  img.onerror = done;
  img.src = canvas.dataset.sphere;
}

function make(i){
  var b = document.createElement('button');
  b.type = 'button';
  b.className = 'entry';
  b.dataset.entry = i;
  b.innerHTML = html(entries[i]);
  var canvas = b.querySelector('canvas');
  if(canvas){ canvas.width = STILL.w; canvas.height = STILL.h; watch.observe(canvas); }
  return b;
}

// More of the past as the reader nears the end of it.
function more(){
  var until = Math.max(0, oldest - PAGE);
  while(oldest > until){ list.appendChild(make(--oldest)); }
}

function reset(to){
  list.querySelectorAll('canvas').forEach(function(c){ watch.unobserve(c); });
  queue = [];
  list.textContent = '';
  count = oldest = to;
  more();
}

function upTo(at){
  var to = entries.findIndex(function(e){ return e.at >= at; });
  if(to < 0){ to = entries.length; }
  if(to === count){ return; }
  if(to < count || to - count > PAGE){ reset(to); return; }
  var tall = panel.scrollHeight, reading = panel.scrollTop > READING_PX;
  while(count < to){ list.prepend(make(count++)); }
  if(reading){ panel.scrollTop += panel.scrollHeight - tall; }
}

document.addEventListener('scroll', function(e){
  if(oldest && e.target.contains(list) && list.getBoundingClientRect().bottom < window.innerHeight + NEAR_PX){ more(); }
}, true);

return {upTo:upTo, planet:function(on){ brush.planet(on); list.querySelectorAll('canvas').forEach(function(c){ watch.unobserve(c); watch.observe(c); }); }};
}
