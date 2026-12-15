(function () {
  var orte = [
    { name: "New Bern", staat: "North Carolina", bezug: "1710 von Berner Siedlern gegründet", lat: 35.1085, lng: -77.0441 },
    { name: "Berne", staat: "Indiana", bezug: "Benannt nach Bern", lat: 40.6592, lng: -84.9536 },
    { name: "Bern", staat: "Kansas", bezug: "Benannt nach Bern", lat: 37.9072, lng: -96.0567 },
    { name: "New Glarus", staat: "Wisconsin", bezug: "Schweizer Kolonie ab 1845", lat: 42.8075, lng: -89.6342 },
    { name: "Highland", staat: "Illinois", bezug: "Schweizer Siedler ab den 1830ern", lat: 38.4281, lng: -89.6328 },
    { name: "Helvetia", staat: "West Virginia", bezug: "Schweizer Kolonie ab 1869", lat: 38.9192, lng: -80.5359 },
    { name: "Gruetli-Laager", staat: "Tennessee", bezug: "Schweizer Kolonie ab 1880", lat: 35.3681, lng: -85.6651 },
    { name: "Tell City", staat: "Indiana", bezug: "Schweizer Siedlung, benannt nach Wilhelm Tell", lat: 37.9511, lng: -86.7650 },
    { name: "Vevay (Switzerland County)", staat: "Indiana", bezug: "County benannt nach Schweizer Einwanderern", lat: 38.7459, lng: -85.0672 },
    { name: "New Switzerland", staat: "Ohio", bezug: "Benannt nach der Schweiz", lat: 39.0645, lng: -84.1460 },
    { name: "Helvetia", staat: "Oregon", bezug: "Schweizer Siedlergemeinde", lat: 45.6826, lng: -122.8401 },
    { name: "Monroe", staat: "Wisconsin", bezug: "Zentrum des „Schweizertals“ (Green County)", lat: 42.6092, lng: -89.6436 },
    { name: "Geneva", staat: "New York", bezug: "Benannt nach Genf", lat: 42.8673, lng: -76.9783 },
    { name: "Winterthur", staat: "Delaware", bezug: "Landsitz benannt nach Winterthur ZH", lat: 39.8037, lng: -75.5277 },
    { name: "Swissvale (Pittsburgh)", staat: "Pennsylvania", bezug: "Stadtteil, benannt nach Schweizer Einwanderern", lat: 40.4645, lng: -79.9214 },
    { name: "Lucerne Valley", staat: "Kalifornien", bezug: "Benannt nach Luzern", lat: 34.4257, lng: -116.9378 },
    { name: "Bern", staat: "Idaho", bezug: "Schweizer Siedler, benannt nach Bern", lat: 43.6355, lng: -116.2370 },
    { name: "Bernville", staat: "Pennsylvania", bezug: "Schweizer Mennoniten", lat: 40.3920, lng: -76.1989 },
    { name: "Neuchâtel", staat: "Kansas", bezug: "Benannt nach Neuenburg", lat: 39.0397, lng: -96.8125 },
    { name: "Zurich", staat: "Montana", bezug: "Benannt nach Zürich", lat: 48.5872, lng: -108.5461 },
    { name: "Bernstadt", staat: "Kentucky", bezug: "Schweizer Kolonie 1881", lat: 38.0498, lng: -84.8544 },
    { name: "New Switzerland", staat: "Georgia", bezug: "Schweizer Kolonie 1879", lat: 33.7900, lng: -84.8700 },
    { name: "Alma", staat: "Wisconsin", bezug: "1848 von Berner Schweizern gegründet", lat: 44.0192, lng: -91.9126 },
    { name: "Mt. Angel", staat: "Oregon", bezug: "„Engelberg“, Schweizer Benediktiner", lat: 45.0734, lng: -122.8059 },
    { name: "Sugarcreek", staat: "Ohio", bezug: "Schweizer Siedler in Ohio", lat: 40.6948, lng: -81.6398 },
    { name: "Steinauer", staat: "Nebraska", bezug: "Kolonie „Rütli“ 1880", lat: 40.1989, lng: -95.8005 },
    { name: "Hohenwald", staat: "Tennessee", bezug: "Schweizer Siedler", lat: 35.5456, lng: -87.0445 },
    { name: "Santa Clara", staat: "Utah", bezug: "Schweizer Siedler, Schweizer Flagge am Rathaus", lat: 37.1269, lng: -113.6547 },
    { name: "Sacramento", staat: "Kalifornien", bezug: "Gegründet als „New Helvetia“ von Johann Sutter", lat: 38.5816, lng: -121.4944 },
    { name: "Lake Geneva", staat: "Wisconsin", bezug: "Benannt nach Genf", lat: 42.5917, lng: -88.4337 },
    { name: "Geneva", staat: "Illinois", bezug: "Genf-Bezug (über Genf, NY)", lat: 41.8369, lng: -88.3131 },
    { name: "Newbern", staat: "Virginia", bezug: "Nach New Bern, NC benannt", lat: 37.1649, lng: -76.4869 },
    { name: "Pequea", staat: "Pennsylvania", bezug: "Eine der ersten Schweizer Kolonien Amerikas (1710)", lat: 39.9745, lng: -76.4147 },
    { name: "Purrysburg", staat: "South Carolina", bezug: "Schweizer Kolonie 1732 (heute verlassen)", lat: 32.8807, lng: -81.4473 },
    { name: "New Schwanden", staat: "Minnesota", bezug: "Ehemalige Schweizer Kolonie (Hennepin County)", lat: 44.9800, lng: -93.3500 },
    { name: "Gratiot's Grove (bei Galena)", staat: "Illinois", bezug: "1825 von Schweizern aus der Red-River-Kolonie besiedelt", lat: 42.4300, lng: -90.4300 },
    { name: "Munster", staat: "Indiana", bezug: "Benannt nach Moutier (dt. „Münster“)", lat: 41.5603, lng: -87.5247 },
    { name: "Berne", staat: "New York", bezug: "Benannt nach Bern (Albany County)", lat: 42.6145, lng: -74.2082 },
    { name: "Bluffton", staat: "Ohio", bezug: "1831 von Schweizer Mennoniten mitgegründet", lat: 40.8906, lng: -83.8860 },
    { name: "Ouray", staat: "Colorado", bezug: "„Switzerland of America“ in den Rocky Mountains", lat: 38.0231, lng: -107.6709 },
    { name: "Central City", staat: "Colorado", bezug: "Von Schweizer Einwanderern (mit)besiedelt", lat: 39.8025, lng: -105.5139 },
    { name: "Denver", staat: "Colorado", bezug: "Stark von Schweizer Einwanderern mitgeprägt", lat: 39.7392, lng: -104.9903 },
    { name: "Telluride", staat: "Colorado", bezug: "Name vom Tellurium-Erz, oft mit Wilhelm Tell assoziiert", lat: 37.9375, lng: -107.8123 },
    { name: "Berne", staat: "Minnesota", bezug: "Schweizer Kolonie 1856; 7259 km von Bern (CH), Tafel 1981", lat: 44.2700, lng: -93.6500 },
    { name: "New Bern", staat: "Illinois", bezug: "Nach Bern benannt; 7488 km von Bern (CH), Tafel 1981", lat: 40.7161, lng: -88.9864 },
    { name: "New Bern", staat: "Alabama", bezug: "Nach Bern benannt; 7789 km von Bern (CH), Tafel 1981", lat: 34.1500, lng: -86.5500 },
    { name: "New Bern", staat: "Tennessee", bezug: "Nach Bern benannt; 7637 km von Bern (CH), Tafel 1981", lat: 35.1000, lng: -86.8500 },
    { name: "Carlisle/Berne", staat: "Ohio", bezug: "Schweizer Siedlung; 6849 km von Bern (CH), Tafel 1981", lat: 40.5500, lng: -81.1500 }
  ];

  var tbody = document.getElementById("sou-tabelle");
  var bounds = [];

  // Felder escapen: die Liste steht heute fest in dieser Datei; kommt sie spaeter
  // aus JSON oder der Datenbank, waere unescaped innerHTML eine XSS-Luecke.
  function escHtml(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  orte.forEach(function (o) {
    bounds.push([o.lat, o.lng]);
    var tr = document.createElement("tr");
    tr.innerHTML = "<td>" + escHtml(o.name) + "</td><td>" + escHtml(o.staat) + "</td><td>" + escHtml(o.bezug)
      + "</td><td>" + o.lat.toFixed(4) + "</td><td>" + o.lng.toFixed(4) + "</td>";
    tbody.appendChild(tr);
  });

  var karteGeladen = false;
  function karteLaden() {
    if (karteGeladen) { return; }
    karteGeladen = true;
    var hinweis = document.getElementById("sou-karte-hinweis");
    var karteEl = document.getElementById("sou-map");
    if (hinweis) { hinweis.hidden = true; }
    if (!karteEl) { return; }
    karteEl.hidden = false;
    if (typeof L === "undefined") {
      karteEl.textContent = "Karte konnte nicht geladen werden.";
      return;
    }
    var map = L.map(karteEl).setView([39.5, -95.0], 4);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 18,
      attribution: "© OpenStreetMap-Mitwirkende"
    }).addTo(map);
    orte.forEach(function (o) {
      var marker = L.marker([o.lat, o.lng]).addTo(map);
      marker.bindTooltip(o.name, { permanent: true, direction: "top", className: "sou-label" });
      marker.bindPopup("<strong>" + o.name + "</strong>, " + o.staat + "<br>" + o.bezug + "<br>" + o.lat.toFixed(4) + ", " + o.lng.toFixed(4));
    });
    map.fitBounds(bounds, { padding: [40, 40] });
  }

  var ladenBtn = document.getElementById("sou-karte-laden");
  if (ladenBtn) { ladenBtn.addEventListener("click", karteLaden); }
})();
