/*
 * BérTükör – kiejtési szótár a felolvasáshoz.
 * A rövidítéseket, jeleket és számokat felolvasás előtt kiírja úgy, ahogy ki kell mondani
 * (Ft → forint, SZJA → személyi jövedelemadó, % → százalék, 18,5 → 18 egész 5 …).
 */
(function (root) {
  'use strict';

  // [minta, csere] – a sorrend számít: előbb az összetett alakok
  var HU = [
    [/\bTB-járulék(\w*)/g, 'társadalombiztosítási járulék$1'],
    [/\bTB-jár\.?/g, 'társadalombiztosítási járulék'],
    [/\bTB\b/g, 'társadalombiztosítás'],
    [/\bSZJA-(\w+)/gi, 'személyi jövedelemadó$1'],
    [/\bSZJA\b/gi, 'személyi jövedelemadó'],
    [/\bKPI-(\w+)/g, 'ká-pé-í $1'],
    [/\bKPI\b/g, 'ká-pé-í'],
    [/\bFt-(os|tal|ot|ra|ért|nyi|ban|ból)\b/g, function (m, s) { return { os: 'forintos', tal: 'forinttal', ot: 'forintot', ra: 'forintra', 'ért': 'forintért', nyi: 'forintnyi', ban: 'forintban', 'ból': 'forintból' }[s]; }],
    [/\b(Ft|HUF)\b/g, 'forint'],
    [/\bpl\.\s*/g, 'például '],
    [/\bkb\.\s*/g, 'körülbelül '],
    [/\bstb\.?/g, 'és a többi'],
    [/\bill\.\s*/g, 'illetve '],
    [/\bmax\.\s*/g, 'legfeljebb '],
    [/\bmin\.\s*/g, 'legalább '],
    [/\bKft\.?/g, 'káefté'],
    [/\bZrt\.?/g, 'zéerté'],
    [/\bdb\b\.?/g, 'darab'],
    [/\bPDF\b/g, 'pédéef'],
    [/\bJPG\b/g, 'jotpégé'],
    [/\bPNG\b/g, 'péengé'],
    [/\bOCR\b/g, 'océer'],
    [/\bJSON\b/g, 'dzsészon'],
    [/\bCtrl\b/g, 'kontrol'],
    [/\bHU\/EN\b/g, 'magyar és angol'],
    [/\bVS\b/g, 'Value Stream'],
    [/(\d)\s?%/g, '$1 százalék'],
    [/%/g, ' százalék'],
    [/(\d),(\d+)/g, '$1 egész $2'],
    [/\s?→\s?/g, ' esetén '],
    [/\s?≈\s?/g, ' körülbelül '],
    [/\s?×\s?/g, ' szorozva '],
    [/\s?[−]\s?/g, ' mínusz '],
    [/(^|[\s(])[-–](?=\s?\d)\s?/g, '$1mínusz '],
    [/(^|[\s(])\+(?=\s?\d)\s?/g, '$1plusz '],
    [/\s=\s/g, ' egyenlő '],
    [/(\w)\+(\w)/g, '$1 plusz $2'],
    [/\s\/\s/g, ' vagy '],
    [/\s[–—]\s/g, ', '],
    [/[★✓]/g, ''],
    [/\.\s*\./g, '.']
  ];

  var EN = [
    [/\bSZJA\b/gi, 'personal income tax'],
    [/\bTB\b/g, 'social security'],
    [/\bKPI\b/g, 'K P I'],
    [/\b(HUF|Ft)\b/g, 'forints'],
    [/\be\.g\.\s*/g, 'for example '],
    [/\betc\.?/g, 'et cetera'],
    [/\bCtrl\b/g, 'control'],
    [/\bVS\b/g, 'Value Stream'],
    [/(\d)\s?%/g, '$1 percent'],
    [/%/g, ' percent'],
    [/\s?→\s?/g, ' gives '],
    [/\s?≈\s?/g, ' about '],
    [/\s?×\s?/g, ' times '],
    [/\s?[−]\s?/g, ' minus '],
    [/(^|[\s(])[-–](?=\s?\d)\s?/g, '$1minus '],
    [/(^|[\s(])\+(?=\s?\d)\s?/g, '$1plus '],
    [/\s=\s/g, ' equals '],
    [/(\w)\+(\w)/g, '$1 plus $2'],
    [/\s\/\s/g, ' or '],
    [/\s[–—]\s/g, ', '],
    [/[★✓]/g, '']
  ];

  function speechText(text, lang) {
    var s = String(text || '')
      .replace(/[  ]/g, ' ')
      // ezres tagolás összevonása, hogy egy számként mondja: 342 000 → 342000
      .replace(/(\d)[ .](?=\d{3}(?!\d))/g, '$1')
      .replace(/(\d)[ .](?=\d{3}(?!\d))/g, '$1');
    if (lang === 'en') s = s.replace(/(\d),(?=\d{3}(?!\d))/g, '$1');
    var rules = lang === 'en' ? EN : HU;
    rules.forEach(function (r) { s = s.replace(r[0], r[1]); });
    return s.replace(/\s{2,}/g, ' ').trim();
  }

  var api = { speechText: speechText };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.BerTukorSpeech = api;
})(this);
