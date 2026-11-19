/* Logo + title bar skin: always uses the real logo-pack images (never recoloured by CSS),
   and tells the app window which icon/colours to use. */
(function () {
  var PACK = { coral: '#F4685B', sunset: '#F0594E', rose: '#E0508A', lavender: '#8B6CE0', ocean: '#2F8FE0', forest: '#3F9B5A', graphite: '#4B5563' };
  var root = document.documentElement, cur = '';
  function rgb(h) { var n = parseInt(h.replace('#', ''), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; }
  function nearest(hexv) {
    var m = /^#?([0-9a-f]{6})$/i.exec((hexv || '').trim()); if (!m) return 'coral';
    var c = rgb(m[1]), best = 'coral', bd = 1e9;
    Object.keys(PACK).forEach(function (k) { var p = rgb(PACK[k]), d = Math.pow(p[0] - c[0], 2) + Math.pow(p[1] - c[1], 2) + Math.pow(p[2] - c[2], 2); if (d < bd) { bd = d; best = k; } });
    return best;
  }
  function apply() {
    var folder = nearest(getComputedStyle(root).getPropertyValue('--accent')), dark = root.getAttribute('data-theme') === 'dark';
    var key = folder + (dark ? '-d' : '-l'); if (key === cur) return; cur = key;
    var url = new URL('logos/' + folder + '/icon.svg', location.href).href;
    root.style.setProperty('--logo-url', 'url("' + url + '")');
    var img = document.getElementById('tb-logo'); if (img) img.src = url;
    try { window.api && window.api.skinTheme && window.api.skinTheme({ folder: folder, dark: dark }); } catch (e) {}
  }
  new MutationObserver(apply).observe(root, { attributes: true, attributeFilter: ['style', 'data-theme'] });
  apply();
})();
