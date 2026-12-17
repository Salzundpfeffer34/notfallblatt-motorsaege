/* spinner.js – Lade-Spinner als wiederverwendbares Modul (CSS siehe css/spinner.css).
   API: Spinner.show(containerEl, 'Text …') – hängt einen drehenden Kreis + Screenreader-Status
        (role=status) an das Container-Element; Spinner.hide(containerEl) – blendet wieder aus.
   Mehrfaches show() auf demselben Container verwendet dieselben Elemente wieder. */
(function (root) {
  'use strict';
  function find(el, cls) {
    for (var i = 0; i < el.children.length; i++) {
      if (el.children[i].classList && el.children[i].classList.contains(cls)) { return el.children[i]; }
    }
    return null;
  }
  var Spinner = {
    show: function (el, text) {
      if (!el) { return; }
      var sp = find(el, 'spinner');
      if (!sp) {
        sp = document.createElement('span');
        sp.className = 'spinner';
        sp.setAttribute('aria-hidden', 'true');
        el.appendChild(sp);
      }
      sp.hidden = false;
      var st = find(el, 'spinner-status');
      if (!st) {
        st = document.createElement('span');
        st.className = 'spinner-status visually-hidden';
        st.setAttribute('role', 'status');
        el.appendChild(st);
      }
      st.textContent = text || 'Lädt …';
    },
    hide: function (el) {
      if (!el) { return; }
      var sp = find(el, 'spinner'), st = find(el, 'spinner-status');
      if (sp) { sp.hidden = true; }
      if (st) { st.textContent = ''; }
    }
  };
  root.Spinner = Spinner;
})(typeof window !== 'undefined' ? window : this);
