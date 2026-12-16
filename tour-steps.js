// The tour of "Sofia to Washington DC by bicycle": one step per control, in the
// order a reader meets them. Engine: tour.js, the same file in every GIS for
// Equity app. Steps set their own scene through window.APP.
(function(){
'use strict';

var STEPS = [
  {at:'#map', say:'The ride, day by day, in 3D: the line ridden so far in the color of its leg, the route still to come faint ahead.',
    act:function(){ APP.day('2018-06-04'); APP.tab('day'); }},
  {at:'#play', say:'Play rides along: the camera follows the rider, and photos and videos show up as the ride passes them.'},
  {at:'#restart', say:'Start again from Sofia.'},
  {at:'#chart', say:'One bar a day. Click a day to go there; left and right arrows step through.'},
  {at:'#metric', say:'Show distance, climbing, time, speed, calories or watts on the bars.'},
  {at:'#day', say:'The day\'s report, its numbers, its climb, and its photos.'},
  {at:'#feed', say:'Every photo and video passed so far, newest first. Click one to enlarge it.'},
  {at:'#tabs', say:'Trends over the whole ride, the layer list, and About: where the numbers come from.',
    act:function(){ APP.tab('trends'); }},
  {at:'#tabs', say:'Layers: switch the route, transfers, photos, stops and 3D terrain on or off, and change the background.',
    act:function(){ APP.tab('layers'); }},
  {at:'.maplibregl-ctrl-bottom-right', say:'Zoom, show where you are, and face north.',
    act:function(){ APP.tab('day'); }}
];

function start(){ APP.pause(); Tour.start(STEPS, {seen:'sofia-tour-seen'}); }
document.getElementById('tourBtn').addEventListener('click', start);
})();
