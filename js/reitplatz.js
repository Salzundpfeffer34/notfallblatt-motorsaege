// reitplatz.js – Reitplatz & Blende (reitplatz.html). Foto img/reiterin-dressurplatz-4k.jpg + Blenden-Regler.
// Tiefenmodell: 3 Ebenen (Vordergrund scharf / Mitte Bande+Versammlung / Ferne Bäume+Himmel),
// jede mit eigenem Unschärfekreis aus der Optik-Physik (bokeh.js-Globals). Alles lokal.
var R_MAX_AP = 16;
function tx(k, vars) {
  var s;
  var w = (typeof window !== 'undefined') ? window : {};
  if (w.Polylingo && w.Polylingo.t) { s = w.Polylingo.t(k); }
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
  var SHUTTERS = [30, 60, 125, 250, 500, 1000, 2000, 4000, 8000]; // Nenner 1/x s
  var st = { lens: null, sensor: BOKEH_SENSORS[0], n: 1.4, s: 3, photo: 0, shIdx: 4,
    fx: { verb: false, fokus: false, airy: false, zwei: false, bew: false, katze: false },
    mark: null };

  function rStops() { return stopsFor(st.lens).filter(function (x) { return x <= R_MAX_AP; }); }
  function aovDeg() { return 2 * Math.atan(st.sensor.w / (2 * st.lens.f)) * 180 / Math.PI; }
  // 20 mm = volle Bildbreite (Referenz); laengere Brennweite croppt proportional: scale = f/20
  function zoomF() { return st.lens.f / 20; }
  // Unschärfekreis-Durchmesser (Fotopixel) für eine Ebene in Abstand d*s; CSS-Blur-Radius = Hälfte
  function layerBlurPhotoPx(L, nOverride, motion) {
    var n = (nOverride || st.n);
    var b = effBlurMm(L.d * st.s * 1000, st.s * 1000, st.lens.f, n) * (R_PHOTO_W / st.sensor.w) / 2;
    if (motion && st.fx.bew && L.d > 1) {
      b += Math.min(24, (1 / SHUTTERS[st.shIdx]) * 900 * (L.d - 1) * 0.5);
    }
    return Math.min(60, b);
  }
  function photoHtmlAt(idx) {
    var src = R_PHOTOS[idx].full;
    return '<div class="photo" data-p="' + idx + '">'
      + '<img class="ph l-far" src="' + src + '" alt="" aria-hidden="true">'
      + '<img class="ph l-mid" src="' + src + '" alt="" aria-hidden="true">'
      + '<img class="ph l-fg" src="' + src + '" alt="' + tx('rpjAlt') + '">'
      + '</div>';
  }
  function cmpHtml() {
    var inner = photoHtmlAt(st.photo).replace('class="photo"', 'class="photo cmp-base"');
    var top = photoHtmlAt(st.photo).replace('class="photo"', 'class="photo cmp-top"');
    return '<div class="cmp" id="cmpBox" style="--cmp:50%">'
      + inner + top
      + '<div class="cmpdiv" aria-hidden="true"><div class="cmphandle">&#x2194;</div></div>'
      + '<span class="cmplab l">' + escHtml(tx('rpjCmpA', { n: st.n })) + '</span>'
      + '<span class="cmplab r">' + escHtml(tx('rpjCmpB')) + '</span>'
      + '</div>';
  }
  function duoHtml() {
    var j = (st.photo + 1) % R_PHOTOS.length;
    return '<div class="duo">'
      + '<div class="duoitem">' + photoHtmlAt(st.photo) + '<span class="duolab">' + escHtml(tx(R_PHOTOS[st.photo].labelKey)) + '</span></div>'
      + '<div class="duoitem">' + photoHtmlAt(j) + '<span class="duolab">' + escHtml(tx(R_PHOTOS[j].labelKey)) + '</span></div>'
      + '</div>';
  }
  function sceneHtml() {
    if (st.fx.zwei) { return duoHtml(); }
    if (st.fx.verb) { return cmpHtml(); }
    return photoHtmlAt(st.photo);
  }
  function applyPhotoFx(root, nOverride) {
    var ph = (root.classList && root.classList.contains('photo')) ? root : root.querySelector('.photo');
    if (!ph) { return; }
    ph.style.transform = 'scale(' + zoomF().toFixed(3) + ')';
    var k = (ph.clientWidth || 800) / R_PHOTO_W;
    R_LAYERS.forEach(function (L) {
      var el = ph.querySelector('.' + L.cls);
      if (el) { el.style.filter = 'blur(' + (layerBlurPhotoPx(L, nOverride, true) * k).toFixed(2) + 'px)'; }
    });
    if (st.mark && !nOverride && ph === $('scene').querySelector('.photo')) {
      var m = document.createElement('div');
      m.className = 'fokusmark';
      m.style.left = st.mark.x + '%'; m.style.top = st.mark.y + '%';
      ph.appendChild(m);
    }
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
    $('dist').value = String(Math.round(1000 * Math.log(st.s / 0.3) / Math.log(100 / 0.3)));
    $('shutterOut').textContent = '1/' + SHUTTERS[st.shIdx] + ' s';
    $('lensInfo').textContent = (st.lens.note ? st.lens.note + ' · ' : '') + st.lens.f + ' mm ' + tx('rpjLight') + st.lens.n + tx('rpjAov') + aovDeg().toFixed(0) + '°';
    var scene = $('scene');
    scene.innerHTML = sceneHtml();
    scene.classList.toggle('katze', st.fx.katze);
    if (st.fx.zwei) {
      Array.prototype.forEach.call(scene.querySelectorAll('.photo'), function (ph) { applyPhotoFx(ph); });
    } else if (st.fx.verb) {
      var box = scene.querySelector('#cmpBox');
      applyPhotoFx(box.querySelector('.cmp-base'), st.n);
      applyPhotoFx(box.querySelector('.cmp-top'), 16);
      box.style.transform = 'scale(' + zoomF().toFixed(3) + ')';
      wireCmpDrag(box);
    } else {
      applyPhotoFx(scene.querySelector('.photo'));
    }
    var warn = $('airyWarn');
    if (st.fx.airy) {
      var airyPx = airyMm(st.n) * (R_PHOTO_W / st.sensor.w) / 2;
      var cocPx = st.sensor.coc * (R_PHOTO_W / st.sensor.w);
      if (airyPx > cocPx * 0.6) {
        warn.hidden = false;
        warn.textContent = tx('rpjAiryWarn', { n: st.n, px: airyPx.toFixed(1).replace('.', ',') });
      } else { warn.hidden = true; }
    } else { warn.hidden = true; }
    $('dofbar').innerHTML = dofBarHtml();
    $('dofOut').textContent = outText();
  }

  function wireCmpDrag(box) {
    if (box.dataset.wired) { return; }
    box.dataset.wired = '1';
    function set(clientX) {
      var r = box.getBoundingClientRect();
      var pct = Math.max(2, Math.min(98, (clientX - r.left) / r.width * 100));
      box.style.setProperty('--cmp', pct + '%');
      var top = box.querySelector('.cmp-top');
      var div = box.querySelector('.cmpdiv');
      if (top) { top.style.clipPath = 'inset(0 calc(100% - ' + pct + '%) 0 0)'; }
      if (div) { div.style.left = pct + '%'; }
    }
    box.addEventListener('pointerdown', function (e) { set(e.clientX); try { box.setPointerCapture(e.pointerId); } catch (err) {} });
    box.addEventListener('pointermove', function (e) { if (e.buttons) { set(e.clientX); } });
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
    st.lens = lensById('l2014') || BOKEH_LINSEN[0];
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
    var map = { fxVerb: 'verb', fxFokus: 'fokus', fxAiry: 'airy', fxZwei: 'zwei', fxBew: 'bew', fxKatze: 'katze' };
    Object.keys(map).forEach(function (id) {
      $(id).addEventListener('change', function () {
        st.fx[map[id]] = $(id).checked;
        if (id === 'fxBew') { $('bewRow').hidden = !$(id).checked; }
        if (id === 'fxFokus' && !$(id).checked) { st.mark = null; }
        render();
      });
    });
    $('shutter').addEventListener('input', function () { st.shIdx = +$('shutter').value; render(); });
    $('scene').addEventListener('click', function (e) {
      if (!st.fx.fokus) { return; }
      var ph = $('scene').querySelector('.photo');
      if (!ph || !ph.contains(e.target)) { return; }
      var r = ph.getBoundingClientRect();
      var rx = (e.clientX - r.left) / r.width * 100;
      var ry = (e.clientY - r.top) / r.height * 100;
      st.mark = { x: Math.max(0, Math.min(100, rx)), y: Math.max(0, Math.min(100, ry)) };
      st.s = 30 * Math.pow(0.01, st.mark.y / 100);
      if (st.s < 0.3) { st.s = 0.3; }
      render();
    });
    buildApSlider();
    render();
  }

  buildControls();
}
