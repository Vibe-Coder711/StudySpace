/* Mini timer: use the real logo-pack image for the current theme colour. */
(function () {
  var PACK = { coral: '#F4685B', sunset: '#F0594E', rose: '#E0508A', lavender: '#8B6CE0', ocean: '#2F8FE0', forest: '#3F9B5A', graphite: '#4B5563' };
  var root = document.documentElement, cur = '';
  function rgb(h) { var n = parseInt(h.replace('#', ''), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; }
  function apply() {
    var v = getComputedStyle(root).getPropertyValue('--a1').trim(), m = /^#?([0-9a-f]{6})$/i.exec(v), f = 'coral';
    if (m) { var c = rgb(m[1]), bd = 1e9; Object.keys(PACK).forEach(function (k) { var p = rgb(PACK[k]), d = Math.pow(p[0]-c[0],2)+Math.pow(p[1]-c[1],2)+Math.pow(p[2]-c[2],2); if (d < bd) { bd = d; f = k; } }); }
    if (f === cur) return; cur = f;
    root.style.setProperty('--logo-url', 'url("' + new URL('logos/' + f + '/icon.svg', location.href).href + '")');
  }
  new MutationObserver(apply).observe(root, { attributes: true, attributeFilter: ['style'] });
  setInterval(apply, 1500); apply();
})();
