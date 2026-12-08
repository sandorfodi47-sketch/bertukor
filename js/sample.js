/*
 * BérTükör – MINTAADAT. Kitalált számok, nem valódi bérpapír.
 * Valódi bérpapír-adat NEM kerülhet a git-repóba.
 */
(function (root) {
  'use strict';
  root.BerTukorSample = {
    period: '2026-10',
    isSample: true,
    work: { contractHours: 168, workedHours: 152, overtimeHours: 6, vacationDays: 1, sickDays: 1 },
    earnings: {
      base: 420000, overtime: 18000, afternoon: 21000, night: 0, otherAllowance: 6000,
      bonus: 30000, compensation: 5000,
      extra: [{ label: 'Távolléti díj (szabadság)', amount: 0 }]
    },
    deductions: {
      taxBaseAllowance: 0, szja: 75000,
      tbAllowance: 0, tb: 92500,
      extra: [{ label: 'Szakszervezeti tagdíj', amount: 2500 }]
    },
    bonus: { perfMonth: '2026-09', vs: [88, 92, 85], kpiOverride: null, absenceDays: 1, manualDue: null },
    payment: { travel: 12000, extra: [], actualTransfer: 342000 },
    note: ''
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
