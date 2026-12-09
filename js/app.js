/*
 * BérTükör – a felület: megjelenítés, beírás, hónapok kezelése, mentés.
 * Az adatok csak a böngésző localStorage-ában vannak; nincs hálózati forgalom.
 */
(function () {
  'use strict';

  var Calc = window.BerTukorCalc;
  var I18N = window.BerTukorI18n;
  var SAMPLE = window.BerTukorSample;
  var STORE = 'bertukor.v1';

  var db = load();
  var app = document.getElementById('app');

  // ---------- tárolás ----------
  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  function load() {
    try {
      var raw = localStorage.getItem(STORE);
      if (raw) {
        var d = JSON.parse(raw);
        if (d && d.months && Object.keys(d.months).length) return d;
      }
    } catch (e) { /* privát mód vagy tiltott tárhely: mintaadattal indulunk */ }
    var months = {};
    months[SAMPLE.period] = clone(SAMPLE);
    return { version: 1, lang: 'hu', current: SAMPLE.period, months: months };
  }

  function save() {
    try { localStorage.setItem(STORE, JSON.stringify(db)); } catch (e) { /* nincs tárhely */ }
  }

  function cur() { return db.months[db.current]; }

  // ---------- segédek ----------
  function t(key) {
    var v = I18N[db.lang][key];
    return v === undefined ? key : v;
  }
  function lbl(key) { var v = t(key); return Array.isArray(v) ? v[0] : v; }
  function help(key) { var v = t(key); return Array.isArray(v) ? v[1] : ''; }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function money(v) {
    if (v === null || v === undefined || !isFinite(v)) return '—';
    var s = new Intl.NumberFormat(db.lang === 'hu' ? 'hu-HU' : 'en-GB', { maximumFractionDigits: 0 }).format(Math.round(v));
    return s + ' ' + t('unit.ft');
  }
  function signed(v) {
    if (v === null || v === undefined) return '—';
    return (v > 0 ? '+' : '') + money(v);
  }
  function pct(v, digits) {
    if (v === null || v === undefined || !isFinite(v)) return '—';
    return new Intl.NumberFormat(db.lang === 'hu' ? 'hu-HU' : 'en-GB', { maximumFractionDigits: digits == null ? 2 : digits }).format(v) + ' %';
  }

  function getPath(obj, path) {
    return path.split('.').reduce(function (o, k) { return o == null ? undefined : o[k]; }, obj);
  }
  function setPath(obj, path, val) {
    var ks = path.split('.'), last = ks.pop();
    var o = ks.reduce(function (o, k) { return o[k]; }, obj);
    o[last] = val;
  }

  function monthName(p) {
    var d = new Date(parseInt(p.slice(0, 4), 10), parseInt(p.slice(5, 7), 10) - 1, 1);
    return new Intl.DateTimeFormat(db.lang === 'hu' ? 'hu-HU' : 'en-GB', { year: 'numeric', month: 'long' }).format(d);
  }

  // ---------- hangos magyarázat (a böngésző saját beszédmotorja, helyben) ----------
  var canSpeak = 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window;

  function speakBtn(key, out) {
    if (!canSpeak) return '';
    return '<button type="button" class="speak" data-speak="' + key + '"' + (out ? ' data-speak-out="' + out + '"' : '') +
      ' title="' + esc(t('speak')) + '" aria-label="' + esc(t('speak') + ': ' + lbl(key)) + '">' + ic('felolvasas') + '</button>';
  }

  /** Részcím felolvasó gombja: a cím és a magyarázat (az Ellenőrzésnél az eredmények is). */
  function sectionSpeakBtn(titleKey, introKey) {
    if (!canSpeak) return '';
    return '<button type="button" class="speak" data-speak-sec="' + titleKey + '" data-speak-intro="' + (introKey || '') + '"' +
      ' title="' + esc(t('speak')) + '" aria-label="' + esc(t('speak') + ': ' + lbl(titleKey)) + '">' + ic('felolvasas') + '</button>';
  }

  function sectionText(btn) {
    var title = lbl(btn.getAttribute('data-speak-sec')).replace(/^\d+\.\s*/, '');
    var introKey = btn.getAttribute('data-speak-intro');
    var intro = introKey ? (Array.isArray(t(introKey)) ? help(introKey) : t(introKey)) : '';
    var text = title + '. ' + intro;
    if (btn.getAttribute('data-speak-sec') === 'sec.check') {
      var r = Calc.compute(cur());
      ['bonus', 'szja', 'tb', 'transfer'].forEach(function (k) {
        var c = r.checks[k];
        text += ' ' + t('check.' + k) + ': ' + (c.status === 'ok' ? t('check.ok')
          : c.status === 'bad' ? t('check.bad') + ', ' + t('check.diff').toLowerCase() + ' ' + signed(c.diff) : t('check.missing')) + '.';
      });
    }
    return text;
  }

  function rowText(btn) {
    var key = btn.getAttribute('data-speak');
    var text = lbl(key) + '. ' + help(key);
    var row = btn.closest('.row, .hero');
    var input = row && row.querySelector('.val input');
    var out = row && (row.querySelector('.val output') || row.querySelector('output.big'));
    var value = input && input.value !== '' ? input.value + ' ' + (row.querySelector('.unit') || {}).textContent
      : out ? out.textContent : '';
    if (value && value !== '—') text += ' ' + t('speak.value') + ': ' + value + '.';
    return text;
  }

  function speak(btn) {
    var synth = window.speechSynthesis;
    if (synth.speaking) {
      synth.cancel();
      if (btn.classList.contains('on')) { btn.classList.remove('on'); return; }
    }
    app.querySelectorAll('button.speak.on').forEach(function (b) { b.classList.remove('on'); });
    var text = btn.hasAttribute('data-speak-sec') ? sectionText(btn) : rowText(btn);
    var u = new SpeechSynthesisUtterance(window.BerTukorSpeech.speechText(text, db.lang));
    u.lang = db.lang === 'hu' ? 'hu-HU' : 'en-GB';
    var voice = synth.getVoices().filter(function (v) { return v.lang && v.lang.toLowerCase().indexOf(db.lang) === 0; })[0];
    if (voice) u.voice = voice;
    u.onend = u.onerror = function () { btn.classList.remove('on'); };
    btn.classList.add('on');
    synth.speak(u);
  }

  // ---------- KPI-görbe (SVG) ----------
  function kpiChart(kpi) {
    var W = 560, H = 190, L = 58, R = 14, T = 14, B = 30;
    var x = function (k) { return L + (k - 60) / 60 * (W - L - R); };
    var y = function (v) { return T + (1 - v / 50000) * (H - T - B); };
    var pts = [];
    for (var k = 60; k <= 120; k += 0.5) pts.push(x(k).toFixed(1) + ',' + y(window.BerTukorBonus.bonusBase(k)).toFixed(1));
    var s = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(t('bonus.chart')) + '">';
    [0, 25000, 37500, 50000].forEach(function (v) {
      s += '<line class="grid" x1="' + L + '" x2="' + (W - R) + '" y1="' + y(v) + '" y2="' + y(v) + '"/>' +
        '<text x="' + (L - 8) + '" y="' + (y(v) + 4) + '" text-anchor="end">' + v.toLocaleString(db.lang === 'hu' ? 'hu-HU' : 'en-GB') + '</text>';
    });
    [60, 70, 80, 90, 100, 110, 120].forEach(function (k) {
      s += '<text x="' + x(k) + '" y="' + (H - 8) + '" text-anchor="middle">' + k + '%</text>';
    });
    s += '<polyline class="curve" points="' + pts.join(' ') + '"/>';
    if (kpi !== null && kpi !== undefined && isFinite(kpi)) {
      var kc = Math.max(60, Math.min(120, kpi));
      s += '<circle class="dot" r="7" cx="' + x(kc) + '" cy="' + y(window.BerTukorBonus.bonusBase(kpi)) + '"/>';
    }
    return s + '</svg>';
  }

  // ---------- építőelemek ----------
  var uid = 0;
  // ---------- ikonok (assets/icons, a Codex csomagja) ----------
  function ic(name) {
    return '<span class="ic" aria-hidden="true" style="--src:url(/bertukor/assets/icons/' + name + '.svg)"></span>';
  }
  var SECTION_ICONS = { 'sec.work': 'munkaido', 'sec.earn': 'kereset', 'sec.ded': 'levonas', 'sec.bonus': 'bonusz',
    'sec.pay': 'kifizetes', 'sec.check': 'ellenorzes' };
  var ROW_ICONS = { 'ded.szjaCalc': 'szja', 'ded.tbCalc': 'tb-jarulek', 'pay.travel': 'utazas', 'pay.actual': 'kifizetes',
    'bonus.avg': 'kpi', 'bonus.kpiOverride': 'kpi', 'bonus.absence': 'hianyzas', 'bonus.perfMonth': 'honap' };
  function rowIcon(key) { return ROW_ICONS[key] ? ic(ROW_ICONS[key]) : ''; }

  var THEME_KEY = 'bertukor.theme';
  function getTheme() {
    try { var v = localStorage.getItem(THEME_KEY); return v === 'light' || v === 'dark' ? v : 'system'; } catch (e) { return 'system'; }
  }
  function setTheme(v) {
    try { if (v === 'system') localStorage.removeItem(THEME_KEY); else localStorage.setItem(THEME_KEY, v); } catch (e) { /* nincs tárhely */ }
    if (v === 'system') document.documentElement.removeAttribute('data-theme');
    else document.documentElement.setAttribute('data-theme', v);
  }
  function brandName() {
    var name = t('app.title'), cut = db.lang === 'hu' ? 3 : 3;
    return '<span>' + esc(name.slice(0, cut)) + '<span class="accent">' + esc(name.slice(cut)) + '</span></span>';
  }
  function themeSwitch() {
    var curT = getTheme();
    return '<div class="themes no-print" role="group" aria-label="' + esc(t('theme')) + '">' +
      [['system', 'tema-rendszer'], ['light', 'tema-vilagos'], ['dark', 'tema-sotet']].map(function (o) {
        return '<button type="button" data-theme-set="' + o[0] + '" aria-pressed="' + (curT === o[0]) + '" title="' + esc(t('theme.' + o[0])) +
          '" aria-label="' + esc(t('theme.' + o[0])) + '">' + ic(o[1]) + '</button>';
      }).join('') + '</div>';
  }

  function inputRow(path, key, opts) {
    opts = opts || {};
    var id = 'f' + (++uid);
    var v = getPath(cur(), path);
    var unit = opts.unit ? t('unit.' + opts.unit) : t('unit.ft');
    var type = opts.type || 'number';
    var attrs = type === 'number' ? ' inputmode="decimal" step="any"' : '';
    return '<div class="row ' + (opts.cls || '') + '">' +
      '<div class="txt"><span class="lbl">' + rowIcon(key) + '<label for="' + id + '">' + esc(lbl(key)) + '</label>' + speakBtn(key) + '</span>' +
      '<span class="help">' + esc(help(key)) + '</span></div>' +
      '<div class="val"><input id="' + id + '" type="' + type + '"' + attrs + ' data-path="' + path + '" value="' + esc(v == null ? '' : v) + '">' +
      (type === 'number' ? '<span class="unit">' + esc(unit) + '</span>' : '') + '</div></div>';
  }

  function outRow(out, key, cls) {
    return '<div class="row out ' + (cls || '') + '"><div class="txt"><span class="lbl">' + rowIcon(key) + esc(lbl(key)) + speakBtn(key, out) + '</span>' +
      '<span class="help">' + esc(help(key)) + '</span></div><div class="val"><output data-out="' + out + '"></output></div></div>';
  }

  function extraRows(path, labelKey, cls) {
    var list = getPath(cur(), path) || [];
    var html = list.map(function (r, i) {
      return '<div class="row extra ' + cls + '">' +
        '<div class="txt"><input type="text" aria-label="' + esc(t('extra.label')) + '" placeholder="' + esc(t(labelKey)) + '" data-path="' + path + '.' + i + '.label" value="' + esc(r.label) + '">' +
        '<button type="button" class="del" data-del="' + path + '" data-i="' + i + '" title="' + esc(t('extra.remove')) + '" aria-label="' + esc(t('extra.remove')) + '">' + ic('torles') + '</button></div>' +
        '<div class="val"><input type="number" inputmode="decimal" step="any" aria-label="' + esc(t(labelKey)) + '" data-path="' + path + '.' + i + '.amount" value="' + esc(r.amount == null ? '' : r.amount) + '"><span class="unit">' + esc(t('unit.ft')) + '</span></div></div>';
    }).join('');
    return html + '<button type="button" class="add" data-add="' + path + '">' + ic('hozzaadas') + esc(t('extra.add').replace(/^\+\s*/, '')) + '</button>';
  }

  function section(titleKey, introKey, body, cls) {
    return '<section class="card ' + (cls || '') + '"><h2>' + (SECTION_ICONS[titleKey] ? ic(SECTION_ICONS[titleKey]) : '') + esc(t(titleKey)) +
      sectionSpeakBtn(titleKey, introKey) + '</h2>' +
      '<p class="intro">' + esc(t(introKey)) + '</p>' + body + '</section>';
  }

  // ---------- stílusok és oldalak ----------
  var STYLE_KEY = 'bertukor.style';
  var STYLES = ['E', 'A', 'B', 'C', 'D', 'classic'];
  function getStyle() {
    try { var v = localStorage.getItem(STYLE_KEY); return STYLES.indexOf(v) >= 0 ? v : 'E'; } catch (e) { return 'E'; }
  }
  function setStyle(v) {
    try { localStorage.setItem(STYLE_KEY, v); } catch (e) { /* nincs tárhely */ }
    document.documentElement.setAttribute('data-style', v);
  }
  var VIEWS = ['work', 'earn', 'ded', 'bonus', 'pay', 'check', 'history', 'note', 'settings'];
  function currentView() { var h = (location.hash || '').slice(1); return VIEWS.indexOf(h) >= 0 ? h : 'home'; }
  var navDepth = 0;
  function go(v) {
    if (v === 'home') { back(); return; }
    navDepth++;
    location.hash = v;
  }
  function back() {
    if (navDepth > 0) { navDepth--; history.back(); }
    else if (location.hash) { history.replaceState(null, '', location.pathname + location.search); render(); window.scrollTo(0, 0); }
  }
  window.addEventListener('hashchange', function () { sheet = null; render(); window.scrollTo(0, 0); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && sheet) { sheet = null; render(); } });

  function stripNo(s) { return String(s).replace(/^\d+\.\s*/, ''); }
  function catTitle(id) { return t('home.cat.' + id); }

  function monthOptions() {
    return Object.keys(db.months).sort().map(function (p) {
      return '<option value="' + p + '"' + (p === db.current ? ' selected' : '') + '>' + esc(monthName(p)) + (db.months[p].isSample ? ' ★' : '') + '</option>';
    }).join('');
  }
  function gearBtn() {
    return '<button type="button" class="iconbtn no-print" data-go="settings" title="' + esc(t('nav.settings')) + '" aria-label="' + esc(t('nav.settings')) + '">' + ic('beallitasok') + '</button>';
  }
  function logoH1() {
    return '<h1><img class="logo" src="assets/logo/bertukor-logo.svg" alt="">' + brandName() + '</h1>';
  }
  function sampleNote(m) { return m.isSample ? '<p class="sample">' + ic('info') + esc(t('app.sample')) + '</p>' : ''; }
  function undoBtn() {
    return db.history && db.history[db.current] && db.history[db.current].length
      ? '<button type="button" data-act="undo">' + ic('visszaallitas') + esc(t('ctl.undo')) + '</button>' : '';
  }
  function dataButtons() {
    return '<button type="button" data-act="export">' + ic('letoltes') + esc(t('ctl.export')) + '</button>' +
      '<button type="button" data-act="import">' + ic('feltoltes') + esc(t('ctl.import')) + '</button>' +
      '<button type="button" data-act="print">' + ic('nyomtatas') + esc(t('ctl.print')) + '</button>' +
      '<button type="button" data-act="reset">' + ic('visszaallitas') + esc(t('ctl.reset')) + '</button>' +
      '<button type="button" class="danger" data-act="deleteMonth">' + ic('torles') + esc(t('ctl.delete')) + '</button>' +
      '<input type="file" id="importFile" accept="application/json,.json" hidden>';
  }
  function newMonthField() {
    return '<label>' + esc(t('ctl.newMonth')) + '<span class="inline"><input type="month" id="newMonth"><button type="button" data-act="addMonth">' + ic('hozzaadas') + esc(t('ctl.add')) + '</button></span></label>';
  }

  function heroHtml() {
    return '<div class="hero">' +
        '<span class="lbl">' + esc(lbl('sum.due')) + speakBtn('sum.due', 'transferCalc') + '</span>' +
        '<output class="big" data-out="transferCalc"></output>' +
        '<span class="help">' + esc(help('sum.due')) + '</span>' +
        '<div class="sub">' +
          '<div><span class="lbl">' + esc(lbl('earn.gross')) + '</span><output data-out="gross"></output></div>' +
          '<div><span class="lbl">' + esc(lbl('ded.net')) + '</span><output data-out="net"></output></div>' +
          '<div title="' + esc(help('sum.paid')) + '"><span class="lbl">' + esc(lbl('sum.paid')) + '</span><output data-out="actual"></output></div>' +
          '<div title="' + esc(help('sum.diff')) + '"><span class="lbl">' + esc(lbl('sum.diff')) + '</span><output data-out="diff"></output></div>' +
        '</div>' +
        '<button type="button" class="copy no-print" data-act="copy">' + ic('masolas') + esc(t('ctl.copy')) + '</button>' +
      '</div>' +
      '<div class="split" data-out="split"></div>';
  }

  function sec(id) {
    var m = cur();
    switch (id) {
      case 'work': return section('sec.work', 'sec.work.intro',
        inputRow('work.contractHours', 'work.contractHours', { unit: 'h' }) +
        inputRow('work.workedHours', 'work.workedHours', { unit: 'h' }) +
        inputRow('work.overtimeHours', 'work.overtimeHours', { unit: 'h' }) +
        inputRow('work.vacationDays', 'work.vacationDays', { unit: 'day' }) +
        inputRow('work.sickDays', 'work.sickDays', { unit: 'day' }));
      case 'earn': return section('sec.earn', 'sec.earn.intro',
        Calc.EARN_KEYS.map(function (k) { return inputRow('earnings.' + k, 'earn.' + k, { cls: 'plus' }); }).join('') +
        extraRows('earnings.extra', 'earn.extra', 'plus') +
        outRow('gross', 'earn.gross', 'total plus'), 'earn');
      case 'ded': return section('sec.ded', 'sec.ded.intro',
        inputRow('deductions.taxBaseAllowance', 'ded.taxBaseAllowance', { cls: 'info' }) +
        outRow('szjaCalc', 'ded.szjaCalc', 'minus calc') +
        inputRow('deductions.szja', 'ded.szja', { cls: 'minus' }) +
        inputRow('deductions.tbAllowance', 'ded.tbAllowance', { cls: 'info' }) +
        outRow('tbCalc', 'ded.tbCalc', 'minus calc') +
        inputRow('deductions.tb', 'ded.tb', { cls: 'minus' }) +
        extraRows('deductions.extra', 'ded.extra', 'minus') +
        outRow('dedTotal', 'ded.total', 'total minus') +
        outRow('net', 'ded.net', 'total net'), 'ded');
      case 'bonus': return section('sec.bonus', 'sec.bonus.intro',
        inputRow('bonus.perfMonth', 'bonus.perfMonth', { type: 'month' }) +
        '<p class="rule" data-out="rule"></p>' +
        '<div data-show="new">' +
          inputRow('bonus.vs.0', 'bonus.vs1', { unit: 'pct' }) +
          inputRow('bonus.vs.1', 'bonus.vs2', { unit: 'pct' }) +
          inputRow('bonus.vs.2', 'bonus.vs3', { unit: 'pct' }) +
          outRow('kpiAvg', 'bonus.avg', 'calc') +
          inputRow('bonus.kpiOverride', 'bonus.kpiOverride', { unit: 'pct' }) +
          '<div class="slider"><input type="range" min="0" max="120" step="0.5" data-path="bonus.kpiOverride" aria-label="' + esc(lbl('bonus.kpiOverride')) + '"><output data-out="kpiUsed"></output></div>' +
          '<div class="kpichart" data-out="kpiChart"></div>' +
        '</div>' +
        inputRow('bonus.absenceDays', 'bonus.absence', { unit: 'day' }) +
        '<div data-show="manual">' + inputRow('bonus.manualDue', 'bonus.manualDue', { cls: 'plus' }) + '</div>' +
        '<div data-show="new">' +
          outRow('bonusBase', 'bonus.base', 'plus calc') +
          outRow('bonusReduction', 'bonus.reduction', 'minus calc') +
        '</div>' +
        outRow('bonusDue', 'bonus.due', 'total plus') +
        outRow('bonusNet', 'bonus.net', 'net calc') +
        outRow('bonusPaid', 'bonus.paid', 'plus') +
        '<div data-show="new"><p class="note">' + esc(t('bonus.below80')) + '</p>' +
        '<h3>' + esc(t('bonus.whatIf')) + '</h3><div class="whatif" data-out="whatIf"></div></div>', 'bonus');
      case 'pay': return section('sec.pay', 'sec.pay.intro',
        outRow('net', 'pay.net', 'net') +
        inputRow('payment.travel', 'pay.travel', { cls: 'plus' }) +
        extraRows('payment.extra', 'pay.extra', 'plus') +
        outRow('transferCalc', 'pay.transferCalc', 'total') +
        inputRow('payment.actualTransfer', 'pay.actual', { cls: 'paid' }));
      case 'check': return section('sec.check', 'sec.check.intro',
        '<div class="tablewrap"><table class="check"><thead><tr><th>' + esc(t('check.item')) + '</th><th>' + esc(t('check.calc')) + '</th><th>' +
        esc(t('check.actual')) + '</th><th>' + esc(t('check.diff')) + '</th><th></th></tr></thead><tbody data-out="checks"></tbody></table></div>');
      case 'history': return section('hist.title', 'hist.intro', historyBody(), 'history');
      case 'note': return '<section class="card"><label class="txt" for="note"><span class="lbl">' + ic('megjegyzes') + esc(lbl('note')) + sectionSpeakBtn('note', 'note') + '</span><span class="help">' + esc(help('note')) + '</span></label>' +
        '<textarea id="note" rows="3" data-path="note" data-kind="text">' + esc(m.note) + '</textarea></section>' +
        (m.source && m.source.lines ? '<section class="card"><details class="imp-raw"><summary>' + ic('berpapir-beolvasas') + ' ' + esc(t('src.title')) + ': ' + esc(m.source.fileName) +
        ' (' + esc(new Date(m.source.importedAt).toLocaleString(db.lang === 'hu' ? 'hu-HU' : 'en-GB')) + ')</summary>' +
        '<p class="note">' + esc(t('src.help')) + '</p><pre>' + esc(m.source.lines.join('\n')) + '</pre></details></section>' : '');
    }
    return '';
  }

  // ---------- előzmények (hónapról hónapra) ----------
  var H = window.BerTukorHistory;
  function histRows() { return H.rows(db.months, Calc).filter(function (x) { return !x.empty; }); }
  function shortMonth(p) {
    var d = new Date(+p.slice(0, 4), +p.slice(5, 7) - 1, 1);
    return new Intl.DateTimeFormat(db.lang === 'hu' ? 'hu-HU' : 'en-GB', { month: 'short' }).format(d).replace(/\.$/, '');
  }
  function compactFt(v) {
    if (v === null || v === undefined || !isFinite(v)) return '—';
    return new Intl.NumberFormat(db.lang === 'hu' ? 'hu-HU' : 'en-GB', { notation: 'compact', maximumFractionDigits: 1 }).format(v);
  }
  function niceMax(v) {
    if (!(v > 0)) return 1;
    var p = Math.pow(10, Math.floor(Math.log10(v))), f = v / p;
    return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
  }
  /** csak a felső sarkok kerekek (4 px), az alap egyenes – az oszlop a nullvonalon áll */
  function roundTop(x, y, w, h, r) {
    r = Math.min(r, w / 2, h);
    return 'M' + x + ',' + (y + h) + 'V' + (y + r) + 'Q' + x + ',' + y + ' ' + (x + r) + ',' + y + 'H' + (x + w - r) +
      'Q' + (x + w) + ',' + y + ' ' + (x + w) + ',' + (y + r) + 'V' + (y + h) + 'Z';
  }
  /**
   * Oszlopdiagram (1 vagy 2 sorozat, egy tengely). series: [{ name, cls, values }]
   * A tooltip-adatok a data-i oszlopindexen át a HIST_TIP tömbből jönnek.
   */
  var HIST_TIP = {};
  function barChart(id, width, cats, series, tipRows, aria) {
    var W = Math.max(260, width), Hh = 200, L = 46, R = 8, T = 22, B = 26;
    var max = niceMax(Math.max.apply(null, series.reduce(function (a, s) { return a.concat(s.values.map(function (v) { return v || 0; })); }, [1])));
    var n = cats.length, band = (W - L - R) / n, gap = 2;
    var bw = Math.min(30, (band * 0.62 - gap * (series.length - 1)) / series.length);
    var y = function (v) { return T + (Hh - T - B) * (1 - v / max); };
    var s = '<svg class="hchart" viewBox="0 0 ' + W + ' ' + Hh + '" width="' + W + '" height="' + Hh + '" role="img" aria-label="' + esc(aria) + '">';
    [0, 0.5, 1].forEach(function (k) {
      var v = max * k;
      s += '<line class="grid" x1="' + L + '" x2="' + (W - R) + '" y1="' + y(v) + '" y2="' + y(v) + '"/>' +
        '<text class="ax" x="' + (L - 6) + '" y="' + (y(v) + 4) + '" text-anchor="end">' + esc(compactFt(v)) + '</text>';
    });
    var every = n > 8 ? 2 : 1;
    cats.forEach(function (c, i) {
      var x0 = L + band * i, gx = x0 + (band - (bw * series.length + gap * (series.length - 1))) / 2;
      s += '<g class="hcol" data-chart="' + id + '" data-i="' + i + '" tabindex="0" role="listitem" aria-label="' + esc(tipRows[i].aria) + '">' +
        '<rect class="hit" x="' + x0 + '" y="' + T + '" width="' + band + '" height="' + (Hh - T - B) + '"/>';
      series.forEach(function (se, k) {
        var v = se.values[i];
        if (v === null || v === undefined || !(v > 0)) return;
        var bx = gx + k * (bw + gap);
        s += '<path class="bar ' + se.cls + '" d="' + roundTop(bx, y(v), bw, y(0) - y(v), 4) + '"/>';
        if (i === n - 1 && series.length === 1) s += '<text class="dl" x="' + (bx + bw / 2) + '" y="' + (y(v) - 5) + '" text-anchor="middle">' + esc(compactFt(v)) + '</text>';
      });
      s += '</g>';
      if (i % every === 0 || i === n - 1) s += '<text class="ax" x="' + (x0 + band / 2) + '" y="' + (Hh - 8) + '" text-anchor="middle">' + esc(shortMonth(c)) + '</text>';
    });
    s += '<line class="base" x1="' + L + '" x2="' + (W - R) + '" y1="' + y(0) + '" y2="' + y(0) + '"/></svg>';
    HIST_TIP[id] = tipRows;
    return s;
  }
  function legend(series) {
    return '<div class="hlegend">' + series.map(function (se) { return '<span><i class="key ' + se.cls + '"></i>' + esc(se.name) + '</span>'; }).join('') + '</div>';
  }

  function historyBody() {
    var list = histRows();
    var onlySample = Object.keys(db.months).every(function (p) { return db.months[p].isSample; });
    var h = '';
    if (list.length < 2) {
      h += '<p class="hempty">' + ic('info') + esc(t('hist.few')) + '</p>';
      if (onlySample) h += '<button type="button" class="primary" data-act="sampleHistory">' + ic('hozzaadas') + esc(t('hist.loadSample')) + '</button>';
      return h + (list.length ? histTable(list) : '');
    }
    var sm = H.summary(list);
    h += '<div class="hstats">' +
      '<div><span>' + esc(t('hist.avg')) + '</span><b class="num">' + esc(money(sm.avgTransfer)) + '</b><small>' + esc(t('hist.months').replace('{n}', sm.months)) + '</small></div>' +
      '<div><span>' + esc(t('hist.transferOff')) + '</span><b class="num">' + sm.transferDiffMonths + '</b>' + statusBadge(sm.transferDiffMonths) + '</div>' +
      '<div><span>' + esc(t('hist.bonusOff')) + '</span><b class="num">' + sm.bonusDiffMonths + '</b>' + statusBadge(sm.bonusDiffMonths) + '</div>' +
    '</div>';
    h += '<h3>' + esc(t('hist.c1')) + '</h3><p class="intro">' + esc(t('hist.c1.help')) + '</p><div class="chartbox" data-hchart="transfer"></div>';
    h += '<h3>' + esc(t('hist.c2')) + '</h3><p class="intro">' + esc(t('hist.c2.help')) + '</p>' +
      legend([{ name: t('hist.due'), cls: 's1' }, { name: t('hist.paid'), cls: 's2' }]) + '<div class="chartbox" data-hchart="bonus"></div>';
    h += '<h3>' + esc(t('hist.table')) + '</h3>' + histTable(list);
    return h;
  }
  function statusBadge(n) {
    return n ? '<span class="badge bad">' + ic('elteres') + esc(t('check.bad')) + '</span>' : '<span class="badge good">' + ic('ellenorzes') + esc(t('check.ok')) + '</span>';
  }
  function histTable(list) {
    return '<div class="tablewrap"><table class="check htable"><thead><tr><th>' + esc(t('hist.col.month')) + '</th><th>' + esc(lbl('sum.due')) + '</th><th>' +
      esc(lbl('sum.paid')) + '</th><th>' + esc(lbl('sum.diff')) + '</th><th>KPI</th><th>' + esc(t('hist.due')) + '</th><th>' + esc(t('hist.paid')) + '</th></tr></thead><tbody>' +
      list.slice().reverse().map(function (x) {
        var d = x.diff === null ? '—' : Math.abs(x.diff) <= 1 ? '<span class="badge good">' + ic('ellenorzes') + '0</span>' : '<span class="badge bad">' + ic('elteres') + esc(signed(x.diff)) + '</span>';
        var bd = x.bonusDiff !== null && Math.abs(x.bonusDiff) > 1 ? ' <small class="' + (x.bonusDiff < 0 ? 'neg' : 'pos') + '">(' + esc(signed(x.bonusDiff)) + ')</small>' : '';
        return '<tr><td><button type="button" class="linkbtn" data-month-go="' + x.period + '">' + esc(monthName(x.period)) + (x.isSample ? ' ★' : '') + '</button></td>' +
          '<td>' + esc(money(x.transfer)) + '</td><td>' + esc(x.actual === null ? '—' : money(x.actual)) + '</td><td>' + d + '</td>' +
          '<td>' + esc(x.rule === 'manual' ? t('hist.manual') : pct(x.kpi, 1)) + '</td><td>' + esc(money(x.bonusDue)) + '</td><td>' + esc(money(x.bonusPaid)) + bd + '</td></tr>';
      }).join('') + '</tbody></table></div>';
  }
  function drawHistory() {
    var list = histRows();
    var b1 = app.querySelector('[data-hchart="transfer"]'), b2 = app.querySelector('[data-hchart="bonus"]');
    if (!b1 && !b2) return;
    var cats = list.map(function (x) { return x.period; });
    if (b1) b1.innerHTML = barChart('transfer', b1.clientWidth, cats, [{ name: t('hist.due'), cls: 's1', values: list.map(function (x) { return x.transfer; }) }],
      list.map(function (x) {
        var rows = [[lbl('sum.due'), money(x.transfer)], [lbl('sum.paid'), x.actual === null ? '—' : money(x.actual)]];
        if (x.diff !== null) rows.push([lbl('sum.diff'), signed(x.diff)]);
        return { title: monthName(x.period), rows: rows, aria: monthName(x.period) + ': ' + rows.map(function (r) { return r[0] + ' ' + r[1]; }).join(', ') };
      }), t('hist.c1')) + '<div class="charttip" hidden></div>';
    if (b2) b2.innerHTML = barChart('bonus', b2.clientWidth, cats, [
      { name: t('hist.due'), cls: 's1', values: list.map(function (x) { return x.bonusDue; }) },
      { name: t('hist.paid'), cls: 's2', values: list.map(function (x) { return x.bonusPaid; }) }],
      list.map(function (x) {
        var rows = [[t('hist.due'), money(x.bonusDue)], [t('hist.paid'), money(x.bonusPaid)]];
        if (x.bonusDiff !== null) rows.push([lbl('sum.diff'), signed(x.bonusDiff)]);
        rows.push(['KPI', x.rule === 'manual' ? t('hist.manual') : pct(x.kpi, 1)]);
        return { title: monthName(x.period), rows: rows, keys: ['s1', 's2'], aria: monthName(x.period) + ': ' + rows.map(function (r) { return r[0] + ' ' + r[1]; }).join(', ') };
      }), t('hist.c2')) + '<div class="charttip" hidden></div>';
  }
  function showTip(g) {
    var box = g.closest('.chartbox'), tip = box && box.querySelector('.charttip');
    if (!tip) return;
    var d = HIST_TIP[g.getAttribute('data-chart')][+g.getAttribute('data-i')];
    tip.textContent = '';
    var hd = document.createElement('b'); hd.textContent = d.title; tip.appendChild(hd);
    d.rows.forEach(function (r, k) {
      var row = document.createElement('div');
      if (d.keys && d.keys[k]) { var key = document.createElement('i'); key.className = 'key line ' + d.keys[k]; row.appendChild(key); }
      var v = document.createElement('strong'); v.textContent = r[1];
      var l = document.createElement('span'); l.textContent = ' ' + r[0];
      row.appendChild(v); row.appendChild(l); tip.appendChild(row);
    });
    tip.hidden = false;
    var br = box.getBoundingClientRect(), gr = g.getBoundingClientRect();
    var x = gr.left - br.left + gr.width / 2, tw = tip.offsetWidth;
    tip.style.left = Math.max(0, Math.min(br.width - tw, x - tw / 2)) + 'px';
    tip.style.top = '4px';
    app.querySelectorAll('.hcol.on').forEach(function (o) { o.classList.remove('on'); });
    g.classList.add('on');
  }
  function hideTips() {
    app.querySelectorAll('.charttip').forEach(function (tp) { tp.hidden = true; });
    app.querySelectorAll('.hcol.on').forEach(function (o) { o.classList.remove('on'); });
  }
  app.addEventListener('pointerover', function (e) { var g = e.target.closest && e.target.closest('.hcol'); if (g) showTip(g); });
  app.addEventListener('pointerleave', hideTips, true);
  app.addEventListener('focusin', function (e) { var g = e.target.closest && e.target.closest('.hcol'); if (g) showTip(g); });
  app.addEventListener('focusout', function (e) { if (e.target.closest && e.target.closest('.hcol')) hideTips(); });
  var rsz;
  window.addEventListener('resize', function () { clearTimeout(rsz); rsz = setTimeout(drawHistory, 150); });

  // ---------- banki felépítés: nyitóképernyő, profil, alsó lapok, főoldal ----------
  var PUBLIC_URL = 'https://sandorfodi47-sketch.github.io/bertukor/';
  var ISSUES_URL = 'https://github.com/sandorfodi47-sketch/bertukor/issues/new';
  var APP_VERSION = '0.7.1';
  var sheet = null; // nyitott alsó lap: help | calc | more | qr | info | rates | legal | privacy | about
  function profile() { db.profile = db.profile || { name: '', photo: null }; return db.profile; }
  function ui() { db.ui = db.ui || { hideBalance: false, welcome: true }; return db.ui; }
  function loggedIn() { try { return sessionStorage.getItem('bertukor.in') === '1'; } catch (e) { return true; } }
  function setLoggedIn(v) { try { if (v) sessionStorage.setItem('bertukor.in', '1'); else sessionStorage.removeItem('bertukor.in'); } catch (e) { /* nincs tárhely */ } }
  function showWelcome() { return ui().welcome !== false && !loggedIn(); }
  function initials(name) {
    return String(name || '').trim().split(/\s+/).filter(Boolean).slice(0, 2).map(function (w) { return w.charAt(0).toUpperCase(); }).join('');
  }
  function avatar(cls) {
    var p = profile();
    if (p.photo) return '<img class="avatar ' + (cls || '') + '" src="' + esc(p.photo) + '" alt="">';
    var ini = initials(p.name);
    return '<span class="avatar ini ' + (cls || '') + '" aria-hidden="true">' + (ini ? esc(ini) : ic('felhasznalo')) + '</span>';
  }
  function firstName() {
    var n = String(profile().name || '').trim().split(/\s+/);
    if (!n[0]) return '';
    return db.lang === 'hu' ? (n[1] || n[0]) : n[0]; // magyar névsorrend: vezetéknév keresztnév
  }
  var EYE = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
  var EYE_OFF = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 3l18 18M10.6 5.1A10.8 10.8 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.2 4M6.6 6.6A17 17 0 0 0 2 12s3.6 7 10 7a9.8 9.8 0 0 0 4.4-1"/></svg>';

  function qrSvg(url, cell) {
    if (typeof window.qrcode !== 'function') return '';
    var q = window.qrcode(0, 'M'); q.addData(url); q.make();
    return q.createSvgTag({ cellSize: cell || 4, margin: 2, scalable: true });
  }
  function shareUrl() { return /^(127\.0\.0\.1|localhost)$/.test(location.hostname) ? PUBLIC_URL : location.origin + location.pathname; }
  function updatedAt(m) {
    var d = m.source && m.source.importedAt ? new Date(m.source.importedAt) : (m.updatedAt ? new Date(m.updatedAt) : null);
    return d ? d.toLocaleString(db.lang === 'hu' ? 'hu-HU' : 'en-GB', { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : t('w.sampleData');
  }

  function welcomeHtml() {
    var m = cur(), r = Calc.compute(m), hide = ui().hideBalance, p = profile();
    return '<div class="welcome">' +
      '<div class="w-top"><img class="logo" src="assets/logo/bertukor-logo.svg" alt="">' + brandName() + '</div>' +
      '<div class="w-avatar">' + avatar('xl') + '</div>' +
      '<h1 class="w-name">' + esc(p.name || t('w.noname')) + '</h1>' +
      (p.name ? '' : '<p class="w-hint">' + esc(t('w.nameHint')) + '</p>') +
      '<button type="button" class="primary w-login" data-act="login">' + ic('bejelentkezes') + esc(t('w.login')) + '</button>' +
      '<button type="button" class="w-qr" data-sheet="qr"><span class="qrmini" aria-hidden="true">' + qrSvg(shareUrl(), 2) + '</span>' +
        '<span><b>' + esc(t('w.qr')) + '</b><small>' + esc(t('w.qrSub')) + '</small></span></button>' +
      '<div class="w-bal"><div><span>' + esc(lbl('sum.due')) + ' · ' + esc(monthName(m.period)) + (m.isSample ? ' ★' : '') + '</span>' +
        '<b class="num">' + (hide ? '••• ••• ' + esc(t('unit.ft')) : esc(money(r.transferCalc))) + '</b>' +
        '<small>' + esc(t('w.updated')) + ': ' + esc(updatedAt(m)) + '</small></div>' +
        '<button type="button" class="iconbtn" data-act="toggleBal" aria-pressed="' + hide + '" title="' + esc(t(hide ? 'w.show' : 'w.hide')) + '" aria-label="' + esc(t(hide ? 'w.show' : 'w.hide')) + '">' + (hide ? EYE_OFF : EYE) + '</button></div>' +
      '<nav class="w-bottom">' +
        '<button type="button" data-sheet="help">' + ic('info') + '<span>' + esc(t('w.help')) + '</span></button>' +
        '<button type="button" data-sheet="calc">' + ic('kpi') + '<span>' + esc(t('w.calc')) + '</span></button>' +
        '<button type="button" data-sheet="more">' + ic('beallitasok') + '<span>' + esc(t('w.more')) + '</span></button>' +
      '</nav></div>';
  }

  function sheetItem(attr, icon, title, sub) {
    return '<button type="button" class="sh-item" ' + attr + '>' + ic(icon) + '<span><b>' + esc(title) + '</b>' + (sub ? '<small>' + esc(sub) + '</small>' : '') + '</span><span class="chev">›</span></button>';
  }
  function sheetLink(href, icon, title, sub) {
    return '<a class="sh-item" href="' + href + '" target="_blank" rel="noopener">' + ic(icon) + '<span><b>' + esc(title) + '</b>' + (sub ? '<small>' + esc(sub) + '</small>' : '') + '</span><span class="chev">↗</span></a>';
  }
  function sheetSoon(icon, title) {
    return '<div class="sh-item soon">' + ic(icon) + '<span><b>' + esc(title) + '</b><small>' + esc(t('sh.soon')) + '</small></span></div>';
  }
  function sheetHtml() {
    if (!sheet) return '';
    var body = '', title = '';
    switch (sheet) {
      case 'help':
        title = t('w.help');
        body = sheetLink(ISSUES_URL, 'elteres', t('sh.bug'), t('sh.bugSub')) +
          sheetLink(ISSUES_URL, 'megjegyzes', t('sh.write'), t('sh.writeSub')) +
          sheetItem('data-sheet="info"', 'szabalyzat', t('sh.info'), t('sh.infoSub')) +
          sheetSoon('felolvasas', t('sh.videos')) + sheetSoon('felhasznalo', 'Facebook');
        break;
      case 'info':
        title = t('sh.info');
        body = '<dl class="gloss">' + ['bruttó', 'nettó', 'szja', 'tb', 'tárgyhó', 'bónusz', 'térítés', 'eltérés'].map(function (k, i) {
          return '<dt>' + esc(t('gl.' + i + '.t')) + '</dt><dd>' + esc(t('gl.' + i + '.d')) + '</dd>';
        }).join('') + '</dl>';
        break;
      case 'calc':
        title = t('w.calc');
        body = '<p class="intro">' + esc(t('calc.intro')) + '</p>' +
          '<label class="calc-in">' + esc(t('calc.gross')) + '<span class="inline"><input type="number" inputmode="numeric" id="calcGross" value="' + esc(Calc.compute(cur()).gross || 400000) + '"><span class="unit">' + esc(t('unit.ft')) + '</span></span></label>' +
          '<div class="calc-out" data-out="calc"></div><p class="note">' + esc(t('calc.note')) + '</p>';
        break;
      case 'more':
        title = t('w.more');
        body = sheetItem('data-sheet="rates"', 'szja', t('sh.rates'), t('sh.ratesSub')) +
          sheetItem('data-sheet="legal"', 'szabalyzat', t('sh.legal')) +
          sheetItem('data-sheet="privacy"', 'adatvedelem', t('sh.privacy')) +
          sheetItem('data-sheet="about"', 'info', t('sh.about'), 'BérTükör ' + APP_VERSION) +
          sheetItem('data-act="lang"', 'nyelv', db.lang === 'hu' ? 'Change to English' : 'Váltás magyarra') +
          (loggedIn() || ui().welcome === false ? sheetItem('data-go="settings"', 'beallitasok', t('nav.settings')) : '');
        break;
      case 'rates':
        title = t('sh.rates');
        body = '<table class="check rates"><tbody>' +
          '<tr><td>' + esc(t('rt.szja')) + '</td><td class="num">15 %</td></tr>' +
          '<tr><td>' + esc(t('rt.tb')) + '</td><td class="num">18,5 %</td></tr>' +
          '<tr><td>' + esc(t('rt.min')) + '</td><td class="num">' + esc(money(322800)) + '</td></tr>' +
          '<tr><td>' + esc(t('rt.gar')) + '</td><td class="num">' + esc(money(373200)) + '</td></tr>' +
          '</tbody></table><p class="note">' + esc(t('rt.src')) + '</p>';
        break;
      case 'legal': title = t('sh.legal'); body = '<p>' + esc(t('sh.legalText')) + '</p>'; break;
      case 'privacy': title = t('sh.privacy'); body = '<p>' + esc(t('sh.privacyText')) + '</p>'; break;
      case 'about':
        title = t('sh.about');
        body = '<div class="about-app"><img class="logo" src="assets/logo/bertukor-logo.svg" alt=""><b>BérTükör ' + APP_VERSION + '</b><p>' + esc(t('app.tagline')) + '</p></div>' +
          '<p class="note">' + esc(t('sh.aboutText')) + '</p><p class="note">pdf.js, Tesseract.js (Apache-2.0) · qrcode-generator (MIT)</p>';
        break;
      case 'qr':
        title = t('w.qr');
        body = '<div class="qrbig">' + qrSvg(shareUrl(), 6) + '</div><p class="intro center">' + esc(t('sh.qrText')) + '</p>' +
          '<p class="qrurl">' + esc(shareUrl()) + '</p><button type="button" class="primary wide" data-act="copyLink">' + ic('masolas') + esc(t('sh.copyLink')) + '</button>';
        break;
    }
    var back = /^(info)$/.test(sheet) ? 'help' : /^(rates|legal|privacy|about)$/.test(sheet) ? 'more' : '';
    return '<div class="sheet-bg" data-sheet-close></div><div class="sheet" role="dialog" aria-modal="true" aria-label="' + esc(title) + '">' +
      '<div class="sh-grip" aria-hidden="true"></div><div class="sh-head">' +
      (back ? '<button type="button" class="backbtn" data-sheet="' + back + '">‹ ' + esc(t('nav.back')) + '</button>' : '') +
      '<h2>' + esc(title) + '</h2><button type="button" class="iconbtn sh-x" data-sheet-close aria-label="' + esc(t('imp.close')) + '">✕</button></div>' +
      '<div class="sh-body">' + body + '</div></div>';
  }
  function updateCalc() {
    var inp = document.getElementById('calcGross'), out = app.querySelector('[data-out="calc"]');
    if (!inp || !out) return;
    var g = Math.max(0, Number(inp.value) || 0), szja = Math.round(g * Calc.SZJA_RATE), tb = Math.round(g * Calc.TB_RATE);
    out.innerHTML = '<div><span>' + esc(t('split.szja')) + '</span><b class="num minus">− ' + esc(money(szja)) + '</b></div>' +
      '<div><span>' + esc(t('split.tb')) + '</span><b class="num minus">− ' + esc(money(tb)) + '</b></div>' +
      '<div class="tot"><span>' + esc(lbl('ded.net')) + '</span><b class="num plus">' + esc(money(g - szja - tb)) + '</b></div>';
  }

  // ---- főoldal (E: banki) ----
  function ytd(m) {
    var y = m.period.slice(0, 4);
    var xs = H.rows(db.months, Calc).filter(function (x) { return !x.empty && x.period.slice(0, 4) === y && x.period <= m.period; });
    var s = { n: xs.length, year: y, gross: 0, ded: 0, net: 0, bonus: 0 };
    xs.forEach(function (x) { s.gross += x.gross; s.net += x.net; s.ded += x.gross - x.net; s.bonus += x.bonusPaid || 0; });
    return s;
  }
  function homeE(m, r) {
    var y = ytd(m), chk = cats(m, r)[5];
    var st = r.diff === null ? '<span class="badge none">' + esc(t('sum.none')) + '</span>'
      : Math.abs(r.diff) <= 1 ? '<span class="badge good">' + ic('ellenorzes') + esc(t('home.arrived')) + '</span>'
      : '<span class="badge bad">' + ic('elteres') + esc(lbl('sum.diff')) + ': ' + esc(signed(r.diff)) + '</span>';
    var quick = [['act="scan"', 'berpapir-beolvasas', t('tab.scan')], ['go="earn"', 'kereset', catTitle('earn')], ['go="ded"', 'levonas', catTitle('ded')],
      ['go="bonus"', 'bonusz', catTitle('bonus')], ['go="check"', chk.bad ? 'elteres' : 'ellenorzes', catTitle('check')]];
    var recent = H.rows(db.months, Calc).filter(function (x) { return !x.empty; }).reverse().slice(0, 4);
    return '<div class="ecard emain"><div class="ec-h"><span>' + esc(t('e.current')) + '</span><span class="cap">' + esc(monthName(m.period)) + '</span></div>' +
        '<b class="big num">' + esc(money(r.transferCalc)) + '</b><span class="ec-sub">' + esc(lbl('sum.due')) + '</span>' + st +
        '<div class="ec-row"><div><span>' + esc(lbl('earn.gross')) + '</span><b class="num">' + esc(money(r.gross)) + '</b></div>' +
        '<div><span>' + esc(catTitle('ded')) + '</span><b class="num minus">− ' + esc(money(r.dedTotal)) + '</b></div>' +
        '<div><span>' + esc(lbl('ded.net')) + '</span><b class="num">' + esc(money(r.net)) + '</b></div></div>' +
        '<button type="button" class="ec-more" data-go="pay">' + esc(t('e.details')) + ' ›</button></div>' +
      '<div class="quick">' + quick.map(function (q) {
        return '<button type="button" data-' + q[0] + '><span class="qi">' + ic(q[1]) + '</span><span>' + esc(q[2]) + '</span></button>';
      }).join('') + '</div>' +
      '<div class="ecard"><div class="ec-h"><b>' + esc(t('e.ytd').replace('{y}', y.year)) + '</b><button type="button" class="ec-link" data-go="history">' + esc(catTitle('history')) + ' ›</button></div>' +
        '<div class="ytd"><div><span>' + esc(lbl('earn.gross')) + '</span><b class="num">' + esc(money(y.gross)) + '</b></div>' +
        '<div><span>' + esc(t('e.taxes')) + '</span><b class="num minus">− ' + esc(money(y.ded)) + '</b></div>' +
        '<div><span>' + esc(lbl('ded.net')) + '</span><b class="num plus">' + esc(money(y.net)) + '</b></div>' +
        '<div><span>' + esc(t('e.bonusPaid')) + '</span><b class="num">' + esc(money(y.bonus)) + '</b></div></div>' +
        '<small class="muted">' + esc(t('hist.months').replace('{n}', y.n)) + '</small></div>' +
      '<h3 class="e-h3">' + esc(t('e.recent')) + '</h3><div class="ecard txlist">' + recent.map(function (x) {
        var ok = x.diff === null ? null : Math.abs(x.diff) <= 1;
        return '<button type="button" class="tx" data-month-go="' + x.period + '"' + (x.period === m.period ? ' aria-current="true"' : '') + '>' +
          '<span class="txi ' + (ok === false ? 'bad' : 'good') + '">' + ic(ok === false ? 'elteres' : 'kifizetes') + '</span>' +
          '<span><b class="cap">' + esc(monthName(x.period)) + (x.isSample ? ' ★' : '') + '</b><small>' + esc(ok === null ? t('sum.none') : ok ? t('home.arrived') : lbl('sum.diff') + ': ' + signed(x.diff)) + '</small></span>' +
          '<b class="num">' + esc(money(x.transfer)) + '</b></button>';
      }).join('') + '</div>';
  }
  function tabBarE(v) {
    var tabs = [['home', 'kifizetes', t('tab.home')], ['scan', 'berpapir-beolvasas', t('tab.scan')], ['earn', 'kereset', catTitle('earn')],
      ['ded', 'levonas', catTitle('ded')], ['bonus', 'bonusz', catTitle('bonus')], ['history', 'honap', catTitle('history')],
      ['check', 'ellenorzes', catTitle('check')], ['settings', 'beallitasok', t('w.more')]];
    return '<nav class="tabbar scroll no-print">' + tabs.map(function (b) {
      var attr = b[0] === 'scan' ? 'data-act="scan"' : 'data-tab="' + b[0] + '"';
      return '<button type="button" ' + attr + (v === b[0] ? ' aria-current="page"' : '') + '>' + ic(b[1]) + '<span>' + esc(b[2]) + '</span></button>';
    }).join('') + '</nav>';
  }
  function eTop() {
    var fn = firstName();
    return '<header class="etop"><button type="button" class="eav" data-go="settings" aria-label="' + esc(t('set.profile')) + '">' + avatar('sm') + '</button>' +
      '<div class="eh"><small>' + esc(t('home.greet').replace('!', ',')) + '</small><b>' + esc(fn || t('w.noname')) + '</b></div>' +
      '<label class="monthsel" title="' + esc(t('ctl.month')) + '">' + ic('honap') + '<select data-act="month" aria-label="' + esc(t('ctl.month')) + '">' + monthOptions() + '</select></label></header>';
  }
  function profileSettings() {
    var p = profile();
    return '<h3>' + esc(t('set.profile')) + '</h3><div class="prof">' + avatar('lg') +
      '<div class="prof-f"><label>' + esc(t('set.name')) + '<input type="text" data-profile="name" autocomplete="name" value="' + esc(p.name) + '" placeholder="' + esc(t('set.namePh')) + '"></label>' +
      '<div class="btns"><button type="button" data-act="photo">' + ic('feltoltes') + esc(t('set.photo')) + '</button>' +
      (p.photo ? '<button type="button" class="danger" data-act="photoDel">' + ic('torles') + esc(t('set.photoDel')) + '</button>' : '') +
      '<input type="file" id="photoFile" accept="image/*" hidden></div></div></div>' +
      '<p class="note">' + esc(t('set.profileNote')) + '</p>' +
      '<label class="chk"><input type="checkbox" data-ui="welcome"' + (ui().welcome !== false ? ' checked' : '') + '> ' + esc(t('set.welcome')) + '</label>' +
      (ui().welcome !== false ? '<button type="button" data-act="logout">' + ic('bejelentkezes') + esc(t('set.logout')) + '</button>' : '');
  }
  function setPhoto(file) {
    var fr = new FileReader();
    fr.onload = function () {
      var img = new Image();
      img.onload = function () {
        var S = 256, c = document.createElement('canvas'); c.width = S; c.height = S;
        var k = Math.max(S / img.width, S / img.height), w = img.width * k, h = img.height * k;
        c.getContext('2d').drawImage(img, (S - w) / 2, (S - h) / 2, w, h);
        profile().photo = c.toDataURL('image/jpeg', 0.85); save(); render();
      };
      img.src = fr.result;
    };
    fr.readAsDataURL(file);
  }

  // ---------- klasszikus: minden egy oldalon ----------
  function classicHtml(m) {
    return '<header class="top">' +
        '<div class="brand">' + logoH1() + '<p>' + esc(t('app.tagline')) + '</p></div>' +
        '<div class="top-right">' + themeSwitch() +
          '<button type="button" class="lang" data-act="lang">' + ic('nyelv') + esc(t('ctl.lang')) + '</button>' + gearBtn() + '</div>' +
      '</header>' +
      '<p class="privacy">' + ic('adatvedelem') + esc(t('app.privacy')) + '</p>' +
      '<div class="controls no-print">' +
        '<label>' + esc(t('ctl.month')) + '<select data-act="month">' + monthOptions() + '</select></label>' +
        newMonthField() +
        '<div class="btns">' +
          '<button type="button" class="primary" data-act="scan">' + ic('berpapir-beolvasas') + esc(t('ctl.scan')) + '</button>' +
          undoBtn() + dataButtons() +
        '</div>' +
      '</div>' +
      sampleNote(m) +
      '<h2 class="period">' + esc(monthName(m.period)) + '</h2>' +
      heroHtml() + sec('work') + sec('earn') + sec('ded') + sec('bonus') + sec('pay') + sec('check') + sec('history') + sec('note') +
      '<footer>' + esc(t('app.footer')) + '</footer>';
  }

  // ---------- lapozós stílusok ----------
  function pagedTop() {
    return '<header class="ptop">' + logoH1() +
      '<div class="ptop-r"><label class="monthsel" title="' + esc(t('ctl.month')) + '">' + ic('honap') +
        '<select data-act="month" aria-label="' + esc(t('ctl.month')) + '">' + monthOptions() + '</select></label>' + gearBtn() + '</div></header>';
  }
  function backBar(title, icon) {
    return '<div class="backbar no-print"><button type="button" class="backbtn" data-back>‹ ' + esc(t('nav.back')) + '</button>' +
      '<h2>' + (icon ? ic(icon) : '') + esc(title) + '</h2></div>';
  }

  function cats(m, r) {
    var bad = ['bonus', 'szja', 'tb', 'transfer'].filter(function (k) { return r.checks[k].status === 'bad'; }).length;
    var wh = m.work.workedHours;
    return [
      { id: 'work', ic: 'munkaido', c: 'n', val: wh == null ? '—' : wh + ' ' + t('unit.h'),
        sub: (m.work.overtimeHours || 0) + ' ' + t('unit.h') + ' ' + lbl('work.overtimeHours').toLowerCase() },
      { id: 'earn', ic: 'kereset', c: 'g', val: money(r.gross), sign: 'plus', sub: t('home.sub.earn') },
      { id: 'ded', ic: 'levonas', c: 'r', val: '− ' + money(r.dedTotal), sign: 'minus', sub: t('home.sub.ded') },
      { id: 'bonus', ic: 'bonusz', c: 'a', val: money(m.earnings.bonus), sub: 'KPI ' + pct(r.bonus.kpi, 1) },
      { id: 'pay', ic: 'kifizetes', c: 'g', val: money(r.transferCalc), sign: 'plus', sub: t('home.sub.pay') },
      { id: 'check', ic: 'ellenorzes', c: bad ? 'r' : 'g', val: null, bad: bad, sub: t('home.sub.check') }
    ];
  }
  function checkBadge(c) {
    return '<span class="badge ' + (c.bad ? 'bad' : 'good') + '">' + esc(c.bad ? t('home.nBad').replace('{n}', c.bad) : t('home.allOk')) + '</span>';
  }
  var COLOR = { g: 'var(--green)', r: 'var(--red)', a: 'var(--amber)', n: 'var(--blue)' };

  function homeA(m, r) {
    return heroHtml() + '<nav class="menu">' + cats(m, r).map(function (c) {
      return '<button type="button" data-go="' + c.id + '"><span class="icw" style="color:' + COLOR[c.c] + '">' + ic(c.ic) + '</span>' +
        '<span class="mt"><b>' + esc(catTitle(c.id)) + '</b><small>' + esc(c.sub) + '</small></span>' +
        '<span class="num ' + (c.sign || '') + '">' + (c.val === null ? checkBadge(c) : esc(c.val)) + '</span><span class="chev">›</span></button>';
    }).join('') + '<button type="button" data-go="history"><span class="icw" style="color:var(--blue)">' + ic('honap') + '</span><span class="mt"><b>' + esc(catTitle('history')) + '</b><small>' + esc(t('home.sub.history')) + '</small></span><span></span><span class="chev">›</span></button>' +
      '<button type="button" data-go="note"><span class="icw">' + ic('megjegyzes') + '</span><span class="mt"><b>' + esc(lbl('note')) + '</b><small>' +
      esc(m.note ? m.note.slice(0, 40) : t('home.sub.note')) + '</small></span><span></span><span class="chev">›</span></button></nav>';
  }

  function homeB(m, r) {
    var cs = cats(m, r), chk = cs[5];
    var st = r.diff === null ? '<span class="badge none">' + esc(t('sum.none')) + '</span>'
      : Math.abs(r.diff) <= 1 ? '<span class="badge good">' + ic('ellenorzes') + esc(t('home.arrived')) + '</span>'
      : '<span class="badge bad">' + ic('elteres') + esc(lbl('sum.diff')) + ': ' + esc(signed(r.diff)) + '</span>';
    return '<div class="bsum"><span>' + esc(lbl('sum.due')) + '</span><strong class="num">' + esc(money(r.transferCalc)) + '</strong>' + st + '</div>' +
      '<div class="tiles">' + cs.slice(0, 5).map(function (c) {
        return '<button type="button" class="tile t-' + c.c + '" data-go="' + c.id + '">' + ic(c.ic) +
          '<span><b>' + esc(catTitle(c.id)) + '</b><span class="num ' + (c.sign || '') + '">' + esc(c.val) + '</span><small>' + esc(c.sub) + '</small></span></button>';
      }).join('') +
      '<button type="button" class="tile t-n" data-go="history">' + ic('honap') + '<span><b>' + esc(catTitle('history')) + '</b><small>' + esc(t('home.sub.history')) + '</small></span></button>' +
      '<button type="button" class="tile t-n" data-go="note">' + ic('megjegyzes') + '<span><b>' + esc(lbl('note')) + '</b><small>' + esc(t('home.sub.note')) + '</small></span></button>' +
      '<button type="button" class="tile wide t-' + chk.c + '" data-go="check">' + ic(chk.bad ? 'elteres' : 'ellenorzes') +
        '<span><b>' + esc(catTitle('check')) + '</b>' + checkBadge(chk) + '</span></button>' +
      '</div>';
  }

  function homeC(m, r) {
    var max = Math.max(r.gross, r.transferCalc, 1), x = r.gross, rows = [];
    function bar(label, from, to, col, go, val) {
      var a = Math.min(from, to), b = Math.max(from, to);
      rows.push('<button type="button" data-go="' + go + '"><span class="wl">' + esc(label) + '</span><span class="bar"><i style="left:' + (100 * a / max).toFixed(2) +
        '%;width:' + Math.max(0.8, 100 * (b - a) / max).toFixed(2) + '%;background:' + col + '"></i></span><span class="num">' + esc(val) + '</span></button>');
    }
    bar(lbl('earn.gross'), 0, r.gross, 'var(--green)', 'earn', money(r.gross));
    bar(t('split.szja'), x, x - r.szja, 'var(--red)', 'ded', '− ' + money(r.szja)); x -= r.szja;
    bar(t('split.tb'), x, x - r.tb, 'var(--red)', 'ded', '− ' + money(r.tb)); x -= r.tb;
    if (r.otherDed) { bar(t('split.oth'), x, x - r.otherDed, 'var(--red)', 'ded', '− ' + money(r.otherDed)); x -= r.otherDed; }
    bar(lbl('ded.net'), 0, r.net, 'var(--blue)', 'pay', money(r.net));
    if (r.reimb) bar(t('copy.reimb'), r.net, r.net + r.reimb, 'var(--green)', 'pay', '+ ' + money(r.reimb));
    bar(lbl('sum.due'), 0, r.transferCalc, 'var(--green)', 'pay', money(r.transferCalc));
    return '<p class="greet">' + esc(t('home.greet')) + '</p><p class="csub">' + esc(t('home.greetSub').replace('{m}', monthName(m.period))) + '</p>' +
      '<div class="flow"><h3>' + esc(t('home.flow')) + '</h3><div class="wf">' + rows.join('') + '</div></div>' +
      '<div class="chips">' + cats(m, r).map(function (c) {
        return '<button type="button" data-go="' + c.id + '"><span style="color:' + COLOR[c.c] + '">' + ic(c.ic) + esc(catTitle(c.id)) + '</span>' +
          (c.val === null ? checkBadge(c) : '<b class="num ' + (c.sign || '') + '">' + esc(c.val) + '</b>') + '</button>';
      }).join('') + '<button type="button" data-go="history"><span style="color:var(--blue)">' + ic('honap') + esc(catTitle('history')) + '</span><b>' + esc(t('home.sub.historyShort')) + '</b></button></div>';
  }

  function homeD(m, r) {
    var chk = cats(m, r)[5];
    function ln(op, cls, label, sub, val, go) {
      return '<button type="button" class="ln" data-go="' + go + '"><span class="op ' + cls + '">' + op + '</span><span><b>' + esc(label) + '</b><small>' + esc(sub) + '</small></span>' +
        '<span class="num ' + cls + '">' + esc(val) + '</span><span class="chev">›</span></button>';
    }
    return '<div class="paper"><div class="ph"><b>' + esc(t('home.receipt')) + '</b><span>' + esc(monthName(m.period)) + '</span></div>' +
      ln('+', 'plus', catTitle('earn'), t('home.sub.earn'), money(r.gross), 'earn') +
      ln('−', 'minus', catTitle('ded'), t('home.sub.ded'), money(r.dedTotal), 'ded') +
      ln('=', '', lbl('ded.net'), t('home.sub.net'), money(r.net), 'pay') +
      ln('+', 'plus', t('copy.reimb'), lbl('pay.travel'), money(r.reimb), 'pay') +
      '<div class="eq"><b>' + esc(lbl('sum.due')) + '</b><span class="num">' + esc(money(r.transferCalc)) + '</span></div>' +
      '<button type="button" class="stamp" data-go="check"><span class="' + (chk.bad ? 'bad' : '') + '">' + ic(chk.bad ? 'elteres' : 'ellenorzes') +
        esc(chk.bad ? t('home.nBad').replace('{n}', chk.bad) : t('home.allOk')) + '</span></button></div>' +
      '<div class="dmore">' +
        ln('', '', catTitle('work'), cats(m, r)[0].sub, cats(m, r)[0].val, 'work') +
        ln('', '', catTitle('bonus'), 'KPI ' + pct(r.bonus.kpi, 1), money(m.earnings.bonus), 'bonus') +
        ln('', '', catTitle('history'), t('home.sub.history'), '', 'history') +
        ln('', '', lbl('note'), t('home.sub.note'), '', 'note') +
      '</div>';
  }

  function tabBar(v) {
    var tabs = [['home', 'kifizetes', t('tab.home')], ['scan', 'berpapir-beolvasas', t('tab.scan')], ['bonus', 'bonusz', t('home.cat.bonus')],
      ['check', 'ellenorzes', t('home.cat.check')], ['settings', 'beallitasok', t('nav.settings')]];
    return '<nav class="tabbar no-print">' + tabs.map(function (b) {
      var attr = b[0] === 'scan' ? 'data-act="scan"' : 'data-tab="' + b[0] + '"';
      return '<button type="button" ' + attr + (v === b[0] ? ' aria-current="page"' : '') + '>' + ic(b[1]) + '<span>' + esc(b[2]) + '</span></button>';
    }).join('') + '</nav>';
  }

  function settingsHtml() {
    var st = getStyle();
    return '<section class="card settings">' + profileSettings() +
      '<h3>' + esc(t('set.style')) + '</h3><p class="intro">' + esc(t('set.styleHelp')) + '</p>' +
      '<div class="stylepick">' + STYLES.map(function (s) {
        return '<button type="button" data-style-set="' + s + '" aria-pressed="' + (st === s) + '"><span class="sp sp-' + s + '" aria-hidden="true"><i></i><i></i><i></i></span>' +
          '<span><b>' + esc(t('style.' + s)) + '</b><small>' + esc(t('style.' + s + '.d')) + '</small></span></button>';
      }).join('') + '</div>' +
      '<h3>' + esc(t('theme')) + '</h3>' + themeSwitch() +
      '<h3>' + esc(t('set.lang')) + '</h3><button type="button" class="lang" data-act="lang">' + ic('nyelv') + esc(t('ctl.lang')) + '</button>' +
      '<h3>' + esc(t('set.months')) + '</h3><div class="controls">' + newMonthField() + '</div>' +
      '<h3>' + esc(t('set.data')) + '</h3><div class="btns">' + undoBtn() + dataButtons() + '</div>' +
      (db.tpl && db.tpl.items && Object.keys(db.tpl.items).length
        ? '<p class="note">' + esc(t('set.tpl').replace('{n}', Object.keys(db.tpl.items).length)) + '</p><button type="button" data-act="tplDel">' + ic('torles') + esc(t('set.tplDel')) + '</button>' : '') +
      '<h3>' + esc(t('w.help')) + '</h3><div class="sh-list">' + sheetItem('data-sheet="help"', 'info', t('w.help'), t('sh.bug')) +
        sheetItem('data-sheet="calc"', 'kpi', t('w.calc')) + sheetItem('data-sheet="qr"', 'masolas', t('w.qr'), t('w.qrSub')) +
        sheetItem('data-sheet="more"', 'szabalyzat', t('sh.rates') + ', ' + t('sh.legal').toLowerCase() + ', ' + t('sh.about').toLowerCase()) + '</div>' +
      '<p class="privacy">' + ic('adatvedelem') + esc(t('app.privacy')) + '</p>' +
      '</section>';
  }

  // ---------- teljes megjelenítés ----------
  function render() {
    uid = 0;
    var m = cur(), r = Calc.compute(m), st = getStyle(), v = currentView();
    document.documentElement.lang = db.lang;
    document.documentElement.setAttribute('data-style', st);
    document.title = t('app.title');
    var html;
    document.documentElement.setAttribute('data-screen', showWelcome() ? 'welcome' : 'app');
    if (showWelcome()) {
      app.innerHTML = welcomeHtml() + sheetHtml();
      update();
      return;
    }
    if (st === 'classic' && v !== 'settings') {
      html = classicHtml(m);
    } else if (v === 'settings') {
      html = (st === 'classic' ? '' : pagedTop()) + backBar(t('nav.settings'), 'beallitasok') + settingsHtml();
    } else if (v === 'home') {
      var home = { A: homeA, B: homeB, C: homeC, D: homeD, E: homeE }[st] || homeE;
      html = (st === 'E' ? eTop() : pagedTop()) + sampleNote(m) +
        (st === 'C' || st === 'E' ? '' : '<button type="button" class="primary scanbig no-print" data-act="scan">' + ic('berpapir-beolvasas') + esc(t('ctl.scan')) + '</button>') +
        '<div class="home">' + home(m, r) + '</div>' +
        '<footer>' + esc(t('app.footer')) + '</footer>';
    } else {
      var icons = { work: 'munkaido', earn: 'kereset', ded: 'levonas', bonus: 'bonusz', pay: 'kifizetes', check: 'ellenorzes', history: 'honap', note: 'megjegyzes' };
      var body = sec(v);
      if (v === 'pay') body = heroHtml() + body;
      if (v === 'ded') body = body + '<div class="split" data-out="split"></div>';
      if (v === 'check') body = body + '<button type="button" class="copy primary no-print" data-act="copy">' + ic('masolas') + esc(t('ctl.copy')) + '</button>';
      html = pagedTop() + backBar(v === 'note' ? lbl('note') : catTitle(v), icons[v]) + sampleNote(m) + '<div class="page">' + body + '</div>' +
        '<footer>' + esc(t('app.footer')) + '</footer>';
    }
    if (st === 'C') html += tabBar(v);
    if (st === 'E') html += tabBarE(v);
    app.innerHTML = html + sheetHtml();
    update();
  }

  // ---------- számított értékek frissítése (beírás közben) ----------
  function setOut(name, text, cls) {
    var els = app.querySelectorAll('[data-out="' + name + '"]');
    for (var i = 0; i < els.length; i++) {
      els[i].textContent = text;
      if (cls !== undefined) els[i].className = cls;
    }
  }

  function update() {
    var m = cur(), r = Calc.compute(m), b = r.bonus;

    setOut('gross', money(r.gross));
    setOut('szjaCalc', money(r.szjaCalc));
    setOut('tbCalc', money(r.tbCalc));
    setOut('dedTotal', '− ' + money(r.dedTotal));
    setOut('net', money(r.net));
    setOut('transferCalc', money(r.transferCalc));
    setOut('actual', r.actual === null ? t('sum.none') : money(r.actual));
    setOut('diff', r.diff === null ? '—' : signed(r.diff),
      r.diff === null ? '' : (Math.abs(r.diff) <= 1 ? 'good' : (r.diff < 0 ? 'bad' : 'warn')));

    // bónusz
    var manual = b.rule === 'manual';
    setOut('rule', manual ? t('bonus.ruleManual') : t('bonus.ruleNew'), manual ? 'rule warn' : 'rule');
    app.querySelectorAll('[data-show]').forEach(function (el) {
      el.hidden = el.getAttribute('data-show') !== (manual ? 'manual' : 'new');
    });
    setOut('kpiAvg', pct(b.avg));
    setOut('kpiUsed', pct(b.kpi, 1));
    setOut('bonusBase', money(b.base));
    setOut('bonusReduction', b.reductionAmt === null ? '—' : '− ' + money(b.reductionAmt) + ' (' + Math.round(b.reductionPct * 100) + ' %)');
    setOut('bonusDue', money(b.due));
    setOut('bonusPaid', money(m.earnings.bonus));
    setOut('bonusNet', b.due === null ? '—' : '≈ ' + money(Math.round(b.due * (1 - Calc.SZJA_RATE - Calc.TB_RATE))));

    // bruttó megoszlása
    var sp = app.querySelector('[data-out="split"]');
    if (sp) {
      if (r.gross > 0) {
        var parts = [['net', Math.max(0, r.net)], ['szja', r.szja], ['tb', r.tb], ['oth', r.otherDed]];
        sp.innerHTML = '<div class="bar" role="img" aria-label="' + esc(t('split.title')) + '">' + parts.map(function (p) {
          return '<span class="c-' + p[0] + '" style="width:' + (100 * p[1] / r.gross).toFixed(2) + '%"></span>';
        }).join('') + '</div><div class="legend">' + parts.map(function (p) {
          return '<span><i class="c-' + p[0] + '"></i>' + esc(t('split.' + p[0])) + ' ' + Math.round(100 * p[1] / r.gross) + ' %</span>';
        }).join('') + '</div>';
      } else sp.innerHTML = '';
    }

    var kc = app.querySelector('[data-out="kpiChart"]');
    if (kc) kc.innerHTML = kpiChart(b.kpi);

    var slider = app.querySelector('input[type=range][data-path="bonus.kpiOverride"]');
    if (slider && document.activeElement !== slider) slider.value = b.kpi == null ? 80 : b.kpi;

    var wi = app.querySelector('[data-out="whatIf"]');
    if (wi) {
      var cells = '';
      for (var d = 0; d <= 5; d++) {
        var x = window.BerTukorBonus.calcBonus({ perfMonth: m.bonus.perfMonth, kpiOverride: b.kpi, absenceDays: d });
        var active = (Math.min(Math.floor(m.bonus.absenceDays || 0), 5) === d) ? ' active' : '';
        cells += '<div class="cell' + active + '"><span>' + d + (d === 5 ? '+' : '') + ' ' + esc(t('bonus.days')) + '</span><strong>' + money(x.due) + '</strong></div>';
      }
      wi.innerHTML = cells;
    }

    drawHistory();
    updateCalc();

    // ellenőrzés
    var tb = app.querySelector('[data-out="checks"]');
    if (tb) {
      tb.innerHTML = ['bonus', 'szja', 'tb', 'transfer'].map(function (k) {
        var c = r.checks[k];
        var st = c.status === 'ok' ? '<span class="badge good">' + ic('ellenorzes') + ' ' + esc(t('check.ok')) + '</span>'
          : c.status === 'bad' ? '<span class="badge bad">' + ic('elteres') + ' ' + esc(t('check.bad')) + '</span>'
          : '<span class="badge none">' + esc(t('check.missing')) + '</span>';
        return '<tr><td>' + esc(t('check.' + k)) + '</td><td>' + money(c.calc) + '</td><td>' + money(c.actual) + '</td><td>' + signed(c.diff) + '</td><td>' + st + '</td></tr>';
      }).join('');
    }
  }

  // ---------- események ----------
  app.addEventListener('input', function (ev) {
    var el = ev.target, path = el.getAttribute('data-path');
    if (el.id === 'calcGross') { updateCalc(); return; }
    if (el.hasAttribute('data-profile')) { profile()[el.getAttribute('data-profile')] = el.value; save(); return; }
    if (!path) return;
    var m = cur(), val;
    if (el.type === 'number' || el.type === 'range') {
      val = el.value === '' ? null : Number(el.value);
      if (val !== null && !isFinite(val)) return;
    } else if (el.type === 'month') {
      val = el.value || null;
    } else {
      val = el.value;
    }
    setPath(m, path, val);
    m.updatedAt = new Date().toISOString();
    if (m.isSample) { /* a mintát is szabadon lehet szerkeszteni */ }
    // azonos mezők szinkronban tartása (pl. KPI csúszka és szám)
    app.querySelectorAll('[data-path="' + path + '"]').forEach(function (o) {
      if (o !== el && o.type !== 'range') o.value = val == null ? '' : val;
    });
    save();
    update();
  });

  app.addEventListener('click', function (ev) {
    var el = ev.target.closest('button');
    if (!el) return;
    var m = cur();

    if (el.hasAttribute('data-speak') || el.hasAttribute('data-speak-sec')) { speak(el); return; }
    if (el.hasAttribute('data-back')) { back(); return; }
    if (el.hasAttribute('data-month-go')) { db.current = el.getAttribute('data-month-go'); save(); if (getStyle() === 'classic' || !location.hash) { render(); window.scrollTo(0, 0); } else back(); return; }
    if (el.hasAttribute('data-sheet-close')) { sheet = null; render(); return; }
    if (el.hasAttribute('data-sheet')) { sheet = el.getAttribute('data-sheet'); render(); var sb = app.querySelector('.sheet'); if (sb) sb.focus(); return; }
    if (el.hasAttribute('data-go')) { go(el.getAttribute('data-go')); return; }
    if (el.hasAttribute('data-tab')) {
      var tv = el.getAttribute('data-tab');
      if (tv === currentView()) return;
      if (tv === 'home') { while (navDepth > 0) { navDepth--; } history.replaceState(null, '', location.pathname + location.search); render(); window.scrollTo(0, 0); }
      else if (currentView() === 'home') go(tv);
      else { location.replace('#' + tv); }
      return;
    }
    if (el.hasAttribute('data-style-set')) { setStyle(el.getAttribute('data-style-set')); render(); return; }
    if (el.hasAttribute('data-theme-set')) {
      setTheme(el.getAttribute('data-theme-set'));
      app.querySelectorAll('[data-theme-set]').forEach(function (b) { b.setAttribute('aria-pressed', String(b === el)); });
      update(); return;
    }
    if (el.hasAttribute('data-add')) {
      getPath(m, el.getAttribute('data-add')).push({ label: '', amount: null });
      save(); render(); return;
    }
    if (el.hasAttribute('data-del')) {
      getPath(m, el.getAttribute('data-del')).splice(parseInt(el.getAttribute('data-i'), 10), 1);
      save(); render(); return;
    }

    if (el.hasAttribute('data-go') || el.hasAttribute('data-tab')) sheet = null;
    switch (el.getAttribute('data-act')) {
      case 'login': setLoggedIn(true); sheet = null; history.replaceState(null, '', location.pathname + location.search); render(); window.scrollTo(0, 0); break;
      case 'logout': setLoggedIn(false); sheet = null; navDepth = 0; history.replaceState(null, '', location.pathname + location.search); render(); window.scrollTo(0, 0); break;
      case 'toggleBal': ui().hideBalance = !ui().hideBalance; save(); render(); break;
      case 'photo': document.getElementById('photoFile').click(); break;
      case 'tplDel': if (!confirm(t('set.tplDelConfirm'))) return; delete db.tpl; save(); render(); break;
      case 'photoDel': profile().photo = null; save(); render(); break;
      case 'copyLink': {
        var link = shareUrl();
        if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(link).then(function () { el.innerHTML = ic('ellenorzes') + esc(t('ctl.copied')); });
        else window.prompt(t('sh.copyLink'), link);
        break;
      }
      case 'lang':
        db.lang = db.lang === 'hu' ? 'en' : 'hu'; save(); render(); break;
      case 'addMonth': {
        var p = document.getElementById('newMonth').value;
        if (!p) return;
        if (db.months[p]) { alert(t('ctl.exists')); return; }
        db.months[p] = Calc.emptyMonth(p); db.current = p; save(); render(); break;
      }
      case 'deleteMonth': {
        if (!confirm(t('ctl.confirmDelete'))) return;
        delete db.months[db.current];
        var rest = Object.keys(db.months).sort();
        if (!rest.length) { db.months[SAMPLE.period] = clone(SAMPLE); rest = [SAMPLE.period]; }
        db.current = rest[rest.length - 1]; save(); render(); break;
      }
      case 'export': exportJson(); break;
      case 'import': document.getElementById('importFile').click(); break;
      case 'print': window.print(); break;
      case 'copy': copySummary(el); break;
      case 'scan': openScanner(); break;
      case 'undo': {
        var hist = db.history && db.history[db.current];
        if (!hist || !hist.length || !confirm(t('ctl.undoConfirm'))) return;
        db.months[db.current] = hist.pop(); save(); render(); break;
      }
      case 'sampleHistory': {
        var add = H.sampleHistory(window.BerTukorSample, Calc);
        Object.keys(add).forEach(function (p) { if (!db.months[p]) db.months[p] = add[p]; });
        save(); render(); break;
      }
      case 'reset':
        if (!confirm(t('ctl.resetConfirm'))) return;
        db.months[SAMPLE.period] = clone(SAMPLE); db.current = SAMPLE.period; save(); render(); break;
    }
  });

  app.addEventListener('change', function (ev) {
    var el = ev.target;
    if (el.id === 'photoFile' && el.files && el.files[0]) { setPhoto(el.files[0]); return; }
    if (el.getAttribute('data-ui') === 'welcome') { ui().welcome = el.checked; if (el.checked) setLoggedIn(true); save(); render(); return; }
    if (el.hasAttribute('data-profile')) { render(); return; }
    if (el.getAttribute('data-act') === 'month') { db.current = el.value; save(); render(); }
    if (el.id === 'importFile' && el.files && el.files[0]) importJson(el.files[0]);
  });

  // ---------- bérpapír beolvasása ----------
  function openScanner() {
    window.BerTukorImport.open({
      t: t,
      money: money,
      monthName: function (p) { return /^\d{4}-\d{2}$/.test(p) ? monthName(p) : '—'; },
      current: function () { return db.current; },
      exists: function (p) { return !!db.months[p]; },
      template: function () { return db.tpl || null; },
      saveTemplate: function (tp) { db.tpl = tp; save(); },
      apply: function (period, rows, source) {
        var existing = db.months[period];
        if (existing && !confirm(t('imp.overwrite').replace('{m}', monthName(period)))) return false;
        if (existing) {
          db.history = db.history || {};
          var h = db.history[period] = db.history[period] || [];
          h.push(clone(existing));
          while (h.length > 5) h.shift();
        }
        var m = window.BerTukorParse.buildMonth(rows, period, Calc.emptyMonth, existing && !existing.isSample ? existing : null);
        m.source = source;
        db.months[period] = m;
        db.current = period;
        save(); render();
        window.scrollTo(0, 0);
        return true;
      }
    });
  }

  // ---------- elszámolás másolása (vágólapra, pl. e-mailhez a bérszámfejtésnek) ----------
  function summaryText() {
    var m = cur(), r = Calc.compute(m), b = r.bonus, L = [];
    var line = function (label, v) { L.push(label + ': ' + v); };
    L.push(t('app.title') + ' – ' + lbl('ctl.month') + ': ' + monthName(m.period));
    L.push('');
    line(lbl('earn.gross'), money(r.gross));
    line(lbl('ded.szja'), money(r.szja));
    line(lbl('ded.tb'), money(r.tb));
    if (r.otherDed) line(t('split.oth'), money(r.otherDed));
    line(lbl('ded.net'), money(r.net));
    if (r.reimb) line(t('copy.reimb'), money(r.reimb));
    line(lbl('sum.due'), money(r.transferCalc));
    line(lbl('sum.paid'), r.actual === null ? t('sum.none') : money(r.actual));
    if (r.diff !== null) line(lbl('sum.diff'), signed(r.diff));
    L.push('');
    line(lbl('bonus.perfMonth'), m.bonus.perfMonth ? monthName(m.bonus.perfMonth) : '—');
    if (b.rule === 'new') {
      line(lbl('bonus.avg'), pct(b.kpi));
      line(lbl('bonus.absence'), (m.bonus.absenceDays || 0) + ' ' + t('unit.day'));
    }
    line(lbl('bonus.due'), money(b.due));
    line(lbl('bonus.paid'), money(m.earnings.bonus));
    L.push('');
    L.push(t('sec.check').replace(/^\d+\.\s*/, '') + ':');
    ['bonus', 'szja', 'tb', 'transfer'].forEach(function (k) {
      var c = r.checks[k];
      var st = c.status === 'ok' ? t('check.ok') : c.status === 'bad' ? t('check.bad') + ' (' + signed(c.diff) + ')' : t('check.missing');
      L.push('- ' + t('check.' + k) + ': ' + st);
    });
    if (m.note) { L.push(''); L.push(lbl('note') + ': ' + m.note); }
    return L.join('\n').replace(/ | /g, ' ');
  }

  function copySummary(btn) {
    var text = summaryText();
    var done = function () {
      var old = btn.innerHTML;
      btn.innerHTML = ic('ellenorzes') + esc(t('ctl.copied'));
      btn.classList.add('ok');
      setTimeout(function () { btn.innerHTML = old; btn.classList.remove('ok'); }, 1800);
    };
    var fallback = function () {
      var ta = document.createElement('textarea');
      ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); done(); } catch (e) { window.prompt(t('ctl.copy'), text); }
      ta.remove();
    };
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(done, fallback);
    else fallback();
  }

  function exportJson() {
    var blob = new Blob([JSON.stringify(db, null, 2)], { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'bertukor-mentes-' + new Date().toISOString().slice(0, 10) + '.json';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  }

  function importJson(file) {
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var d = JSON.parse(reader.result);
        if (!d || typeof d.months !== 'object' || !Object.keys(d.months).length) throw new Error('bad');
        if (!confirm(t('ctl.importConfirm'))) return;
        d.lang = d.lang === 'en' ? 'en' : 'hu';
        if (!d.months[d.current]) d.current = Object.keys(d.months).sort().pop();
        db = d; save(); render();
      } catch (e) { alert(t('ctl.importError')); }
    };
    reader.readAsText(file);
  }

  render();
})();
