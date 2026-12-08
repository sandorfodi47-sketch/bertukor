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

  // ---------- teljes megjelenítés ----------
  function render() {
    uid = 0;
    var m = cur();
    document.documentElement.lang = db.lang;
    document.title = t('app.title');

    var months = Object.keys(db.months).sort();
    var opts = months.map(function (p) {
      return '<option value="' + p + '"' + (p === db.current ? ' selected' : '') + '>' + esc(monthName(p)) + (db.months[p].isSample ? ' ★' : '') + '</option>';
    }).join('');

    var html = '' +
      '<header class="top">' +
        '<div class="brand"><h1><img class="logo" src="assets/logo/bertukor-logo.svg" alt="">' + brandName() + '</h1><p>' + esc(t('app.tagline')) + '</p></div>' +
        '<div class="top-right">' + themeSwitch() +
          '<button type="button" class="lang" data-act="lang">' + ic('nyelv') + esc(t('ctl.lang')) + '</button></div>' +
      '</header>' +
      '<p class="privacy">' + ic('adatvedelem') + esc(t('app.privacy')) + '</p>' +
      '<div class="controls no-print">' +
        '<label>' + esc(t('ctl.month')) + '<select data-act="month">' + opts + '</select></label>' +
        '<label>' + esc(t('ctl.newMonth')) + '<span class="inline"><input type="month" id="newMonth"><button type="button" data-act="addMonth">' + ic('hozzaadas') + esc(t('ctl.add')) + '</button></span></label>' +
        '<div class="btns">' +
          '<button type="button" class="primary" data-act="scan">' + ic('berpapir-beolvasas') + esc(t('ctl.scan')) + '</button>' +
          (db.history && db.history[db.current] && db.history[db.current].length
            ? '<button type="button" data-act="undo">' + ic('visszaallitas') + esc(t('ctl.undo')) + '</button>' : '') +
          '<button type="button" data-act="export">' + ic('letoltes') + esc(t('ctl.export')) + '</button>' +
          '<button type="button" data-act="import">' + ic('feltoltes') + esc(t('ctl.import')) + '</button>' +
          '<button type="button" data-act="print">' + ic('nyomtatas') + esc(t('ctl.print')) + '</button>' +
          '<button type="button" data-act="reset">' + ic('visszaallitas') + esc(t('ctl.reset')) + '</button>' +
          '<button type="button" class="danger" data-act="deleteMonth">' + ic('torles') + esc(t('ctl.delete')) + '</button>' +
          '<input type="file" id="importFile" accept="application/json,.json" hidden>' +
        '</div>' +
      '</div>' +
      (m.isSample ? '<p class="sample">' + ic('info') + esc(t('app.sample')) + '</p>' : '') +
      '<h2 class="period">' + esc(monthName(m.period)) + '</h2>' +

      '<div class="hero">' +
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
      '<div class="split" data-out="split"></div>' +

      section('sec.work', 'sec.work.intro',
        inputRow('work.contractHours', 'work.contractHours', { unit: 'h' }) +
        inputRow('work.workedHours', 'work.workedHours', { unit: 'h' }) +
        inputRow('work.overtimeHours', 'work.overtimeHours', { unit: 'h' }) +
        inputRow('work.vacationDays', 'work.vacationDays', { unit: 'day' }) +
        inputRow('work.sickDays', 'work.sickDays', { unit: 'day' })) +

      section('sec.earn', 'sec.earn.intro',
        Calc.EARN_KEYS.map(function (k) { return inputRow('earnings.' + k, 'earn.' + k, { cls: 'plus' }); }).join('') +
        extraRows('earnings.extra', 'earn.extra', 'plus') +
        outRow('gross', 'earn.gross', 'total plus'), 'earn') +

      section('sec.ded', 'sec.ded.intro',
        inputRow('deductions.taxBaseAllowance', 'ded.taxBaseAllowance', { cls: 'info' }) +
        outRow('szjaCalc', 'ded.szjaCalc', 'minus calc') +
        inputRow('deductions.szja', 'ded.szja', { cls: 'minus' }) +
        inputRow('deductions.tbAllowance', 'ded.tbAllowance', { cls: 'info' }) +
        outRow('tbCalc', 'ded.tbCalc', 'minus calc') +
        inputRow('deductions.tb', 'ded.tb', { cls: 'minus' }) +
        extraRows('deductions.extra', 'ded.extra', 'minus') +
        outRow('dedTotal', 'ded.total', 'total minus') +
        outRow('net', 'ded.net', 'total net'), 'ded') +

      section('sec.bonus', 'sec.bonus.intro',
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
        '<h3>' + esc(t('bonus.whatIf')) + '</h3><div class="whatif" data-out="whatIf"></div></div>', 'bonus') +

      section('sec.pay', 'sec.pay.intro',
        outRow('net', 'pay.net', 'net') +
        inputRow('payment.travel', 'pay.travel', { cls: 'plus' }) +
        extraRows('payment.extra', 'pay.extra', 'plus') +
        outRow('transferCalc', 'pay.transferCalc', 'total') +
        inputRow('payment.actualTransfer', 'pay.actual', { cls: 'paid' })) +

      section('sec.check', 'sec.check.intro',
        '<div class="tablewrap"><table class="check"><thead><tr><th>' + esc(t('check.item')) + '</th><th>' + esc(t('check.calc')) + '</th><th>' +
        esc(t('check.actual')) + '</th><th>' + esc(t('check.diff')) + '</th><th></th></tr></thead><tbody data-out="checks"></tbody></table></div>') +

      '<section class="card"><label class="txt" for="note"><span class="lbl">' + ic('megjegyzes') + esc(lbl('note')) + sectionSpeakBtn('note', 'note') + '</span><span class="help">' + esc(help('note')) + '</span></label>' +
        '<textarea id="note" rows="3" data-path="note" data-kind="text">' + esc(m.note) + '</textarea></section>' +

      (m.source && m.source.lines ? '<section class="card"><details class="imp-raw"><summary>' + ic('berpapir-beolvasas') + ' ' + esc(t('src.title')) + ': ' + esc(m.source.fileName) +
        ' (' + esc(new Date(m.source.importedAt).toLocaleString(db.lang === 'hu' ? 'hu-HU' : 'en-GB')) + ')</summary>' +
        '<p class="note">' + esc(t('src.help')) + '</p><pre>' + esc(m.source.lines.join('\n')) + '</pre></details></section>' : '') +

      '<footer>' + esc(t('app.footer')) + '</footer>';

    app.innerHTML = html;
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

    switch (el.getAttribute('data-act')) {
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
      case 'reset':
        if (!confirm(t('ctl.resetConfirm'))) return;
        db.months[SAMPLE.period] = clone(SAMPLE); db.current = SAMPLE.period; save(); render(); break;
    }
  });

  app.addEventListener('change', function (ev) {
    var el = ev.target;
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
