/* Logika inti: parsing dump PostgreSQL (COPY ... FROM stdin) dan perhitungan setoran kasir.
   Tidak menyentuh DOM, sehingga bisa diuji di Node maupun dipakai di browser. */
(function (root) {
  'use strict';

  var num = function (v) { var n = parseFloat(v); return isFinite(n) ? n : 0; };

  /* ---------- Parser ---------- */
  var ESC = { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f', v: '\v' };
  function unescapeField(s) {
    if (s === '\\N') return null;
    if (s.indexOf('\\') === -1) return s;
    return s.replace(/\\(.)/g, function (_, c) { return Object.prototype.hasOwnProperty.call(ESC, c) ? ESC[c] : c; });
  }

  function parseDump(text) {
    var tables = {}, cur = null;
    var lines = text.split('\n');
    for (var li = 0; li < lines.length; li++) {
      var line = lines[li];
      if (line.charCodeAt(line.length - 1) === 13) line = line.slice(0, -1);
      if (cur) {
        if (line === '\\.') { cur = null; continue; }
        var parts = line.split('\t'), o = {};
        for (var i = 0; i < cur.cols.length; i++) o[cur.cols[i]] = parts[i] === undefined ? null : unescapeField(parts[i]);
        cur.rows.push(o);
        continue;
      }
      if (line.indexOf('COPY ') === 0) {
        var m = /^COPY\s+(?:"?\w+"?\.)?"?(\w+)"?\s*\(([^)]*)\)\s+FROM\s+stdin;/i.exec(line);
        if (m) {
          cur = { name: m[1], cols: m[2].split(',').map(function (s) { return s.trim().replace(/"/g, ''); }), rows: [] };
          tables[m[1]] = cur;
        }
      }
    }
    return tables;
  }


  /* Tipe kolom dari CREATE TABLE, dipakai agar ekspor Excel menyimpan angka sebagai angka */
  function parseSchema(text) {
    var schema = {}, cur = null, lines = text.split('\n');
    for (var i = 0; i < lines.length; i++) {
      var l = lines[i];
      if (cur) {
        if (/^\);?\s*$/.test(l)) { cur = null; continue; }
        var m = /^\s+"?(\w+)"?\s+(\w+)/.exec(l);
        if (m) schema[cur][m[1]] = /^(numeric|integer|smallint|bigint|real|double)$/i.test(m[2]) ? 'n' : 's';
      } else if (l.indexOf('CREATE TABLE ') === 0) {
        var t = /^CREATE TABLE\s+(?:"?\w+"?\.)?"?(\w+)"?\s*\(/.exec(l);
        if (t) { cur = t[1]; schema[cur] = {}; }
      }
    }
    return schema;
  }

  /* ---------- Tanggal (UTC murni, bebas masalah zona waktu) ---------- */
  var HARI = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
  var BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
  function toDate(s) { var p = s.split('-'); return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])); }
  function toStr(d) { return d.toISOString().slice(0, 10); }
  function addDays(s, n) { var d = toDate(s); d.setUTCDate(d.getUTCDate() + n); return toStr(d); }
  function dow(s) { return toDate(s).getUTCDay(); }
  function hariName(s) { return HARI[dow(s)]; }
  function fmtDate(s, withDay) {
    var p = s.split('-');
    var t = (+p[2]) + ' ' + BULAN[+p[1] - 1].slice(0, 3) + ' ' + p[0];
    return withDay ? hariName(s) + ', ' + t : t;
  }
  function monthKey(s) { return s.slice(0, 7); }
  function monthLabel(k) { var p = k.split('-'); return BULAN[+p[1] - 1] + ' ' + p[0]; }

  /* Jendela 3 bulan berjalan: 2 bulan sebelumnya s/d 1 hari sebelum tanggal acuan */
  function window3m(ref) {
    var d = toDate(ref);
    var start = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 2, 1));
    return { start: toStr(start), end: addDays(ref, -1) };
  }

  /* ---------- Model ---------- */
  function timePart(ts) { return ts ? String(ts).slice(11, 19) : ''; }

  function buildModel(tables) {
    var rows = function (n) { return tables[n] ? tables[n].rows : []; };
    var emp = {};
    rows('m_employee').forEach(function (e) { emp[String(+e.kd_user)] = e; });
    var kasirName = function (k) { return emp[String(k)] ? emp[String(k)].nm_user : 'Kasir ' + k; };

    var seen = {}, headers = [];
    ['c_tsale', 'm_tsale', 'struk_head'].forEach(function (t) {
      rows(t).forEach(function (r) {
        if (!r.no_fak || seen[r.no_fak]) return;
        seen[r.no_fak] = 1;
        var kasir = parseInt(String(r.no_fak).split('-')[0], 10);
        var jum = num(r.jum), disc = num(r.disc), hemat = num(r.hemat), voucher = num(r.voucher),
          card = num(r.card), cash_out = num(r.cash_out), donasi = num(r.donasi);
        var net = jum - disc;
        headers.push({
          no_fak: r.no_fak, kasir: kasir, tgl: r.tgl_f, jam: timePart(r.jam_f),
          jum: jum, disc: disc, net: net, hemat: hemat, voucher: voucher, card: card,
          cash_out: cash_out, donasi: donasi, cash: num(r.cash), kembali: num(r.kembali),
          member: r.member || '', point: num(r.point), j_card: r.j_card || '',
          setoran: net - hemat - voucher - card - cash_out - donasi
        });
      });
    });
    headers.sort(function (a, b) { return a.tgl < b.tgl ? -1 : a.tgl > b.tgl ? 1 : a.jam < b.jam ? -1 : a.jam > b.jam ? 1 : 0; });

    /* Shift = kasir pada satu tanggal; urutan shift ditentukan dari jam transaksi pertama */
    var map = {};
    headers.forEach(function (h) {
      var key = h.tgl + '|' + h.kasir;
      var s = map[key];
      if (!s) s = map[key] = { tgl: h.tgl, kasir: h.kasir, nama: kasirName(h.kasir), trx: 0, first: h.jam, last: h.jam, jum: 0, disc: 0, net: 0, hemat: 0, voucher: 0, card: 0, cash_out: 0, donasi: 0, setoran: 0 };
      s.trx++; if (h.jam < s.first) s.first = h.jam; if (h.jam > s.last) s.last = h.jam;
      ['jum', 'disc', 'net', 'hemat', 'voucher', 'card', 'cash_out', 'donasi', 'setoran'].forEach(function (f) { s[f] += h[f]; });
    });
    var eod = {};
    rows('cek_eod').forEach(function (r) { eod[r.date_ksr + '|' + (+r.kd_ksr)] = 1; });
    var shifts = Object.keys(map).map(function (k) { map[k].closed = !!eod[k]; return map[k]; });
    var byDate = {};
    shifts.forEach(function (s) { (byDate[s.tgl] = byDate[s.tgl] || []).push(s); });
    Object.keys(byDate).forEach(function (d) {
      byDate[d].sort(function (a, b) { return a.first < b.first ? -1 : a.first > b.first ? 1 : 0; });
      byDate[d].forEach(function (s, i) {
        var cand = parseInt(s.first.slice(0, 2), 10) < 14 ? 1 : 2;
        s.shift = Math.max(cand, i ? byDate[d][i - 1].shift + 1 : 1);
      });
    });
    shifts.sort(function (a, b) { return a.tgl < b.tgl ? -1 : a.tgl > b.tgl ? 1 : a.shift - b.shift; });

    /* Detail penjualan (tanpa duplikat antar-tabel) */
    var dseen = {}, detail = [];
    ['c_trans', 'd_trans', 'm_trans'].forEach(function (t) {
      rows(t).forEach(function (r) {
        var key = r.kd_kasir + '|' + r.no_bill + '|' + r.tgl_trs + '|' + r.no_urut;
        if (dseen[key]) return; dseen[key] = 1;
        var qty = num(r.qty), price = num(r.price);
        detail.push({
          tgl: r.tgl_trs, jam: timePart(r.jam_trans), kasir: +r.kd_kasir, bill: +r.no_bill, urut: +r.no_urut,
          plu: r.plu, descp: r.descp, kategori: r.kategori, price: price, qty: qty, disc: num(r.disc),
          disc_rp: num(r.disc_rp), dh_special: num(r.dh_special), kd_promo: r.kd_promo || '',
          member: r.members || '', total: price * qty - num(r.disc)
        });
      });
    });

    var dates = headers.length ? [headers[0].tgl, headers[headers.length - 1].tgl] : null;
    var maxAll = dates ? dates[1] : null;
    return {
      tables: tables, headers: headers, shifts: shifts, shiftsByDate: byDate, detail: detail,
      dates: dates, store: rows('m_store')[0] || null, emp: emp, kasirName: kasirName,
      members: rows('m_cust'), maxDate: maxAll
    };
  }

  /* ---------- Agregasi ---------- */
  function inRange(d, a, b) { return d >= a && d <= b; }

  function dailySales(model, a, b) {
    var m = {};
    model.headers.forEach(function (h) { if (inRange(h.tgl, a, b)) m[h.tgl] = (m[h.tgl] || 0) + h.net; });
    return m;
  }

  function monthlySales(model, a, b) {
    var m = {};
    model.headers.forEach(function (h) {
      if (!inRange(h.tgl, a, b)) return;
      var k = monthKey(h.tgl), o = m[k] = m[k] || { key: k, trx: 0, jum: 0, disc: 0, hemat: 0, net: 0, revenue: 0 };
      o.trx++; o.jum += h.jum; o.disc += h.disc; o.hemat += h.hemat; o.net += h.net; o.revenue += h.net - h.hemat;
    });
    return m;
  }

  function kasirPerformance(model, a, b) {
    var m = {};
    model.headers.forEach(function (h) {
      if (!inRange(h.tgl, a, b)) return;
      var o = m[h.kasir] = m[h.kasir] || { kasir: h.kasir, nama: model.kasirName(h.kasir), trx: 0, net: 0, byMonth: {} };
      o.trx++; o.net += h.net;
      var k = monthKey(h.tgl); o.byMonth[k] = (o.byMonth[k] || 0) + h.net;
    });
    return Object.keys(m).map(function (k) { return m[k]; }).sort(function (x, y) { return y.net - x.net; });
  }

  function memberPerformance(model, a, b) {
    var cust = {};
    model.members.forEach(function (c) { cust[c.kode_member] = c; });
    var m = {}, total = 0, withMember = 0;
    model.headers.forEach(function (h) {
      if (!inRange(h.tgl, a, b)) return;
      total++;
      if (!h.member) return;
      withMember++;
      var o = m[h.member] = m[h.member] || { kode: h.member, nama: cust[h.member] ? cust[h.member].nama_member : h.member, kali: 0, net: 0 };
      o.kali++; o.net += h.net;
    });
    var list = Object.keys(m).map(function (k) { return m[k]; }).sort(function (x, y) { return y.kali - x.kali || y.net - x.net; });
    return { list: list, total: total, withMember: withMember, aktif: list.length, totalMember: model.members.length };
  }

  function isGram(d) { return /(^|\s)GR(?=[_\s]|$)/i.test(d || ""); }
  /* sortBy: 'qty' (produk satuan saja, produk timbangan/gram dikecualikan), 'trx' (frekuensi struk), 'omzet' */
  function productMovement(model, a, b, sortBy) {
    sortBy = sortBy || 'qty';
    var m = {};
    model.detail.forEach(function (d) {
      if (!inRange(d.tgl, a, b)) return;
      var o = m[d.plu] = m[d.plu] || { plu: d.plu, descp: d.descp, qty: 0, omzet: 0, trx: {}, gram: isGram(d.descp) };
      o.qty += d.qty; o.omzet += d.total; o.trx[d.kasir + '|' + d.bill + '|' + d.tgl] = 1;
    });
    var all = Object.keys(m).map(function (k) { var o = m[k]; o.trx = Object.keys(o.trx).length; return o; }).filter(function (o) { return o.qty > 0; });
    var list = sortBy === 'qty' ? all.filter(function (o) { return !o.gram; }) : all;
    var key = function (o) { return o[sortBy]; };
    var fast = list.slice().sort(function (x, y) { return key(y) - key(x) || y.omzet - x.omzet; }).slice(0, 20);
    var slow = list.slice().sort(function (x, y) { return key(x) - key(y) || x.omzet - y.omzet; }).slice(0, 20);
    var catalog = model.tables.m_loader ? model.tables.m_loader.rows.length : 0;
    return { fast: fast, slow: slow, terjual: all.length, gramDikecualikan: all.length - list.length, katalog: catalog };
  }

  /* ---------- Setoran Bank ---------- */
  var BANK_DAYS = { 'Senin': 3, 'Rabu': 2, 'Jumat': 2 };
  function bankDates(tglSetor, hari) {
    var n = BANK_DAYS[hari] || 0, out = [];
    for (var i = n; i >= 1; i--) out.push(addDays(tglSetor, -i));
    return out;
  }
  function bankHariFromDate(tgl) { var h = hariName(tgl); return BANK_DAYS[h] ? h : null; }

  /* Tanggal setoran (Senin/Rabu/Jumat) yang periode transaksinya berisi data, terbaru dulu */
  function bankSuggestions(model, limit) {
    var out = [];
    if (!model.dates) return out;
    var first = model.dates[0];
    for (var d = addDays(model.dates[1], 3); d > first && out.length < limit; d = addDays(d, -1)) {
      var h = bankHariFromDate(d); if (!h) continue;
      var tot = 0, cnt = 0;
      bankDates(d, h).forEach(function (x) { (model.shiftsByDate[x] || []).forEach(function (s) { tot += s.setoran; cnt++; }); });
      if (cnt) out.push({ tgl: d, hari: h, total: tot, shift: cnt });
    }
    return out;
  }

  /* Selisih: >0 PLUS, <0 MINUS. Toleransi aman: selisih mutlak <= 100 */
  function reconcile(target, fisik) {
    var diff = fisik - target, abs = Math.abs(diff);
    var status = diff === 0 ? 'SESUAI' : diff > 0 ? 'PLUS' : 'MINUS';
    var aman = abs <= 100;
    return { diff: diff, status: status, aman: aman };
  }

  var api = {
    parseDump: parseDump, parseSchema: parseSchema, buildModel: buildModel, num: num,
    toDate: toDate, toStr: toStr, addDays: addDays, dow: dow, hariName: hariName, fmtDate: fmtDate,
    monthKey: monthKey, monthLabel: monthLabel, window3m: window3m,
    dailySales: dailySales, monthlySales: monthlySales, kasirPerformance: kasirPerformance,
    memberPerformance: memberPerformance, productMovement: productMovement,
    bankDates: bankDates, bankSuggestions: bankSuggestions, bankHariFromDate: bankHariFromDate, BANK_DAYS: BANK_DAYS, reconcile: reconcile
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Core = api;
})(typeof window !== 'undefined' ? window : this);
