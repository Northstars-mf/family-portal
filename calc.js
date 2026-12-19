/* Portfolio maths: positions, XIRR, benchmark simulation, growth series. No DOM access here. */
(function (global) {
  'use strict';
  var DAY = 86400000;
  function toMs(s) { return Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)); }
  function toIso(ms) { return new Date(ms).toISOString().slice(0, 10); }
  function byDate(a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; }

  /** flows: [{d: 'yyyy-mm-dd', a: amount}] — money invested is negative, money received/current value positive. */
  function xirr(flows) {
    var f = flows.filter(function (x) { return x.a && isFinite(x.a); });
    if (f.length < 2 || !f.some(function (x) { return x.a > 0; }) || !f.some(function (x) { return x.a < 0; })) return null;
    var t0 = Infinity; f.forEach(function (x) { t0 = Math.min(t0, toMs(x.d)); });
    var ts = f.map(function (x) { return (toMs(x.d) - t0) / DAY / 365; });
    if (Math.max.apply(null, ts) < 7 / 365) return null;
    function npv(r) { var s = 0; for (var i = 0; i < f.length; i++) s += f[i].a / Math.pow(1 + r, ts[i]); return s; }
    var lo = -0.9999, hi = 1, flo = npv(lo), fhi = npv(hi), k = 0;
    while (flo * fhi > 0 && k++ < 12) { hi *= 3; fhi = npv(hi); }
    if (!isFinite(flo) || !isFinite(fhi) || flo * fhi > 0) return null;
    for (var i = 0; i < 300 && hi - lo > 1e-9; i++) {
      var mid = (lo + hi) / 2, fm = npv(mid);
      if (flo * fm <= 0) { hi = mid; } else { lo = mid; flo = fm; }
    }
    return (lo + hi) / 2;
  }

  function lastLE(series, iso) {
    if (!series || !series.length) return null;
    var lo = 0, hi = series.length - 1, ans = -1;
    while (lo <= hi) { var m = (lo + hi) >> 1; if (series[m][0] <= iso) { ans = m; lo = m + 1; } else hi = m - 1; }
    return ans < 0 ? null : series[ans][1];
  }

  function benchNavFn(data, bm) {
    if (!bm) return null;
    if (!bm.code && bm.fixedRate) {
      var r = bm.fixedRate / 100, base = toMs('2000-01-01');
      return function (iso) { return Math.pow(1 + r, (toMs(iso) - base) / DAY / 365); };
    }
    var n = data.nav && data.nav[bm.code];
    if (!n || !n.latest) return null;
    return function (iso) {
      if (n.on && n.on[iso] != null) return n.on[iso];
      if (iso >= n.latest.date) return n.latest.nav;
      return lastLE(n.weekly, iso);
    };
  }

  /** Puts the same rupees, on the same dates, into the benchmark. */
  function simulate(txns, navFn, asOf) {
    if (!navFn) return { available: false };
    var u = 0, flows = [];
    for (var i = 0; i < txns.length; i++) {
      var t = txns[i];
      if (t.type === 'REINVEST') continue;
      var n = navFn(t.date);
      if (!n) return { available: false, missingFrom: t.date };
      if (t.type === 'BUY') { u += t.amount / n; flows.push({ d: t.date, a: -t.amount }); }
      else { u = Math.max(0, u - t.amount / n); flows.push({ d: t.date, a: t.amount }); }
    }
    var value = u * navFn(asOf);
    flows.push({ d: asOf, a: value });
    return { available: true, value: value, xirr: xirr(flows) };
  }

  function positions(txns) {
    var map = {}, list = [];
    txns.forEach(function (t) {
      var key = t.member + '|' + t.code, p = map[key];
      if (!p) { p = map[key] = { member: t.member, code: t.code, units: 0, cost: 0, realized: 0, flows: [], pending: 0 }; list.push(p); }
      if (t.type === 'BUY') {
        p.units += t.units; p.cost += t.amount; p.flows.push({ d: t.date, a: -t.amount });
        if (t.pending) p.pending += t.amount;
      } else if (t.type === 'REINVEST') {
        p.units += t.units; p.cost += t.amount;
      } else if (t.type === 'SELL') {
        var u = Math.min(t.units || 0, p.units), avg = p.units > 0 ? p.cost / p.units : 0, c = avg * u;
        p.cost -= c; p.units -= u; p.realized += t.amount - c; p.flows.push({ d: t.date, a: t.amount });
        if (p.units < 1e-6) { p.units = 0; p.cost = 0; }
      } else if (t.type === 'DIVIDEND') {
        p.realized += t.amount; p.flows.push({ d: t.date, a: t.amount });
      }
    });
    return list;
  }

  function sum(arr, k) { var s = 0; arr.forEach(function (x) { s += x[k] || 0; }); return s; }

  function analyze(data, opts) {
    opts = opts || {};
    var asOf = data.asOf;
    var all = data.transactions.slice().sort(byDate);
    var txns = opts.member && opts.member !== 'ALL' ? all.filter(function (t) { return t.member === opts.member; }) : all;
    var benches = data.benchmarks || [];
    var benchByKey = {}; benches.forEach(function (b) { benchByKey[b.key] = b; });
    var navFns = {}; benches.forEach(function (b) { navFns[b.key] = benchNavFn(data, b); });

    var lastTxNav = {};
    all.forEach(function (t) { if (t.units > 0 && t.amount > 0) lastTxNav[t.code] = t.amount / t.units; });
    function latest(code) {
      var n = data.nav && data.nav[code] && data.nav[code].latest;
      if (n && n.nav > 0) return { nav: n.nav, date: n.date, prev: n.prevNav };
      return { nav: lastTxNav[code] || 0, date: null, prev: null, stale: true };
    }
    function meta(code) {
      var s = (data.schemes && data.schemes[code]) || {};
      return { name: s.name || code, amc: s.amc || 'Other', assetClass: s.assetClass || 'Other', category: s.category || 'Other', benchmark: s.benchmark || '' };
    }

    var pos = positions(txns);
    pos.forEach(function (p) {
      var L = latest(p.code);
      p.nav = L.nav; p.navDate = L.date;
      p.value = p.units * L.nav + p.pending;           // units not yet allotted count at cost
      p.dayChange = L.prev ? p.units * (L.nav - L.prev) : 0;
    });

    // ---- per scheme (combined across members)
    var schemeMap = {}, schemes = [];
    pos.forEach(function (p) {
      var s = schemeMap[p.code];
      if (!s) { s = schemeMap[p.code] = { code: p.code, meta: meta(p.code), members: [], units: 0, cost: 0, value: 0, realized: 0, dayChange: 0, flows: [], nav: p.nav, navDate: p.navDate }; schemes.push(s); }
      s.units += p.units; s.cost += p.cost; s.value += p.value; s.realized += p.realized; s.dayChange += p.dayChange;
      s.flows = s.flows.concat(p.flows);
      if (p.units > 0 && s.members.indexOf(p.member) < 0) s.members.push(p.member);
    });
    var totalValue = sum(schemes, 'value');
    schemes.forEach(function (s) {
      s.gain = s.value - s.cost; s.gainPct = s.cost ? s.gain / s.cost : null;
      s.avgCost = s.units ? (s.cost / s.units) : null;
      s.xirr = xirr(s.flows.concat([{ d: asOf, a: s.value }]));
      s.weight = totalValue ? s.value / totalValue : 0;
      var bm = benchByKey[s.meta.benchmark];
      if (bm) {
        var sim = simulate(txns.filter(function (t) { return t.code === s.code; }), navFns[bm.key], asOf);
        s.bench = { key: bm.key, name: bm.name, xirr: sim.available ? sim.xirr : null, value: sim.value };
        s.alpha = s.xirr != null && s.bench.xirr != null ? s.xirr - s.bench.xirr : null;
      }
    });

    // ---- per member
    var memMap = {}, members = [];
    pos.forEach(function (p) {
      var m = memMap[p.member];
      if (!m) { m = memMap[p.member] = { member: p.member, cost: 0, value: 0, realized: 0, flows: [], schemes: 0, dayChange: 0 }; members.push(m); }
      m.cost += p.cost; m.value += p.value; m.realized += p.realized; m.dayChange += p.dayChange; m.flows = m.flows.concat(p.flows);
      if (p.units > 0) m.schemes++;
    });
    members.forEach(function (m) {
      m.gain = m.value - m.cost; m.gainPct = m.cost ? m.gain / m.cost : null;
      m.xirr = xirr(m.flows.concat([{ d: asOf, a: m.value }]));
      m.weight = totalValue ? m.value / totalValue : 0;
      var sim = simulate(txns.filter(function (t) { return t.member === m.member; }), navFns[opts.benchKey], asOf);
      m.benchXirr = sim.available ? sim.xirr : null;
    });
    members.sort(function (a, b) { return b.value - a.value; });

    // ---- totals
    var allFlows = []; pos.forEach(function (p) { allFlows = allFlows.concat(p.flows); });
    var invested = 0, redeemed = 0;
    txns.forEach(function (t) { if (t.type === 'BUY') invested += t.amount; else if (t.type === 'SELL') redeemed += t.amount; });
    var totals = {
      value: totalValue, cost: sum(schemes, 'cost'), realized: sum(schemes, 'realized'), dayChange: sum(schemes, 'dayChange'),
      grossInvested: invested, redeemed: redeemed, netInvested: invested - redeemed,
      xirr: xirr(allFlows.concat([{ d: asOf, a: totalValue }])),
      holdings: schemes.filter(function (s) { return s.units > 0 || s.value > 0; }).length,
      firstDate: txns.length ? txns[0].date : null
    };
    totals.gain = totals.value - totals.cost;
    totals.gainPct = totals.cost ? totals.gain / totals.cost : null;
    totals.dayChangePct = totals.value - totals.dayChange ? totals.dayChange / (totals.value - totals.dayChange) : null;

    // ---- benchmark comparison (whole filtered portfolio)
    var benchCompare = benches.map(function (b) {
      var sim = simulate(txns, navFns[b.key], asOf);
      var first = data.nav && b.code && data.nav[b.code] ? data.nav[b.code].first : null;
      return {
        key: b.key, name: b.name, available: sim.available, value: sim.value, xirr: sim.xirr,
        diffValue: sim.available ? totals.value - sim.value : null,
        diffXirr: sim.available && totals.xirr != null && sim.xirr != null ? totals.xirr - sim.xirr : null,
        note: sim.available ? '' : (first ? 'History starts ' + first : 'Data unavailable')
      };
    });

    // ---- allocation
    function allocBy(fn) {
      var m = {};
      schemes.forEach(function (s) { if (s.value > 0) { var k = fn(s); m[k] = (m[k] || 0) + s.value; } });
      return Object.keys(m).map(function (k) { return { label: k, value: m[k] }; }).sort(function (a, b) { return b.value - a.value; });
    }
    var alloc = {
      assetClass: allocBy(function (s) { return s.meta.assetClass; }),
      category: allocBy(function (s) { return s.meta.category; }),
      amc: allocBy(function (s) { return s.meta.amc; }),
      scheme: allocBy(function (s) { return s.meta.name; })
    };

    return {
      asOf: asOf, txns: txns, totals: totals, schemes: schemes, members: members, benchCompare: benchCompare, alloc: alloc,
      growth: growth(txns, data, navFns[opts.benchKey], asOf, latest)
    };
  }

  function growth(txns, data, benchFn, asOf, latest) {
    if (!txns.length) return null;
    var start = toMs(txns[0].date), end = toMs(asOf);
    var spanDays = (end - start) / DAY;
    var step = spanDays > 2500 ? 14 : spanDays > 120 ? 7 : 1;
    var grid = [];
    for (var t = start; t < end; t += step * DAY) grid.push(toIso(t));
    grid.push(asOf);

    var units = {}, pendingAmt = 0, net = 0, bUnits = 0, benchOk = !!benchFn, txNav = {}, i = 0;
    var labels = [], value = [], invested = [], bench = [];
    grid.forEach(function (g) {
      while (i < txns.length && txns[i].date <= g) {
        var x = txns[i++];
        if (x.units > 0 && x.amount > 0) txNav[x.code] = x.amount / x.units;
        if (x.type === 'BUY') { units[x.code] = (units[x.code] || 0) + x.units; net += x.amount; if (x.pending) pendingAmt += x.amount; }
        else if (x.type === 'REINVEST') { units[x.code] = (units[x.code] || 0) + x.units; }
        else if (x.type === 'SELL') { units[x.code] = Math.max(0, (units[x.code] || 0) - x.units); net -= x.amount; }
        if (benchOk && x.type !== 'REINVEST') {
          var bn = benchFn(x.date);
          if (!bn) benchOk = false;
          else if (x.type === 'BUY') bUnits += x.amount / bn;
          else bUnits = Math.max(0, bUnits - x.amount / bn);
        }
      }
      var v = pendingAmt;
      Object.keys(units).forEach(function (c) {
        if (!units[c]) return;
        var L = latest(c), nav;
        if (L.date && g >= L.date) nav = L.nav;
        else nav = lastLE(data.nav && data.nav[c] && data.nav[c].weekly, g) || txNav[c] || L.nav;
        v += units[c] * nav;
      });
      labels.push(g); value.push(Math.round(v)); invested.push(Math.round(net));
      var bv = benchOk ? benchFn(g) : null;
      bench.push(benchOk && bv ? Math.round(bUnits * bv) : null);
    });
    return { labels: labels, value: value, invested: invested, bench: bench };
  }

  global.MF = { analyze: analyze, xirr: xirr, toMs: toMs, toIso: toIso, lastLE: lastLE };
})(window);
