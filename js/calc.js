/*
 * BérTükör – egy hónap teljes elszámolásának kiszámítása (bruttó → nettó → utalás → ellenőrzés).
 */
(function (root) {
  'use strict';

  var Bonus = (typeof module !== 'undefined' && module.exports) ? require('./bonus.js') : root.BerTukorBonus;

  var SZJA_RATE = 0.15;
  var TB_RATE = 0.185;
  var TOLERANCE = 1; // Ft, kerekítés miatt

  var EARN_KEYS = ['base', 'overtime', 'afternoon', 'night', 'otherAllowance', 'bonus', 'compensation'];

  function n(v) { return (typeof v === 'number' && isFinite(v)) ? v : 0; }
  function has(v) { return typeof v === 'number' && isFinite(v); }
  function sumExtra(list) { return (list || []).reduce(function (s, r) { return s + n(r && r.amount); }, 0); }

  function check(calc, actual) {
    if (!has(calc) || !has(actual)) return { calc: has(calc) ? calc : null, actual: has(actual) ? actual : null, diff: null, status: 'missing' };
    var diff = actual - calc;
    return { calc: calc, actual: actual, diff: diff, status: Math.abs(diff) <= TOLERANCE ? 'ok' : 'bad' };
  }

  function compute(m) {
    var e = m.earnings || {}, d = m.deductions || {}, p = m.payment || {}, b = m.bonus || {};

    var gross = EARN_KEYS.reduce(function (s, k) { return s + n(e[k]); }, 0) + sumExtra(e.extra);

    var szjaCalc = Math.round(Math.max(0, gross - n(d.taxBaseAllowance)) * SZJA_RATE);
    var tbCalc = Math.max(0, Math.round(gross * TB_RATE) - n(d.tbAllowance));
    var szja = has(d.szja) ? d.szja : szjaCalc;
    var tb = has(d.tb) ? d.tb : tbCalc;
    var otherDed = sumExtra(d.extra);
    var dedTotal = szja + tb + otherDed;
    var net = gross - dedTotal;

    var reimb = n(p.travel) + sumExtra(p.extra);
    var transferCalc = net + reimb;
    var actual = has(p.actualTransfer) ? p.actualTransfer : null;

    var bonus = Bonus.calcBonus(b);

    return {
      gross: gross,
      szjaCalc: szjaCalc, tbCalc: tbCalc, szja: szja, tb: tb,
      otherDed: otherDed, dedTotal: dedTotal, net: net,
      reimb: reimb, transferCalc: transferCalc, actual: actual,
      diff: actual === null ? null : actual - transferCalc,
      bonus: bonus,
      checks: {
        bonus: check(bonus.due, has(e.bonus) ? e.bonus : null),
        szja: check(szjaCalc, has(d.szja) ? d.szja : null),
        tb: check(tbCalc, has(d.tb) ? d.tb : null),
        transfer: check(transferCalc, actual)
      }
    };
  }

  function emptyMonth(period) {
    return {
      period: period,
      work: { contractHours: null, workedHours: null, overtimeHours: null, vacationDays: null, sickDays: null },
      earnings: { base: null, overtime: null, afternoon: null, night: null, otherAllowance: null, bonus: null, compensation: null, extra: [] },
      deductions: { taxBaseAllowance: null, szja: null, tbAllowance: null, tb: null, extra: [] },
      bonus: { perfMonth: prevMonth(period), vs: [null, null, null], kpiOverride: null, absenceDays: null, manualDue: null },
      payment: { travel: null, extra: [], actualTransfer: null },
      note: ''
    };
  }

  function prevMonth(period) {
    var y = parseInt(period.slice(0, 4), 10), mo = parseInt(period.slice(5, 7), 10) - 1;
    if (mo === 0) { y -= 1; mo = 12; }
    return y + '-' + (mo < 10 ? '0' : '') + mo;
  }

  var api = { EARN_KEYS: EARN_KEYS, SZJA_RATE: SZJA_RATE, TB_RATE: TB_RATE, compute: compute, emptyMonth: emptyMonth, prevMonth: prevMonth };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.BerTukorCalc = api;
})(this);
