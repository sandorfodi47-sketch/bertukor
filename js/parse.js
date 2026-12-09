/*
 * BérTükör – bérpapír szövegének értelmezése.
 * Bemenet: szövegsorok (PDF-ből vagy OCR-ből). Kimenet: soronként felismert összeg és javasolt cél-tétel.
 * Semmi nem vész el: a fel nem ismert, összeget tartalmazó sorok is megjelennek, a felhasználó dönt róluk.
 */
(function (root) {
  'use strict';

  var MONTHS_HU = ['januar', 'februar', 'marcius', 'aprilis', 'majus', 'junius', 'julius', 'augusztus', 'szeptember', 'oktober', 'november', 'december'];
  var MONTHS_EN = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

  /** kisbetű, ékezet nélkül, egyszerűsített szóközök (OCR-hibákra is tűrőbb) */
  function norm(s) {
    return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/[  \t]/g, ' ').replace(/\s+/g, ' ').trim();
  }

  /*
   * Cél-tételek. A sorrend számít: az első illeszkedő szabály nyer.
   * kind: 'amount' (Ft), 'hours' (óra), 'days' (nap)
   * sum: azonos célra eső több sor összeadódik; különben csak az első számít.
   */
  var RULES = [
    // tájékoztató sorok: csak ellenőrzéshez
    { target: '_gross', kind: 'amount', re: /brutto (osszesen|kereset|ber(ek)? osszesen|jovedelem|jovedelmek ossz)|osszes(en)? (brutto|kereset)|jarandosag(ok)? osszesen/ },
    { target: '_net', kind: 'amount', re: /netto (ber|kereset|jovedelem|osszesen)|^netto\b/ },
    // tájékoztató blokkok: adóelőleg-adatok, béren kívüli juttatások, szabadság-táblázat, összesítők, kerekítés
    { target: '_info', kind: 'amount', re: /rendsz\.? jovedelem|nem rendsz|berjell|onallo tev|egyeb jovedelmek|kulonadozo|nem ados jovedelm|szep ?-?kartya|beren kivuli|hozzajar|osszes jarandosag|korrigalt levonas|levonasok? ossz|kerekit|szabadsag osszesen|alapszabadsag|eletkor potsz|gyermek utani potsz|pot ?szab|betegszab\b|brutto alapber|szerzodeses (alap)?ber|belepes|kilepes/ },
    { target: '_info', kind: 'amount', re: /(szja|ado|jarulek) ?alap(?!.?kedvezmeny)|levonasok? osszesen|osszes levonas|adok es jarulekok osszesen|adoazonosito|taj ?szam|bankszamla ?szam|szamlaszam|munkakor|koltseghely|torzsszam|szuletesi|beosztas/ },

    // munkaidő
    { target: 'work.contractHours', kind: 'hours', re: /(szerzodes|munkarend|beosztas) szerinti|kotelezo (munka)?ora|havi (munka)?oraszam|ledolgozando/ },
    { target: 'work.overtimeHours', kind: 'hours', re: /tulora|tulmunka/, unitOnly: true },
    { target: 'work.workedHours', kind: 'hours', re: /ledolgozott|munkaban toltott|teljesitett (munka)?ora/ },
    { target: 'work.sickDays', kind: 'days', re: /betegszabadsag|tappenz|keresokeptelen/, unitOnly: true },
    { target: 'work.vacationDays', kind: 'days', re: /szabadsag/, unitOnly: true },

    // levonások (a kereset előtt, mert pl. „levonás” sorban is lehet „bér” szó)
    { target: 'deductions.szja', kind: 'amount', re: /\bszja\b|szemelyi jovedelemado|jovedelemado(?! ?alap)|\bado ?elolegl?\b|adoeloleg/ },
    { target: 'deductions.tb', kind: 'amount', re: /\btb\b.*jarulek|tarsadalombiztositasi jarulek|tarsadalombizt|tb-?jar|biztositotti jarulek/ },
    { target: 'deductions.taxBaseAllowance', kind: 'amount', re: /csaladi (ado)?kedvezmeny|adoalap ?kedvezmeny|25 ev alatti|anyak kedvezmeny|negy vagy tobb gyermek|szemelyi kedvezmeny/, sum: true },
    { target: 'deductions.extra', kind: 'amount', re: /szakszervezet|tagdij|letiltas|vegrehajtas|tartasdij|eloleg|levonas|etkezes|ebedjegy|biztositas dij|onkentes (nyugdij|penztar)|egeszsegpenztar/, sum: true, extra: true },

    // térítések és kifizetés
    { target: 'payment.travel', kind: 'amount', re: /utazasi|bejarasi|berlet|kozlekedesi|utikoltseg|utikolts|munkaba jaras|ingazas/, sum: true },
    // hóközi + hóvégi kifizetés/átutalás együtt a ténylegesen kapott pénz
    { target: 'payment.actualTransfer', kind: 'amount', re: /(hokozi|hovegi) (at)?utalas|(hokozi|hovegi) kifizetes/, sum: true },
    { target: 'payment.actualTransfer', kind: 'amount', re: /utalas|utalt|utalando|bankszamlara|kifizetes osszesen|kifizetendo|fizetendo osszeg|atutal/ },

    // kereset
    { target: 'earnings.afternoon', kind: 'amount', re: /delutani|\bdu\.? ?(muszak)?potlek/, sum: true },
    { target: 'earnings.night', kind: 'amount', re: /ejszakai|ejjeli|\bej\.? ?(muszak)?potlek/, sum: true },
    { target: 'earnings.overtime', kind: 'amount', re: /tulora|tulmunka|rendkivuli munka/, sum: true },
    { target: 'earnings.bonus', kind: 'amount', re: /bonusz|premium|jutalom|osztonzo|teljesitmeny ?(dij|ber)/, sum: true },
    { target: 'earnings.compensation', kind: 'amount', re: /kompenzacio|korrekcio|elozo havi|visszamenoleges|utolagos|kulonbozet|rendezes/, sum: true },
    { target: 'earnings.otherAllowance', kind: 'amount', re: /potlek|muszak|hetvegi|unnepnapi|vasarnapi|szombati/, sum: true },
    { target: 'earnings.extra', kind: 'amount', re: /tavolleti dij|szabadsag|allasido|cafeteria|szep ?kartya|szep-kartya/, sum: true, extra: true },
    { target: 'earnings.base', kind: 'amount', re: /alapber|torzsber|havi ber|idober|oraber|haviber|munkaber|szemelyi alapber/, sum: true }
  ];

  // „óra”, és a képről olvasott (OCR) elírásai: „6ra”, „0ra”, „16866ra”
  var HOUR_UNIT = /\b(ora|oras|h|std|hours?)\b|\d ?[6o0]?ra\b/;
  /** Óraszám az „óra” szó előtt, OCR-hibákra tűrően („168 óra”, „1686ra”, „16866ra” → 168). */
  function hoursIn(line) {
    var m = norm(stripNoise(line)).match(/(\d{1,3}(?:[.,]\d{1,2})?)\d*\s?[6o0]?ra\b/);
    return m ? toNumber(m[1]) : null;
  }
  var DAY_UNIT = /\b(nap|napok|days?|munkanap)\b/;

  /** Dátumok és azonosító-szerű számsorok eltávolítása, hogy ne keverjük össze őket összegekkel. */
  function stripNoise(s) {
    return s
      .replace(/\b\d{4}\s?[.\-/]\s?\d{1,2}\s?[.\-/]\s?\d{1,2}\.?/g, ' ')    // 2026.10.31
      .replace(/\b\d{1,2}\s?[.\-/]\s?\d{1,2}\s?[.\-/]\s?\d{4}\b/g, ' ')     // 31/10/2026
      .replace(/\b\d{4}\s?[.\-/]\s?\d{1,2}\.?(?!\d)/g, ' ')                  // 2026.10
      .replace(/\b(19|20)\d{2}\.?\s*(?=(jan|feb|m[aá]r|[aá]pr|m[aá]j|j[uú]n|j[uú]l|aug|sze|okt|nov|dec|may|jun|jul|oct)[a-zá-ű]*\b)/gi, ' ') // 2026. november
      .replace(/\b(jan|feb|m[aá]rc?|[aá]pr|m[aá]j|j[uú]n|j[uú]l|aug|szept?|okt|nov|dec|may|june?|july?|oct)[a-zá-ű]*\.?\s*(19|20)\d{2}\b/gi, ' ') // November 2026
      .replace(/\b(19|20)\d{2}\.?\s*(évi?|ev|év)\b/gi, ' ')                  // 2026. évi
      .replace(/\b\d{8}-\d{8}(-\d{8})?\b/g, ' ')                             // bankszámlaszám
      .replace(/\bHU\s?\d{2}(?:\s?\d{4}){6}\b/gi, ' ')                       // IBAN
      .replace(/\b\d{8}-\d-\d{2}\b/g, ' ')                                   // adószám (12345678-1-23)
      .replace(/(\+36|\b06)[ \-/]?\d{1,2}[ \-/]?\d{3}[ \-]?\d{3,4}\b/g, ' ')  // telefonszám
      .replace(/\b\d{7,}\b/g, ' ')                                           // hosszú, tagolatlan számsor = azonosító (pl. adóazonosító jel)
      .replace(/\b\d{1,2}:\d{2}\b/g, ' ')                                    // időpont (08:00)
      .replace(/^\s*\d{2,4}\s+(?!(óra|ora|nap|ft|huf)\b)(?=[A-Za-zÀ-ž])/i, ' ') // sor eleji bérelem-kód („101 Alapbér”)
      .replace(/\d+(?:[.,]\d+)?\s?%/g, ' ');                                 // százalékok
  }

  /** Magyar számformátumok: 420 000 | 420.000 | 420 000,00 | -2 500 | 12,5 | 1,234.50 */
  var NUM_RE = /[-−–]?\s?\d{1,3}(?:[ .  ]\d{3})+(?:,\d{1,2})?(?!\d)|[-−–]?\d+(?:,\d{1,2})?(?![\d])/g;

  function toNumber(tok) {
    var neg = /^[-−–]/.test(tok);
    var t = tok.replace(/^[-−–]\s?/, '').replace(/[   ]/g, '');
    if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(t)) t = t.replace(/\./g, '');   // 420.000,00
    t = t.replace(',', '.');
    var v = parseFloat(t);
    if (!isFinite(v)) return null;
    return neg ? -v : v;
  }

  function numbersIn(line) {
    var s = stripNoise(line), out = [], m;
    NUM_RE.lastIndex = 0;
    while ((m = NUM_RE.exec(s)) !== null) {
      var v = toNumber(m[0].trim());
      if (v !== null) out.push(v);
    }
    return out;
  }

  /** Elszámolási időszak felismerése: „2026. október”, „2026.10”, „október 2026”, „2026-10”. */
  function detectPeriod(lines) {
    var text = norm(lines.join(' \n '));
    var m, i;
    for (i = 0; i < 12; i++) {
      var re1 = new RegExp('\\b(20\\d{2})\\.? ?(' + MONTHS_HU[i] + '|' + MONTHS_EN[i] + ')');
      var re2 = new RegExp('(' + MONTHS_HU[i] + '|' + MONTHS_EN[i] + ') ?(20\\d{2})');
      if ((m = text.match(re1))) return m[1] + '-' + pad(i + 1);
      if ((m = text.match(re2))) return m[2] + '-' + pad(i + 1);
    }
    m = text.match(/(elszamolasi|targy|idoszak|honap)[^\n\d]{0,20}(20\d{2})[.\-/ ]{1,2}(0?[1-9]|1[0-2])\b/);
    if (m) return m[2] + '-' + pad(+m[3]);
    m = text.match(/\b(20\d{2})[.\-/](0[1-9]|1[0-2])\b/);
    if (m) return m[1] + '-' + m[2];
    return null;
  }
  function pad(n) { return (n < 10 ? '0' : '') + n; }

  /** Megnevezés: a sor szövege a számok nélkül. */
  function labelOf(line) {
    return line.replace(NUM_RE, ' ').replace(/\b(Ft|HUF|ft|óra|ora|nap)\b\.?/g, ' ').replace(/[|:;_]+/g, ' ')
      .replace(/\s+/g, ' ').trim();
  }

  /**
   * Soronkénti elemzés.
   * Vissza: { period, rows: [{ line, label, amount, numbers, target, kind, extra, matched }], refs: { gross, net } }
   */
  /** Van-e a bérpapíron „év eleje óta” / halmozott oszlop? Akkor a sor utolsó száma NEM a havi összeg. */
  var YTD_RE = /(ev eleje|eveleje|halmozott|gongyolitett|targyev|eves osszes|ev elejetol|kumulalt|year to date|\bytd\b)/;
  function hasYtdColumn(lines) {
    // „Tárgyhavi | Halmozott (tárgyhavi nélkül)” = külön tájékoztató blokk (adóelőleg-adatok), nem soronkénti oszlop
    return (lines || []).some(function (l) { var n = norm(l); return YTD_RE.test(n) && !/nelkul/.test(n); });
  }

  /** Egy havi bérpapíron ennél nagyobb tétel szinte biztosan hibás olvasás (összeolvadt számok vagy éves összeg). */
  var SUSPICIOUS = 3000000;

  /**
   * Melyik szám az összeg a sorban?
   * 'last'  – a sor utolsó száma (egyoszlopos bérpapír)
   * 'month' – tárgyhó oszlop: ha van „év eleje óta” oszlop, az utolsó előtti szám
   */
  function pickAmount(nums, mode) {
    if (mode === 'month' && nums.length >= 2) {
      var a = nums[nums.length - 2], b = nums[nums.length - 1];
      // „óra/nap + összeg” sor, üres év-eleje oszloppal: a kis szám nem összeg
      if (nums.length === 2 && Math.abs(a) < 400 && Math.abs(b) >= 1000) return b;
      return a;
    }
    return nums[nums.length - 1];
  }

  /** Azonosítót, személyes adatot tartalmazó sor: nem összeg, át sem ajánljuk (az eredeti szövegben megmarad). */
  var ID_RE = /(ado ?azonosito|adoazon|\btaj\b|taj ?szam|azonosito|torzsszam|szemelyi|szuletes|anyja neve|lakcim|\bcim\b|iranyitoszam|telefon|bankszamla ?szam|szamlaszam|\biban\b|\bfeor\b|koltseghely|munkakor|dolgozoi? ?szam|munkavallaloi ?szam|adoszam|cegjegyzek|ugyfelszam|szervezeti egyseg|\bszervezet\b|munkaltato|telephely|munkahely|\bkod\b)/;
  // postai cím: irányítószám + település, vagy közterület-típus + házszám (pl. „Fő utca 12.”)
  var ADDR_RE = /(\b\d{4} [a-z]{3,}.*\b(ut|utca|u|ter|korut|krt|koz|fasor|setany|rakpart|sor|park|liget)\b)|(\b(ut|utca|ter|korut|krt|koz|fasor|setany|rakpart)\b\.? ?\d{1,4}\b)|(\bu\. ?\d{1,4}\b)/;
  function isIdLine(n) { return ID_RE.test(n) || ADDR_RE.test(n); }

  /**
   * Egy kiolvasott sor több egymás melletti oszlopot is tartalmazhat (a „ | ” a széles hézag):
   * „Ledolgozott nap | 168 óra | Törzsbér | 480 000 Ft | SZJA | 641 683 Ft | 96 252 Ft”
   * → „Ledolgozott nap 168 óra”, „Törzsbér 480 000 Ft”, „SZJA 641 683 Ft 96 252 Ft”.
   * Új tétel ott kezdődik, ahol számok után ismét szöveges megnevezés jön.
   */
  var UNIT_WORD = /^(ft|huf|ora|oras|nap|napok|ho|h|eur|db)\.?$/;
  function splitColumns(line) {
    if (line.indexOf(' | ') < 0) return [line];
    var segs = line.split(/\s+\|\s+/), out = [], cur = [], hasNum = false;
    segs.forEach(function (seg) {
      var s = seg.trim();
      if (!s) return;
      var first = norm(s).replace(/^[^a-z0-9]+/, '').split(' ')[0] || '';
      var isLabel = /^[a-z]{2,}/.test(first) && !UNIT_WORD.test(first);
      if (isLabel && hasNum && cur.length) { out.push(cur.join(' | ')); cur = []; hasNum = false; }
      cur.push(s);
      if (/\d/.test(stripNoise(s))) hasNum = true;
    });
    if (cur.length) out.push(cur.join(' | '));
    return out;
  }

  function parseLines(lines, opts) {
    opts = opts || {};
    var rows = [], used = {};
    var clean = (lines || []).map(function (l) { return String(l || '').trim(); }).filter(Boolean);
    var ytd = hasYtdColumn(clean);
    // egymás melletti oszlopok (Időadatok | Jövedelmek | Levonások) külön tételsorokra
    var items = [];
    clean.forEach(function (l) { splitColumns(l).forEach(function (x) { items.push(x); }); });
    var mode = opts.pick && opts.pick !== 'auto' ? opts.pick : (ytd ? 'month' : 'last');

    items.forEach(function (line) {
      var n = norm(line);
      if (isIdLine(n)) return; // azonosító / személyes adat – nem összeg
      var nums = numbersIn(line);
      if (!nums.length) return; // összeg nélküli sor (pl. fejléc) – az eredeti szövegben megmarad
      var amount = pickAmount(nums, mode);
      var row = { line: line, label: labelOf(line), amount: amount, numbers: nums, target: 'skip', kind: 'amount', extra: false, matched: false };
      // időadat-sor: óra/nap egység, és nincs benne forintösszeg (OCR-rel összeolvadt „30 168” sem az)
      var hasFt = /\b(ft|huf)\b/.test(n);
      var isTime = (HOUR_UNIT.test(n) || DAY_UNIT.test(n)) &&
        (!nums.some(function (x) { return Math.abs(x) >= 1000; }) || (!hasFt && hoursIn(line) !== null));

      for (var i = 0; i < RULES.length; i++) {
        var r = RULES[i];
        if (!r.re.test(n)) continue;
        if (r.kind === 'hours' || r.kind === 'days') {
          // csak ha valóban óra/nap egység szerepel, és a szám nem Ft-nagyságrendű
          var unitOk = r.kind === 'hours' ? HOUR_UNIT.test(n) : DAY_UNIT.test(n);
          if (r.unitOnly && !unitOk) continue;
          var hv = r.kind === 'hours' ? hoursIn(line) : null;
          if (hv !== null && !hasFt) {
            // „21/9 30 168 óra” (vagy OCR-rel „16866ra”): az óra előtti szám az óraszám, Ft nincs a sorban
            amount = hv; row.amount = hv;
          } else {
            var small = nums.filter(function (x) { return Math.abs(x) < 400; });
            if (hv !== null) small = [hv].concat(small);
            if (!small.length) continue;
            // ha a sorban Ft-összeg is van (pl. „Túlóra 6 óra 18 000”), a sort a kereset kapja, az óraszámot külön jegyezzük
            if (nums.some(function (x) { return Math.abs(x) >= 1000; })) {
              row.hoursHint = { target: r.target, value: small[0] };
              continue;
            }
            amount = small[0];
            row.amount = amount;
          }
        } else if (r.target.charAt(0) !== '_' && isTime) {
          continue; // „Műszakpótlék 30% 50 óra”: időadat, nem forintösszeg
        }
        row.target = r.target; row.kind = r.kind; row.extra = !!r.extra; row.matched = true;
        if (!r.sum && r.target.charAt(0) !== '_' && used[r.target]) { row.target = 'skip'; row.duplicate = true; }
        used[r.target] = true;
        break;
      }
      // fel nem ismert sor csupa kis számmal (óra, nap, darab, szabadság-táblázat): tájékoztató, nem kérdezzük
      if (!row.matched && (isTime || nums.every(function (x) { return Math.abs(x) < 400; }))) {
        row.target = '_info'; row.matched = true; row.kind = 'info';
      }
      // levonásként jelölt negatív összegek pozitívra
      if (/^deductions\./.test(row.target) && row.amount < 0) row.amount = -row.amount;
      if (row.kind === 'amount' && Math.abs(row.amount) > SUSPICIOUS) row.suspicious = true;
      rows.push(row);
    });

    // óraszám-tippek (pl. túlóra óraszáma a túlóradíj sorából)
    rows.forEach(function (r) {
      if (r.hoursHint && !used[r.hoursHint.target]) {
        rows.push({ line: r.line, label: r.label, amount: r.hoursHint.value, numbers: r.numbers, target: r.hoursHint.target,
          kind: /Days$/.test(r.hoursHint.target) ? 'days' : 'hours', extra: false, matched: true, derived: true });
        used[r.hoursHint.target] = true;
      }
    });

    var refs = {};
    rows.forEach(function (r) {
      if (r.target === '_gross' && refs.gross === undefined) refs.gross = r.amount;
      if (r.target === '_net' && refs.net === undefined) refs.net = r.amount;
    });

    return { period: detectPeriod(clean), rows: rows, refs: refs, lines: clean, layout: { ytd: ytd, pick: mode } };
  }

  /**
   * Szövegdarabok (pdf.js / OCR szavak: {str, x0, x1, y, h}) sorokká rendezése.
   * Oszlopközt (széles rés) „ | ” jelöl, hogy két oszlop száma ne olvadjon össze egy óriási számmá
   * (pl. „168” óra és „420 000” Ft ≠ 168 420 000).
   */
  function itemsToLines(items) {
    items = (items || []).filter(function (i) { return i.str && i.str.trim(); });
    items.sort(function (a, b) { return a.y - b.y || a.x0 - b.x0; });
    var rows = [];
    items.forEach(function (it) {
      var r = null;
      for (var i = rows.length - 1; i >= 0 && i >= rows.length - 3; i--) {
        if (Math.abs(rows[i].y - it.y) < Math.max(2, Math.min(rows[i].h, it.h) * 0.6)) { r = rows[i]; break; }
      }
      if (!r) { r = { y: it.y, h: it.h, items: [] }; rows.push(r); }
      r.items.push(it);
    });
    var out = [];
    rows.forEach(function (r) {
      r.items.sort(function (a, b) { return a.x0 - b.x0; });
      var segs = [], cur = null;
      r.items.forEach(function (it) {
        var s = it.str.trim();
        var gap = cur ? it.x0 - cur.x1 : 0;
        var newCol = cur && gap > r.h * 2.5 && /^[A-Za-zÀ-ž]/.test(s) && /\d\s*(ft|huf)?\.?$/i.test(cur.text);
        if (!cur || newCol) { cur = { text: s, x1: it.x1 }; segs.push(cur); return; }
        var sep = gap > r.h * 0.9 ? ' | ' : gap > r.h * 0.12 ? ' ' : '';
        cur.text += sep + s; cur.x1 = it.x1;
      });
      segs.forEach(function (sg) { var tx = sg.text.replace(/\s+/g, ' ').trim(); if (tx) out.push(tx); });
    });
    return out;
  }

  /**
   * A kiválasztott sorokból egy hónap adatai. base: meglévő hónap (bónuszbeállítás, megjegyzés megmarad).
   * rows: [{ target, amount, label, include }]
   */
  function buildMonth(rows, period, emptyMonth, base) {
    var m = emptyMonth(period);
    if (base) { m.bonus = JSON.parse(JSON.stringify(base.bonus)); m.note = base.note || ''; }
    rows.forEach(function (r) {
      if (!r.include || !r.target || r.target === 'skip' || r.target.charAt(0) === '_') return;
      if (typeof r.amount !== 'number' || !isFinite(r.amount)) return;
      var parts = r.target.split('.');
      var sec = m[parts[0]];
      if (parts[1] === 'extra') {
        sec.extra.push({ label: r.label || r.line, amount: r.amount });
      } else {
        sec[parts[1]] = (typeof sec[parts[1]] === 'number' ? sec[parts[1]] : 0) + r.amount;
      }
    });
    return m;
  }

  // ---------- tanuló sablon: megjegyzi, melyik bérpapír-sor mi volt (csak sornév + döntés, összeg nem) ----------

  /** A sor „neve” számok és írásjelek nélkül – ez azonosítja a sort hónapról hónapra. */
  function rowKey(line) {
    return norm(labelOf(String(line || ''))).replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
  }

  /**
   * A korábban jóváhagyott döntések alkalmazása. result: parseLines eredménye (a rows elemei módosulnak, a refs újraszámolódik).
   * tpl: { items: { rowKey: { target, include, fromEnd } } }
   */
  function applyTemplate(result, tpl) {
    var items = tpl && tpl.items;
    if (!items) return result;
    result.rows.forEach(function (r) {
      var k = rowKey(r.line), it = k && items[k];
      if (!it) return;
      r.learned = true; r.matched = true; r.duplicate = false;
      r.target = it.target;
      r.kind = /^work\./.test(it.target) ? (/Days$/.test(it.target) ? 'days' : 'hours') : 'amount';
      if (typeof it.fromEnd === 'number' && r.numbers && r.numbers.length > it.fromEnd) {
        r.amount = r.numbers[r.numbers.length - 1 - it.fromEnd];
      }
      if (/^deductions\./.test(r.target) && r.amount < 0) r.amount = -r.amount;
      r.suspicious = r.kind === 'amount' && Math.abs(r.amount) > SUSPICIOUS;
      r.include = !!it.include && !r.suspicious && r.target !== 'skip' && r.target.charAt(0) !== '_';
    });
    var refs = {};
    result.rows.forEach(function (r) {
      if (r.target === '_gross' && refs.gross === undefined) refs.gross = r.amount;
      if (r.target === '_net' && refs.net === undefined) refs.net = r.amount;
    });
    result.refs = refs;
    return result;
  }

  /** Új sablon a mostani döntésekből (a régi tételei megmaradnak, az újak felülírják). */
  function learn(rows, tpl) {
    var items = {};
    Object.keys((tpl && tpl.items) || {}).forEach(function (k) { items[k] = tpl.items[k]; });
    (rows || []).forEach(function (r) {
      if (!r.reviewed && !r.learned && !r.include) return;
      var k = rowKey(r.line);
      if (!k) return;
      var idx = -1, nums = r.numbers || [];
      if (typeof r.pickIdx === 'number') idx = r.pickIdx;
      else for (var i = nums.length - 1; i >= 0; i--) { if (Math.abs(nums[i]) === Math.abs(r.amount)) { idx = i; break; } }
      items[k] = { target: r.target, include: !!r.include, fromEnd: idx >= 0 ? nums.length - 1 - idx : null };
    });
    return { version: 1, items: items, updatedAt: new Date().toISOString() };
  }

  var api = { norm: norm, numbersIn: numbersIn, toNumber: toNumber, detectPeriod: detectPeriod, labelOf: labelOf,
    parseLines: parseLines, buildMonth: buildMonth, RULES: RULES, itemsToLines: itemsToLines,
    hasYtdColumn: hasYtdColumn, isIdLine: isIdLine, SUSPICIOUS: SUSPICIOUS,
    rowKey: rowKey, applyTemplate: applyTemplate, learn: learn };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.BerTukorParse = api;
})(this);
