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
    { name: "Lucerne Valley", staat: "Kalifornien", bezug: "Benannt nach Luzern", lat: 34.4257, lng: -116.9378 }
  ];

  var map = L.map("sou-map").setView([39.5, -95.0], 4);
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 18,
    attribution: "© OpenStreetMap-Mitwirkende"
  }).addTo(map);

  var tbody = document.getElementById("sou-tabelle");
  var bounds = [];

  orte.forEach(function (o) {
    var marker = L.marker([o.lat, o.lng]).addTo(map);
    marker.bindTooltip(o.name, { permanent: true, direction: "top", className: "sou-label" });
    marker.bindPopup("<strong>" + o.name + "</strong>, " + o.staat + "<br>" + o.bezug + "<br>" + o.lat.toFixed(4) + ", " + o.lng.toFixed(4));
    bounds.push([o.lat, o.lng]);
    var tr = document.createElement("tr");
    tr.innerHTML = "<td>" + o.name + "</td><td>" + o.staat + "</td><td>" + o.bezug + "</td><td>" + o.lat.toFixed(4) + "</td><td>" + o.lng.toFixed(4) + "</td>";
    tbody.appendChild(tr);
  });

  map.fitBounds(bounds, { padding: [40, 40] });
})();
