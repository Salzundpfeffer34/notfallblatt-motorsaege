// reitplatz.js – Reitplatz & Blende (reitplatz.html). Foto img/reiterin-dressurplatz-4k.jpg + Blenden-Regler.
// Tiefenmodell: 3 Ebenen (Vordergrund scharf / Mitte Bande+Versammlung / Ferne Bäume+Himmel),
// jede mit eigenem Unschärfekreis aus der Optik-Physik (bokeh.js-Globals). Alles lokal.
var R_MAX_AP = 16;
function tx(k, vars) {
  var s;
  var w = (typeof window !== 'undefined') ? window : {};
  if (w.NotfallI18n && w.NotfallI18n.t) { s = w.NotfallI18n.t(k); }
  else { var d = w.NOTFALL_TEXTE && w.NOTFALL_TEXTE.de && w.NOTFALL_TEXTE.de.texte; s = (d && d[k] !== undefined) ? d[k] : k; }
  if (vars) { for (var v in vars) { s = s.split('{' + v + '}').join(String(vars[v])); } }
  return s;
}
          // Blenden-Regler geht bis f/16
var R_PHOTO_W = 3840;       // Breite des Fotos img/reiterin-dressurplatz-4k.jpg in px
var R_PHOTOS = [
  { full: 'img/reiterin-dressurplatz-4k.jpg',   thumb: 'img/reiterin-dressurplatz.jpg',   labelKey: 'rpjP1' },
  { full: 'img/reiterin-dressurplatz-2-4k.jpg', thumb: 'img/reiterin-dressurplatz-2.jpg', labelKey: 'rpjP3' },
  { full: 'img/demo-1-wettkampf-4k.jpg',        thumb: 'img/demo-1-wettkampf.jpg',        labelKey: 'rpjP4' },
  { full: 'img/demo-2-hufschmied-4k.jpg',       thumb: 'img/demo-2-hufschmied.jpg',       labelKey: 'rpjP5' },
  { full: 'img/demo-3-hund-wiese-4k.jpg',       thumb: 'img/demo-3-hund-wiese.jpg',       labelKey: 'rpjP6' },
  { full: 'img/demo-4-motorrad-wald-4k.jpg',    thumb: 'img/demo-4-motorrad-wald.jpg',    labelKey: 'rpjP7' },
  { full: 'img/demo-5-stall-4k.jpg',            thumb: 'img/demo-5-stall.jpg',            labelKey: 'rpjP2' },
  { full: 'img/demo-6-portrait-4k.jpg',        thumb: 'img/demo-6-portrait.jpg',        labelKey: 'rpjP8' }
];
// Tiefen-Ebenen: d = Faktor auf den Motiv-Abstand s; Blur = Unschärfekreis/2 in CSS-px (skaliert auf Darstellungsbreite)
var R_LAYERS = [
  { cls: 'l-far', d: 8,   labelKey: 'rpjLayer' },
  { cls: 'l-mid', d: 2.2, labelKey: 'rpjLayer2' },
  { cls: 'l-fg',  d: 1.0, labelKey: 'rpjLayer3' }
];
var R_CHIPS = [
  { id: 'l2014', mm: 20 },
  { id: 'l24',   mm: 24 },
  { id: 'l28',   mm: 28 },
  { id: 'l352',  mm: 35 },
  { id: 'l5014', mm: 50 },
  { id: 'l8514', mm: 85 }
];

// Beugung (Airy-Scheibchen) am Sensor: d = 2,44 * lambda * N; lambda = 550 nm = 0,00055 mm
function airyMm(n) { return 2.44 * 0.00055 * n; }
// effektiver Unschärfekreis am Sensor: geometrischer Defokus + Beugung (Quadratur-Summe)
function effBlurMm(uMm, sMm, f, n) { var b = blurMm(uMm, sMm, f, n); var d = airyMm(n); return Math.sqrt(b * b + d * d); }

if (typeof document !== 'undefined' && document.getElementById('chips')) {
  document.addEventListener('spracheGeaendert', function () { try { buildControls(); render(); } catch (e) {} });
  var $ = function (id) { return document.getElementById(id); };
  var st = { lens: null, sensor: BOKEH_SENSORS[0], n: 1.4, s: 3, photo: 0 };

  function rStops() { return stopsFor(st.lens).filter(function (x) { return x <= R_MAX_AP; }); }
  function aovDeg() { return 2 * Math.atan(st.sensor.w / (2 * st.lens.f)) * 180 / Math.PI; }
  // 20 mm = volle Bildbreite (Referenz); laengere Brennweite croppt proportional: scale = f/20
  function zoomF() { return st.lens.f / 20; }
  // Unschärfekreis-Durchmesser (Fotopixel) für eine Ebene in Abstand d*s; CSS-Blur-Radius = Hälfte
  function layerBlurPhotoPx(L) {
    return Math.min(60, effBlurMm(L.d * st.s * 1000, st.s * 1000, st.lens.f, st.n) * (R_PHOTO_W / st.sensor.w) / 2);
  }

  function photoHtml() {
    var src = R_PHOTOS[st.photo].full;
    return '<div class="photo">'
      + '<img class="ph l-far" src="' + src + '" alt="" aria-hidden="true">'
      + '<img class="ph l-mid" src="' + src + '" alt="" aria-hidden="true">'
      + '<img class="ph l-fg" src="' + src + '" alt="' + tx('rpjAlt') + '">'
      + '</div>';
  }

  function dofBarHtml() {
    var lo = 0.3, hi = 100;
    function x(m) { m = Math.max(lo, Math.min(hi, m)); return Math.log(m / lo) / Math.log(hi / lo) * 100; }
    var c = cocMm(st.sensor);
    var Hm = hyperfocalMm(st.lens.f, st.n, c) / 1000;
    var dn = dofNearMm(st.s * 1000, st.lens.f, st.n, c) / 1000;
    var df = dofFarMm(st.s * 1000, st.lens.f, st.n, c) / 1000;
    var x1 = x(dn), x2 = x(isFinite(df) ? df : hi);
    var h = '<div class="dofbar">';
    h += '<div class="zone" style="left:' + x1.toFixed(1) + '%;width:' + Math.max(1, x2 - x1).toFixed(1) + '%"><span>' + tx('rpjSharp') + '</span></div>';
    h += '<div class="mark" style="left:' + x(st.s).toFixed(1) + '%"></div><div class="mlab" style="left:' + x(st.s).toFixed(1) + '%">' + tx('rpjMotiv') + escHtml(fmtM(st.s * 1000)) + '</div>';
    h += '<div class="mark hmark" style="left:' + x(Hm).toFixed(1) + '%"></div><div class="mlab" style="left:' + x(Hm).toFixed(1) + '%">' + tx('rpjHyper') + escHtml(fmtM(Hm * 1000)) + '</div>';
    h += '</div>';
    return h;
  }

  function outText() {
    var c = cocMm(st.sensor);
    var Hm = hyperfocalMm(st.lens.f, st.n, c) / 1000;
    var dn = dofNearMm(st.s * 1000, st.lens.f, st.n, c) / 1000;
    var df = dofFarMm(st.s * 1000, st.lens.f, st.n, c) / 1000;
    var parts = R_LAYERS.map(function (L) {
      return tx('rpjLayerInfo', { label: tx(L.labelKey), dist: fmtM(L.d * st.s * 1000), px: layerBlurPhotoPx(L).toFixed(1) });
    });
    return tx('rpjInfo', {
      lens: st.lens.name, sensor: st.sensor.name, coc: c.toFixed(3).replace('.', ','), hf: fmtM(Hm * 1000),
      a: fmtM(dn * 1000), b: fmtM(df * 1000), aov: aovDeg().toFixed(0), pct: Math.round(100 / zoomF()),
      airy: (airyMm(st.n) * 1000).toFixed(1).replace('.', ','), parts: parts.join(' | ')
    });
  }

  function render() {
    $('apOut').textContent = 'f/' + st.n;
    $('distOut').textContent = fmtM(st.s * 1000);
    $('lensInfo').textContent = (st.lens.note ? st.lens.note + ' · ' : '') + st.lens.f + ' mm ' + tx('rpjLight') + st.lens.n + tx('rpjAov') + aovDeg().toFixed(0) + '°';
    $('scene').innerHTML = photoHtml();
    var ph = $('scene').querySelector('.photo');
    if (ph) {
      ph.style.transform = 'scale(' + zoomF().toFixed(3) + ')';
      var k = (ph.clientWidth || 800) / R_PHOTO_W; // Fotopixel -> CSS-px der aktuellen Darstellung
      R_LAYERS.forEach(function (L) {
        var el = ph.querySelector('.' + L.cls);
        if (el) { el.style.filter = 'blur(' + (layerBlurPhotoPx(L) * k).toFixed(2) + 'px)'; }
      });
    }
    $('dofbar').innerHTML = dofBarHtml();
    $('dofOut').textContent = outText();
  }

  function buildApSlider() {
    var stops = rStops();
    var el = $('ap');
    el.min = 0; el.max = stops.length - 1; el.step = 1;
    var idx = 0;
    for (var i = 0; i < stops.length; i++) { if (Math.abs(stops[i] - st.n) < 1e-9) { idx = i; } }
    el.value = String(idx);
    st.n = stops[idx];
    var h = '';
    stops.forEach(function (v) { h += '<span>f/' + v + '</span>'; });
    $('apTicks').innerHTML = h;
  }

  function lensById(id) {
    var r = null;
    BOKEH_LINSEN.forEach(function (l) { if (l.id === id) { r = l; } });
    return r;
  }

  function buildControls() {
    var ph = '';
    R_PHOTOS.forEach(function (p, i) {
      ph += '<button type="button" class="pchip" data-i="' + i + '" aria-pressed="' + (i === 0 ? 'true' : 'false') + '" title="' + escHtml(tx(p.labelKey)) + '"><img src="' + p.thumb + '" alt="' + escHtml(tx(p.labelKey)) + '"></button>';
    });
    $('pchips').innerHTML = ph;
    Array.prototype.forEach.call($('pchips').children, function (btn) {
      btn.addEventListener('click', function () {
        st.photo = +btn.getAttribute('data-i');
        Array.prototype.forEach.call($('pchips').children, function (b) { b.setAttribute('aria-pressed', b === btn ? 'true' : 'false'); });
        render();
      });
    });
    var h = '';
    R_CHIPS.forEach(function (c) {
      h += '<button type="button" class="chip" data-id="' + c.id + '" aria-pressed="false">' + c.mm + '&nbsp;mm</button>';
    });
    $('chips').innerHTML = h;
    Array.prototype.forEach.call($('chips').children, function (btn) {
      btn.addEventListener('click', function () {
        st.lens = lensById(btn.getAttribute('data-id')) || st.lens;
        st.n = st.lens.n;
        Array.prototype.forEach.call($('chips').children, function (b) { b.setAttribute('aria-pressed', b === btn ? 'true' : 'false'); });
        buildApSlider();
        render();
      });
    });
    var hs = '';
    BOKEH_SENSORS.forEach(function (sn, i) { hs += '<option value="' + i + '">' + escHtml(sn.name) + '</option>'; });
    $('sensor').innerHTML = hs;
    st.lens = lensById('l8514') || BOKEH_LINSEN[0];
    st.n = st.lens.n;
    Array.prototype.forEach.call($('chips').children, function (b) { b.setAttribute('aria-pressed', b.getAttribute('data-id') === st.lens.id ? 'true' : 'false'); });
    $('sensor').value = '0';
    $('sensor').addEventListener('change', function () { st.sensor = BOKEH_SENSORS[+$('sensor').value]; render(); });
    $('ap').addEventListener('input', function () {
      var stops = rStops();
      st.n = stops[+$('ap').value] || st.lens.n;
      render();
    });
    $('dist').addEventListener('input', function () {
      st.s = 0.3 * Math.pow(100 / 0.3, $('dist').value / 1000);
      render();
    });
    $('dist').value = String(Math.round(1000 * Math.log(st.s / 0.3) / Math.log(100 / 0.3)));
    buildApSlider();
    render();
  }

  buildControls();
}
