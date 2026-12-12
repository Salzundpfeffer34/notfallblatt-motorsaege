<?php
/*
 * alt-auswahl.php – Auswahl der Alternativnamen fuer die Spalte `orte.alt`.
 *
 * Die Spalte ist VARCHAR(255) (siehe tools/upgrade-ort-db.py), das GeoNames-Feld
 * `alternatenames` ist dagegen unbegrenzt und mit Dubletten, PLZ-Codes und
 * historischen Namen gefuellt. Diese Datei waehlt daraus die brauchbaren Namen
 * aus und haelt das Zeichenbudget ein:
 *
 *   - Hauptname selbst faellt weg (Akzente/Gross-Kleinschreibung egal)
 *   - Dubletten fallen weg (gleiche Regel)
 *   - rein numerische Namen (PLZ, Codes) und Namen ueber 60 Zeichen fallen weg
 *   - | und Steuerzeichen werden zu Leerzeichen (sonst kaputte Trennspalten)
 *   - hoechstens `$budget` Zeichen (inkl. Kommas) und `$maxNamen` Namen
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
    function nf_alt_kandidaten($feld, $hauptname, $maxName = 60, $maxNamen = 24)
    {
        $maxName = max(8, (int) $maxName);
        $maxNamen = max(1, (int) $maxNamen);
        $eigennorm = nf_alt_norm($hauptname);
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
           die alphabetisch vorher kommen). Reihenfolge: lateinische Schrift zuerst,
           dann kurz vor lang, dann alphabetisch. */
        usort($alle, function ($a, $b) {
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
    /* Alternativnamen auf ZWEI Spalten verteilen (orte.alt + orte.alt2, je VARCHAR(255)):
       jeder Name kommt in die erste Spalte, in der er noch ganz Platz hat, sonst faellt er weg.
       Rueckgabe: ['alt' => ..., 'alt2' => ...]. */
    function nf_alt_teile($feld, $hauptname, $budget = 240, $maxName = 60, $maxNamen = 24)
    {
        $budget = max(0, (int) $budget);
        $kandidaten = nf_alt_kandidaten($feld, $hauptname, $maxName, $maxNamen);
        $spalten = ['', ''];
        $laengen = [0, 0];
        $anzahl = [0, 0];
        foreach ($kandidaten as $name) {
            for ($k = 0; $k <= 1; $k++) {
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
        return ['alt' => $spalten[0], 'alt2' => $spalten[1]];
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
        $eigennorm = nf_alt_norm($hauptname);
        $out = '';
        $outLen = 0;
        $anzahl = 0;
        $gesehen = [];
        foreach (explode(',', (string) $feld) as $roh) {
            if ($anzahl >= $maxNamen) {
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
            $n = nf_alt_norm($name);
            if ($n === '' || $n === $eigennorm || isset($gesehen[$n])) {
                continue;
            }
            $laenge = nf_alt_laenge($name) + ($anzahl > 0 ? 1 : 0);
            if ($outLen + $laenge > $budget) {
                continue;
            }
            $gesehen[$n] = true;
            $out .= ($anzahl > 0 ? ',' : '') . $name;
            $outLen += $laenge;
            $anzahl++;
        }
        return $out;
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
