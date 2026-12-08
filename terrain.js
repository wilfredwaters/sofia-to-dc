// The elevation tiles have a few false needles, some over 1,000 m, mostly at
// wide zooms. This cuts them down as the tiles load: a point far higher than
// everything around it is no mountain.
//
//   smoothDem(px)   px: RGBA bytes of a 256 px terrarium tile, changed in place
//   In the browser, tiles at dem://host/path come through it.
var smoothDem = (function(){
var SIZE = 256, TALLER = 250, REACH = 2, PASSES = 2;         // meters; pixels
var RING = [[1, 0], [-1, 0], [0, 1], [0, -1], [.7, .7], [-.7, .7], [.7, -.7], [-.7, -.7]].map(function(d){ return [Math.round(d[0] * REACH), Math.round(d[1] * REACH)]; });

function meters(px, i){ return px[i] * 256 + px[i + 1] + px[i + 2] / 256 - 32768; }

// Highest point of the ring, or null if this point is not a needle.
function roof(px, x, y){
  var h = meters(px, (y * SIZE + x) * 4) - TALLER, top = -Infinity;
  for(var k = 0; k < RING.length; k++){
    var a = x + RING[k][0], b = y + RING[k][1];
    if(a < 0 || b < 0 || a >= SIZE || b >= SIZE){ continue; }
    var near = meters(px, (b * SIZE + a) * 4);
    if(near > h){ return null; }
    top = Math.max(top, near);
  }
  return top;
}

return function(px){
  for(var pass = 0, found = 1; pass < PASSES && found; pass++){
    found = 0;
    for(var y = 0; y < SIZE; y++){
      for(var x = 0; x < SIZE; x++){
        var top = roof(px, x, y), i = (y * SIZE + x) * 4;
        if(top === null){ continue; }
        // Its slopes come down with it.
        for(var b = Math.max(0, y - REACH + 1); b < Math.min(SIZE, y + REACH); b++){
          for(var a = Math.max(0, x - REACH + 1); a < Math.min(SIZE, x + REACH); a++){
            var j = (b * SIZE + a) * 4, v = Math.min(meters(px, j), top) + 32768;
            px[j] = Math.floor(v / 256);
            px[j + 1] = Math.floor(v % 256);
            px[j + 2] = Math.floor(v % 1 * 256);
          }
        }
        found++;
      }
    }
  }
  return px;
};
})();

if(typeof maplibregl !== 'undefined'){
  maplibregl.addProtocol('dem', function(request, cancel){
    return fetch(request.url.replace('dem://', 'https://'), {signal:cancel.signal})
      .then(function(r){ if(!r.ok){ throw new Error('Elevation tile: ' + r.status); } return r.blob(); })
      .then(function(blob){ return createImageBitmap(blob, {colorSpaceConversion:'none', premultiplyAlpha:'none'}); })
      .then(function(image){
        var c = document.createElement('canvas');
        c.width = c.height = image.width;
        var g = c.getContext('2d', {willReadFrequently:true});
        g.drawImage(image, 0, 0);
        var data = g.getImageData(0, 0, c.width, c.height);
        smoothDem(data.data);
        return createImageBitmap(data, {colorSpaceConversion:'none', premultiplyAlpha:'none'});
      })
      .then(function(image){ return {data:image}; });
  });
}
