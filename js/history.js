/*
 * BérTükör – előzmények: hónapról hónapra (utalás, nettó, bónusz járó vs. kifizetett).
 * Tiszta számítás, a megjelenítés az app.js-ben van.
 */
(function (root) {
  'use strict';

  /** Van-e a hónapban érdemi adat (üresen felvett hónap ne torzítsa a grafikont)? */
  function hasData(r) { return r.gross > 0 || r.net > 0 || r.actual !== null; }

  /**
   * months: { 'YYYY-MM': hónap }, Calc: BerTukorCalc
   * Vissza: időrendben [{ period, gross, net, transfer, actual, diff, rule, kpi, bonusDue, bonusPaid, bonusDiff, perfMonth, isSample }]
   */
  function rows(months, Calc) {
    return Object.keys(months || {}).sort().map(function (p) {
      var m = months[p], r = Calc.compute(m), b = r.bonus;
      var paid = m.earnings && typeof m.earnings.bonus === 'number' ? m.earnings.bonus : null;
      return {
        period: p, gross: r.gross, net: r.net, transfer: r.transferCalc, actual: r.actual, diff: r.diff,
        rule: b.rule, kpi: b.kpi === undefined ? null : b.kpi, bonusDue: b.due === undefined ? null : b.due, bonusPaid: paid,
        bonusDiff: b.due === null || b.due === undefined || paid === null ? null : paid - b.due,
        perfMonth: m.bonus ? m.bonus.perfMonth : null, isSample: !!m.isSample, empty: !hasData(r)
      };
    });
  }

  /** Összesítés a nem üres hónapokra. */
  function summary(list) {
    var xs = list.filter(function (x) { return !x.empty; });
    var sum = function (k) { return xs.reduce(function (s, x) { return s + (typeof x[k] === 'number' ? x[k] : 0); }, 0); };
    var withDiff = xs.filter(function (x) { return x.diff !== null && Math.abs(x.diff) > 1; });
    var bonusOff = xs.filter(function (x) { return x.bonusDiff !== null && Math.abs(x.bonusDiff) > 1; });
    return {
      months: xs.length,
      avgTransfer: xs.length ? Math.round(sum('transfer') / xs.length) : null,
      totalTransfer: sum('transfer'),
      totalBonusPaid: sum('bonusPaid'),
      bonusDiffTotal: bonusOff.reduce(function (s, x) { return s + x.bonusDiff; }, 0),
      transferDiffMonths: withDiff.length,
      bonusDiffMonths: bonusOff.length
    };
  }

  /**
   * Kitalált mintaelőzmény (5 hónap a minta előtt), hogy az Előzmények oldal üresen is bemutatható legyen.
   * Nem valódi adat; minden hónap isSample.
   */
  var PLAN = [
    // [eltolás hónapban, túlóra óra, délutáni pótlék, kifizetett bónusz, járó bónusz (kézi), utalási eltérés]
    [-5, 4, 19000, 25000, 25000, 0],
    [-4, 8, 22000, 37500, 37500, 0],
    [-3, 0, 20000, 31250, 31250, -1500],
    [-2, 10, 23000, 50000, 50000, 0],
    [-1, 6, 21000, 37500, 43750, 0]
  ];
  function shift(period, k) {
    var y = +period.slice(0, 4), mo = +period.slice(5, 7) - 1 + k;
    y += Math.floor(mo / 12); mo = ((mo % 12) + 12) % 12;
    return y + '-' + (mo < 9 ? '0' : '') + (mo + 1);
  }
  function sampleHistory(base, Calc) {
    var out = {};
    PLAN.forEach(function (p) {
      var m = JSON.parse(JSON.stringify(base));
      m.period = shift(base.period, p[0]);
      m.isSample = true;
      m.work.overtimeHours = p[1];
      m.earnings.overtime = p[1] * 3000;
      m.earnings.afternoon = p[2];
      m.earnings.bonus = p[3];
      m.bonus = { perfMonth: shift(m.period, -1), vs: [null, null, null], kpiOverride: null, absenceDays: 0, manualDue: p[4] };
      m.deductions.szja = null; m.deductions.tb = null;
      var r = Calc.compute(m);
      m.deductions.szja = r.szjaCalc; m.deductions.tb = r.tbCalc;
      m.payment.actualTransfer = Calc.compute(m).transferCalc + p[5];
      out[m.period] = m;
    });
    return out;
  }

  var api = { rows: rows, summary: summary, sampleHistory: sampleHistory, shift: shift };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.BerTukorHistory = api;
})(this);
