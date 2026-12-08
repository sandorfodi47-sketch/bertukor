/*
 * BérTükör – üzemi bónusz számítása
 * Szabályzat: 2026. szeptember 1-jétől érvényes.
 *  - Üzemi KPI 80% -> 25 000 Ft, 90% -> 37 500 Ft, 100% vagy felette -> 50 000 Ft (bruttó),
 *    a köztes értékek arányosak (lineáris: 1 250 Ft / százalékpont).
 *  - 80% alatt: 0 Ft  (FELTÉTELEZÉS – a szabályzat szövegével még ellenőrizni kell).
 *  - Igazolt hiányzás miatti csökkentés: napi 20%, 5 vagy több nap esetén 100%.
 *  - Üzemi KPI = a három Value Stream átlaga.
 * A régi (2026. júliusi–augusztusi) szabályzat még nem ismert: ott kézi megadás kell.
 */
(function (root) {
  'use strict';

  var NEW_RULE_FROM = '2026-09'; // teljesítési hónap (ÉÉÉÉ-HH), ettől érvényes az új szabályzat

  function isNum(v) {
    return typeof v === 'number' && isFinite(v);
  }

  /** Melyik szabályzat vonatkozik a teljesítési hónapra: 'new' | 'manual' */
  function ruleFor(perfMonth) {
    if (!perfMonth) return 'new';
    return perfMonth >= NEW_RULE_FROM ? 'new' : 'manual';
  }

  /** A három Value Stream átlaga; csak a kitöltött értékeket veszi figyelembe. */
  function plantKpi(vs) {
    var vals = (vs || []).filter(isNum);
    if (!vals.length) return null;
    var sum = vals.reduce(function (a, b) { return a + b; }, 0);
    return sum / vals.length;
  }

  /** Csökkentés előtti bónusz az üzemi KPI alapján (Ft, egészre kerekítve). */
  function bonusBase(kpi) {
    if (!isNum(kpi)) return null;
    if (kpi < 80) return 0;
    if (kpi >= 100) return 50000;
    return Math.round(25000 + (kpi - 80) * 1250);
  }

  /** Csökkentés aránya (0–1) az igazolt hiányzási napok alapján. */
  function absenceReduction(days) {
    var d = isNum(days) ? Math.max(0, Math.floor(days)) : 0;
    return (Math.min(d, 5) * 20) / 100;
  }

  /**
   * Teljes számítás.
   * input: { perfMonth, vs: [n,n,n], kpiOverride, absenceDays, manualDue }
   */
  function calcBonus(input) {
    input = input || {};
    var rule = ruleFor(input.perfMonth);
    var avg = plantKpi(input.vs);
    var kpi = isNum(input.kpiOverride) ? input.kpiOverride : avg;
    var reductionPct = absenceReduction(input.absenceDays);

    if (rule === 'manual') {
      var due = isNum(input.manualDue) ? input.manualDue : null;
      return { rule: rule, avg: avg, kpi: kpi, base: null, reductionPct: reductionPct,
               reductionAmt: null, due: due };
    }

    var base = bonusBase(kpi);
    if (base === null) {
      return { rule: rule, avg: avg, kpi: kpi, base: null, reductionPct: reductionPct,
               reductionAmt: null, due: null };
    }
    var reductionAmt = Math.round(base * reductionPct);
    return { rule: rule, avg: avg, kpi: kpi, base: base, reductionPct: reductionPct,
             reductionAmt: reductionAmt, due: base - reductionAmt };
  }

  var api = {
    NEW_RULE_FROM: NEW_RULE_FROM,
    ruleFor: ruleFor,
    plantKpi: plantKpi,
    bonusBase: bonusBase,
    absenceReduction: absenceReduction,
    calcBonus: calcBonus
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.BerTukorBonus = api;
})(this);
