<?php

// Nur auf der Konsole: Bibliothek fuer die Importe (wird von import-geonames.php,
// import-delta.php, sprachnamen-v2.php, alt-v2-nachziehen.php eingebunden).
// tools/.htaccess sperrt das Verzeichnis zusaetzlich auf Webserver-Ebene.
if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}
/*
 * alt-auswahl.php – Version 2026-12-15.2
 * Auswahl der Alternativnamen fuer die Spalten `orte.alt`, `orte.alt2` und `orte.alt3`.
 *
 * Die Versionsnummer steht in dieser ersten Kommentarzeile. Bewusst KEIN
 * const SKRIPT_VERSION: diese Datei ist eine Bibliothek und wird von mehreren
 * Werkzeugen per require_once eingebunden (import-geonames.php, import-delta.php,
 * alt-v2-nachziehen.php, sprachnamen-v2.php) – die definieren ihre eigene
 * Konstante. tools/pruef-dateien.php liest hier darum die Kopfzeile.
 *
 * Die Spalten sind VARCHAR(255) (siehe tools/upgrade-ort-db.py), das GeoNames-Feld
 * `alternatenames` ist dagegen unbegrenzt und mit Dubletten, PLZ-Codes und
 * historischen Namen gefuellt. Diese Datei waehlt daraus die brauchbaren Namen
 * aus und haelt das Zeichenbudget ein:
 *
 *   - Hauptname selbst faellt weg (Akzente/Gross-Kleinschreibung egal)
 *   - Dubletten fallen weg (gleiche Regel)
 *   - rein numerische Namen (PLZ, Codes) und Namen ueber 60 Zeichen fallen weg
 *   - reine Kennungen (IATA/ICAO/LOCODE wie "ZRH") fallen weg – sie stehen in
 *     `orte.iata` und sind als Suchname wertlos
 *   - Kleinschreib-Umschriften ("zyryk") fallen weg – sie enthalten keinen
 *     Grossbuchstaben und werden als Suchbegriff nie benutzt
 *   - vor dem Kappen wird priorisiert: optionaler externer Vorrang (z. B.
 *     Vorzugsname der Sprache aus alternateNamesV2), gleicher Anfangsbuchstabe
 *     wie der Hauptname, natuerliche Gross-/Kleinschreibung, lateinische
 *     Schrift, kurz vor lang, dann alphabetisch (nf_alt_kandidaten())
 *   - | und Steuerzeichen werden zu Leerzeichen (sonst kaputte Trennspalten)
 *   - hoechstens `$budget` Zeichen (inkl. Kommas) und `$maxNamen` Namen
 *   - verteilt auf drei Spalten (alt, alt2, alt3), jede mit eigenem Budget - so
 *     bleibt auch bei Orten mit vielen Namen nichts ungenutzt liegen
 *
 * Kein Name wird mitten im Wort abgeschnitten: was nicht mehr ganz hineinpasst,
 * faellt weg – dafuer rutschen kuerzere spaetere Namen nach, damit das Budget
 * moeglichst gut gefuellt wird (der Rest wird also gekuerzt, nie zerstueckelt).
 *
 * Lizenz: (c) GeoNames, https://www.geonames.org – CC BY 4.0
 */

if (!function_exists('nf_alt_laenge')) {
    /* Zeichen zaehlen wie MySQL (VARCHAR(255) = 255 Zeichen, nicht Bytes). mbstring
       ist nicht ueberall installiert – dann ueber preg_match_all, sonst konservativ Bytes. */
    function nf_alt_laenge($s)
    {
        $s = (string) $s;
        if (function_exists('mb_strlen')) {
            return (int) mb_strlen($s, 'UTF-8');
        }
        $n = preg_match_all('/./us', $s, $m);
        return $n === false ? strlen($s) : (int) $n;
    }
}

if (!function_exists('nf_alt_norm')) {
    /* Vergleichsform: Akzente strippen, klein, nur a-z0-9 – wie norm()/ortNorm() in
       den anderen Werkzeugen (tools/*.py, js/sonne-mond.js), damit dieselben
       Schreibweisen als Dublette gelten. Bewusst ohne intl-Abhaengigkeit. */
    function nf_alt_norm($s)
    {
        static $map = [
            'Ä' => 'A', 'Ö' => 'O', 'Ü' => 'U', 'ä' => 'a', 'ö' => 'o', 'ü' => 'u', 'ß' => 'ss',
            'À' => 'A', 'Á' => 'A', 'Â' => 'A', 'Ã' => 'A', 'Å' => 'A', 'Æ' => 'AE', 'Ç' => 'C',
            'È' => 'E', 'É' => 'E', 'Ê' => 'E', 'Ë' => 'E', 'Ì' => 'I', 'Í' => 'I', 'Î' => 'I',
            'Ï' => 'I', 'Ñ' => 'N', 'Ò' => 'O', 'Ó' => 'O', 'Ô' => 'O', 'Õ' => 'O', 'Ø' => 'O',
            'Ù' => 'U', 'Ú' => 'U', 'Û' => 'U', 'Ý' => 'Y', 'à' => 'a', 'á' => 'a', 'â' => 'a',
            'ã' => 'a', 'å' => 'a', 'æ' => 'ae', 'ç' => 'c', 'è' => 'e', 'é' => 'e', 'ê' => 'e',
            'ë' => 'e', 'ì' => 'i', 'í' => 'i', 'î' => 'i', 'ï' => 'i', 'ñ' => 'n', 'ò' => 'o',
            'ó' => 'o', 'ô' => 'o', 'õ' => 'o', 'ø' => 'o', 'ù' => 'u', 'ú' => 'u', 'û' => 'u',
            'ý' => 'y', 'ÿ' => 'y', 'đ' => 'd', 'Đ' => 'D', 'ł' => 'l', 'Ł' => 'L', 'š' => 's',
            'Š' => 'S', 'ž' => 'z', 'Ž' => 'Z', 'č' => 'c', 'Č' => 'C', 'ř' => 'r', 'Ř' => 'R',
            'ő' => 'o', 'Ő' => 'O', 'ű' => 'u', 'Ű' => 'U', 'ș' => 's', 'Ș' => 'S', 'ț' => 't',
            'Ț' => 'T', 'ğ' => 'g', 'Ğ' => 'G', 'ı' => 'i', 'İ' => 'I',
        ];
        $s = strtr((string) $s, $map);
        $s = strtolower($s);
        $s = preg_replace('/[^a-z0-9]+/', '', $s);
        return $s === null ? '' : $s;
    }
}

if (!function_exists('nf_alt_latein_anteil')) {
    /* Anteil druckbarer ASCII-Zeichen (0..1000). Heuristik fuer "in lateinischer
       Schrift geschrieben": 0 bei Kyrillisch/CJK/Arabisch, hoch bei "Zürich"
       (5 von 6 Zeichen ASCII). Damit verdraengen fremdschriftliche Namen die
       kurzen, tippbaren Exonyme nicht mehr. */
    function nf_alt_latein_anteil($s)
    {
        $s = (string) $s;
        $bytes = strlen($s);
        if ($bytes === 0) {
            return 0;
        }
        $ascii = preg_replace('/[^\x20-\x7E]/', '', $s);
        $ascii = $ascii === null ? '' : $ascii;
        return (int) round(1000 * strlen($ascii) / $bytes);
    }
}

if (!function_exists('nf_alt_kandidaten')) {
    /* Bereinigte Namensliste (Hauptname, Dubletten, reine Zahlen und ueberlange Namen
       raus), Reihenfolge wie im Feld. Grundlage fuer nf_alt_auswahl() und nf_alt_teile(). */
    function nf_alt_kandidaten($feld, $hauptname, $maxName = 60, $maxNamen = 24, $vorrang = [])
    {
        $maxName = max(8, (int) $maxName);
        $maxNamen = max(1, (int) $maxNamen);
        $eigennorm = nf_alt_norm($hauptname);
        $eigenanfang = $eigennorm === '' ? '' : $eigennorm[0];
        $alle = [];
        $gesehen = [];
        foreach (explode(',', (string) $feld) as $roh) {
            if (count($alle) >= 500) {
                break;
            }
            $name = preg_replace('/\s+/u', ' ', str_replace(['|', "\t", "\n", "\r"], ' ', (string) $roh));
            $name = trim($name === null ? '' : $name);
            if ($name === '' || nf_alt_laenge($name) > $maxName) {
                continue;
            }
            if (preg_match('/^[\d\s.,-]+$/', $name)) {
                continue;
            }
            /* Kennungen raus: IATA/ICAO/UN-LOCODE/Abkuerzungen stehen in eigenen
               Spalten (iata) und sind als Suchname wertlos ("ZRH" bei Zuerich). */
            if (preg_match('/^[A-Z]{2,5}$/', $name)) {
                continue;
            }
            /* Kleinschreib-Umschriften raus ("zyryk"/"zywrh" bei Zuerich): kein
               Mensch tippt sie, und in der Trefferliste ("auch: ...") stehen sie
               nur im Weg. Namen wie "al-Qahira" haben einen Grossbuchstaben und
               bleiben. */
            if (preg_match('/\p{Lu}/u', $name) !== 1) {
                continue;
            }
            $n = nf_alt_norm($name);
            if ($n === '' || $n === $eigennorm || isset($gesehen[$n])) {
                continue;
            }
            $gesehen[$n] = true;
            $alle[] = $name;
        }
        /* Vor dem Kappen priorisieren, nicht die Feldreihenfolge (alphabetisch) nehmen:
           sonst schneidet das Budget bei langen Listen genau die kurzen, tippbaren
           Exonyme weg (z. B. "Zurich"/"Zurigo" hinter "Lago de Zurigo"/"Cirishko Ezero",
           die alphabetisch vorher kommen). Reihenfolge: gleicher Anfangsbuchstabe wie
           der Hauptname, natuerliche Gross-/Kleinschreibung, lateinische Schrift,
           dann kurz vor lang, dann alphabetisch. */
        usort($alle, function ($a, $b) use ($eigenanfang, $vorrang) {
            /* 0. externer Vorrang (z. B. Vorzugsname der Sprache aus alternateNamesV2),
               1. gleicher Anfangsbuchstabe wie der Hauptname («Zurigo»/«Zirik» zu
                  «Zürich»), damit die Nachbarschreibweisen vorne stehen,
               2. natuerliche Gross-/Kleinschreibung vor GROSSBUCHSTABEN-Umschriften
                  und Kleinschreib-Romanisierungen ("Zirik"/"Zuric" sind Namen,
                  "ZUERICH"/"zyryk"/"zywrh" sind Umschriften),
               3. lateinische Schrift, 4. kurz vor lang, 5. alphabetisch. */
            if ($vorrang) {
                $va = $vorrang[$a] ?? 99;
                $vb = $vorrang[$b] ?? 99;
                if ($va !== $vb) {
                    return $va <=> $vb;
                }
            }
            $ga = $eigenanfang !== '' && nf_alt_norm($a)[0] === $eigenanfang ? 0 : 1;
            $gb = $eigenanfang !== '' && nf_alt_norm($b)[0] === $eigenanfang ? 0 : 1;
            if ($ga !== $gb) {
                return $ga <=> $gb;
            }
            $ka = preg_match('/^\p{Lu}\p{Ll}/u', $a) === 1 ? 0 : 1;
            $kb = preg_match('/^\p{Lu}\p{Ll}/u', $b) === 1 ? 0 : 1;
            if ($ka !== $kb) {
                return $ka <=> $kb;
            }
            $la = nf_alt_latein_anteil($a);
            $lb = nf_alt_latein_anteil($b);
            if ($la !== $lb) {
                return $lb <=> $la;
            }
            $sa = nf_alt_laenge($a);
            $sb = nf_alt_laenge($b);
            if ($sa !== $sb) {
                return $sa <=> $sb;
            }
            return strcmp($a, $b);
        });
        return array_slice($alle, 0, $maxNamen);
    }
}

if (!function_exists('nf_alt_teile')) {
    /* Alternativnamen auf DREI Spalten verteilen (orte.alt, orte.alt2, orte.alt3, je
       VARCHAR(255) = 240 Zeichen Budget): jeder Name kommt in die erste Spalte, in der
       er noch ganz Platz hat, sonst faellt er weg.
       Rueckgabe: ['alt' => ..., 'alt2' => ..., 'alt3' => ...]. */
    function nf_alt_teile($feld, $hauptname, $budget = 240, $maxName = 60, $maxNamen = 72, $vorrang = [])
    {
        $budget = max(0, (int) $budget);
        $kandidaten = nf_alt_kandidaten($feld, $hauptname, $maxName, $maxNamen, $vorrang);
        $spalten = ['', '', ''];
        $laengen = [0, 0, 0];
        $anzahl = [0, 0, 0];
        foreach ($kandidaten as $name) {
            for ($k = 0; $k <= 2; $k++) {
                $laenge = nf_alt_laenge($name) + ($anzahl[$k] > 0 ? 1 : 0);
                if ($laengen[$k] + $laenge > $budget) {
                    continue;
                }
                $spalten[$k] .= ($anzahl[$k] > 0 ? ',' : '') . $name;
                $laengen[$k] += $laenge;
                $anzahl[$k]++;
                break;
            }
        }
        return ['alt' => $spalten[0], 'alt2' => $spalten[1], 'alt3' => $spalten[2]];
    }
}

if (!function_exists('nf_alt_auswahl')) {
    /* $feld     = GeoNames-Feld alternatenames (kommagetrennt)
       $hauptname= primaerer Ortsname (faellt aus der Liste weg)
       $budget   = max. Zeichen inkl. Kommas (Spaltenbreite bzw. --alt-max)
       Rueckgabe = kommagetrennte Namen, nie laenger als $budget */
    function nf_alt_auswahl($feld, $hauptname, $budget = 240, $maxName = 60, $maxNamen = 12)
    {
        $budget = max(0, (int) $budget);
        $maxName = max(8, (int) $maxName);
        $maxNamen = max(1, (int) $maxNamen);
        if ($budget === 0) {
            return '';
        }
        /* Gleiche Priorisierung wie nf_alt_teile(): kurze, tippbare Namen zuerst,
           damit das Budget nicht genau die Exonyme wegschneidet. */
        $out = '';
        $outLen = 0;
        $anzahl = 0;
        foreach (nf_alt_kandidaten($feld, $hauptname, $maxName, $maxNamen) as $name) {
            $laenge = nf_alt_laenge($name) + ($anzahl > 0 ? 1 : 0);
            if ($outLen + $laenge > $budget) {
                continue;
            }
            $out .= ($anzahl > 0 ? ',' : '') . $name;
            $outLen += $laenge;
            $anzahl++;
        }
        return $out;
    }
}

if (!function_exists('nf_alt_iata')) {
    /* IATA-Code aus dem alternatenames-Feld (nur bei Flughaefen sinnvoll): der Code
       steht dort als reines Grossbuchstaben-Token ("ZRH"). Weil die Auswahl reine
       Kennungen aus alt/alt2/alt3 aussortiert, muss `orte.iata` beim Import direkt
       gefuellt werden – frueher las tools/fill-iata.php den Code aus `alt`.
       Rueckgabe: Code oder null. */
    function nf_alt_iata($feld)
    {
        foreach (explode(',', (string) $feld) as $roh) {
            $t = strtoupper(trim((string) $roh));
            if (preg_match('/^[A-Z]{3}$/', $t) === 1) {
                return $t;
            }
        }
        return null;
    }
}

if (!function_exists('nf_alt_budget')) {
    /* Effektives Budget: Spaltenbreite, aber nie mehr als $max (Default 240, damit
       255 Zeichen minus Reserve nicht ueberschritten werden). Unbekannt/TEXT -> $max. */
    function nf_alt_budget($spaltenbreite, $max = 240)
    {
        $max = max(0, (int) $max);
        $spalte = (int) $spaltenbreite;
        if ($spalte > 0 && $spalte < $max) {
            return $spalte;
        }
        return $max;
    }
}
