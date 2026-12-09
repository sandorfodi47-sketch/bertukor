/*
 * BérTükör – bérpapír beolvasása (PDF, kép, képernyőkép).
 * Minden helyben, a böngészőben fut: a PDF szövegét a pdf.js, a képekét a Tesseract (OCR) olvassa ki.
 * A fájl nem hagyja el az eszközt. A felismert sorokat a felhasználó ellenőrzi, mielőtt bármi bekerül.
 */
(function () {
  'use strict';

  var P = window.BerTukorParse;
  var Calc = window.BerTukorCalc;
  var ctx = null, el = null, state = null, ocrWorker = null;

  var TARGET_GROUPS = [
    ['imp.g.skip', [['skip', 'imp.t.skip'], ['_gross', 'imp.t.gross'], ['_net', 'imp.t.net'], ['_info', 'imp.t.info']]],
    ['sec.work', [['work.contractHours', 'work.contractHours'], ['work.workedHours', 'work.workedHours'], ['work.overtimeHours', 'work.overtimeHours'],
      ['work.vacationDays', 'work.vacationDays'], ['work.sickDays', 'work.sickDays']]],
    ['sec.earn', [['earnings.base', 'earn.base'], ['earnings.overtime', 'earn.overtime'], ['earnings.afternoon', 'earn.afternoon'], ['earnings.night', 'earn.night'],
      ['earnings.otherAllowance', 'earn.otherAllowance'], ['earnings.bonus', 'earn.bonus'], ['earnings.compensation', 'earn.compensation'], ['earnings.extra', 'earn.extra']]],
    ['sec.ded', [['deductions.szja', 'ded.szja'], ['deductions.tb', 'ded.tb'], ['deductions.taxBaseAllowance', 'ded.taxBaseAllowance'],
      ['deductions.tbAllowance', 'ded.tbAllowance'], ['deductions.extra', 'ded.extra']]],
    ['sec.pay', [['payment.travel', 'pay.travel'], ['payment.extra', 'pay.extra'], ['payment.actualTransfer', 'pay.actual']]]
  ];

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function t(k) { return ctx.t(k); }
  function lbl(k) { var v = ctx.t(k); return Array.isArray(v) ? v[0] : v; }

  // ---------- szövegsorok összeállítása elhelyezkedés alapján ----------
  /**
   * items: [{ str, x0, x1, y, h }] (y felülről lefelé nő)
   * Egy sorba kerülnek az egy magasságban lévő elemek. Ha egy sorban két oszlop van
   * (pl. „Alapbér 420 000     SZJA 75 000”), a nagy hézagnál két külön sorra bontjuk.
   */
  function itemsToLines(items) { return P.itemsToLines(items); }

  // ---------- PDF ----------
  var pdfjsPromise = null;
  function loadPdfjs() {
    if (!pdfjsPromise) {
      pdfjsPromise = import('/bertukor/vendor/pdfjs/pdf.min.mjs').then(function (m) {
        m.GlobalWorkerOptions.workerSrc = '/bertukor/vendor/pdfjs/pdf.worker.min.mjs';
        return m;
      });
    }
    return pdfjsPromise;
  }

  function renderPage(page, targetWidth) {
    var vp1 = page.getViewport({ scale: 1 });
    var vp = page.getViewport({ scale: targetWidth / vp1.width });
    var c = document.createElement('canvas');
    c.width = Math.round(vp.width); c.height = Math.round(vp.height);
    var g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    return page.render({ canvasContext: g, viewport: vp }).promise.then(function () { return c; });
  }

  async function readPdf(file) {
    progress(t('imp.s.pdf'), 0.05);
    var pdfjs = await loadPdfjs();
    var doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false }).promise;
    var lines = [], previews = [];
    for (var p = 1; p <= doc.numPages; p++) {
      var page = await doc.getPage(p);
      if (p <= 4) previews.push(await renderPage(page, 900));
      var tc = await page.getTextContent();
      var items = tc.items.map(function (it) {
        var h = Math.abs(it.height || it.transform[3]) || 8;
        return { str: it.str, x0: it.transform[4], x1: it.transform[4] + (it.width || 0), y: -it.transform[5], h: h };
      });
      var pageLines = itemsToLines(items);
      if (pageLines.join('').replace(/\s/g, '').length < 30) {
        // beszkennelt PDF: nincs benne szöveg, OCR kell
        var big = await renderPage(page, 2200);
        pageLines = await ocrCanvas(big, (p - 1) / doc.numPages, 1 / doc.numPages);
      }
      lines = lines.concat(pageLines);
      progress(t('imp.s.pdf'), p / doc.numPages);
    }
    return { lines: lines, previews: previews };
  }

  // ---------- kép (OCR) ----------
  async function getWorker() {
    if (ocrWorker) return ocrWorker;
    progress(t('imp.s.ocrLoad'), 0.02);
    ocrWorker = await window.Tesseract.createWorker('hun', 1, {
      workerPath: '/bertukor/vendor/tesseract/worker.min.js',
      corePath: '/bertukor/vendor/tesseract-core/',
      langPath: '/bertukor/vendor/lang',
      gzip: true,
      workerBlobURL: false,
      logger: function (m) {
        if (m.status === 'recognizing text' && state && state.ocrSpan) {
          progress(t('imp.s.ocr'), state.ocrSpan[0] + m.progress * state.ocrSpan[1]);
        }
      }
    });
    return ocrWorker;
  }

  async function ocrCanvas(canvas, start, span) {
    var w = await getWorker();
    state.ocrSpan = [start || 0, span || 1];
    var res = await w.recognize(canvas, {}, { text: true, blocks: true });
    var items = [];
    (res.data.blocks || []).forEach(function (b) {
      (b.paragraphs || []).forEach(function (pg) {
        (pg.lines || []).forEach(function (ln) {
          (ln.words || []).forEach(function (wd) {
            var bb = wd.bbox;
            items.push({ str: wd.text, x0: bb.x0, x1: bb.x1, y: (bb.y0 + bb.y1) / 2, h: Math.max(4, bb.y1 - bb.y0) });
          });
        });
      });
    });
    if (!items.length) return String(res.data.text || '').split(/\r?\n/);
    return itemsToLines(items);
  }

  function loadImage(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () { resolve({ img: img, url: url }); };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('image')); };
      img.src = url;
    });
  }

  /** Nagyítás és szürkeárnyalat: a kis képernyőképeket az OCR így sokkal jobban olvassa. */
  function prepCanvas(img) {
    var scale = Math.min(3, Math.max(1, 2000 / img.naturalWidth));
    var c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * scale); c.height = Math.round(img.naturalHeight * scale);
    var g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.drawImage(img, 0, 0, c.width, c.height);
    var d = g.getImageData(0, 0, c.width, c.height), px = d.data, sum = 0;
    for (var i = 0; i < px.length; i += 4) { var y = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]; px[i] = px[i + 1] = px[i + 2] = y; sum += y; }
    // sötét témájú képernyőkép (világos betű sötét alapon): megfordítjuk
    if (sum / (px.length / 4) < 110) for (var j = 0; j < px.length; j += 4) { px[j] = px[j + 1] = px[j + 2] = 255 - px[j]; }
    g.putImageData(d, 0, 0);
    return c;
  }

  async function readImage(file) {
    var li = await loadImage(file);
    state.urls.push(li.url);
    var lines = await ocrCanvas(prepCanvas(li.img), 0, 1);
    return { lines: lines, previews: [li.img] };
  }

  // ---------- felület ----------
  function progress(text, frac) {
    if (!el) return;
    var p = el.querySelector('.imp-progress');
    p.hidden = false;
    p.querySelector('span').textContent = text;
    p.querySelector('progress').value = Math.max(0, Math.min(1, frac || 0));
  }

  function open(c) {
    ctx = c;
    state = { urls: [] };
    if (!el) {
      el = document.createElement('div');
      el.className = 'imp-overlay';
      el.setAttribute('role', 'dialog');
      el.setAttribute('aria-modal', 'true');
      document.body.appendChild(el);
      el.addEventListener('click', onClick);
      el.addEventListener('change', onChange);
      el.addEventListener('input', onInput);
      el.addEventListener('dragover', function (e) { e.preventDefault(); el.classList.add('drag'); });
      el.addEventListener('dragleave', function () { el.classList.remove('drag'); });
      el.addEventListener('drop', function (e) {
        e.preventDefault(); el.classList.remove('drag');
        if (e.dataTransfer.files && e.dataTransfer.files[0]) handleFile(e.dataTransfer.files[0]);
      });
      document.addEventListener('paste', function (e) {
        if (!el || el.hidden) return;
        var f = e.clipboardData && e.clipboardData.files && e.clipboardData.files[0];
        if (f) { e.preventDefault(); handleFile(f); }
      });
      document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && el && !el.hidden) close(); });
    }
    el.hidden = false;
    document.body.classList.add('imp-open');
    renderStart();
  }

  function close() {
    if (!el) return;
    el.hidden = true;
    document.body.classList.remove('imp-open');
    (state.urls || []).forEach(function (u) { URL.revokeObjectURL(u); });
    state = { urls: [] };
  }

  function head() {
    return '<div class="imp-head"><h2>' + '<span class="ic" aria-hidden="true" style="--src:url(/bertukor/assets/icons/berpapir-beolvasas.svg)"></span>' + esc(t('imp.title')) + '</h2>' +
      '<button type="button" class="imp-x" data-imp="close" aria-label="' + esc(t('imp.close')) + '">' + '<span class="ic" aria-hidden="true" style="--src:url(/bertukor/assets/icons/hozzaadas.svg)"></span>' + '</button></div>' +
      '<p class="privacy">' + '<span class="ic" aria-hidden="true" style="--src:url(/bertukor/assets/icons/adatvedelem.svg)"></span>' + esc(t('imp.privacy')) + '</p>';
  }

  function renderStart() {
    el.innerHTML = '<div class="imp-box">' + head() +
      '<label class="imp-drop">' +
        '<input type="file" accept="application/pdf,image/*" data-imp="file">' +
        '<strong>' + esc(t('imp.drop')) + '</strong>' +
        '<span>' + esc(t('imp.dropHelp')) + '</span>' +
      '</label>' +
      '<div class="imp-progress" hidden><span></span><progress max="1" value="0"></progress></div>' +
      '<p class="imp-err" hidden></p>' +
      '<button type="button" class="imp-demo" data-imp="demo">' + esc(t('wz.demo')) + '</button>' +
    '</div>';
    el.querySelector('.imp-box').focus && el.querySelector('.imp-x').focus();
  }

  async function handleFile(file) {
    var isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name || '');
    var isImg = /^image\//.test(file.type);
    var err = el.querySelector('.imp-err');
    if (err) err.hidden = true;
    if (!isPdf && !isImg) { showError(t('imp.e.type')); return; }
    state.fileName = file.name || (isImg ? 'kepernyokep.png' : 'berpapir.pdf');
    var drop = el.querySelector('.imp-drop');
    if (drop) drop.classList.add('busy');
    try {
      var r = isPdf ? await readPdf(file) : await readImage(file);
      state.previews = r.previews;
      state.rawLines = r.lines;
      state.pick = 'auto';
      state.mode = 'wizard';
      reparse();
      state.period = state.result.period || ctx.current();
      if (!state.result.lines.length) { showError(t('imp.e.empty')); if (drop) drop.classList.remove('busy'); return; }
      buildQueue();
      renderCurrent();
    } catch (e) {
      console.error(e);
      showError(t('imp.e.read'));
      if (drop) drop.classList.remove('busy');
    }
  }

  function reparse() {
    state.result = P.parseLines(state.rawLines, { pick: state.pick });
    state.rows = state.result.rows.map(function (x) {
      return Object.assign({ include: x.matched && !x.suspicious && x.target !== 'skip' && x.target.charAt(0) !== '_' }, x);
    });
    // a korábban jóváhagyott sorok (tanuló sablon) magától a helyükre kerülnek
    var tr = P.applyTemplate({ rows: state.rows, refs: state.result.refs }, ctx.template ? ctx.template() : null);
    state.result.refs = tr.refs;
  }

  // Kitalált minta-bérpapír a kipróbáláshoz (nem valódi adat; azonosító-sorokkal, hogy látszódjon, hogy kimaradnak)
  var DEMO_LINES = [
    'MINTA Kft. Bérjegyzék', 'Elszámolási időszak: 2026. november', 'Név: Minta Munkavállaló', 'Adóazonosító jel: 8000000000', 'TAJ szám: 000 000 000',
    'Megnevezés | Óra/nap | Tárgyhó | Év eleje óta',
    'Alapbér | 168 | 420 000 | 4 620 000', 'Túlóra díj | 6 | 18 000 | 96 000', 'Délutáni pótlék | 21 000 | 231 000',
    'Teljesítménypótlék XY | 7 500 | 60 000', 'Bruttó kereset összesen | 466 500 | 5 007 000',
    'SZJA | 69 975 | 751 050', 'TB-járulék | 86 303 | 926 295', 'Szakszervezeti tagdíj | 2 500 | 27 500',
    'Nettó bér | 307 722 | 3 302 155', 'Utazási költségtérítés | 12 000 | 132 000', 'Utalás bankszámlára | 319 722 | 3 434 155'
  ];

  // ---------- lépésenkénti ellenőrzés (varázsló) ----------
  function targetKey(tg) {
    for (var g = 0; g < TARGET_GROUPS.length; g++) {
      for (var k = 0; k < TARGET_GROUPS[g][1].length; k++) if (TARGET_GROUPS[g][1][k][0] === tg) return TARGET_GROUPS[g][1][k][1];
    }
    return null;
  }
  function targetName(tg) { var k = targetKey(tg); return k ? lbl(k) : tg; }
  function targetHelp(tg) { var k = targetKey(tg), v = k ? ctx.t(k) : ''; return Array.isArray(v) ? v[1] : ''; }
  function az(w) {
    w = String(w).trim();
    // magánhangzó, vagy magánhangzóval kiejtett betűvel kezdődő rövidítés (SZJA = esz-, FEOR = ef-)
    return /^[aáeéiíoóöőuúüű]/i.test(w) || /^[FLMNRSXY][A-ZÁÉÍÓÖŐÚÜŰ]/.test(w) ? 'az' : 'a';
  }
  function fmtAmt(r) {
    if (r.amount === null || r.amount === undefined) return '—';
    return r.kind === 'hours' ? r.amount + ' ' + t('unit.h') : r.kind === 'days' ? r.amount + ' ' + t('unit.day') : ctx.money(r.amount);
  }
  function kindTag(tg) {
    if (/^earnings\./.test(tg)) return '<span class="wz-tag plus">' + esc(t('wz.tagEarn')) + '</span>';
    if (/^deductions\./.test(tg)) return '<span class="wz-tag minus">' + esc(t('wz.tagDed')) + '</span>';
    if (/^payment\./.test(tg)) return '<span class="wz-tag plus">' + esc(t('wz.tagPay')) + '</span>';
    if (/^work\./.test(tg)) return '<span class="wz-tag info">' + esc(t('wz.tagWork')) + '</span>';
    if (tg === '_gross' || tg === '_net') return '<span class="wz-tag info">' + esc(t('wz.tagRef')) + '</span>';
    return '';
  }
  function icon(name) { return '<span class="ic" aria-hidden="true" style="--src:url(/bertukor/assets/icons/' + name + '.svg)"></span>'; }

  /**
   * full=false (alapértelmezés): a felismert sorokat magától kitölti, csak a bizonytalanokat kérdezi
   * (ismeretlen, gyanúsan nagy vagy ismétlődő sor). Ha nincs ilyen, egyenesen az összegzés jön.
   * full=true: minden sort egyenként megkérdez („Átnézem egyenként”).
   */
  function buildQueue(full) {
    var queue = [], learned = [];
    state.full = !!full;
    state.rows.forEach(function (r, i) {
      if (r.target === '_info') return;
      var big = (r.numbers || []).some(function (n) { return Math.abs(n) >= 100; });
      if (!full) {
        var unsure = r.suspicious || (!r.matched && big) || (r.duplicate && big);
        if (unsure && !r.learned) queue.push(i);
        return;
      }
      if (r.learned) { learned.push(i); return; }
      if (r.matched && r.amount === 0) return; // 0 Ft-os ismert sor: nincs mit kérdezni
      if ((r.matched && r.target !== 'skip') || big) queue.push(i);
    });
    state.learnedIdx = learned;
    var needPeriod = full || !state.result.period;
    state.steps = (needPeriod ? ['period'] : []).concat(learned.length ? ['learned'] : [], queue.map(function (i) { return 'r' + i; }), ['done']);
    state.step = 0;
    state.choosing = false;
  }
  function renderCurrent() { if (state.mode === 'table') renderReview(); else renderWizard(); }

  function targetChooser(r) {
    return '<div class="wz-targets">' + TARGET_GROUPS.map(function (g) {
      var opts = g[1].filter(function (o) { return o[0] !== 'skip' && o[0] !== '_info'; });
      if (!opts.length) return '';
      return '<h4>' + esc(t(g[0])) + '</h4><div class="wz-chips">' + opts.map(function (o) {
        return '<button type="button" data-wz="target" data-v="' + o[0] + '" aria-pressed="' + (r.target === o[0]) + '">' + esc(lbl(o[1])) + '</button>';
      }).join('') + '</div>';
    }).join('') + '</div>';
  }

  function renderWizard() {
    var n = state.steps.length, s = state.steps[state.step], body = '';
    var pctDone = Math.round(100 * (state.step + 1) / n);
    if (s === 'period') {
      body = '<p class="wz-q">' + esc(t('wz.periodQ')) + '</p>' +
        '<div class="wz-amt cap">' + esc(ctx.monthName(state.period || '')) + '</div>' +
        '<label class="wz-period">' + esc(t('wz.periodFix')) + ' <input type="month" data-imp="period" value="' + esc(state.period) + '"></label>' +
        '<p class="wz-help">' + esc(t('wz.found').replace('{n}', state.steps.length - 2 - (state.learnedIdx.length ? 1 : 0)).replace('{l}', state.learnedIdx.length)) + '</p>' +
        (state.result.layout.ytd ? '<p class="wz-help">' + esc(t('imp.ytdFound')) + '</p>' : '') +
        '<span class="imp-exists" ' + (ctx.exists(state.period) ? '' : 'hidden') + '>' + esc(t('imp.exists')) + '</span>' +
        '<div class="wz-btns"><button type="button" class="primary" data-wz="next">' + icon('ellenorzes') + esc(t('wz.periodYes')) + '</button></div>';
    } else if (s === 'learned') {
      var list = state.learnedIdx.map(function (i) { return state.rows[i]; });
      body = '<p class="wz-q">' + esc(t('wz.learnedQ').replace('{n}', list.length)) + '</p>' +
        '<p class="wz-help">' + esc(t('wz.learnedHelp')) + '</p>' +
        '<ul class="wz-list">' + list.map(function (r) {
          return '<li class="' + (r.include ? '' : 'off') + '"><span>' + esc(r.include ? targetName(r.target) : t('wz.skipped')) + '<small>' + esc(r.label) + '</small></span><b class="num">' + esc(r.include || r.target.charAt(0) === '_' ? fmtAmt(r) : '—') + '</b></li>';
        }).join('') + '</ul>' +
        '<div class="wz-btns"><button type="button" class="primary" data-wz="acceptLearned">' + icon('ellenorzes') + esc(t('wz.allOk')) + '</button>' +
        '<button type="button" data-wz="reviewLearned">' + esc(t('wz.oneByOne')) + '</button></div>';
    } else if (s === 'done') {
      var inc = state.rows.filter(function (r) { return r.include && r.target !== 'skip' && r.target.charAt(0) !== '_'; });
      body = '<p class="wz-q">' + esc(state.full ? t('wz.doneQ') : t('wz.autoQ').replace('{n}', inc.length)) + '</p>' +
        (state.full ? '' : '<label class="wz-period"><b class="cap">' + esc(ctx.monthName(state.period || '')) + '</b> · ' + esc(t('wz.periodFix')) +
          ' <input type="month" data-imp="period" value="' + esc(state.period) + '"></label>' +
          '<span class="imp-exists" ' + (ctx.exists(state.period) ? '' : 'hidden') + '>' + esc(t('imp.exists')) + '</span>') +
        '<div class="imp-alert" data-imp-out="alert" hidden></div>' +
        '<div class="imp-totals" data-imp-out="totals"></div>' +
        '<div class="wz-btns"><button type="button" class="primary" data-imp="apply"></button>' +
          (state.full ? '' : '<button type="button" data-wz="reviewAll">' + esc(t('wz.reviewAll')) + '</button>') + '</div>' +
        '<details class="wz-sum"><summary>' + esc(t('wz.doneList').replace('{n}', inc.length)) + '</summary><ul class="wz-list">' + inc.map(function (r) {
          return '<li><span>' + esc(targetName(r.target)) + '<small>' + esc(r.label) + '</small></span><b class="num">' + esc(fmtAmt(r)) + '</b></li>';
        }).join('') + '</ul></details>' +
        '<p class="wz-help">' + esc(t('wz.learnNote')) + '</p>';
    } else {
      var i = +s.slice(1), r = state.rows[i], known = r.matched && r.target !== 'skip';
      var name = known ? targetName(r.target) : '';
      var q = !known ? t('wz.qWhat') : r.target === '_gross' ? t('wz.qGross') : r.target === '_net' ? t('wz.qNet')
        : t('wz.qIs').replace('{az}', az(name)).replace('{x}', name);
      body = (known ? kindTag(r.target) : '<span class="wz-tag warn">' + esc(t('wz.tagUnknown')) + '</span>') +
        '<p class="wz-q">' + esc(q) + '</p>' +
        '<p class="wz-src"><span>' + esc(t('wz.orig')) + '</span> „' + esc(r.line) + '”</p>' +
        '<div class="wz-amt num">' + esc(fmtAmt(r)) + '</div>' +
        (r.suspicious ? '<p class="imp-sus">⚠ ' + esc(t('imp.suspicious')) + '</p>' : '') +
        (known && targetHelp(r.target) ? '<p class="wz-help">' + esc(targetHelp(r.target)) + '</p>' : '') +
        (r.numbers && r.numbers.length > 1 ? '<p class="wz-sub">' + esc(t('wz.whichNum')) + '</p><div class="wz-chips">' + r.numbers.map(function (x, k) {
          return '<button type="button" data-wz="num" data-k="' + k + '" aria-pressed="' + (Math.abs(x) === Math.abs(r.amount)) + '">' + esc(r.kind === 'amount' ? ctx.money(x) : String(x)) + '</button>';
        }).join('') + '</div>' : '') +
        '<details class="wz-fix"><summary>' + esc(t('wz.fix')) + '</summary><input type="number" step="any" inputmode="decimal" data-wz-amount value="' + esc(r.amount) + '" aria-label="' + esc(t('imp.col.amount')) + '"></details>' +
        (known && !state.choosing
          ? '<div class="wz-btns"><button type="button" class="primary" data-wz="yes">' + icon('ellenorzes') + esc(t('wz.yes')) + '</button>' +
            '<button type="button" data-wz="other">' + esc(t('wz.other')) + '</button>' +
            '<button type="button" class="ghost" data-wz="skip">' + esc(t('wz.skip')) + '</button></div>'
          : (known ? '' : '<p class="wz-help">' + esc(t('wz.unknownHelp')) + '</p>' +
              '<div class="wz-btns"><button type="button" class="primary" data-wz="skip">' + esc(t('wz.skip')) + '</button>' +
              (unknownLeft() > 1 ? '<button type="button" data-wz="skipUnknown">' + esc(t('wz.skipUnknown').replace('{n}', unknownLeft())) + '</button>' : '') + '</div>') +
            '<p class="wz-sub">' + esc(known ? t('wz.pickOther') : t('wz.pickOr')) + '</p>' + targetChooser(r) +
            (known ? '<div class="wz-btns"><button type="button" class="ghost" data-wz="skip">' + esc(t('wz.skip')) + '</button></div>' : ''));
    }
    el.innerHTML = '<div class="imp-box wiz">' + head() +
      '<div class="wz-prog" role="progressbar" aria-valuemin="1" aria-valuemax="' + n + '" aria-valuenow="' + (state.step + 1) + '"><i style="width:' + pctDone + '%"></i></div>' +
      '<p class="wz-count">' + esc(t('wz.step').replace('{i}', state.step + 1).replace('{n}', n)) + '</p>' +
      '<div class="wz-card" tabindex="-1">' + body + '</div>' +
      '<div class="wz-nav"><button type="button" data-wz="prev"' + (state.step ? '' : ' disabled') + '>‹ ' + esc(t('wz.prev')) + '</button>' +
        '<button type="button" class="ghost" data-wz="table">' + esc(t('wz.tableView')) + '</button></div>' +
    '</div>';
    if (s === 'done') updateTotals();
    var card = el.querySelector('.wz-card'); if (card) card.focus({ preventScroll: true });
    var box = el.querySelector('.imp-box'); if (box) box.scrollTop = 0;
  }

  /** Hány ismeretlen sor van még hátra (a mostanival együtt)? */
  function unknownLeft() {
    var n = 0;
    for (var k = state.step; k < state.steps.length; k++) {
      var s = state.steps[k];
      if (/^r\d+$/.test(s)) { var r = state.rows[+s.slice(1)]; if (!r.matched && !r.reviewed) n++; }
    }
    return n;
  }

  function retarget(r, v) {
    r.target = v; r.matched = true; r.reviewed = true;
    var nums = r.numbers || [];
    if (/^work\./.test(v)) {
      r.kind = /Days$/.test(v) ? 'days' : 'hours';
      if (!(Math.abs(r.amount) < 400)) { var sm = nums.filter(function (x) { return Math.abs(x) < 400; }); if (sm.length) r.amount = sm[0]; }
    } else {
      if (r.kind !== 'amount' && nums.length) {
        r.amount = nums.reduce(function (a, b) { return Math.abs(b) > Math.abs(a) ? b : a; }, nums[0]);
      }
      r.kind = 'amount';
    }
    if (/^deductions\./.test(v) && r.amount < 0) r.amount = -r.amount;
    r.suspicious = r.kind === 'amount' && Math.abs(r.amount) > P.SUSPICIOUS;
    r.include = v !== 'skip' && v.charAt(0) !== '_' && !r.suspicious;
    if (v === '_gross') state.result.refs.gross = r.amount;
    if (v === '_net') state.result.refs.net = r.amount;
  }

  function wizAction(b) {
    var a = b.getAttribute('data-wz'), s = state.steps[state.step];
    var r = /^r\d+$/.test(s || '') ? state.rows[+s.slice(1)] : null;
    switch (a) {
      case 'next': case 'acceptLearned': state.step++; break;
      case 'prev': if (state.step > 0) state.step--; state.choosing = false; break;
      case 'reviewLearned':
        state.steps.splice(state.step + 1, 0, ...state.learnedIdx.map(function (i) { return 'r' + i; }));
        state.step++; break;
      case 'yes':
        r.reviewed = true;
        if (r.target === '_gross') state.result.refs.gross = r.amount;
        if (r.target === '_net') state.result.refs.net = r.amount;
        r.include = r.target.charAt(0) !== '_' && !r.suspicious;
        if (r.suspicious && r.target.charAt(0) !== '_') r.include = true; // a felhasználó kifejezetten jóváhagyta
        state.step++; break;
      case 'other': state.choosing = true; break;
      case 'reviewAll': buildQueue(true); break;
      case 'skipUnknown':
        // a mostani és az összes hátralévő ismeretlen sor kihagyása, majd ugrás a következő ismert sorra
        state.steps = state.steps.filter(function (st, k) {
          if (k < state.step || !/^r\d+$/.test(st)) return true;
          var x = state.rows[+st.slice(1)];
          if (!x.matched && !x.reviewed) { x.include = false; x.target = 'skip'; x.reviewed = true; return false; }
          return true;
        });
        state.choosing = false; break;
      case 'target': retarget(r, b.getAttribute('data-v')); state.choosing = false; state.step++; break;
      case 'skip': r.include = false; r.target = 'skip'; r.reviewed = true; state.choosing = false; state.step++; break;
      case 'num':
        var k = +b.getAttribute('data-k');
        r.amount = r.numbers[k]; r.pickIdx = k; r.reviewed = true;
        if (/^deductions\./.test(r.target) && r.amount < 0) r.amount = -r.amount;
        r.suspicious = r.kind === 'amount' && Math.abs(r.amount) > P.SUSPICIOUS;
        break;
      case 'table': state.mode = 'table'; renderReview(); return;
      case 'wizard': state.mode = 'wizard'; break;
    }
    state.step = Math.max(0, Math.min(state.step, state.steps.length - 1));
    renderWizard();
  }

  /** Fejlesztéshez / bemutatóhoz: kész szövegsorok betöltése fájl nélkül. */
  function loadLines(c, lines, name) {
    open(c || ctx);
    state.fileName = name || 'minta.txt'; state.previews = []; state.rawLines = lines; state.pick = 'auto';
    state.mode = 'wizard';
    reparse();
    state.period = state.result.period || ctx.current();
    buildQueue(); renderCurrent();
  }



  function money0(v) { return ctx.money(v); }
  function numSelect(i, r) {
    if (!r.numbers || r.numbers.length < 2 || r.kind !== 'amount') return '';
    var h = '<select class="imp-pick" data-imp-row="' + i + '" data-f="pick" aria-label="' + esc(t('imp.pickNum')) + '" title="' + esc(t('imp.pickNum')) + '">';
    r.numbers.forEach(function (n, k) {
      h += '<option value="' + k + '"' + (n === r.amount ? ' selected' : '') + '>' + esc(money0(n)) + '</option>';
    });
    return h + '</select>';
  }

  function showError(msg) {
    var e = el.querySelector('.imp-err');
    if (e) { e.textContent = msg; e.hidden = false; }
    var p = el.querySelector('.imp-progress');
    if (p) p.hidden = true;
  }

  function targetSelect(i, cur) {
    var h = '<select data-imp-row="' + i + '" data-f="target" aria-label="' + esc(t('imp.col.target')) + '">';
    TARGET_GROUPS.forEach(function (g) {
      h += '<optgroup label="' + esc(t(g[0])) + '">';
      g[1].forEach(function (o) {
        h += '<option value="' + o[0] + '"' + (o[0] === cur ? ' selected' : '') + '>' + esc(lbl(o[1])) + '</option>';
      });
      h += '</optgroup>';
    });
    return h + '</select>';
  }

  function renderReview() {
    var rows = state.rows;
    var unmatched = rows.filter(function (r) { return !r.matched; }).length;
    var exists = ctx.exists(state.period);
    var h = '<div class="imp-box wide">' + head() +
      '<div class="imp-grid">' +
        '<div class="imp-preview">' + '<h3>' + esc(t('imp.preview')) + '</h3><div class="imp-pages"></div>' +
          '<p class="imp-file">' + esc(state.fileName) + '</p></div>' +
        '<div class="imp-review">' +
          '<div class="imp-period"><label>' + esc(lbl('ctl.month')) +
            ' <input type="month" data-imp="period" value="' + esc(state.period) + '"></label>' +
            '<span class="imp-exists" ' + (exists ? '' : 'hidden') + '>' + esc(t('imp.exists')) + '</span></div>' +
          '<p class="intro">' + esc(t('imp.reviewHelp')) + '</p>' +
          '<div class="imp-layout"><button type="button" class="primary" data-wz="wizard">' + esc(t('wz.wizardView')) + '</button><label>' + esc(t('imp.pick')) + ' <select data-imp="pick">' +
            ['auto', 'last', 'month'].map(function (v) {
              return '<option value="' + v + '"' + (state.pick === v ? ' selected' : '') + '>' + esc(t('imp.pick.' + v)) + '</option>';
            }).join('') + '</select></label>' +
            (state.result.layout.ytd ? '<small>' + esc(t('imp.ytdFound')) + '</small>' : '') + '</div>' +
          '<div class="imp-alert" data-imp-out="alert" hidden></div>' +
          (unmatched ? '<p class="imp-warn">⚠ ' + esc(t('imp.unmatched').replace('{n}', unmatched)) + '</p>' : '') +
          '<div class="imp-rows">' + rows.map(function (r, i) {
            var cls = r.target.indexOf('deductions.') === 0 ? 'minus' : (r.target.indexOf('earnings.') === 0 || r.target.indexOf('payment.') === 0) ? 'plus' : r.target.charAt(0) === '_' ? 'info' : '';
            return '<div class="imp-row ' + cls + (r.matched ? '' : ' unmatched') + (r.include ? '' : ' off') + (r.suspicious ? ' suspicious' : '') + '">' +
              '<input type="checkbox" data-imp-row="' + i + '" data-f="include"' + (r.include ? ' checked' : '') + ' aria-label="' + esc(t('imp.col.include')) + '">' +
              '<div class="imp-src"><input type="text" data-imp-row="' + i + '" data-f="label" value="' + esc(r.label) + '" aria-label="' + esc(t('extra.label')) + '">' +
                '<small title="' + esc(t('imp.original')) + '">' + esc(r.line) + '</small>' +
                (r.suspicious ? '<small class="imp-sus">⚠ ' + esc(t('imp.suspicious')) + '</small>' : '') + '</div>' +
              '<div class="imp-amt"><input type="number" step="any" inputmode="decimal" data-imp-row="' + i + '" data-f="amount" value="' + esc(r.amount) + '" aria-label="' + esc(t('imp.col.amount')) + '">' +
              numSelect(i, r) + '</div>' +
              targetSelect(i, r.target) +
            '</div>';
          }).join('') + '</div>' +
          '<div class="imp-totals" data-imp-out="totals"></div>' +
          '<details class="imp-raw"><summary>' + esc(t('imp.raw')) + ' (' + state.result.lines.length + ')</summary><pre>' +
            esc(state.result.lines.join('\n')) + '</pre></details>' +
          '<div class="imp-actions">' +
            '<button type="button" data-imp="again">' + esc(t('imp.again')) + '</button>' +
            '<button type="button" class="primary" data-imp="apply"></button>' +
          '</div>' +
        '</div>' +
      '</div></div>';
    el.innerHTML = h;
    var pages = el.querySelector('.imp-pages');
    (state.previews || []).forEach(function (p) { p.className = 'imp-page'; pages.appendChild(p); });
    updateTotals();
  }

  function updateTotals() {
    var m = P.buildMonth(state.rows, state.period || '2026-01', Calc.emptyMonth);
    var r = Calc.compute(m), refs = state.result.refs;
    function line(key, calc, ref) {
      var st = ref === undefined ? '' : Math.abs(calc - ref) <= 1 ? '<span class="badge good">' + '<span class="ic" aria-hidden="true" style="--src:url(/bertukor/assets/icons/ellenorzes.svg)"></span>' + ' ' + esc(t('check.ok')) + '</span>'
        : '<span class="badge bad">' + '<span class="ic" aria-hidden="true" style="--src:url(/bertukor/assets/icons/elteres.svg)"></span>' + ' ' + esc(t('check.bad')) + ' (' + ctx.money(calc - ref) + ')</span>';
      return '<div><span>' + esc(lbl(key)) + '</span><strong>' + ctx.money(calc) + '</strong>' +
        (ref === undefined ? '' : '<small>' + esc(t('imp.onSlip')) + ': ' + ctx.money(ref) + '</small>') + st + '</div>';
    }
    var box = el.querySelector('[data-imp-out="totals"]');
    if (box) box.innerHTML = line('earn.gross', r.gross, refs.gross) + line('ded.net', r.net, refs.net) +
      line('pay.transferCalc', r.transferCalc, r.actual === null ? undefined : r.actual);
    var al = el.querySelector('[data-imp-out="alert"]');
    if (al) {
      var msgs = [];
      if (r.net < 0) msgs.push(t('imp.a.negNet'));
      if (refs.gross !== undefined && Math.abs(r.gross - refs.gross) > 1) msgs.push(t('imp.a.gross'));
      if (refs.net !== undefined && Math.abs(r.net - refs.net) > 1) msgs.push(t('imp.a.net'));
      if (state.rows.some(function (x) { return x.suspicious; })) msgs.push(t('imp.a.sus'));
      if (msgs.length) msgs.push(t('imp.a.hint'));
      al.hidden = !msgs.length;
      al.innerHTML = msgs.map(function (x) { return '<p>⚠ ' + esc(x) + '</p>'; }).join('');
    }
    var btn = el.querySelector('[data-imp="apply"]');
    if (btn) btn.textContent = t('imp.apply').replace('{m}', ctx.monthName(state.period || ''));
    var ex = el.querySelector('.imp-exists');
    if (ex) ex.hidden = !ctx.exists(state.period);
  }

  function onInput(e) {
    if (e.target.hasAttribute('data-wz-amount')) {
      var cs = state.steps[state.step], wr = state.rows[+cs.slice(1)];
      wr.amount = e.target.value === '' ? null : Number(e.target.value); wr.reviewed = true; wr.pickIdx = undefined;
      if (wr.kind === 'amount') wr.suspicious = Math.abs(wr.amount) > P.SUSPICIOUS;
      var am = el.querySelector('.wz-amt'); if (am) am.textContent = fmtAmt(wr);
      return;
    }
    var i = e.target.getAttribute('data-imp-row');
    if (i === null) {
      if (e.target.getAttribute('data-imp') === 'period') {
        state.period = e.target.value; updateTotals();
        var pm = el.querySelector('.wz-amt.cap, .wz-period b.cap'); if (pm) pm.textContent = ctx.monthName(state.period || '');
      }
      return;
    }
    var r = state.rows[+i], f = e.target.getAttribute('data-f');
    if (f === 'amount') r.amount = e.target.value === '' ? null : Number(e.target.value);
    if (f === 'label') r.label = e.target.value;
    updateTotals();
  }

  function onChange(e) {
    var a = e.target.getAttribute('data-imp');
    if (a === 'file' && e.target.files && e.target.files[0]) { handleFile(e.target.files[0]); return; }
    if (a === 'pick') { state.pick = e.target.value; reparse(); buildQueue(); renderCurrent(); return; }
    var i = e.target.getAttribute('data-imp-row');
    if (i === null) return;
    var r = state.rows[+i], f = e.target.getAttribute('data-f');
    r.reviewed = true;
    var rowEl = e.target.closest('.imp-row');
    if (f === 'pick') {
      r.amount = r.numbers[+e.target.value];
      r.suspicious = Math.abs(r.amount) > P.SUSPICIOUS;
      rowEl.querySelector('[data-f="amount"]').value = r.amount;
      rowEl.classList.toggle('suspicious', !!r.suspicious);
      var sus = rowEl.querySelector('.imp-sus'); if (sus) sus.hidden = !r.suspicious;
    }
    if (f === 'include') { r.include = e.target.checked; rowEl.classList.toggle('off', !r.include); }
    if (f === 'target') {
      r.target = e.target.value; r.matched = true;
      r.include = r.target !== 'skip' && r.target.charAt(0) !== '_';
      rowEl.querySelector('[data-f="include"]').checked = r.include;
      rowEl.classList.remove('unmatched');
      rowEl.classList.toggle('off', !r.include);
      rowEl.classList.toggle('minus', r.target.indexOf('deductions.') === 0);
      rowEl.classList.toggle('plus', /^(earnings|payment)\./.test(r.target));
      rowEl.classList.toggle('info', r.target.charAt(0) === '_');
      if (r.target === '_gross') state.result.refs.gross = r.amount;
      if (r.target === '_net') state.result.refs.net = r.amount;
    }
    updateTotals();
  }

  function onClick(e) {
    if (e.target === el) { close(); return; }
    var w = e.target.closest('[data-wz]');
    if (w && !w.disabled) { wizAction(w); return; }
    var b = e.target.closest('[data-imp]');
    if (!b || b.tagName === 'INPUT') return;
    var a = b.getAttribute('data-imp');
    if (a === 'close') close();
    if (a === 'demo') { loadLines(ctx, DEMO_LINES, t('wz.demoFile')); return; }
    if (a === 'again') { state = { urls: state.urls }; renderStart(); }
    if (a === 'apply') {
      if (!/^\d{4}-\d{2}$/.test(state.period || '')) { alert(t('imp.e.period')); return; }
      if (ctx.saveTemplate) ctx.saveTemplate(P.learn(state.rows, ctx.template ? ctx.template() : null));
      var ok = ctx.apply(state.period, state.rows, { fileName: state.fileName, importedAt: new Date().toISOString(), lines: state.result.lines });
      if (ok) close();
    }
  }

  window.BerTukorImport = { open: open, close: close, itemsToLines: itemsToLines, loadLines: loadLines };
})();
