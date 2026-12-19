// Language: English (default) or Serbian in Latin script.
//
//   ?lang=sr, else the last one picked --> tr() for the page's own text (i18n-sr.js)
//                                      --> reports swapped in TRIP (data-sr.js, loaded only for Serbian)
//
// tr('English text') gives the Serbian; text not in i18n-sr.js stays English.
// {name} in a string is filled from the second argument: tr('Day {n}', {n:3}).
// Switching language reloads the page, so the map, labels and charts are all built in the new one.
(function(){
'use strict';
var KEY = 'sofia-lang';
var q = new URLSearchParams(location.search).get('lang'), stored = null;
try { stored = localStorage.getItem(KEY); } catch(e){}
var lang = q === 'sr' || q === 'en' ? q : stored === 'sr' ? 'sr' : 'en';
try { localStorage.setItem(KEY, lang); } catch(e){}
window.LANG = lang;
window.LOCALE = lang === 'sr' ? 'sr-Latn-RS' : 'en-US';
if(lang === 'sr'){ document.write('<script src="data-sr.js"><\/script>'); }

function has(s){ return lang === 'sr' && window.SR && Object.prototype.hasOwnProperty.call(window.SR, s); }
window.tr = function(s, vars){
  var t = has(s) ? window.SR[s] : s;
  return vars ? t.replace(/\{(\w+)\}/g, function(m, k){ return vars[k] != null ? vars[k] : m; }) : t;
};
window.L = window.tr;                              // the name dock.js and tour.js, shared by every app, look for

// 'country' or 'countries'; Serbian has three forms: 1 zemlja, 2 zemlje, 5 zemalja, 21 zemlja.
window.countries = function(n){
  if(lang !== 'sr'){ return n === 1 ? 'country' : 'countries'; }
  var one = n % 10 === 1 && n % 100 !== 11, few = n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14);
  return tr(one ? 'country|one' : few ? 'country|few' : 'country|many');
};

// Reloads in the other language, on the same day.
window.setLang = function(to, date){
  try { localStorage.setItem(KEY, to); } catch(e){}
  var u = new URL(location.href);
  u.searchParams.set('lang', to);
  if(date){ u.hash = date; }
  if(u.href === location.href){ location.reload(); } else { location.href = u.href; }
};

// The trip's own words, before trip.js reads them. Countries stay English: the map looks them up by name.
window.translateTrip = function(T){
  if(lang !== 'sr'){ return; }
  T.days.concat(T.rests).forEach(function(d){
    var r = window.TRIP_SR && TRIP_SR[d.date];
    if(r){ d.title = r[0]; d.text = r[1]; }
    ['from', 'to', 'quote'].forEach(function(k){ if(d[k]){ d[k] = tr(d[k]); } });
    (d.photos || []).forEach(function(p){
      if(p[1]){ p[1] = tr(p[1]); }
      if(p[3]){ p[3] = tr(p[3]); }
      if(p[4] && p[4].mark){ p[4].mark = tr(p[4].mark); }
    });
  });
  T.transfers.forEach(function(t){ t.text = tr(t.text); });
  T.nights.forEach(function(n){ n.name = tr(n.name); });
};

// The page's fixed text, titles and labels.
window.translatePage = function(){
  if(lang !== 'sr'){ return; }
  document.documentElement.lang = 'sr-Latn';
  document.title = tr(document.title);
  document.body.querySelectorAll('[title],[aria-label],[alt]').forEach(function(el){
    ['title', 'aria-label', 'alt'].forEach(function(a){ var v = el.getAttribute(a); if(v){ el.setAttribute(a, tr(v)); } });
  });
  var w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT), n, todo = [];
  while((n = w.nextNode())){ if(!n.parentElement.closest('script,style')){ todo.push(n); } }
  todo.forEach(function(t){ var s = t.nodeValue.trim(); if(has(s)){ t.nodeValue = t.nodeValue.replace(s, function(){ return tr(s); }); } });
};
})();
