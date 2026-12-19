/* Demo backend: made-up family, synthetic NAVs. Same response shape as the Apps Script web app. */
(function (global) {
  'use strict';
  var DAY = 86400000;
  function rng(seed) { return function () { seed |= 0; seed = seed + 0x6D2B79F5 | 0; var t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  function iso(ms) { return new Date(ms).toISOString().slice(0, 10); }
  function ms(s) { return Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)); }

  var cached = null;
  function build() {
    if (cached) return cached;
    var r = rng(20261219);
    function gauss() { var u = 0, v = 0; while (!u) u = r(); while (!v) v = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }
    var now = new Date(), today = iso(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
    var days = [];
    for (var t = ms('2021-01-01'); t <= ms(today) - DAY; t += DAY) { var wd = new Date(t).getUTCDay(); if (wd && wd < 6) days.push(iso(t)); }

    // [code, beta, alpha p.a., idiosyncratic daily vol, start NAV]
    var defs = {
      B50: [1, 0, 0.002, 100], B500: [1.05, 0.01, 0.002, 100], BMID: [1.15, 0.04, 0.005, 100], BSML: [1.25, 0.03, 0.007, 100],
      F1: [0.95, 0.035, 0.004, 52], F2: [1.18, 0.05, 0.006, 98], F3: [1.28, 0.02, 0.008, 110], F4: [0.6, 0.03, 0.002, 320],
      F5: [1.0, 0.02, 0.004, 64], F6: [1.12, 0.06, 0.005, 75]
    };
    var series = {}; Object.keys(defs).forEach(function (k) { series[k] = [[days[0], defs[k][3]]]; });
    for (var i = 1; i < days.length; i++) {
      var m = 0.11 / 252 + 0.14 / Math.sqrt(252) * gauss();
      Object.keys(defs).forEach(function (k) {
        var d = defs[k], prev = series[k][i - 1][1];
        var ret = d[0] * m + d[1] / 252 + d[2] * gauss();
        series[k].push([days[i], +(prev * Math.exp(ret)).toFixed(4)]);
      });
    }
    function navAt(code, d) { var a = series[code], v = null; for (var i = 0; i < a.length && a[i][0] <= d; i++) v = a[i][1]; return v || a[0][1]; }

    var schemes = {
      F1: { name: 'Sample Flexi Cap Fund - Growth', amc: 'Sample AMC A', category: 'Flexi Cap', assetClass: 'Equity', benchmark: 'NIFTY500' },
      F2: { name: 'Sample Mid Cap Fund - Growth', amc: 'Sample AMC B', category: 'Mid Cap', assetClass: 'Equity', benchmark: 'MIDCAP150' },
      F3: { name: 'Sample Small Cap Fund - Growth', amc: 'Sample AMC C', category: 'Small Cap', assetClass: 'Equity', benchmark: 'SMALLCAP250' },
      F4: { name: 'Sample Aggressive Hybrid Fund - Growth', amc: 'Sample AMC A', category: 'Hybrid', assetClass: 'Hybrid', benchmark: 'NIFTY50' },
      F5: { name: 'Sample Large Cap Fund - Growth', amc: 'Sample AMC D', category: 'Large Cap', assetClass: 'Equity', benchmark: 'NIFTY50' },
      F6: { name: 'Sample Large & Mid Cap Fund - Growth', amc: 'Sample AMC B', category: 'Large & Mid Cap', assetClass: 'Equity', benchmark: 'NIFTY500' }
    };

    var tx = [];
    function sip(member, code, amount, from, dom) {
      for (var t = ms(from); t < ms(today); ) {
        var d = new Date(t), date = iso(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), dom));
        if (date < today) tx.push({ member: member, code: code, date: date, type: 'BUY', label: 'SIP', amount: amount });
        t = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
      }
    }
    sip('Asha', 'F1', 10000, '2021-02-01', 5);
    sip('Asha', 'F2', 5000, '2022-04-01', 5);
    sip('Vivek', 'F3', 7500, '2021-06-01', 10);
    sip('Vivek', 'F6', 5000, '2023-01-01', 10);
    sip('Meera', 'F1', 2500, '2023-07-01', 15);
    tx.push({ member: 'Vivek', code: 'F4', date: '2021-11-16', type: 'BUY', label: 'Lump sum', amount: 300000 });
    tx.push({ member: 'Vivek', code: 'F4', date: '2024-03-14', type: 'SELL', label: 'Redemption', amount: 100000 });
    tx.push({ member: 'Gopal', code: 'F5', date: '2022-02-03', type: 'BUY', label: 'Lump sum', amount: 500000 });
    tx.push({ member: 'Gopal', code: 'F4', date: '2024-09-02', type: 'BUY', label: 'Lump sum', amount: 250000 });
    tx.forEach(function (t) { t.units = +(t.amount / navAt(t.code, t.date)).toFixed(3); t.folio = 'DEMO-' + t.code; });
    tx.sort(function (a, b) { return a.date < b.date ? -1 : 1; });

    var benchmarks = [
      { key: 'NIFTY50', name: 'Nifty 50', code: 'B50', fixedRate: 0 },
      { key: 'NIFTY500', name: 'Nifty 500', code: 'B500', fixedRate: 0 },
      { key: 'MIDCAP150', name: 'Nifty Midcap 150', code: 'BMID', fixedRate: 0 },
      { key: 'SMALLCAP250', name: 'Nifty Smallcap 250', code: 'BSML', fixedRate: 0 },
      { key: 'FD7', name: 'Bank FD @ 7%', code: '', fixedRate: 7 }
    ];
    function weekly(a) {
      var out = [], lw = null;
      a.forEach(function (p) { var w = Math.floor((ms(p[0]) / DAY + 3) / 7); if (w === lw) out[out.length - 1] = p; else out.push(p); lw = w; });
      return out;
    }
    var nav = {};
    Object.keys(series).forEach(function (k) {
      var a = series[k], last = a[a.length - 1], prev = a[a.length - 2];
      nav[k] = { latest: { date: last[0], nav: last[1], prevNav: prev[1] }, weekly: weekly(a), first: a[0][0] };
      if (k.charAt(0) === 'B') { var on = {}; tx.forEach(function (t) { on[t.date] = navAt(k, t.date); }); nav[k].on = on; }
    });

    cached = {
      family: { id: 'DEMO', name: 'Demo Family (sample data)', members: ['Asha', 'Vivek', 'Meera', 'Gopal'] },
      asOf: today, generatedAt: new Date().toISOString(), transactions: tx, schemes: schemes,
      benchmarks: benchmarks, defaultBenchmark: 'NIFTY50', nav: nav,
      warnings: ['This is made-up demo data with simulated NAVs.']
    };
    return cached;
  }

  global.MFDemo = {
    api: function (body) {
      return new Promise(function (resolve) {
        setTimeout(function () {
          if (body.action === 'logout') return resolve({ ok: true });
          resolve({ ok: true, token: 'demo', data: build() });
        }, 350);
      });
    }
  };
})(window);
