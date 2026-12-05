/* gefahrenermittlung.html – Logik: Ja/Nein-Toggles, Baum-Optionen, Freigabe-Logik.
   Speichert lokal in localStorage (Key 'gefahrenermittlung.v1'), Druck/PDF als Ausgabe. */
(function () {
  'use strict';

  var STORE_KEY = 'gefahrenermittlung.v1';
  var answers = {};
  var toggles = document.querySelectorAll('.ge-togg');
  var baumopts = document.getElementById('baumopts');

  var textFields = ['f_datum', 'f_holzschlag', 'f_strasse', 'f_zufahrt', 'f_tel1', 'f_tel2',
    'f_koord', 'f_verant', 'f_dauer', 'f_signal', 'f_gefahren', 'f_weiteres', 'f_ortdatum', 'f_unterschrift'];

  function speichern() {
    try {
      var werte = {};
      textFields.forEach(function (id) { werte[id] = document.getElementById(id).value; });
      localStorage.setItem(STORE_KEY, JSON.stringify({ a: answers, w: werte }));
    } catch (e) { /* localStorage nicht verfuegbar */ }
  }

  function laden() {
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (!raw) return;
      var data = JSON.parse(raw);
      if (data && data.a) {
        Object.keys(data.a).forEach(function (k) {
          answers[k] = data.a[k];
          var t = document.querySelector('.ge-togg[data-q="' + k + '"]');
          if (t) t.querySelectorAll('button').forEach(function (b) {
            b.className = b.dataset.v === answers[k] ? (answers[k] === 'ja' ? 'ge-on-ja' : 'ge-on-nein') : '';
          });
          if (k === 'baum' && baumopts) baumopts.querySelectorAll('button').forEach(function (b) {
            b.className = b.dataset.v === answers[k] ? (answers[k] === 'gegeben' ? 'ge-sel' : 'ge-sel-warn') : '';
          });
        });
      }
      if (data && data.w) textFields.forEach(function (id) {
        if (data.w[id] !== undefined) document.getElementById(id).value = data.w[id];
      });
    } catch (e) { /* kaputte Daten ignorieren */ }
  }

  function countFilled() {
    var filled = 0, total = 0;
    Object.keys(answers).forEach(function (k) { total++; if (answers[k]) filled++; });
    textFields.forEach(function (id) {
      total++;
      if (document.getElementById(id).value.trim()) filled++;
    });
    return { filled: filled, total: total };
  }

  function evaluate() {
    var blockers = [], warnings = [];

    if (answers.netz === 'nein') blockers.push('Kein Netzempfang: Notfallkommunikation ist nicht gewährleistet.');
    if (answers.notfall === 'nein') blockers.push('Notfallkonzept funktioniert nicht: Einsatz darf nicht gestartet werden.');
    if (answers.auftrag === 'nein') blockers.push('Kein schriftlicher Auftrag vorhanden.');
    if (answers.psa === 'nein') blockers.push('PSA nicht vollständig: Arbeiten ohne PSA sind verboten.');
    if (answers.motorsaege === 'nein') blockers.push('Motorsäge nicht betriebsbereit (Kettenbremse/Kettenfang prüfen).');
    if (answers.geschult === 'nein') blockers.push('Personal ist nicht geschult (Motorsägenkurs / Suva-Vorgaben).');
    if (!answers.baum) warnings.push('Baumbeurteilung noch nicht abgeschlossen.');
    else if (answers.baum === 'eingeschraenkt') blockers.push('Stand- und Bruchsicherheit nur eingeschränkt: zusätzliche Massnahmen prüfen.');
    else if (answers.baum === 'untersuchung') blockers.push('Zusätzliche Baumuntersuchung erforderlich vor Arbeitsbeginn.');
    if (answers.erstehilfe === 'nein') warnings.push('Keine Erste-Hilfe-Ausrüstung vorhanden.');
    if (answers.absperr === 'nein') warnings.push('Kein Absperr-/Warnmaterial vorhanden.');
    if (answers.verkehr === 'nein') warnings.push('Verkehrssicherung / Signalisation nicht geregelt.');
    if (answers.komm === 'nein') warnings.push('Kommunikation vor Ort nicht möglich.');
    if (answers.witterung === 'nein') warnings.push('Witterung ungeeignet: Arbeiten verschieben oder anpassen.');
    if (answers.besprochen === 'nein' || answers.notfallbespr === 'nein')
      warnings.push('Arbeitsauftrag bzw. Notfallmassnahmen wurden noch nicht besprochen.');

    document.querySelectorAll('.ge-row[data-crit]').forEach(function (r) {
      var q = r.querySelector('.ge-togg').dataset.q;
      r.classList.toggle('ge-crit-nein', answers[q] === 'nein');
    });

    var box = document.getElementById('messages');
    box.innerHTML = '';
    function add(cls, tag, text) {
      var d = document.createElement('div');
      d.className = 'ge-msg ' + cls;
      var b = document.createElement('b'); b.textContent = tag;
      var s = document.createElement('span'); s.textContent = text;
      d.appendChild(b); d.appendChild(s); box.appendChild(d);
    }
    blockers.forEach(function (t) { add('ge-stop', 'Stop', t); });
    warnings.forEach(function (t) { add('ge-hint', 'Hinweis', t); });

    var c = countFilled();
    document.getElementById('count').textContent = c.filled;
    document.getElementById('total').textContent = c.total;
    var pct = c.total ? Math.round(c.filled / c.total * 100) : 0;
    document.getElementById('pct').textContent = pct + '%';
    var bar = document.getElementById('barfill');
    bar.style.width = pct + '%';
    bar.style.background = pct === 100 ? '#059669' : '#f59e0b';

    var canStart = blockers.length === 0 && pct === 100;
    var ft = document.getElementById('freigabetext');
    ft.textContent = canStart
      ? '✓ Alle kritischen Punkte erfüllt – Arbeiten können ausgeführt werden.'
      : 'Die Freigabe ist möglich, sobald das Formular vollständig ausgefüllt ist und keine kritischen Punkte (rote Markierungen) offen sind.';
    ft.parentElement.style.borderColor = canStart ? '#6ee7b7' : '';
    ft.parentElement.style.background = canStart ? '#ecfdf5' : '';

    speichern();
  }

  toggles.forEach(function (t) {
    t.querySelectorAll('button').forEach(function (btn) {
      btn.addEventListener('click', function () {
        answers[t.dataset.q] = btn.dataset.v;
        t.querySelectorAll('button').forEach(function (b) { b.className = ''; });
        btn.className = btn.dataset.v === 'ja' ? 'ge-on-ja' : 'ge-on-nein';
        evaluate();
      });
    });
  });

  if (baumopts) baumopts.querySelectorAll('button').forEach(function (btn) {
    btn.addEventListener('click', function () {
      answers.baum = btn.dataset.v;
      baumopts.querySelectorAll('button').forEach(function (b) { b.className = ''; });
      btn.className = btn.dataset.v === 'gegeben' ? 'ge-sel' : 'ge-sel-warn';
      evaluate();
    });
  });

  textFields.forEach(function (id) {
    document.getElementById(id).addEventListener('input', evaluate);
  });

  document.getElementById('btnDruck').addEventListener('click', function () { window.print(); });
  document.getElementById('btnReset').addEventListener('click', function () {
    Object.keys(answers).forEach(function (k) { delete answers[k]; });
    try { localStorage.removeItem(STORE_KEY); } catch (e) { /* egal */ }
    toggles.forEach(function (t) { t.querySelectorAll('button').forEach(function (b) { b.className = ''; }); });
    if (baumopts) baumopts.querySelectorAll('button').forEach(function (b) { b.className = ''; });
    textFields.forEach(function (id) {
      var el = document.getElementById(id);
      el.value = id === 'f_datum' ? new Date().toISOString().slice(0, 10) : '';
    });
    evaluate();
  });

  document.getElementById('f_datum').value = new Date().toISOString().slice(0, 10);
  laden();
  evaluate();
})();
