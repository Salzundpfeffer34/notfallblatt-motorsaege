/* weissabgleich.html – Kelvin-Tabelle: Zellen per Checkbox nach Kelvin-Wert
   als Hintergrund einfärben; Textfarbe wird über die Helligkeit automatisch
   hell/dunkel gewählt, damit der Text lesbar bleibt.
   Extern wegen CSP (script-src 'self'). */
(function () {
  'use strict';

  function clamp(v) { return v < 0 ? 0 : (v > 255 ? 255 : v); }

  // Näherung nach Tanner Helland: Farbtemperatur in Kelvin -> RGB
  function kelvinToRgb(kelvin) {
    var t = Math.max(1000, Math.min(40000, kelvin)) / 100;
    var r, g, b;
    r = t <= 66 ? 255 : clamp(329.698727446 * Math.pow(t - 60, -0.1332047592));
    g = t <= 66 ? clamp(99.4708025861 * Math.log(t) - 161.1195681661)
                : clamp(288.1221695283 * Math.pow(t - 60, -0.0755148492));
    if (t >= 66) { b = 255; }
    else if (t <= 19) { b = 0; }
    else { b = clamp(138.5177312231 * Math.log(t - 10) - 305.0447927307); }
    return [Math.round(r), Math.round(g), Math.round(b)];
  }

  function textFarbe(rgb) {
    var lum = 0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2];
    return lum > 150 ? '#1a1a1a' : '#ffffff';
  }

  function init() {
    var chk = document.getElementById('wbKelvinFarbe');
    var table = document.getElementById('kelvinTabelle');
    if (!chk || !table) return;
    var cells = table.querySelectorAll('td[data-kelvin]');

    function apply() {
      var on = chk.checked;
      for (var i = 0; i < cells.length; i++) {
        var c = cells[i];
        if (on) {
          var rgb = kelvinToRgb(parseFloat(c.getAttribute('data-kelvin')));
          c.style.background = 'rgb(' + rgb[0] + ',' + rgb[1] + ',' + rgb[2] + ')';
          c.style.color = textFarbe(rgb);
        } else {
          c.style.background = '';
          c.style.color = '';
        }
      }
    }

    chk.addEventListener('change', apply);
    apply();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
