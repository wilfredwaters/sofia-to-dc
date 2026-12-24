// Docked panels and playback speed, the same file in every GIS for Equity app.
//
//   +-------+---------------+-------+
//   | panel | map           | panel |   each panel has its own part of the
//   |      <|               |>      |   screen; its edge drags to resize and
//   +-------+---------------+-------+   its tab (<) hides it for more map
//
//   dock.panel({id, side, width, bottom})  dock a floating panel beside #map
//   dock.tab({side, at, bottom, off})      only the tab: switches body class `off`
//   dock.edge({side, at, bottom, size, set})  only the edge to drag
//   dock.strip({id, prop, min, max, play, slim})  the strip under the map (the timeline) gets a top edge that
//                                          drags its height: prop is its CSS height variable (set on body), min in
//                                          px, max a share of the window's height. On a phone on its side it hides
//                                          behind a ▴/▾ pill at the map's foot, starting hidden, with the play
//                                          button's twin on the pill while hidden; open, it is slim px tall (82).
//   dock.speed(play, start, {demo})        adds 1x 2x 4x 0.5x after the Play
//                                          button; returns a function giving the speed.
//                                          The first Play runs dock.demo, unless demo is false.
//   dock.demo(after)                       the onboarding: see below
//   dock.flat                              the media query for a phone on its side
//
// side: 'left' or 'right'. bottom: height of the strip under the map (CSS).
// Phones keep their own layout: nothing here shows at 700px or less.
//
// A phone on its side (wider than 700 px, at most 500 px tall) is map first: every panel starts shut, opens from
// its tab, and opening one shuts the other; open, the left takes 40% and the right 45% (Wil, 2026-12-24; LL-103).
//
// Onboarding on the first Play, once a visit (Wil, 2026-12-24; LL-100). One thing at a time: the panel edges glow
// and swing in and out, opposite ways, then settle back; the strip's top edge glows and swings up and down twice;
// then each tab in a panel's tab list lights in turn, its
// panel scrolled foot and back, ending on the tab that was open; panels without tabs scroll the same way; then a
// note beside the speed button if it does not start at 1x. Any touch on a panel, edge or tab stops it.
(function(){
function T(s, v){
  v = v || {};
  var f = typeof window.L === 'function' ? window.L : typeof window.tr === 'function' ? window.tr : null;   // i18n.js, if the app has it (in Leaflet apps window.L is Leaflet)
  return f ? f(s, v) : s.replace(/\{(\w+)\}/g, function(m, k){ return v[k]; });
}
var MIN_W = 220, MAP_LEAST = 240, NUDGE = 20, SPEEDS = [1, 2, 4, 0.5];
var FLAT_L = 40, FLAT_R = 45;                       // sideways phones: % of the width an open panel takes
var root = document.documentElement;
var flat = matchMedia('(min-width:701px) and (max-height:500px)');
var tabs = [], edges = [], panels = [];

function css(text){ var s = document.createElement('style'); s.textContent = text; document.head.appendChild(s); }
function desktop(text){ css('@media (min-width:701px){' + text + '}'); }
function sideways(text){ css('@media (min-width:701px) and (max-height:500px){' + text + '}'); }
// Leaflet and the charts redraw on a window resize event.
function redraw(){ window.dispatchEvent(new Event('resize')); }

css('.dock-tab,.dock-edge,.dock-hedge{display:none}.dock-hedge[hidden]{display:none!important}'
  + '@keyframes dockGlow{0%,100%{box-shadow:0 0 0 0 rgba(255,200,0,.9)}50%{box-shadow:0 0 0 7px rgba(255,200,0,0)}}'
  + '@keyframes dockPop{0%{transform:scale(1)}35%{transform:scale(1.18)}100%{transform:scale(1.08)}}'
  + '.dock-tabHint{background:#ffc800!important;color:#111!important;border-color:#ffc800!important;font-weight:700;animation:dockPop .45s ease-out forwards,dockGlow 1s ease-in-out .45s infinite;position:relative;z-index:1}'
  + '.dock-tabsHint{box-shadow:inset 0 0 0 2px #ffc800}.dock-scrollHint{box-shadow:inset 0 0 0 3px #ffc800!important}'
  + '.dock-note{position:fixed;z-index:9999;pointer-events:none;background:#ffc800;color:#111;font:700 13px/1.2 sans-serif;padding:5px 9px;border-radius:4px;box-shadow:0 2px 8px rgba(0,0,0,.4);white-space:nowrap;transition:opacity .5s}'
  + '.dock-note.gone{opacity:0}.dock-noted{outline:2px solid #ffc800!important;outline-offset:1px;animation:dockGlow 1s ease-in-out infinite}');
desktop('.dock-tab{display:block;position:absolute;z-index:960;width:18px;height:56px;min-height:0;margin:0;padding:0;border:1px solid #888;background:#fff;color:#222;font:700 14px/1 sans-serif;cursor:pointer}'
  + '.dock-edge{display:block;position:absolute;top:0;width:10px;z-index:950;cursor:col-resize;touch-action:none}'
  + '.dock-edge:hover,.dock-edge:focus{outline:none;background:rgba(128,128,128,.3)}'
  + '.dock-edge.dock-demo,.dock-hedge.dock-demo{background:rgba(255,200,0,.55);animation:dockGlow 1s ease-in-out infinite}'
  + '.dock-hedge{display:block;position:absolute;height:10px;z-index:955;cursor:row-resize;touch-action:none}'
  + '.dock-hedge:hover,.dock-hedge:focus{outline:none;background:rgba(128,128,128,.3)}');

function names(){ tabs.forEach(function(t){ t.name(); }); }
function shut(t){ if(!document.body.classList.contains(t.off)){ document.body.classList.add(t.off); return true; } }
// Sideways: shut every panel; on load, and whenever the phone turns onto its side.
function shutAll(){ var any = false; tabs.forEach(function(t){ any = shut(t) || any; }); names(); if(any){ redraw(); } }
flat.addEventListener('change', function(){ if(flat.matches){ shutAll(); } });

function tab(o){
  var b = document.createElement('button'), left = o.side === 'left', t = {side:o.side, off:o.off, el:b};
  b.type = 'button';
  b.className = 'dock-tab';
  b.dir = 'ltr';                                   // its arrows must not mirror on Arabic pages
  b.style.cssText = o.side + ':' + o.at + ';top:calc((100% - ' + o.bottom + ') / 2 - 28px);border-radius:' + (left ? '0 6px 6px 0' : '6px 0 0 6px') + ';border-' + o.side + ':0';
  t.name = function(){
    var gone = document.body.classList.contains(o.off);
    b.textContent = gone === left ? '›' : '‹';
    b.title = T(gone ? 'Show the {side} panel' : 'Hide the {side} panel', {side:T(o.side)});
    b.setAttribute('aria-label', b.title);
  };
  b.onclick = function(){
    var open = document.body.classList.toggle(o.off) === false;
    if(open && flat.matches){ tabs.forEach(function(x){ if(x.side !== o.side){ shut(x); } }); }   // sideways: one panel at a time
    names();
    redraw();
  };
  tabs.push(t);
  if(flat.matches){ shut(t); }
  t.name();
  document.body.appendChild(b);
}

function edge(o){
  var e = document.createElement('div'), sign = o.side === 'left' ? 1 : -1, from = null;
  e.className = 'dock-edge';
  e.tabIndex = 0;
  e.setAttribute('role', 'separator');
  e.setAttribute('aria-orientation', 'vertical');
  e.setAttribute('aria-label', T('Drag to resize the {side} panel', {side:T(o.side)}));
  e.style.cssText = o.side + ':calc(' + o.at + ' - 5px);bottom:' + o.bottom;
  function set(px){ o.set(Math.max(MIN_W, Math.min((window.innerWidth - MAP_LEAST) / 2, px))); redraw(); }
  e.addEventListener('pointerdown', function(ev){ e.setPointerCapture(ev.pointerId); from = {x:ev.clientX, w:o.size()}; });
  e.addEventListener('pointermove', function(ev){ if(from){ set(from.w + sign * (ev.clientX - from.x)); } });
  ['pointerup', 'pointercancel'].forEach(function(t){ e.addEventListener(t, function(){ from = null; }); });
  e.addEventListener('keydown', function(ev){
    var d = {ArrowRight:NUDGE, ArrowLeft:-NUDGE}[ev.key];
    if(d){ ev.preventDefault(); set(o.size() + sign * d); }
  });
  edges.push({side:o.side, el:e, size:o.size, set:set, raw:o.set, save:o.save, reset:o.reset});
  document.body.appendChild(e);
}

var hedge = null;
function strip(o){
  var e = document.createElement('div'), el = document.getElementById(o.id), from = null, MIN_H = o.min || 60, MAX_H = o.max || 0.6;
  e.className = 'dock-hedge';
  e.tabIndex = 0;
  e.setAttribute('role', 'separator');
  e.setAttribute('aria-orientation', 'horizontal');
  e.setAttribute('aria-label', T('Drag to resize the timeline'));
  e.style.cssText = 'bottom:calc(var(' + o.prop + ') - 5px)';
  function size(){ return el.offsetHeight; }
  function raw(px){ document.body.style.setProperty(o.prop, Math.round(px) + 'px'); }
  function set(px){ raw(Math.max(MIN_H, Math.min(window.innerHeight * MAX_H, px))); redraw(); }
  e.addEventListener('pointerdown', function(ev){ e.setPointerCapture(ev.pointerId); from = {y:ev.clientY, h:size()}; });
  e.addEventListener('pointermove', function(ev){ if(from){ set(from.h - (ev.clientY - from.y)); } });
  ['pointerup', 'pointercancel'].forEach(function(t){ e.addEventListener(t, function(){ from = null; }); });
  e.addEventListener('keydown', function(ev){
    var d = {ArrowUp:NUDGE, ArrowDown:-NUDGE}[ev.key];
    if(d){ ev.preventDefault(); set(size() + d); }
  });
  // Sideways: the pill. The app's CSS for a sideways phone only has to slim the strip's contents.
  var slim = o.slim || 82, bar = document.createElement('div'), mini = document.createElement('button'), tog = document.createElement('button');
  css('.dock-pill{display:none}');
  sideways(':root{' + o.prop + ':' + slim + 'px}body:not(.dock-strip-on){' + o.prop + ':0px!important}body:not(.dock-strip-on) #' + o.id + '{display:none!important}'
    + '.dock-pill{display:flex;position:absolute;z-index:970;bottom:calc(var(' + o.prop + ') + 6px);left:calc(var(--dock-left-at,0px) + (100vw - var(--dock-left-at,0px) - var(--dock-right-at,0px)) / 2);transform:translateX(-50%);border-radius:999px;overflow:hidden;box-shadow:0 1px 6px rgba(0,0,0,.5)}'
    + '.dock-pill button{min-height:32px;min-width:44px;margin:0;padding:4px 12px;border:0;border-radius:0;background:rgba(12,14,18,.88);color:#fff;font:15px/1 sans-serif;cursor:pointer}'
    + '.dock-pill .dock-mini{background:#ffc800;color:#14161a;font-weight:700}body.dock-strip-on .dock-pill .dock-mini{display:none}');
  bar.className = 'dock-pill';
  mini.type = tog.type = 'button';
  mini.className = 'dock-mini';
  if(o.play){ bar.appendChild(mini); }
  bar.appendChild(tog);
  function pill(){
    var on = document.body.classList.contains('dock-strip-on');
    tog.textContent = on ? '▾' : '▴';
    tog.title = T(on ? 'Hide the timeline' : 'Show the timeline');
    tog.setAttribute('aria-label', tog.title);
    if(o.play){ mini.innerHTML = o.play.innerHTML; mini.title = o.play.title || ''; mini.setAttribute('aria-label', o.play.getAttribute('aria-label') || o.play.textContent); }
  }
  mini.onclick = function(){ o.play.click(); };
  tog.onclick = function(){ document.body.classList.toggle('dock-strip-on'); pill(); redraw(); };
  if(o.play){ new MutationObserver(pill).observe(o.play, {childList:true, characterData:true, subtree:true, attributes:true}); }
  pill();
  document.body.appendChild(bar);
  // The edge spans the strip, wherever its sides are; the pill centers on the map. Hidden with its strip.
  function shown(){
    var r = el.getBoundingClientRect(), m = document.getElementById('map');
    e.hidden = !el.offsetHeight;
    if(!e.hidden){ e.style.left = Math.round(r.left) + 'px'; e.style.width = Math.round(r.width) + 'px'; e.style.right = 'auto'; }
    if(m){ var mr = m.getBoundingClientRect(); bar.style.left = Math.round(mr.left + mr.width / 2) + 'px'; }
  }
  if(window.ResizeObserver){ new ResizeObserver(shown).observe(el); if(document.getElementById('map')){ new ResizeObserver(shown).observe(document.getElementById('map')); } }
  window.addEventListener('resize', shown);
  document.body.appendChild(e);
  shown();
  hedge = {el:e, strip:el, size:size, raw:raw, min:MIN_H, max:MAX_H, save:function(){ return document.body.style.getPropertyValue(o.prop); },
    reset:function(v){ if(v){ document.body.style.setProperty(o.prop, v); } else { document.body.style.removeProperty(o.prop); } }};
}

function panel(o){
  var w = '--dock-' + o.side, at = w + '-at', off = 'no-' + o.side, id = '#' + o.id;
  css(':root{' + w + ':min(' + o.width + 'px,34vw)}body{' + at + ':var(' + w + ')}body.' + off + '{' + at + ':0px}');
  sideways(':root{' + w + ':' + (o.side === 'left' ? FLAT_L : FLAT_R) + 'vw}');
  desktop('#map{' + o.side + ':var(' + at + ')}'
    + id + '{position:absolute;top:0;' + (o.side === 'left' ? 'left:0;right:auto' : 'right:0;left:auto') + ';bottom:' + o.bottom + ';width:var(' + w + ');max-width:none;max-height:none;'
    + 'overflow:auto;box-sizing:border-box;border-width:0 1px;border-radius:0;box-shadow:none;background:var(--bg)}'
    + 'body.' + off + ' ' + id + ',body.' + off + ' .dock-edge-' + o.side + '{display:none}');
  edge({side:o.side, at:'var(' + at + ')', bottom:o.bottom, size:function(){ return document.getElementById(o.id).offsetWidth; },
    set:function(px){ root.style.setProperty(w, px + 'px'); },
    save:function(){ return root.style.getPropertyValue(w); },
    reset:function(v){ if(v){ root.style.setProperty(w, v); } else { root.style.removeProperty(w); } }});
  document.body.lastChild.classList.add('dock-edge-' + o.side);
  tab({side:o.side, at:'var(' + at + ')', bottom:o.bottom, off:off});
  panels.push(o.id);
}

var speedBtn = null, speedAt = 1;
function speed(play, start, opt){
  var i = Math.max(0, SPEEDS.indexOf(start || 1)), b = document.createElement('button');
  b.type = 'button';
  b.id = 'speed';
  b.title = T('Playback speed');
  function name(){ b.textContent = SPEEDS[i] + '×'; b.setAttribute('aria-label', T('Playback speed') + ' ' + b.textContent); }
  b.onclick = function(){ i = (i + 1) % SPEEDS.length; name(); };
  name();
  play.after(b);
  speedBtn = b;
  speedAt = function(){ return SPEEDS[i]; };
  if(!opt || opt.demo !== false){
    play.addEventListener('click', function first(){ play.removeEventListener('click', first); setTimeout(function(){ demo(function(){}); }, DEMO_WAIT_S * 1000); });
  }
  return speedAt;
}

// The onboarding. Timings in seconds; swings as shares of the window's width.
var DEMO_WAIT_S = 1.2, DEMO_S = 0.75, DEMO_HOLD_S = 0.2, DEMO_TAB_S = 1.1, DEMO_NOTE_S = 6;
var DEMO_L = [0.2, 0.4, 0.24], DEMO_R = [0.42, 0.28, 0.4], DEMO_ROLL_PX = 1800, DEMO_ROLL_LEAST = 0.6, DEMO_ROLL_MOST = 2.2;
var demoRan = false;
function visible(el){ return el && el.offsetParent !== null && el.getBoundingClientRect().width > 0; }
function scroller(el){ while(el && el !== document.body){ if(el.scrollHeight > el.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(el).overflowY)){ return el; } el = el.parentElement; } return null; }
function demo(after){
  after = after || function(){};
  if(demoRan || window.innerWidth <= 700 || flat.matches){ return after(); }   // phones and sideways phones: map first, nothing to show
  demoRan = true;
  var hedgeOn = null, stop = false, over = false, lit = null, litList = null, rolled = null, open = tabs.filter(function(t){ return !document.body.classList.contains(t.off); });
  var swing = edges.filter(function(e){ return visible(e.el) && open.some(function(t){ return t.side === e.side; }); });
  var docked = Array.prototype.slice.call(document.querySelectorAll('.dock-edge')).length ? panelEls() : [];
  function panelEls(){
    var els = panels.map(function(id){ return document.getElementById(id); });
    swing.forEach(function(e){ if(!panels.length){ var p = sideEl(e); if(p){ els.push(p); } } });
    return els.filter(visible);
  }
  function sideEl(e){   // a panel docked by hand: the widest scrolling element along its edge
    var r = e.el.getBoundingClientRect(), x = e.side === 'left' ? r.left - 20 : r.right + 20, el = document.elementFromPoint(Math.max(1, Math.min(innerWidth - 2, x)), innerHeight / 3);
    return scroller(el) || el;
  }
  function halt(ev){ var t = ev.target; if(t.closest && (t.closest('.dock-edge, .dock-hedge, .dock-tab, [role=tab]') || docked.some(function(p){ return p.contains(t); }))){ stop = true; } }
  function light(b){ if(lit){ lit.classList.remove('dock-tabHint'); } lit = b; if(b){ b.classList.add('dock-tabHint'); } }
  function done(){
    if(over){ return; }
    over = true;
    document.removeEventListener('pointerdown', halt, true);
    swing.forEach(function(e){ e.el.classList.remove('dock-demo'); });
    if(hedgeOn){ hedgeOn.classList.remove('dock-demo'); }
    light(null);
    if(litList){ litList.classList.remove('dock-tabsHint'); }
    if(rolled){ rolled.classList.remove('dock-scrollHint'); }
    if(stop){ return after(); }
    note(after);
  }
  document.addEventListener('pointerdown', halt, true);
  // 1. The edges swing in and out, opposite ways, then settle where they were.
  var from = swing.map(function(e){ return e.size(); }), saved = swing.map(function(e){ return e.save ? e.save() : null; }), vw = innerWidth, k = 0, t0 = performance.now();
  function target(e, n){ return (e.side === 'left' ? DEMO_L : DEMO_R)[n] * vw; }
  if(!swing.length){ return stripSwing(); }
  swing.forEach(function(e){ e.el.classList.add('dock-demo'); });
  var at = from.slice();
  requestAnimationFrame(function step(now){
    if(stop){ settle(); return done(); }
    var u = Math.min(1, (now - t0) / 1000 / DEMO_S), s = u * u * (3 - 2 * u), last = k === DEMO_L.length;
    swing.forEach(function(e, n){ var to = last ? from[n] : target(e, k); e.raw(Math.max(MIN_W, at[n] + (to - at[n]) * s)); });
    redraw();
    if(u < 1){ return requestAnimationFrame(step); }
    swing.forEach(function(e, n){ at[n] = last ? from[n] : target(e, k); });
    if(!last){ k++; return setTimeout(function(){ t0 = performance.now(); requestAnimationFrame(step); }, DEMO_HOLD_S * 1000); }
    settle();
    swing.forEach(function(e){ e.el.classList.remove('dock-demo'); });
    setTimeout(stripSwing, 300);
  });
  // 1b. The strip's top edge swings up and down twice, then settles.
  var DEMO_UP = 1.6, DEMO_DOWN = 0.65;
  function stripSwing(){
    var h = hedge;
    if(stop){ return done(); }
    if(!h || h.el.hidden || !visible(h.strip)){ return tabsNext(); }
    var h0 = h.size(), was = h.save(), cap = innerHeight * h.max, seq = [h0 * DEMO_UP, h0 * DEMO_DOWN, h0 * DEMO_UP, h0 * DEMO_DOWN, h0].map(function(x){ return Math.max(h.min, Math.min(cap, x)); }), j = 0, a = h0, t2 = performance.now();
    hedgeOn = h.el; h.el.classList.add('dock-demo');
    requestAnimationFrame(function go(now){
      if(stop){ h.reset(was); redraw(); return done(); }
      var u = Math.min(1, (now - t2) / 1000 / DEMO_S), s2 = u * u * (3 - 2 * u);
      h.raw(a + (seq[j] - a) * s2);
      redraw();
      if(u < 1){ return requestAnimationFrame(go); }
      a = seq[j];
      if(++j < seq.length){ return setTimeout(function(){ t2 = performance.now(); requestAnimationFrame(go); }, DEMO_HOLD_S * 1000); }
      h.reset(was); redraw();
      h.el.classList.remove('dock-demo'); hedgeOn = null;
      setTimeout(tabsNext, 300);
    });
  }
  function settle(){ swing.forEach(function(e, n){ if(e.reset){ e.reset(saved[n]); } else { e.raw(from[n]); } }); redraw(); }
  // 2. Tab lists in the panels, each tab in turn; then panels without tabs scroll on their own.
  function tabsNext(){
    var lists = Array.prototype.filter.call(document.querySelectorAll('[role=tablist]'), function(l){ return visible(l) && docked.some(function(p){ return p.contains(l); }); });
    var queue = [];
    lists.forEach(function(l){
      var bs = Array.prototype.filter.call(l.querySelectorAll('[role=tab]'), visible), was = bs.filter(function(b){ return b.getAttribute('aria-selected') === 'true' || b.classList.contains('on') || b.classList.contains('active'); })[0] || bs[0];
      bs.forEach(function(b){ queue.push({list:l, tab:b}); });
      if(was){ queue.push({list:l, tab:was, end:true}); }
    });
    docked.forEach(function(p){ if(!lists.some(function(l){ return p.contains(l); })){ queue.push({pane:p}); } });
    (function next(){
      if(stop){ return done(); }
      var q = queue.shift();
      if(!q){ return done(); }
      if(q.pane){
        if(litList){ litList.classList.remove('dock-tabsHint'); litList = null; } light(null);
        var sc = scroller(q.pane) || q.pane;
        if(sc.scrollHeight <= sc.clientHeight + 4){ return next(); }
        rolled = q.pane; q.pane.classList.add('dock-scrollHint');
        return roll(sc, function(){ q.pane.classList.remove('dock-scrollHint'); rolled = null; next(); });
      }
      if(litList !== q.list){ if(litList){ litList.classList.remove('dock-tabsHint'); } litList = q.list; q.list.classList.add('dock-tabsHint'); }
      q.tab.click();
      if(q.end){ light(null); return setTimeout(next, 200); }
      light(q.tab);
      setTimeout(function(){
        var pane = docked.filter(function(p){ return p.contains(q.list); })[0], sc = pane && (scroller(pane.querySelector('[role=tabpanel]:not([hidden])') || pane) || scroller(pane) || pane);
        if(!sc){ return next(); }
        roll(sc, next);
      }, DEMO_TAB_S * 400);
    })();
  }
  function roll(el, next){
    var far = Math.max(0, el.scrollHeight - el.clientHeight), s = Math.max(DEMO_ROLL_LEAST, Math.min(DEMO_ROLL_MOST, far / DEMO_ROLL_PX)), top = el.scrollTop;
    if(!far){ return setTimeout(next, 250); }
    glide(el, top, far, s, function(){ glide(el, far, top, s * 0.7, next); });
  }
  function glide(el, a, b, secs, next){
    var t1 = performance.now();
    requestAnimationFrame(function go(now){
      if(stop){ return done(); }
      var u = Math.min(1, (now - t1) / 1000 / secs);
      el.scrollTop = a + (b - a) * u * u * (3 - 2 * u);
      if(u < 1){ return requestAnimationFrame(go); }
      setTimeout(next, 250);
    });
  }
}
// 3. A note beside the speed button when it does not start at 1x, so nobody takes the pace for real.
function note(after){
  var b = speedBtn, v = typeof speedAt === 'function' ? speedAt() : 1;
  if(!b || v === 1 || !visible(b)){ return after(); }
  var r = b.getBoundingClientRect(), tip = document.createElement('div');
  tip.className = 'dock-note';
  tip.textContent = T('Playing at {n}× speed', {n:v});
  document.body.appendChild(tip);
  tip.style.left = Math.round(Math.max(8, Math.min(innerWidth - tip.offsetWidth - 8, r.left + r.width / 2 - tip.offsetWidth / 2))) + 'px';
  tip.style.top = Math.round(r.top > tip.offsetHeight + 16 ? r.top - tip.offsetHeight - 8 : r.bottom + 8) + 'px';
  b.classList.add('dock-noted');
  setTimeout(function(){ tip.classList.add('gone'); b.classList.remove('dock-noted'); setTimeout(function(){ tip.remove(); after(); }, 500); }, DEMO_NOTE_S * 1000);
}

window.dock = {panel:panel, tab:tab, edge:edge, strip:strip, speed:speed, demo:demo, flat:flat};
})();
