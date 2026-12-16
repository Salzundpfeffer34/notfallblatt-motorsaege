# Bericht Preisrechner (`preisrechner.php`) — 16. Dezember 2026

**Umfang:** Feature-Entwicklung, Rechenlogik, Wechselkurs-Quellen, Sicherheit, Deployment
(hosttech/Plesk, `fotoweb.li`), Tests und Live-Verifikation. PRs #391–#459.

---

## 1. Zweck

Einstandspreis-Rechner für Einkäufe im Ausland: Was kostet ein Produkt aus Land X
wirklich in CHF? Inkl. Währungsrechner. PHP-Seite auf dem Host (GitHub Pages kann kein PHP).

## 2. Funktionsumfang

- **13 Quellländer** (DE/AT/FR/CH/US/GB/PL/CZ/DK/SE/NO/JP/IS) mit jeweiliger Währung,
  Währungszeichen (€/CHF/$/£/zł/Kč/kr/¥) und MwSt-Satz; Auswahl per JS aus JSON.
- **Eingaben:** Preis, Rabatt % (2 Stufen), Rabatt fix, Transport — de-CH-Zahlenformate
  (`99,90`, `1.000,50`, `1'000.50`) werden normalisiert.
- **Zollfreigrenze 150 CHF** (Jackbox, default an) — darunter keine CH-MwSt.
- **Post-Verzollung** (Jackbox „Paket per Post verzollen“): 13 CHF (EU) / 16 CHF (nicht-EU)
  + 3 % Warenwert, max. 70 CHF (post.ch-Tarif); setzt die Zollfreigrenze voraus.
- **Bank-Aufschlag** (Jackbox, default **aus**): Aufschlag auf den EZB-Mittelkurs in CHF,
  vorbelegt 0.05 (5 Rappen), überschreibbar (max 1 CHF). Gilt **nur bei Fremdwährung** —
  bei Quellland CH wird kein Aufschlag gerechnet (kein Devisenhandel).
- **Titel-Feld** oben (default leer, max 80 Zeichen) — bleibt wie die Zahlen im Cookie,
  bis Reset gedrückt wird.
- **Export** (erst nach einer Berechnung aktiv): ⬇ CSV-Download (Kopfzeile `Feld;Wert`,
  „Berechnet am“, de-CH-Format, BOM, Dateiname aus dem Titel) + 📋 Kopieren (TSV in die
  Zwischenablage).
- **Währungsrechner**: Betrag + beliebige Von/Nach-Währung, EZB-Kurse, Live-Umrechnung.
- **i18n** de/fr/it/es/pt (Labels, Navi, Buttons); Navi-Eintrag 🧮 auf allen 21 Seiten.
- Reset-Knopf: `?reset=1` löscht das Cookie serverseitig (httponly) → Titel + Zahlen weg.

## 3. Rechenweg (verifiziert per Simulation)

1. Rabatte auf den Bruttopreis: erst % (2 Stufen), dann fix (gedeckelt auf den Restbetrag)
2. Ausländische MwSt **herausrechnen**: `brutto * satz / (100 + satz)`
3. Transport dazu → Einstandspreis in Quellwährung
4. In CHF umrechnen mit **effektivem Kurs** = EZB-Mittelkurs (+ Bank-Aufschlag, falls aktiv)
5. CH-MwSt 8,1 % dazu — entfällt, wenn ≤ 150 CHF und Zollfreigrenze aktiv
6. Optional Verzollungsgebühr Post

**Beispiel (Live-Kurs 0.9321 CHF/EUR, 16.12.2026):** 100 € DE, ohne Aufschlag →
Einstand 84.03 €, Brutto 78.33 CHF (≤ 150 → keine CH-MwSt) → **Nettopreis 78.33 CHF**.
Mit 5 Rp. Aufschlag (Kurs 0.9821) → **82.53 CHF**. Differenz = 84.03 × 0.05 = 4.20 CHF. ✔

## 4. Wechselkurs-Quellen: EZB vs. SNB (gemessen am 16.12.2026)

| Paar | EZB (frankfurter.dev) | SNB (Bloomberg BFIX, 11 Uhr) | Differenz |
|---|---|---|---|
| 1 EUR → CHF | 0.9326 | 0.9338 | +0.0012 CHF ≈ +0.13 % |
| 1 USD → CHF | 0.8713 (Kreuzkurs) | 0.8710 | −0.0003 CHF ≈ −0.03 % |
| 1 GBP → CHF | 1.1117 (Kreuzkurs) | 1.1133 | +0.0016 CHF ≈ +0.14 % |

**Fazit:** Beide sind Referenz-/Mittelkurse zu unterschiedlichen Fixing-Zeiten
(EZB ~16:00 MEZ, SNB 11:00 Zürich). Der Unterschied (~0.1–0.2 Rappen/Einheit) ist
30–50× kleiner als der Bank-Aufschlag (4–5 Rappen) — **EZB-Kurse sind ausreichend**.

- **Cron** (stündlich, `0 * * * *`): `tools/update-kurse.php` holt EZB-Kurse via
  frankfurter.dev (kein API-Key) und schreibt atomar `kurse.json` (Root).
  Ohne Cron: Fallback-Standardwerte. Plesk-Cron-Falle: **keine Umleitung `>>`** im
  Befehlsfeld (sonst `chrootsh`-Fehler nach 1 s); das Skript loggt selbst nach
  `private/kurse.log`. Live geprüft: Kursstand „15.12.26, 16:00 Uhr“, Kurs 0.9321.

## 5. Sicherheit

- Session gehärtet (httponly, samesite=Lax, secure bei HTTPS), `session_regenerate_id` bei POST
- CSRF-Token pro Session (`hash_equals`)
- Eingaben: `filter_input`/`FILTER_VALIDATE_FLOAT` + de-CH-Normalisierung, Cap 1e12,
  keine negativen Werte; Land per Whitelist; Titel: Steuerzeichen + `|` entfernt, max 80 Zeichen
- Ausgaben überall via `htmlspecialchars` (ENT_QUOTES)
- CSP als Meta mit **Nonce** (`script-src 'self' 'nonce-…'`); beide Inline-Scripts tragen das Nonce
- Cookie `handel_cookie`: httponly, samesite, secure, 10 pipe-getrennte Felder
  (abwärtskompatibel: ≥ 7 Felder akzeptiert)
- `tools/` und `private/` per `.htaccess` doppelt gesperrt (siehe sicherheitsbericht-2026-12-15.md)

## 6. Deployment hosttech/Plesk

- `httpdocs` ist **kein** Git-Repo (Pulls liefen still ins Leere) → Plesk-Git auf
  `httpdocs` richten oder clone+rsync. Deploy = Push auf `main` + Plesk „Pull".
- Plesk-Cron: ein Befehl pro Feld, Schedule in eigenen Feldern, keine `>>`-Umleitungen.
- PHP-CLI: `/opt/plesk/php/8.5/bin/php` (System-`/usr/bin/php` ist 7.2!).

## 7. Tests & Live-Verifikation

- CI grün auf `main` (JS-Syntax, node-Tests, PHP-Lint, Pages-Deploy) — PRs #455–#459
- `node tests/run-tests.js` lokal: ALLE TESTS OK (SW-Cache-Assertion mitgezogen v22→v27)
- Live `https://fotoweb.li/preisrechner.php` geprüft: Titel-Feld, Bank-Aufschlag,
  alle 13 Länder, Währungsrechner, EZB-Kursstand mit Uhrzeit — alles gerendert
- Rechenweg per Node-Simulation gegen Live-Kurs verifiziert (siehe 3)
- Browser-only (POST): „senden“ → Export-Buttons aktiv → CSV-Download/Kopieren testen

## 8. Offene Punkte / Ideen

- Export zusätzlich als JSON oder "Drucken/PDF" (window.print mit print-css)
- Mehrere Berechnungen merken (Historie im localStorage, z. B. letzte 10 mit Titel)
- SNB-Kurs als alternative Quelle (fachlich kaum relevant, siehe 4)
