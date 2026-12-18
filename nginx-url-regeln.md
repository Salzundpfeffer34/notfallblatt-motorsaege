# Freundliche Adressen ohne `.html` (nginx-Direktiven)

## Warum das nicht in der `.htaccess` allein geht

Auf fotoweb.li läuft **nginx vor Apache**. Bei einer Adresse, zu der es keine Datei
gibt, antwortet nginx **selbst** mit seiner Standard-404-Seite und fragt Apache gar
nicht. Nachweis (18.12.2026):

```
curl -sD- https://fotoweb.li/gibtsnicht-xyz   # nginx-Standardseite, OHNE unsere Header
curl -sD- https://fotoweb.li/gibtsnicht.php   # "File not found." MIT x-frame-options/-nosniff
```

Die zweite Antwort kommt von Apache, die erste von nginx. Eine `RedirectMatch`-Regel
in der `.htaccess` wird für `/ort-suche` (ohne Datei) also nie erreicht. Die Regeln
stehen trotzdem drin (falls nginx die Anfrage weiterreicht), die eigentliche Arbeit
macht nginx.

## Einmalig in Plesk eintragen

Plesk → **Websites & Domains → fotoweb.li → Apache & nginx Settings** →
Abschnitt **Zusätzliche nginx-Direktiven** → einfügen → **OK**:

```nginx
# /ort-suche und /ort-suche-desktop ohne .html: 301 auf die echte Datei
location = /ort-suche           { return 301 https://$host/ort-suche.html; }
location = /ort-suche-desktop   { return 301 https://$host/ort-suche-desktop.html; }
# Alter Name der Desktop-Ansicht (frueher die Testseite ort-suche-vorschau.html):
# bleibt als Weiterleitung, damit alte Links und Lesezeichen weiter funktionieren.
location = /ort-suche-vorschau      { return 301 https://$host/ort-suche-desktop.html; }
location = /ort-suche-vorschau.html { return 301 https://$host/ort-suche-desktop.html; }
```

`location = …` heisst: nur diese exakte Adresse. `/ort-suche.html` selbst und alle
anderen Seiten bleiben unberührt. Ein 301 (statt internem Rewrite) ist Absicht: so
gibt es nur eine Adresse pro Seite, und die relativen Pfade in den Seiten
(`css/…`, `js/…`) stimmen in jedem Fall.

## Prüfen

```bash
curl -sI https://fotoweb.li/ort-suche            | head -1   # HTTP/2 301
curl -sI https://fotoweb.li/ort-suche            | grep -i location
curl -sL -o /dev/null -w '%{http_code}\n' https://fotoweb.li/ort-suche
curl -sL -o /dev/null -w '%{http_code}\n' https://fotoweb.li/ort-suche-desktop
curl -sL -o /dev/null -w '%{http_code}\n' https://fotoweb.li/ort-suche-vorschau.html
curl -sI https://fotoweb.li/ort-suche.html       | head -1   # HTTP/2 200, unveraendert
```

Kommt weiter eine 404, hat nginx die Direktiven nicht übernommen (Tippfehler,
fehlendes Semikolon) oder sie stehen im falschen Abschnitt – dann zeigt
`nginx -t` bzw. die Plesk-Fehlermeldung den Grund.

## Weitere Seiten

Jede weitere Seite braucht eine eigene Zeile, zum Beispiel:

```nginx
location = /sonne-mond         { return 301 https://$host/sonne-mond.html; }
```

Fuer die Dateien im Unterordner `koordinaten/` entsprechend
`location = /koordinaten/impressum { return 301 https://$host/koordinaten/impressum.html; }`.
