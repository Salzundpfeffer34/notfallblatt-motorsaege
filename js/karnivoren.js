/* karnivoren.js – Weltkarte der karnivoren Pflanzen.
   Baut Kontinente + Stecknadeln als SVG in #weltkarte und die Abschnitte
   (ein Anker-Ziel pro Karnivore) in #kvAbschnitte. Reines JS, CSP self-only. */
(function () {
  'use strict';

  var W = 1000, H = 500;
  function proj(lon, lat) {
    return [ (lon + 180) / 360 * W, (90 - lat) / 180 * H ];
  }
  function polyPath(points) {
    var d = '';
    for (var i = 0; i < points.length; i++) {
      var p = proj(points[i][0], points[i][1]);
      d += (i === 0 ? 'M' : 'L') + p[0].toFixed(1) + ' ' + p[1].toFixed(1);
    }
    return d + 'Z';
  }

  /* Schematische Kontinente als [lon, lat]-Polygone (gerundet) */
  var KONTINENTE = [
    [[-168,66],[-158,71],[-140,70],[-128,71],[-115,73],[-100,73],[-90,72],[-82,70],[-75,72],[-68,66],[-62,60],[-55,52],[-60,47],[-66,44],[-70,42],[-74,39],[-76,35],[-80,32],[-81,27],[-84,30],[-89,29],[-94,29],[-97,26],[-97,22],[-93,19],[-88,16],[-84,10],[-79,9],[-83,8],[-87,12],[-92,15],[-97,17],[-105,20],[-110,24],[-114,29],[-117,33],[-121,36],[-124,41],[-124,47],[-128,51],[-133,56],[-140,60],[-150,60],[-158,58],[-165,62]],
    [[-58,64],[-52,60],[-44,60],[-40,64],[-32,68],[-25,70],[-20,74],[-22,78],[-30,81],[-42,82],[-55,80],[-62,76],[-60,70]],
    [[-79,9],[-75,11],[-70,12],[-62,10],[-56,6],[-51,2],[-50,-1],[-44,-3],[-37,-6],[-35,-9],[-39,-14],[-41,-22],[-47,-26],[-52,-32],[-57,-35],[-62,-39],[-66,-44],[-68,-50],[-70,-54],[-73,-52],[-74,-46],[-73,-40],[-72,-33],[-70,-25],[-70,-18],[-75,-14],[-79,-8],[-81,-4],[-80,1]],
    [[-6,35],[-2,35],[3,36],[10,37],[15,32],[20,32],[25,32],[30,31],[33,28],[35,23],[37,20],[40,15],[43,12],[48,11],[51,12],[47,6],[42,0],[40,-6],[37,-12],[35,-18],[33,-24],[30,-29],[26,-33],[20,-35],[17,-32],[15,-27],[12,-18],[13,-10],[9,-1],[8,4],[4,6],[-2,5],[-8,5],[-13,8],[-17,12],[-17,20],[-15,27],[-10,31]],
    [[-9,37],[-9,43],[-2,44],[-2,47],[-1,46],[1,51],[4,53],[8,54],[8,57],[5,59],[5,61],[8,63],[14,67],[20,70],[28,71],[35,68],[42,67],[50,69],[58,70],[66,70],[73,72],[80,72],[88,74],[95,76],[103,77],[110,74],[118,73],[126,72],[135,72],[143,72],[152,70],[160,69],[170,67],[178,65],[178,62],[170,60],[163,59],[158,52],[155,48],[148,44],[142,42],[141,38],[136,35],[130,33],[127,36],[124,40],[121,38],[118,32],[114,28],[110,24],[108,18],[106,11],[103,7],[100,10],[98,15],[94,18],[90,22],[86,20],[82,16],[78,8],[74,15],[70,21],[66,25],[60,25],[55,26],[50,29],[47,31],[44,40],[40,42],[36,36],[31,36],[27,37],[23,36],[19,40],[16,44],[13,45],[8,44],[3,42],[-2,40],[-6,37]],
    [[113,-22],[114,-28],[115,-33],[118,-35],[124,-33],[129,-32],[133,-32],[137,-35],[140,-38],[144,-38],[147,-39],[150,-37],[152,-32],[153,-27],[151,-23],[149,-19],[146,-15],[143,-13],[141,-13],[137,-12],[135,-12],[131,-12],[127,-14],[122,-17],[118,-20]],
    [[167,-46],[170,-44],[173,-41],[176,-38],[178,-38],[175,-40],[172,-43],[168,-46]],
    [[44,-13],[47,-15],[50,-16],[48,-21],[45,-25],[43,-22],[44,-17]],
    [[-5,50],[-2,51],[1,51],[0,53],[-2,55],[-3,58],[-5,57],[-5,54]],
    [[-10,52],[-8,55],[-6,55],[-6,52]],
    [[130,31],[132,34],[135,34],[138,35],[140,38],[141,41],[142,44],[145,44],[143,42],[140,40],[137,37],[133,35],[130,33]],
    [[95,5],[98,2],[102,-2],[105,-5],[103,-5],[99,0],[96,3]],
    [[109,1],[111,-2],[114,-4],[117,-4],[119,-1],[117,2],[113,3],[110,2]],
    [[131,-1],[135,-3],[140,-4],[145,-6],[150,-9],[146,-7],[141,-8],[136,-5],[132,-3]],
    [[120,16],[122,12],[124,8],[122,10],[120,14]]
  ];

  var KATEGORIEN = {
    schnapp:  { farbe: '#d64545', label: 'Schnappfalle' },
    schlauch: { farbe: '#2f6db3', label: 'Schlauch- / Kannenfalle' },
    klebe:    { farbe: '#e6a817', label: 'Klebefalle' },
    saug:     { farbe: '#2e9e6b', label: 'Saug- / Wasserfalle' }
  };

  /* Stecknadeln: name, lat, lon, Anker-Ziel, Kategorie, Heimat (kurz fürs Tooltip) */
  var NADELN = [
    { name: 'Dionaea muscipula (Venusfliegenfalle)', lat: 34.0, lon: -78.8, ziel: '#dionaea', kat: 'schnapp', ort: 'Küstenregion North/South Carolina, USA' },
    { name: 'Sarracenia (Schlauchpflanzen)', lat: 31.5, lon: -84.0, ziel: '#sarracenia', kat: 'schlauch', ort: 'Südosten der USA' },
    { name: 'Darlingtonia californica (Kobra-Lilie)', lat: 41.8, lon: -123.5, ziel: '#darlingtonia', kat: 'schlauch', ort: 'Nordkalifornien / Südoregon, USA' },
    { name: 'Nepenthes (Kannenpflanzen)', lat: 1.5, lon: 111.0, ziel: '#nepenthes', kat: 'schlauch', ort: 'Südostasien (Borneo, Sumatra …)' },
    { name: 'Heliamphora (Sonnenkrüge)', lat: 5.5, lon: -62.5, ziel: '#heliamphora', kat: 'schlauch', ort: 'Tepuis in Venezuela/Guyana' },
    { name: 'Cephalotus follicularis', lat: -33.5, lon: 116.5, ziel: '#cephalotus', kat: 'schlauch', ort: 'Südwesten Australiens (Perth)' },
    { name: 'Drosera (Sonnentau) – Westaustralien', lat: -25.0, lon: 125.0, ziel: '#drosera', kat: 'klebe', ort: 'Australien' },
    { name: 'Drosera (Sonnentau) – Südafrika', lat: -29.0, lon: 24.0, ziel: '#drosera', kat: 'klebe', ort: 'Kapregion, Südafrika' },
    { name: 'Drosera (Sonnentau) – Brasilien', lat: -14.0, lon: -52.0, ziel: '#drosera', kat: 'klebe', ort: 'Cerrado, Brasilien' },
    { name: 'Drosera (Sonnentau) – Europa', lat: 48.0, lon: 11.0, ziel: '#drosera', kat: 'klebe', ort: 'Alpen/Moore, Mitteleuropa' },
    { name: 'Pinguicula (Fettkraut) – Mexiko', lat: 19.5, lon: -99.0, ziel: '#pinguicula', kat: 'klebe', ort: 'Bergwälder Mexikos' },
    { name: 'Pinguicula (Fettkraut) – Alpen/Mittelmeer', lat: 46.5, lon: 10.5, ziel: '#pinguicula', kat: 'klebe', ort: 'Alpen, Mittelmeerraum' },
    { name: 'Drosophyllum lusitanicum', lat: 37.0, lon: -8.5, ziel: '#drosophyllum', kat: 'klebe', ort: 'Algarve / Südspanien, Marokko' },
    { name: 'Byblis (Regenbogenpflanze)', lat: -16.0, lon: 130.0, ziel: '#byblis', kat: 'klebe', ort: 'Nordaustralien' },
    { name: 'Roridula (Wanzenpflanzen)', lat: -33.8, lon: 19.5, ziel: '#roridula', kat: 'klebe', ort: 'Kapregion, Südafrika' },
    { name: 'Utricularia (Wasserschläuche)', lat: -3.0, lon: -60.0, ziel: '#utricularia', kat: 'saug', ort: 'Weltweit, z. B. Amazonas' },
    { name: 'Aldrovanda vesiculosa (Wasserfalle)', lat: 48.3, lon: 16.5, ziel: '#aldrovanda', kat: 'saug', ort: 'Donauauen u. a. Altwasser, Europa' },
    { name: 'Genlisea (Korkenzieher)', lat: -10.0, lon: -48.0, ziel: '#genlisea', kat: 'saug', ort: 'Brasilien / Afrika' }
  ];

  /* Abschnitte nach Karnivoren – jeder mit eigenem Anker (id) */
  var ABSCHNITTE = [
    { id: 'dionaea', titel: 'Dionaea muscipula – Venusfliegenfalle', kat: 'schnapp',
      heimat: 'Nur ein kleines Gebiet an der Küste von North und South Carolina, USA (um Wilmington, NC).',
      fang: 'Schnappfalle: blattständige Klappfalle mit Borsten – bei zweimaliger Berührung schnellt das Blatt zu.',
      text: 'Die bekannteste Karnivore der Welt. Wächst ausschliesslich in nährstoffarmen, sandigen Sümpfen; die Insektennahrung ersetzt den fehlenden Stickstoff im Boden.' },
    { id: 'sarracenia', titel: 'Sarracenia – Schlauchpflanzen', kat: 'schlauch',
      heimat: 'Ostküste und Südosten der USA (von Kanada bis Florida/Texas).',
      fang: 'Passive Schlauchfalle: röhrenförmige Blätter mit Nektar am Rand, innen rutschige Wände und nach unten gerichtete Haare.',
      text: 'Grosse, auffällige Schläuche; die Beute rutscht hinein und wird von Verdauungssaft aufgelöst. Es gibt acht Arten und zahlreiche Hybriden.' },
    { id: 'darlingtonia', titel: 'Darlingtonia californica – Kobra-Lilie', kat: 'schlauch',
      heimat: 'Nur Nordkalifornien und Südoregon, USA – kühle, nasse Bergmoore.',
      fang: 'Schlauchfalle mit "Fischschwanz"-Anhängsel; das Licht täuscht einen Ausgang vor, die Beute verliert sich im Inneren.',
      text: 'Die einzige Darlingtonia-Art; bildet keine eigenen Verdauungsenzyme, sondern nutzt Bakterien im Schlauch.' },
    { id: 'nepenthes', titel: 'Nepenthes – Kannenpflanzen (Tropische Kannenpflanzen)', kat: 'schlauch',
      heimat: 'Südostasien – Schwerpunkt Borneo, Sumatra, Philippinen, Neuguinea; wenige Arten in Indien, Madagaskar, Australien.',
      fang: 'Passive Kannenfalle: Deckel über der Kanne, rutschiger Rand (Peristom) und innen eine Fangflüssigkeit.',
      text: 'Über 150 Arten, darunter Riesen mit Kannen für Ratten und Fledermäuse (Nepenthes rajah, N. lowii). Wachsen bodennah oder als Kletterer bis in die Baumkronen.' },
    { id: 'heliamphora', titel: 'Heliamphora – Sonnenkrüge', kat: 'schlauch',
      heimat: 'Tepuis (Tafelberge) in Venezuela, Guyana und Brasilien – nur dort weltweit.',
      fang: 'Einfache Schlauchfalle ohne rutschigen Rand; die glatte Innenwand und der hohe Wasserstand erledigen den Fang.',
      text: 'Wachsen in extremer Höhe auf den Tepuis; der Name bedeutet "Sonnenkrug" – die offene Kanne sammelt Regenwasser.' },
    { id: 'cephalotus', titel: 'Cephalotus follicularis – Australische Kannenpflanze', kat: 'schlauch',
      heimat: 'Nur Südwesten Australiens (Umgebung von Perth und Albany).',
      fang: 'Kleine Kannenfalle mit Deckel und gezähntem Peristom.',
      text: 'Die einzige Art ihrer Familie (Cephalotaceae) und ein "lebendes Fossil" – Wachsen ausschliesslich in küstennahen Mooren.' },
    { id: 'drosera', titel: 'Drosera – Sonnentau', kat: 'klebe',
      heimat: 'Weltweit verbreitet – Schwerpunkte Australien, Südafrika, Brasilien, Europa (Moore). Über 200 Arten.',
      fang: 'Klebefalle: Blätter mit klebrigen Tentakeln (Drüsenhaaren); die Beute bleibt hängen, das Blatt rollt sie ein.',
      text: 'Die grösste Gattung der Karnivoren. Vom kleinen Alpen-Sonnentau bis zum baumhohen Drosophyllum-ähnlichen Riesen in Australien.' },
    { id: 'pinguicula', titel: 'Pinguicula – Fettkraut', kat: 'klebe',
      heimat: 'Weltweit in der gemässigten Zone – Schwerpunkte Mexiko, Alpen/Mittelmeerraum, Ostasien.',
      fang: 'Klebefalle: flache, fettige Rosettenblätter mit kurzen Drüsenhaaren; die Beute wird auf der Blattoberfläche verdaut.',
      text: 'Blüht auffällig (veilchen- bis rosafarben). Viele Arten bilden im Winter eine kompakte, fleischige Knospe (Succulenz).' },
    { id: 'drosophyllum', titel: 'Drosophyllum lusitanicum – Portugiesischer Sonnentau', kat: 'klebe',
      heimat: 'Nur Iberische Halbinsel (Algarve, Südspanien) und Marokko – an der Atlantikküste.',
      fang: 'Klebefalle: lange, linealische Blätter mit klebrigen Drüsen, trockener Standort (Sommer trocken).',
      text: 'Einzige Art der Gattung; wächst an trockenen, sonnigen Hängen – ungewöhnlich für eine "Sonnentau"-Verwandte.' },
    { id: 'byblis', titel: 'Byblis – Regenbogenpflanze', kat: 'klebe',
      heimat: 'Nur Nordaustralien; wenige Arten auch in Neuguinea und Indonesien.',
      fang: 'Klebefalle: aufrechte, mit klebrigen Drüsen besetzte Blätter; im Gegenlicht schimmern sie wie ein Regenbogen.',
      text: 'Optisch dem Sonnentau ähnlich, aber eine eigene Familie (Byblidaceae). Wächst buschig an sandigen Standorten.' },
    { id: 'roridula', titel: 'Roridula – Wanzenpflanzen', kat: 'klebe',
      heimat: 'Nur Kapregion, Südafrika (zwei Arten).',
      fang: 'Halbkarnivor: klebrige Blätter fangen Insekten, aber die Pflanze verdaut sie nicht selbst – Wanzen (Pameridea) fressen die Beute und düngen die Pflanze.',
      text: 'Lebt in enger Partnerschaft mit Wanzen; wächst als Strauch in den Bergen des Westkaps.' },
    { id: 'utricularia', titel: 'Utricularia – Wasserschläuche', kat: 'saug',
      heimat: 'Weltweit in Gewässern und nassen Böden – z. B. Amazonas, Europa, Australien. Über 200 Arten.',
      fang: 'Saugfalle: mikroskopisch kleine, blasenförmige Fallen mit Unterdruck – bei Berührung schnellt Wasser samt Beute hinein (schnellster Fang der Pflanzenwelt).',
      text: 'Wasserlebend oder in Sümpfen; blüht oft auffällig über der Wasseroberfläche. Grösste Gattung der Karnivoren nach Drosera.' },
    { id: 'aldrovanda', titel: 'Aldrovanda vesiculosa – Wasserfalle', kat: 'saug',
      heimat: 'Weltweit in der gemässigten und subtropischen Zone in stehenden, nährstoffarmen Gewässern – z. B. Donauauen (Österreich), Afrika, Australien.',
      fang: 'Schnappfalle im Wasser: kleine, schwimmende Klappfallen (wie eine Unterwasser-Venusfliegenfalle) saugen kleine Wasserorganismen ein.',
      text: 'Die einzige Art der Gattung; die einzige Karnivore, die ausschliesslich unter Wasser jagt. In Europa stark gefährdet.' },
    { id: 'genlisea', titel: 'Genlisea – Korkenzieher', kat: 'saug',
      heimat: 'Südamerika (Schwerpunkt Brasilien) und Afrika – in nassen, sandigen Böden.',
      fang: 'Saugfalle unter der Erde: röhrenförmige, spiralig gedrehte Blätter mit Saugröhren fangen Protozoen und Kleinkrebse im Boden.',
      text: 'Jagt ausschliesslich unterirdisch – eine der spezialisiertesten Fallen der Pflanzenwelt. Blüht gelb über der Erde.' }
  ];

  var SVGNS = 'http://www.w3.org/2000/svg';
  function el(name, attrs, parent) {
    var n = document.createElementNS(SVGNS, name);
    for (var k in attrs) { n.setAttribute(k, attrs[k]); }
    if (parent) { parent.appendChild(n); }
    return n;
  }

  function zeichneKontinente() {
    var g = document.getElementById('kvKontinente');
    if (!g) { return; }
    KONTINENTE.forEach(function (pts) {
      el('path', { d: polyPath(pts), 'class': 'kv-kontinent' }, g);
    });
    /* Gradnetz */
    for (var lon = -150; lon <= 150; lon += 30) {
      var p = proj(lon, 0);
      el('line', { x1: p[0], y1: proj(lon, 85)[1], x2: p[0], y2: proj(lon, -60)[1], 'class': 'kv-gitter' }, g);
    }
    for (var lat = -60; lat <= 60; lat += 30) {
      el('line', { x1: proj(-180, lat)[0], y1: proj(0, lat)[1], x2: proj(180, lat)[0], y2: proj(0, lat)[1], 'class': 'kv-gitter' }, g);
    }
  }

  function zeichneNadeln() {
    var g = document.getElementById('kvNadeln');
    if (!g) { return; }
    NADELN.forEach(function (n) {
      var p = proj(n.lon, n.lat);
      var kat = KATEGORIEN[n.kat];
      var a = el('a', { 'class': 'kv-nadel kv-' + n.kat, href: n.ziel, 'aria-label': n.name + ' – zu ' + n.ziel.replace('#', '') }, g);
      var gg = el('g', { transform: 'translate(' + p[0].toFixed(1) + ' ' + p[1].toFixed(1) + ')' }, a);
      el('title', {}, gg).textContent = n.name + ' – ' + n.ort;
      el('path', { d: 'M0 0 C -5 -7 -9 -11 -9 -16 A 9 9 0 1 1 9 -16 C 9 -11 5 -7 0 0 Z', fill: kat.farbe, stroke: '#fff', 'stroke-width': 1.5 }, gg);
      el('circle', { cx: 0, cy: -16, r: 3.2, fill: '#fff' }, gg);
      var tip = el('text', { x: 0, y: -30, 'text-anchor': 'middle', 'class': 'kv-tip' }, a);
      tip.textContent = n.name.split(' – ')[0].split(' (')[0];
      var ort = el('text', { x: 0, y: -21, 'text-anchor': 'middle', 'class': 'kv-tip kv-tip-ort' }, a);
      ort.textContent = n.ort;
    });
  }

  function zeichneLegende() {
    var ul = document.getElementById('kvLegende');
    if (!ul) { return; }
    Object.keys(KATEGORIEN).forEach(function (k) {
      var li = document.createElement('li');
      var s = document.createElement('span');
      s.className = 'kv-punkt kv-punkt-' + k;
      li.appendChild(s);
      li.appendChild(document.createTextNode(KATEGORIEN[k].label));
      ul.appendChild(li);
    });
  }

  function zeichneAbschnitte() {
    var host = document.getElementById('kvAbschnitte');
    if (!host) { return; }
    ABSCHNITTE.forEach(function (s) {
      var kat = KATEGORIEN[s.kat];
      var sec = document.createElement('section');
      sec.className = 'kv-abschnitt kv-ab-' + s.kat;
      sec.id = s.id;
      sec.setAttribute('tabindex', '-1');

      var h = document.createElement('h3');
      var punkt = document.createElement('span');
      punkt.className = 'kv-punkt kv-punkt-' + s.kat;
      h.appendChild(punkt);
      h.appendChild(document.createTextNode(s.titel));
      sec.appendChild(h);

      var meta = document.createElement('p');
      meta.className = 'kv-meta';
      var strong = document.createElement('strong');
      strong.textContent = 'Heimat: ';
      meta.appendChild(strong);
      meta.appendChild(document.createTextNode(s.heimat + ' '));
      var strong2 = document.createElement('strong');
      strong2.textContent = 'Fangweise (' + kat.label + '): ';
      meta.appendChild(strong2);
      meta.appendChild(document.createTextNode(s.fang));
      sec.appendChild(meta);

      var p = document.createElement('p');
      p.textContent = s.text;
      sec.appendChild(p);

      var back = document.createElement('p');
      back.className = 'kv-zurueck';
      var a = document.createElement('a');
      a.href = '#weltkarte';
      a.textContent = '↑ zurück zur Karte';
      back.appendChild(a);
      sec.appendChild(back);

      host.appendChild(sec);
    });
  }

  function init() {
    zeichneKontinente();
    zeichneNadeln();
    zeichneLegende();
    zeichneAbschnitte();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
