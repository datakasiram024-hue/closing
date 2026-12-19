/* Antarmuka dashboard closing kasir. Semua data diolah di browser. */
(function () {
  'use strict';
  var C = window.Core;

  /* ---------- Util ---------- */
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  function el(tag, attrs) {
    var e = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (v == null || v === false) return;
      if (k === 'class') e.className = v;
      else if (k === 'text') e.textContent = v;
      else if (k.indexOf('on') === 0) e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v === true ? '' : v);
    });
    for (var i = 2; i < arguments.length; i++) append(e, arguments[i]);
    return e;
  }
  function append(e, c) {
    if (c == null || c === false) return;
    if (Array.isArray(c)) return c.forEach(function (x) { append(e, x); });
    e.append(c.nodeType ? c : document.createTextNode(String(c)));
  }
  var nf = function (n) { return Math.round(n).toLocaleString('id-ID'); };
  var rp = function (n) { var v = Math.round(n); return (v < 0 ? '-' : '') + 'Rp ' + Math.abs(v).toLocaleString('id-ID'); };
  var compact = function (n) {
    var a = Math.abs(n);
    if (a >= 1e9) return (n / 1e9).toLocaleString('id-ID', { maximumFractionDigits: 1 }) + ' M';
    if (a >= 1e6) return (n / 1e6).toLocaleString('id-ID', { maximumFractionDigits: 1 }) + ' jt';
    if (a >= 1e3) return Math.round(n / 1e3).toLocaleString('id-ID') + ' rb';
    return String(Math.round(n));
  };
  var pct = function (n) { return (n >= 0 ? '+' : '') + n.toLocaleString('id-ID', { maximumFractionDigits: 1 }) + '%'; };
  function td(text, cls) { return el('td', { class: cls || null, text: text }); }
  function th(text, cls) { return el('th', { class: cls || null, text: text }); }
  function table(head, rows, foot) {
    return el('table', null,
      el('thead', null, el('tr', null, head)),
      el('tbody', null, rows),
      foot ? el('tfoot', null, foot) : null);
  }
  function kpi(k, v, s, hero) {
    return el('div', { class: 'kpi' + (hero ? ' hero' : '') }, el('div', { class: 'k', text: k }), el('div', { class: 'v', text: v }), s ? el('div', { class: 's', text: s }) : null);
  }
  function clear(e) { while (e.firstChild) e.removeChild(e.firstChild); return e; }

  /* ---------- State ---------- */
  var S = { model: null, schema: {}, fileName: '', ref: null, win: null, mode: 'day', ppob: {}, qty: { tunai: {}, ppob: {} }, targets: {}, harian: { from: '', to: '', kasir: '' } };
  var KERTAS = [100000, 75000, 50000, 20000, 10000, 5000, 2000, 1000];
  var KOIN = [1000, 500, 200, 100, 50, 25];

  /* ---------- Navigasi ---------- */
  var PAGES = [
    ['beranda', 'Beranda'], ['setoran-harian', 'Setoran Harian'], ['setoran-bank', 'Setoran Bank'],
    ['performa-toko', 'Performa Toko'], ['ekspor-excel', 'Ekspor Excel']
  ];
  var RENDER = {};
  var dirty = {};
  function buildTabs() {
    var nav = $('#tabs');
    PAGES.forEach(function (p) {
      nav.append(el('button', { type: 'button', 'data-p': p[0], onclick: function () { go(p[0]); } }, p[1]));
    });
  }
  function go(id) {
    try { history.replaceState(null, '', '#' + id); } catch (e) { /* diabaikan */ }
    show(id);
  }
  function show(id) {
    if (!PAGES.some(function (p) { return p[0] === id; })) id = 'beranda';
    $$('.page').forEach(function (p) { p.classList.toggle('active', p.id === 'page-' + id); });
    $$('#tabs button').forEach(function (b) { if (b.dataset.p === id) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
    if (S.model && dirty[id] !== false && RENDER[id]) { RENDER[id](); dirty[id] = false; }
    else if (S.model && RENDER[id] && id === 'beranda') { resizeCharts(); }
    window.scrollTo(0, 0);
  }
  function invalidateAll() { PAGES.forEach(function (p) { dirty[p[0]] = true; }); }
  function currentPage() { var b = $('#tabs button[aria-current]'); return b ? b.dataset.p : 'beranda'; }

  /* ---------- Unggah & muat file ---------- */
  function setMsg(text, kind) {
    var m = $('#loadMsg');
    if (!text) { m.hidden = true; return; }
    m.hidden = false; m.className = 'msg' + (kind ? ' ' + kind : ''); m.textContent = text;
  }
  function initUpload() {
    var drop = $('#drop'), input = $('#file');
    $('#pickBtn').addEventListener('click', function (e) { e.stopPropagation(); input.click(); });
    $('#changeBtn').addEventListener('click', function () { $('#uploadCard').hidden = false; $('#uploadCard').scrollIntoView({ block: 'center' }); });
    drop.addEventListener('click', function () { input.click(); });
    drop.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } });
    ['dragenter', 'dragover'].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add('over'); }); });
    ['dragleave', 'drop'].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove('over'); }); });
    drop.addEventListener('drop', function (e) { var f = e.dataTransfer && e.dataTransfer.files[0]; if (f) loadFile(f); });
    input.addEventListener('change', function () { if (input.files[0]) loadFile(input.files[0]); input.value = ''; });
  }
  function loadFile(file) {
    setMsg('Membaca ' + file.name + ' ...');
    file.text().then(function (text) {
      // beri kesempatan UI menampilkan pesan sebelum parsing
      return new Promise(function (r) { setTimeout(function () { r(text); }, 30); });
    }).then(function (text) {
      var tables = C.parseDump(text);
      if (!tables.c_tsale && !tables.m_tsale) {
        setMsg('Format file tidak dikenali. Pastikan ini adalah dump database kasir (pg_dump) yang berisi tabel penjualan c_tsale.', 'err');
        return;
      }
      S.schema = C.parseSchema(text);
      S.model = C.buildModel(tables);
      S.fileName = file.name;
      if (!S.model.headers.length) { setMsg('Tabel penjualan ditemukan, tetapi tidak berisi transaksi.', 'err'); S.model = null; return; }
      S.ppob = {}; S.qty = { tunai: {}, ppob: {} }; S.targets = {};
      S.harian = { from: '', to: '', kasir: '' };
      S.ref = C.addDays(S.model.maxDate, 1);
      afterLoad();
    }).catch(function (e) { setMsg('Gagal membaca file: ' + (e && e.message ? e.message : e), 'err'); });
  }
  function afterLoad() {
    var M = S.model;
    document.body.classList.add('has-data');
    setMsg('');
    $('#uploadCard').hidden = true;
    $('#dataBar').hidden = false;
    $('#dbFile').textContent = S.fileName;
    $('#dbMeta').textContent = M.headers.length.toLocaleString('id-ID') + ' struk, ' + M.shifts.length + ' shift kasir, data ' + C.fmtDate(M.dates[0]) + ' sampai ' + C.fmtDate(M.dates[1]);
    $('#storeName').textContent = M.store ? M.store.nama_store + ' (' + M.store.kd_store + ')' : 'Data dimuat';
    $('#refDate').value = S.ref;
    S.win = C.window3m(S.ref);
    invalidateAll();
    resetBankInputs();
    show(currentPage());
  }
  function initRef() {
    $('#refDate').addEventListener('change', function (e) {
      if (!e.target.value) return;
      S.ref = e.target.value; S.win = C.window3m(S.ref);
      invalidateAll(); show(currentPage());
    });
  }

  /* ---------- Grafik ---------- */
  var charts = {};
  function cssv(n) { return getComputedStyle(document.documentElement).getPropertyValue(n).trim(); }
  function mkChart(id, cfg) {
    if (charts[id]) charts[id].destroy();
    var cv = document.getElementById(id);
    charts[id] = new Chart(cv, cfg);
  }
  function resizeCharts() { Object.keys(charts).forEach(function (k) { try { charts[k].resize(); } catch (e) { /* diabaikan */ } }); }
  function baseOpts(extra) {
    var ink = cssv('--muted'), line = cssv('--line');
    var o = {
      responsive: true, maintainAspectRatio: false, animation: false,
      plugins: { legend: { labels: { color: ink, boxWidth: 12, font: { family: 'Inter' } } }, tooltip: { callbacks: {} } },
      scales: {
        x: { ticks: { color: ink, font: { family: 'Inter' }, maxRotation: 0, autoSkip: true, maxTicksLimit: 8 }, grid: { display: false }, border: { color: line } },
        y: { beginAtZero: true, ticks: { color: ink, font: { family: 'Inter' }, callback: function (v) { return compact(v); } }, grid: { color: line }, border: { display: false } }
      }
    };
    return Object.assign(o, extra || {});
  }
  function showChart(canvasId, noteId, hasData) {
    var cv = document.getElementById(canvasId);
    cv.parentElement.hidden = !hasData;
    document.getElementById(noteId).hidden = hasData;
  }
  if (window.matchMedia) {
    var mq = window.matchMedia('(prefers-color-scheme: dark)');
    var rerender = function () { if (S.model) { invalidateAll(); show(currentPage()); } };
    if (mq.addEventListener) mq.addEventListener('change', rerender);
  }

  /* ---------- Beranda ---------- */
  RENDER['beranda'] = function () {
    var M = S.model, w = S.win;
    $('#winLabel').textContent = C.fmtDate(w.start) + ' sampai ' + C.fmtDate(w.end) + ' (tanggal acuan ' + C.fmtDate(S.ref) + ')';
    var hs = M.headers.filter(function (h) { return h.tgl >= w.start && h.tgl <= w.end; });
    var net = 0, setor = 0;
    hs.forEach(function (h) { net += h.net; setor += h.setoran; });
    var k = clear($('#kpiHome'));
    k.append(
      kpi('Total setoran', rp(setor), '3 bulan berjalan', true),
      kpi('Penjualan bersih', rp(net), 'Total penjualan dikurangi diskon'),
      kpi('Jumlah struk', nf(hs.length), hs.length ? 'Rata-rata ' + rp(net / hs.length) + ' per struk' : '-'),
      kpi('Hari ada transaksi', nf(Object.keys(C.dailySales(M, w.start, w.end)).length), 'dari ' + nf(daysBetween(w.start, w.end) + 1) + ' hari pada periode')
    );

    // a. penjualan
    var days = C.dailySales(M, w.start, w.end), months = C.monthlySales(M, w.start, w.end);
    var labels = [], vals = [];
    if (S.mode === 'day') {
      for (var d = w.start; d <= w.end; d = C.addDays(d, 1)) { labels.push(C.fmtDate(d).slice(0, -5)); vals.push(days[d] || 0); }
    } else {
      var cur = C.monthKey(w.start), last = C.monthKey(w.end);
      while (cur <= last) { labels.push(C.monthLabel(cur)); vals.push(months[cur] ? months[cur].net : 0); cur = C.monthKey(C.addDays(cur + '-01', 32)); }
    }
    var has = vals.some(function (v) { return v > 0; });
    showChart('chSales', 'noteSales', has);
    if (has) {
      var o = baseOpts({ plugins: { legend: { display: false }, tooltip: { callbacks: { label: function (c) { return rp(c.parsed.y); } } } } });
      mkChart('chSales', { type: 'bar', data: { labels: labels, datasets: [{ label: 'Penjualan bersih', data: vals, backgroundColor: cssv('--c1'), borderRadius: 4, maxBarThickness: 36 }] }, options: o });
    }

    // b. kasir
    var kp = C.kasirPerformance(M, w.start, w.end);
    showChart('chKasir', 'noteKasir', kp.length > 0);
    if (kp.length) {
      var mk = []; var c2 = C.monthKey(w.start), l2 = C.monthKey(w.end);
      while (c2 <= l2) { mk.push(c2); c2 = C.monthKey(C.addDays(c2 + '-01', 32)); }
      var pal = [cssv('--c1'), cssv('--c2'), cssv('--c3')];
      var o2 = baseOpts({
        indexAxis: 'y',
        plugins: { legend: { position: 'bottom', labels: { color: cssv('--muted'), boxWidth: 12, font: { family: 'Inter' } } }, tooltip: { callbacks: { label: function (c) { return c.dataset.label + ': ' + rp(c.parsed.x); } } } }
      });
      o2.scales.x = { stacked: true, beginAtZero: true, ticks: { color: cssv('--muted'), callback: function (v) { return compact(v); }, maxTicksLimit: 5 }, grid: { color: cssv('--line') }, border: { display: false } };
      o2.scales.y = { stacked: true, ticks: { color: cssv('--muted'), font: { family: 'Inter', size: 11 } }, grid: { display: false }, border: { color: cssv('--line') } };
      $('#boxKasir').style.height = Math.max(240, 60 + kp.length * 38) + 'px';
      mkChart('chKasir', { type: 'bar', data: { labels: kp.map(function (x) { return x.nama; }), datasets: mk.map(function (m, i) { return { label: C.monthLabel(m), data: kp.map(function (x) { return x.byMonth[m] || 0; }), backgroundColor: pal[i % pal.length], borderRadius: 3 }; }) }, options: o2 });
    }

    // c. member
    var mp = C.memberPerformance(M, w.start, w.end), top = mp.list.slice(0, 10);
    showChart('chMember', 'noteMember', top.length > 0);
    if (top.length) {
      var o3 = baseOpts({ indexAxis: 'y', plugins: { legend: { display: false }, tooltip: { callbacks: { label: function (c) { return c.parsed.x + ' kali belanja, total ' + rp(top[c.dataIndex].net); } } } } });
      o3.scales.x = { beginAtZero: true, ticks: { color: cssv('--muted'), precision: 0, maxTicksLimit: 6 }, grid: { color: cssv('--line') }, border: { display: false }, title: { display: true, text: 'Jumlah belanja memakai member', color: cssv('--muted') } };
      o3.scales.y = { ticks: { color: cssv('--muted'), font: { family: 'Inter', size: 11 } }, grid: { display: false }, border: { color: cssv('--line') } };
      $('#boxMember').style.height = Math.max(240, 60 + top.length * 34) + 'px';
      mkChart('chMember', { type: 'bar', data: { labels: top.map(function (x) { return x.nama.trim(); }), datasets: [{ data: top.map(function (x) { return x.kali; }), backgroundColor: cssv('--c2'), borderRadius: 4, maxBarThickness: 26 }] }, options: o3 });
    }
    var ms = clear($('#memberStats'));
    ms.append(
      el('div', null, el('b', { text: mp.total ? (mp.withMember / mp.total * 100).toLocaleString('id-ID', { maximumFractionDigits: 1 }) + '%' : '0%' }), 'struk memakai member (' + nf(mp.withMember) + ' dari ' + nf(mp.total) + ')'),
      el('div', null, el('b', { text: nf(mp.aktif) + ' dari ' + nf(mp.totalMember) }), 'member terdaftar yang bertransaksi')
    );

    // tabel shift
    var rows = M.shifts.slice().reverse().map(function (s) {
      return el('tr', null, td(C.fmtDate(s.tgl, true)), el('td', null, el('span', { class: 'chip' + (s.shift > 1 ? ' s2' : ''), text: 'Shift ' + s.shift })), td(s.nama), td(nf(s.trx), 'r'), td(rp(s.net), 'r'), td(rp(s.setoran), 'r setor'));
    });
    clear($('#homeShifts')).append(table([th('Tanggal'), th('Shift'), th('Kasir'), th('Struk', 'r'), th('Penjualan bersih', 'r'), th('Setoran', 'r setor')], rows));
  };
  function daysBetween(a, b) { return Math.round((C.toDate(b) - C.toDate(a)) / 864e5); }
  function initHome() {
    $$('.seg button').forEach(function (b) {
      b.addEventListener('click', function () {
        S.mode = b.dataset.mode;
        $$('.seg button').forEach(function (x) { x.classList.toggle('on', x === b); });
        if (S.model) RENDER['beranda']();
      });
    });
  }

  /* ---------- Setoran Harian ---------- */
  RENDER['setoran-harian'] = function () {
    var M = S.model, H = S.harian;
    var from = $('#hFrom'), to = $('#hTo'), ks = $('#hKasir');
    if (!from.value) { from.value = H.from || M.dates[0]; to.value = H.to || M.dates[1]; }
    from.min = to.min = M.dates[0]; from.max = to.max = M.dates[1];
    if (!ks.options.length) {
      ks.append(el('option', { value: '', text: 'Semua kasir' }));
      var seen = {};
      M.shifts.forEach(function (s) { if (!seen[s.kasir]) { seen[s.kasir] = 1; ks.append(el('option', { value: s.kasir, text: s.nama + ' (' + s.kasir + ')' })); } });
    }
    drawHarian();
  };
  function drawHarian() {
    var M = S.model, a = $('#hFrom').value, b = $('#hTo').value, kf = $('#hKasir').value;
    var list = M.shifts.filter(function (s) { return s.tgl >= a && s.tgl <= b && (!kf || String(s.kasir) === kf); });
    var tot = 0, net = 0, trx = 0;
    list.forEach(function (s) { tot += s.setoran; net += s.net; trx += s.trx; });
    var dates = {}; list.forEach(function (s) { dates[s.tgl] = 1; });
    clear($('#kpiHarian')).append(
      kpi('Total setoran', rp(tot), 'Seluruh kasir pada periode terpilih', true),
      kpi('Transaksi net', rp(net), nf(trx) + ' struk'),
      kpi('Jumlah hari', nf(Object.keys(dates).length), nf(list.length) + ' shift kasir')
    );
    var box = clear($('#harianList'));
    if (!list.length) box.append(el('div', { class: 'card empty-state', text: 'Tidak ada transaksi pada rentang tanggal dan kasir yang dipilih.' }));
    var byDate = {};
    list.forEach(function (s) { (byDate[s.tgl] = byDate[s.tgl] || []).push(s); });
    Object.keys(byDate).sort().reverse().forEach(function (d) {
      var ss = byDate[d], dt = 0, sums = { net: 0, hemat: 0, voucher: 0, card: 0, cash_out: 0, donasi: 0, trx: 0 };
      ss.forEach(function (s) { dt += s.setoran; Object.keys(sums).forEach(function (f) { sums[f] += s[f]; }); });
      var rows = ss.map(function (s) {
        return el('tr', null,
          el('td', null, el('span', { class: 'chip' + (s.shift > 1 ? ' s2' : ''), text: 'Shift ' + s.shift })),
          td(s.nama + ' (' + s.kasir + ')'), td(s.first.slice(0, 5) + ' - ' + s.last.slice(0, 5)), td(nf(s.trx), 'r'),
          td(rp(s.net), 'r'), td(minus(s.hemat), 'r'), td(minus(s.voucher), 'r'), td(minus(s.card), 'r'), td(minus(s.cash_out), 'r'), td(minus(s.donasi), 'r'),
          td(rp(s.setoran), 'r setor'), el('td', null, closeChip(s)));
      });
      var foot = ss.length > 1 ? el('tr', null, td('Total hari ini'), td(''), td(''), td(nf(sums.trx), 'r'), td(rp(sums.net), 'r'), td(minus(sums.hemat), 'r'), td(minus(sums.voucher), 'r'), td(minus(sums.card), 'r'), td(minus(sums.cash_out), 'r'), td(minus(sums.donasi), 'r'), td(rp(dt), 'r setor'), td('')) : null;
      box.append(el('div', { class: 'card day' },
        el('div', { class: 'day-h' }, el('div', { class: 'd', text: C.fmtDate(d, true) }), el('div', { class: 't' }, 'Setoran hari ini', el('b', { text: rp(dt) }))),
        el('div', { class: 'tbl-wrap' }, table([th('Shift'), th('Kasir'), th('Jam'), th('Struk', 'r'), th('Transaksi net', 'r'), th('Hemat special', 'r'), th('Voucher', 'r'), th('Non tunai', 'r'), th('Cash out', 'r'), th('Donasi', 'r'), th('Setoran', 'r setor'), th('Closing')], rows, foot))));
    });
    // per kasir
    var pk = {};
    list.forEach(function (s) { var o = pk[s.kasir] = pk[s.kasir] || { nama: s.nama, shift: 0, trx: 0, net: 0, setoran: 0 }; o.shift++; o.trx += s.trx; o.net += s.net; o.setoran += s.setoran; });
    var kl = Object.keys(pk).map(function (k) { return pk[k]; }).sort(function (x, y) { return y.setoran - x.setoran; });
    clear($('#harianKasir')).append(table([th('Kasir'), th('Jumlah shift', 'r'), th('Struk', 'r'), th('Transaksi net', 'r'), th('Total setoran', 'r setor')],
      kl.map(function (o) { return el('tr', null, td(o.nama), td(nf(o.shift), 'r'), td(nf(o.trx), 'r'), td(rp(o.net), 'r'), td(rp(o.setoran), 'r setor')); })));
  }
  function closeChip(s) { return el('span', { class: 'chip ' + (s.closed ? 'eod' : 'open'), text: s.closed ? 'EOD OK' : 'Open' }); }
  function minus(n) { return n ? '-' + rp(n) : rp(0); }
  function initHarian() {
    ['hFrom', 'hTo', 'hKasir'].forEach(function (id) { $('#' + id).addEventListener('change', function () { if (S.model) drawHarian(); }); });
    $('#hReset').addEventListener('click', function () { if (!S.model) return; $('#hFrom').value = S.model.dates[0]; $('#hTo').value = S.model.dates[1]; $('#hKasir').value = ''; drawHarian(); });
  }

  /* ---------- Setoran Bank ---------- */
  function resetBankInputs() {
    $('#bkTgl').value = ''; $('#bkHari').value = 'Senin';
    $('#bkWarn').hidden = true;
    S.ppob = {}; S.qty = { tunai: {}, ppob: {} }; S.bankInit = false;
    $('#cardTunai').textContent = ''; $('#cardPpob').textContent = '';
    delete $('#cardTunai').dataset.built;
  }
  RENDER['setoran-bank'] = function () {
    if (!$('#cardTunai').dataset.built) {
      buildDenom($('#cardTunai'), 'tunai', 'Setoran Tunai', 'Total uang fisik');
      buildDenom($('#cardPpob'), 'ppob', 'Setoran PPOB', 'Total uang fisik PPOB');
      $('#cardTunai').dataset.built = '1';
    }
    var sg = C.bankSuggestions(S.model, 8);
    if (!S.bankInit) {
      S.bankInit = true;
      if (sg.length && !$('#bkTgl').value) { $('#bkTgl').value = sg[0].tgl; $('#bkHari').value = sg[0].hari; }
    }
    var box = clear($('#bkSuggest'));
    $('#bkSuggestBox').hidden = !sg.length;
    sg.forEach(function (x) {
      var b = el('button', { type: 'button', class: x.tgl === $('#bkTgl').value ? 'on' : null }, el('b', { text: x.hari + ', ' + C.fmtDate(x.tgl) }), el('span', { text: rp(x.total) }));
      b.addEventListener('click', function () { $('#bkTgl').value = x.tgl; $('#bkHari').value = x.hari; drawBankDays(); markSuggest(); });
      box.append(b);
    });
    drawBankDays();
  };
  function markSuggest() {
    var v = $('#bkTgl').value, sg = C.bankSuggestions(S.model, 8);
    $$('#bkSuggest button').forEach(function (b, i) { b.classList.toggle('on', sg[i] && sg[i].tgl === v); });
  }
  function bankDatesNow() {
    var t = $('#bkTgl').value, h = $('#bkHari').value;
    return t ? C.bankDates(t, h) : [];
  }
  function drawBankDays() {
    var M = S.model, t = $('#bkTgl').value, h = $('#bkHari').value;
    var dates = bankDatesNow(), box = clear($('#bkDays')), warn = $('#bkWarn');
    warn.hidden = true;
    if (t) {
      var real = C.hariName(t);
      if (real !== h) { warn.hidden = false; warn.textContent = 'Tanggal ' + C.fmtDate(t) + ' jatuh pada hari ' + real + '. Periode dihitung mengikuti hari setoran yang dipilih (' + h + ').'; }
    }
    if (dates.length && !dates.some(function (d) { return M.shiftsByDate[d]; })) {
      warn.hidden = false;
      warn.textContent = 'Tidak ada transaksi pada ' + C.fmtDate(dates[0]) + (dates.length > 1 ? ' sampai ' + C.fmtDate(dates[dates.length - 1]) : '') + ', sehingga semua nilai Rp 0. Data transaksi hanya ada pada tanggal tertentu. Pilih salah satu periode di bawah, atau ganti tanggal setoran.';
    }
    $('#bkRange').textContent = dates.length ? C.fmtDate(dates[0], true) + (dates.length > 1 ? ' s/d ' + C.fmtDate(dates[dates.length - 1], true) : '') : 'Isi tanggal setoran terlebih dahulu';
    if (!dates.length) box.append(el('div', { class: 'card empty-state', text: 'Isi tanggal setoran untuk menampilkan setoran kasir per shift dan kolom PPOB per hari.' }));
    dates.forEach(function (d) {
      var ss = M.shiftsByDate[d] || [];
      var rows = ss.length ? ss.map(function (s) {
        return el('tr', null, el('td', null, el('span', { class: 'chip' + (s.shift > 1 ? ' s2' : ''), text: 'Shift ' + s.shift })), td(s.nama), td(nf(s.trx) + ' struk', 'r'), td(rp(s.setoran), 'r setor'));
      }) : [el('tr', null, el("td", { colspan: 4, class: "neg", text: "Tidak ada data transaksi (dihitung Rp 0)." }))];
      var inp = el('input', { type: 'number', min: '0', step: '1', inputmode: 'numeric', placeholder: '0', 'aria-label': 'Total PPOB ' + C.fmtDate(d), 'data-d': d });
      if (S.ppob[d]) inp.value = S.ppob[d];
      inp.addEventListener('input', function () { S.ppob[d] = inp.value; updateBank(); });
      box.append(el('div', { class: 'card bk-day' },
        el('div', { class: 'bk-day-h' }, el('div', { class: 'd', text: C.fmtDate(d, true) }), el('label', { class: 'ppob-in' }, 'Total PPOB (Rp)', inp)),
        el('div', { class: 'tbl-wrap' }, table([th('Shift'), th('Kasir'), th('Struk', 'r'), th('Setoran', 'r setor')], rows,
          el('tr', { class: 'bk-sub' }, td('Subtotal hari'), td(''), td(''), el('td', { class: 'r', 'data-sub': d, text: '' }))))));
    });
    updateBank();
  }
  function bankTotals() {
    var dates = bankDatesNow(), setor = 0, ppob = 0, per = {};
    dates.forEach(function (d) {
      var s = 0; (S.model.shiftsByDate[d] || []).forEach(function (x) { s += x.setoran; });
      var p = Math.max(0, parseFloat(S.ppob[d]) || 0);
      setor += s; ppob += p; per[d] = s + p;
    });
    return { setor: setor, ppob: ppob, total: setor + ppob, per: per };
  }
  function buildDenom(card, key, title, totalLabel) {
    function block(head, kind, list) {
      var rows = list.map(function (v) {
        var id = kind + v;
        var inp = el('input', { type: 'number', min: '0', step: '1', inputmode: 'numeric', placeholder: '0', 'aria-label': head + ' ' + nf(v) });
        inp.addEventListener('input', function () { S.qty[key][id] = inp.value; updateBank(); });
        return el('tr', null, td(nf(v)), el('td', null, inp), el('td', { class: 'r', 'data-sum': key + id, text: '0' }));
      });
      return [el('h3', { text: head }), el('div', { class: 'tbl-wrap' }, table([th('Pecahan'), th('Qty'), th('Jumlah', 'r')], rows))];
    }
    append(card, [
      el('div', { class: 'card-h' }, el('div', null, el('h2', { text: title }), el('p', { class: 'sub', text: 'Isi jumlah lembar atau keping. Qty kosong dihitung 0.' }))),
      block('Uang kertas', 'k', KERTAS), block('Uang koin', 'c', KOIN),
      el('div', { class: 'sec-total' }, el('span', { text: totalLabel }), el('b', { 'data-fisik': key, text: 'Rp 0' }))]);
  }
  function fisik(key) {
    var tot = 0;
    [['k', KERTAS], ['c', KOIN]].forEach(function (g) {
      g[1].forEach(function (v) {
        var q = Math.max(0, Math.floor(parseFloat(S.qty[key][g[0] + v]) || 0));
        var s = q * v; tot += s;
        var cell = document.querySelector('[data-sum="' + key + g[0] + v + '"]');
        if (cell) cell.textContent = nf(s);
      });
    });
    return tot;
  }
  function updateBank() {
    if (!S.model) return;
    var T = bankTotals(), ft = fisik('tunai'), fp = fisik('ppob');
    $$('[data-sub]').forEach(function (c) { c.textContent = rp(T.per[c.dataset.sub] || 0); });
    $('#bkTarget').textContent = rp(T.total);
    $('#bkTargetSub').textContent = 'Setoran kasir ' + rp(T.setor) + ' + PPOB ' + rp(T.ppob);
    $('[data-fisik="tunai"]').textContent = rp(ft);
    $('[data-fisik="ppob"]').textContent = rp(fp);
    var box = clear($('#bkRecon'));
    var hasTarget = bankDatesNow().length > 0;
    var tf = ft + fp, r = C.reconcile(T.total, tf);
    box.append(
      el('div', { class: 'card-h' }, el('div', null, el('h2', { text: 'Pencocokan setoran' }), el('p', { class: 'sub', text: 'Uang fisik tunai ditambah uang fisik PPOB dibandingkan dengan jumlah yang harus disetor ke Bank.' }))),
      el('div', { class: 'recon-rows' },
        row('Setoran kasir', rp(T.setor)), row('Transaksi PPOB (input manual)', rp(T.ppob)),
        row('Jumlah yang harus disetor ke Bank', rp(T.total)),
        row('Uang fisik (Setoran Tunai)', rp(ft)), row('Uang fisik PPOB (Setoran PPOB)', rp(fp)),
        row('Total uang fisik', rp(tf))));
    var cls, big, det;
    if (!hasTarget) { cls = 'na'; big = 'Menunggu data'; det = 'Isi tanggal setoran terlebih dahulu.'; }
    else {
      cls = r.status === 'SESUAI' ? 'ok' : r.status === 'MINUS' ? 'minus' : 'plus';
      big = r.status;
      det = (r.status === 'SESUAI' ? 'Uang fisik sama persis dengan jumlah setoran.' : 'Selisih ' + (r.diff > 0 ? '+' : '-') + rp(Math.abs(r.diff)).replace('-', '') + ' (' + (r.diff > 0 ? 'lebih' : 'kurang') + ' dari jumlah setoran).');
    }
    var verdict = el('div', { class: 'recon-status ' + cls },
      el('div', { class: 'big', text: big }),
      el('div', { class: 'det' }, det),
      hasTarget ? el('span', { class: 'badge', text: r.aman ? 'SETORAN AMAN' : 'PERLU DIKOREKSI' }) : null);
    box.append(verdict, el('p', { class: 'sub', text: 'Batas aman: selisih plus atau minus sampai Rp 100. Selisih lebih besar dari itu dikategorikan perlu dikoreksi.' }));
  }
  function row(a, b) { return el('div', null, el('span', { text: a }), el('span', { text: b })); }
  function initBank() {
    $('#bkTgl').addEventListener('change', function () {
      var t = $('#bkTgl').value, h = t && C.bankHariFromDate(t);
      if (h) $('#bkHari').value = h;
      if (S.model) { drawBankDays(); markSuggest(); }
    });
    $('#bkHari').addEventListener('change', function () { if (S.model) drawBankDays(); });
  }

  /* ---------- Performa Toko ---------- */
  RENDER['performa-toko'] = function () {
    var M = S.model, all = $('#tkPeriode').value === 'all';
    var a = all ? M.dates[0] : S.win.start, b = all ? M.dates[1] : S.win.end;
    $('#tkPeriodLabel').textContent = C.fmtDate(a) + ' sampai ' + C.fmtDate(b);
    var ms = C.monthlySales(M, a, b), keys = Object.keys(ms).sort();
    var T = { trx: 0, jum: 0, disc: 0, hemat: 0, net: 0, revenue: 0 };
    keys.forEach(function (k) { Object.keys(T).forEach(function (f) { T[f] += ms[k][f]; }); });
    clear($('#kpiToko')).append(
      kpi('Revenue bersih', rp(T.revenue), 'Penjualan bersih dikurangi hemat special', true),
      kpi('Penjualan kotor', rp(T.jum), nf(T.trx) + ' struk'),
      kpi('Total diskon', rp(T.disc), 'Diskon transaksi'),
      kpi('Hemat special', rp(T.hemat), 'Potongan promo kasir'),
      kpi('Rata-rata per struk', rp(T.trx ? T.net / T.trx : 0), 'Berdasarkan penjualan bersih'));

    var rows = keys.map(function (k, i) {
      var o = ms[k], prev = i ? ms[keys[i - 1]] : null;
      var g = prev && prev.revenue ? (o.revenue - prev.revenue) / prev.revenue * 100 : null;
      var tin = el('input', { type: 'number', min: '0', step: '1', inputmode: 'numeric', placeholder: 'Target', 'aria-label': 'Target ' + C.monthLabel(k) });
      if (S.targets[k]) tin.value = S.targets[k];
      var cap = el('td', { class: 'r', text: '-' });
      var upd = function () { var t = parseFloat(S.targets[k]) || 0; cap.textContent = t ? (o.revenue / t * 100).toLocaleString('id-ID', { maximumFractionDigits: 1 }) + '%' : '-'; };
      tin.addEventListener('input', function () { S.targets[k] = tin.value; upd(); });
      upd();
      return el('tr', null, td(C.monthLabel(k)), td(nf(o.trx), 'r'), td(rp(o.revenue), 'r'), td(rp(o.trx ? o.net / o.trx : 0), 'r'),
        el('td', { class: 'r ' + (g == null ? '' : g >= 0 ? 'pos' : 'neg'), text: g == null ? '-' : pct(g) }), el('td', { class: 'r' }, tin), cap);
    });
    clear($('#tkMonths')).append(table([th('Bulan'), th('Struk', 'r'), th('Revenue', 'r'), th('Rata-rata struk', 'r'), th('Vs bulan lalu', 'r'), th('Target (Rp)', 'r'), th('Capaian', 'r')], rows));
    if (keys.length) mkChart('chToko', { type: 'bar', data: { labels: keys.map(C.monthLabel), datasets: [{ label: 'Revenue bersih', data: keys.map(function (k) { return ms[k].revenue; }), backgroundColor: cssv('--c2'), borderRadius: 5, maxBarThickness: 56 }] }, options: baseOpts({ plugins: { legend: { display: false }, tooltip: { callbacks: { label: function (c) { return rp(c.parsed.y); } } } } }) });

    var sort = $('#tkSort').value, pm = C.productMovement(M, a, b, sort);
    var unit = { qty: 'qty', trx: 'struk', omzet: 'omzet' }[sort];
    $('#fastSub').textContent = 'Berdasarkan ' + unit + ' tertinggi. ' + nf(pm.terjual) + ' produk terjual dari ' + nf(pm.katalog) + ' produk di katalog.';
    $('#slowSub').textContent = 'Berdasarkan ' + unit + ' terendah, hanya produk yang pernah terjual. ' + nf(Math.max(0, pm.katalog - pm.terjual)) + ' produk katalog belum terjual.' + (sort === 'qty' && pm.gramDikecualikan ? ' ' + pm.gramDikecualikan + ' produk timbangan (gram) tidak diikutkan.' : '');
    var prow = function (list) {
      return table([th('#', 'r'), th('PLU'), th('Produk'), th('Qty', 'r'), th('Struk', 'r'), th('Omzet', 'r')],
        list.length ? list.map(function (p, i) { return el('tr', null, td(String(i + 1), 'r'), td(p.plu), td(p.descp), td(p.gram ? nf(p.qty) + ' gr' : nf(p.qty), 'r'), td(nf(p.trx), 'r'), td(rp(p.omzet), 'r')); })
          : [el('tr', null, el('td', { colspan: 6, text: 'Tidak ada data.' }))]);
    };
    clear($('#tkFast')).append(prow(pm.fast));
    clear($('#tkSlow')).append(prow(pm.slow));
  };
  function initToko() {
    ['tkPeriode', 'tkSort'].forEach(function (id) { $('#' + id).addEventListener('change', function () { if (S.model) RENDER['performa-toko'](); }); });
  }

  /* ---------- Ekspor Excel ---------- */
  var EXPORTS = [
    ['harian', 'Setoran Harian', 'Setoran per tanggal, shift, dan kasir beserta rincian pengurangnya'],
    ['umum', 'Penjualan Umum', 'Satu baris per struk: total, diskon, pembayaran, dan setoran'],
    ['detail', 'Penjualan Detail', 'Satu baris per item yang terjual'],
    ['promo', 'Promo Berjalan', 'Nama promo, tanggal mulai dan berakhir, serta kode promo'],
    ['member', 'Member', 'Data lengkap member'],
    ['karyawan', 'Karyawan', 'Data lengkap karyawan, kode password sesuai pilihan di bawah'],
    ['semua', 'Semua tabel di file SQL', 'Setiap tabel menjadi satu sheet berawalan DB_']
  ];
  RENDER['ekspor-excel'] = function () {
    var box = $('#expList');
    if (box.children.length) return;
    EXPORTS.forEach(function (x) {
      box.append(el('label', { class: 'exp-item' }, el('input', { type: 'checkbox', checked: true, 'data-x': x[0] }), el('div', null, el('b', { text: x[1] }), el('span', { text: x[2] }))));
    });
  };
  var HDR = {
    harian: [['Tanggal', 'tgl', 12], ['Hari', 'hari', 10], ['Shift', 'shift', 8], ['Kode Kasir', 'kasir', 11], ['Nama Kasir', 'nama', 26], ['Jumlah Struk', 'trx', 12, 'n'], ['Transaksi Net', 'net', 16, 'm'], ['Hemat Special', 'hemat', 15, 'm'], ['Voucher', 'voucher', 13, 'm'], ['Non Tunai', 'card', 14, 'm'], ['Cash Out', 'cash_out', 13, 'm'], ['Donasi', 'donasi', 12, 'm'], ['Total Setoran', 'setoran', 17, 'm'], ['Status Closing', 'closing', 15]],
    umum: [['No Faktur', 'no_fak', 16], ['Tanggal', 'tgl', 12], ['Jam', 'jam', 10], ['Kode Kasir', 'kasir', 11], ['Nama Kasir', 'nama', 26], ['Member', 'member', 14], ['Total Penjualan', 'jum', 16, 'm'], ['Diskon', 'disc', 12, 'm'], ['Transaksi Net', 'net', 16, 'm'], ['Hemat Special', 'hemat', 15, 'm'], ['Voucher', 'voucher', 13, 'm'], ['Non Tunai', 'card', 14, 'm'], ['Jenis Non Tunai', 'j_card', 16], ['Cash Out', 'cash_out', 13, 'm'], ['Donasi', 'donasi', 12, 'm'], ['Tunai Diterima', 'cash', 16, 'm'], ['Kembalian', 'kembali', 13, 'm'], ['Poin', 'point', 9, 'n'], ['Setoran', 'setoran', 16, 'm']],
    detail: [['Tanggal', 'tgl', 12], ['Jam', 'jam', 10], ['Kode Kasir', 'kasir', 11], ['Nama Kasir', 'nama', 26], ['No Struk', 'bill', 10, 'n'], ['No Urut', 'urut', 9, 'n'], ['PLU', 'plu', 16], ['Nama Produk', 'descp', 40], ['Kategori', 'kategori', 10], ['Harga', 'price', 13, 'm'], ['Qty', 'qty', 10, 'q'], ['Diskon', 'disc', 12, 'm'], ['Diskon Rp', 'disc_rp', 12, 'm'], ['Hemat Special', 'dh_special', 14, 'm'], ['Kode Promo', 'kd_promo', 14], ['Member', 'member', 14], ['Total Baris', 'total', 15, 'm']],
    promo: [['Kode Promo', 'faktur', 16], ['No Juklak', 'no_juklak', 28], ['Nama Promo', 'nama_program', 34], ['Keterangan Promo', 'popup_promo', 34], ['Mulai', 'tgl_awal', 12], ['Berakhir', 'tgl_akhir', 12], ['Jam Mulai', 'jam_awal', 11], ['Jam Berakhir', 'jam_akhir', 12], ['Khusus Member', 'f_member', 14]],
    member: [['Kode Member', 'kode_member', 14], ['Nama Member', 'nama_member', 32], ['No Kartu', 'no_kartu', 14], ['Alamat', 'alamat', 44], ['Telepon', 'telpon', 15], ['Tanggal Lahir', 'tgl_lahir', 13], ['Aktif', 'f_aktif', 8], ['Agama', 'agama', 10], ['Poin', 'point', 10, 'n'], ['Tanggal Akhir Transaksi', 'tgl_akhir', 20]],
    karyawan: [['Kode', 'kd_user', 9, 'n'], ['Nama', 'nm_user', 28], ['Password', 'pass', 14], ['Level', 'sec_level', 9, 'n'], ['Boleh Void', 'void', 11], ['Boleh Return', 'return', 13], ['Toko', 'kd_store', 10]]
  };
  function buildSheets(showPass) {
    var M = S.model, T = M.tables, out = [];
    var ref = S.ref;
    var mask = function (v) { return showPass ? v : (v ? '******' : v); };
    out.push(['harian', 'Setoran Harian', HDR.harian, M.shifts.map(function (s) { return Object.assign({}, s, { hari: C.hariName(s.tgl), shift: 'Shift ' + s.shift, closing: s.closed ? 'EOD OK' : 'Open' }); })]);
    out.push(['umum', 'Penjualan Umum', HDR.umum, M.headers.map(function (h) { return Object.assign({}, h, { nama: M.kasirName(h.kasir) }); })]);
    out.push(['detail', 'Penjualan Detail', HDR.detail, M.detail.map(function (d) { return Object.assign({}, d, { nama: M.kasirName(d.kasir) }); })]);
    var promo = (T.m_prohead ? T.m_prohead.rows : []).filter(function (p) { return p.tgl_awal <= ref && p.tgl_akhir >= ref; });
    out.push(['promo', 'Promo Berjalan', HDR.promo, promo.map(function (p) { return Object.assign({}, p, { f_member: p.f_member === 'T' ? 'Ya' : 'Tidak' }); })]);
    out.push(['member', 'Member', HDR.member, T.m_cust ? T.m_cust.rows : []]);
    out.push(['karyawan', 'Karyawan', HDR.karyawan, (T.m_employee ? T.m_employee.rows : []).map(function (e) { return Object.assign({}, e, { pass: mask(e.pass), void: e.void === 't' ? 'Ya' : 'Tidak', return: e.return === 't' ? 'Ya' : 'Tidak' }); })]);
    return out;
  }
  function addSheet(wb, name, cols, rows) {
    var ws = wb.addWorksheet(name.slice(0, 31), { views: [{ state: 'frozen', ySplit: 1 }] });
    ws.columns = cols.map(function (c) { return { header: c.header, key: c.key, width: c.width }; });
    var hr = ws.getRow(1);
    hr.height = 24;
    hr.eachCell(function (cell) {
      cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, name: 'Calibri', size: 11 };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A5F' } };
      cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
      cell.border = { bottom: { style: 'thin', color: { argb: 'FF0F1B2D' } } };
    });
    rows.forEach(function (r) {
      var o = {};
      cols.forEach(function (c) {
        var v = r[c.key];
        if (v === undefined) v = null;
        if (c.fmt && typeof v === 'string' && v !== '' && isFinite(Number(v))) v = Number(v);
        o[c.key] = v;
      });
      ws.addRow(o);
    });
    cols.forEach(function (c, i) {
      var col = ws.getColumn(i + 1);
      if (c.fmt) col.numFmt = c.fmt;
      if (c.fmt) col.alignment = { horizontal: 'right' };
    });
    if (rows.length) ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cols.length } };
    return ws;
  }
  function colSpec(h) {
    return { header: h[0], key: h[1], width: h[2], fmt: h[3] === 'm' ? '#,##0' : h[3] === 'n' ? '0' : h[3] === 'q' ? '#,##0.##' : null };
  }
  function exportSafe() {
    var btn = $('#expBtn'), msg = $('#expMsg');
    var say = function (t, k) { msg.hidden = !t; msg.className = 'msg inline' + (k ? ' ' + k : ''); msg.textContent = t || ''; };
    var p = new Promise(function (resolve) { setTimeout(resolve, 0); });
    p.then(function () { return runExport(say); }).catch(function (e) {
      var code = e && e.code;
      var t = code === 'declined' ? 'Penyimpanan dibatalkan.' :
        code === 'host_unavailable' ? 'Aplikasi ini tidak bisa menyimpan file. Buka dashboard di browser atau komputer untuk mengekspor.' :
        code === 'unavailable' || code === 'not_granted' ? 'Penyimpanan file tidak tersedia di tampilan ini. Buka dashboard dari akun pemiliknya di claude.ai.' :
        code === 'rate_limited' ? 'Mohon tunggu sebentar lalu coba lagi.' :
        'Gagal membuat file: ' + (e && e.message ? e.message : 'kesalahan tidak diketahui');
      say(t, code === 'declined' ? 'warn' : 'err');
    }).then(function () { btn.disabled = false; });
  }
  function runExport(say) {
    var btn = $('#expBtn');
    var chosen = $$('#expList input:checked').map(function (i) { return i.dataset.x; });
    if (!chosen.length) { say('Pilih minimal satu data untuk diekspor.', 'warn'); return Promise.resolve(); }
    if (typeof ExcelJS === 'undefined') { say('Pustaka Excel belum termuat. Periksa koneksi internet lalu muat ulang halaman.', 'err'); return Promise.resolve(); }
    btn.disabled = true; say('Menyiapkan file Excel ...');
    return new Promise(function (r) { setTimeout(r, 40); }).then(function () {
      var showPass = $('#expPass').checked, M = S.model, wb = new ExcelJS.Workbook();
      wb.creator = 'Dashboard Closing Kasir'; wb.created = new Date();
      buildSheets(showPass).forEach(function (s) { if (chosen.indexOf(s[0]) !== -1) addSheet(wb, s[1], s[2].map(colSpec), s[3]); });
      if (chosen.indexOf('semua') !== -1) {
        Object.keys(M.tables).sort().forEach(function (name) {
          var t = M.tables[name], sch = S.schema[name] || {};
          var cols = t.cols.map(function (c) { return { header: c, key: c, width: Math.min(40, Math.max(12, c.length + 4)) }; });
          var rows = t.rows.map(function (r) {
            var o = {};
            t.cols.forEach(function (c) {
              var v = r[c];
              if (v != null && sch[c] === 'n' && v !== '') { var n = Number(v); v = isFinite(n) ? n : v; }
              if (!showPass && /^pass/i.test(c) && v) v = '******';
              o[c] = v;
            });
            return o;
          });
          addSheet(wb, 'DB_' + name, cols, rows);
        });
      }
      return wb.xlsx.writeBuffer().then(function (buf) {
        return (window.claude && window.claude.use ? window.claude.use('downloads') : Promise.resolve(null)).then(function (dl) {
          if (!dl) throw { code: 'unavailable' };
          var stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
          return dl.save({ filename: 'Dashboard_Kasir_' + (M.store ? M.store.kd_store : 'Toko') + '_' + stamp + '.xlsx', data: buf });
        });
      }).then(function () { say('File Excel siap disimpan.', 'ok'); });
    });
  }

  /* ---------- Mulai ---------- */
  function init() {
    buildTabs(); initUpload(); initRef(); initHome(); initHarian(); initBank(); initToko();
    $('#expBtn').addEventListener('click', exportSafe);
    window.addEventListener('hashchange', function () { show(location.hash.slice(1)); });
    show(location.hash.slice(1) || 'beranda');
  }
  init();
})();
