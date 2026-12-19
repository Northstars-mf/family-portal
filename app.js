/* UI: sign-in, data loading, rendering of KPIs, charts and tables. */
(function () {
  'use strict';
  var CFG = window.CONFIG || {};
  var $ = function (s) { return document.querySelector(s); };
  var state = { data: null, token: null, member: 'ALL', bench: null, alloc: 'assetClass', sort: { key: 'value', dir: -1 }, txQuery: '', txAll: false, a: null };
  var charts = {};
  var store = {
    get: function (k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } },
    set: function (k, v) { try { sessionStorage.setItem(k, v); } catch (e) { } },
    del: function (k) { try { sessionStorage.removeItem(k); } catch (e) { } }
  };

  /* ---------------- formatting */
  var inr0 = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
  var num2 = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  var num3 = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
  function money(v) { return v == null || !isFinite(v) ? '—' : inr0.format(Math.round(v)); }
  function compact(v) {
    if (v == null || !isFinite(v)) return '—';
    var a = Math.abs(v), s = v < 0 ? '−' : '';
    if (a >= 1e7) return s + '₹' + (a / 1e7).toFixed(2) + ' Cr';
    if (a >= 1e5) return s + '₹' + (a / 1e5).toFixed(2) + ' L';
    return s + inr0.format(Math.round(a));
  }
  function pct(v, signed) {
    if (v == null || !isFinite(v)) return '—';
    var s = (v * 100).toFixed(2) + '%';
    return signed && v > 0 ? '+' + s : s.replace('-', '−');
  }
  function pp(v) { return v == null || !isFinite(v) ? '—' : (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v * 100).toFixed(2) + ' pp'; }
  function cls(v) { return v == null || !isFinite(v) || Math.abs(v) < 1e-9 ? '' : v > 0 ? 'pos' : 'neg'; }
  function signedMoney(v) { return v == null ? '—' : (v > 0 ? '+' : v < 0 ? '−' : '') + inr0.format(Math.abs(Math.round(v))); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function dmy(iso) { if (!iso) return '—'; return +iso.slice(8, 10) + ' ' + MONTHS[+iso.slice(5, 7) - 1] + ' ' + iso.slice(0, 4); }
  function cssVar(n) { return getComputedStyle(document.documentElement).getPropertyValue(n).trim(); }
  function palette() { return ['--c1', '--c2', '--c3', '--c4', '--c5', '--c6', '--c7', '--c8'].map(cssVar); }

  /* ---------------- API */
  function isDemo(body) {
    if (!CFG.ALLOW_DEMO) return false;
    if (body.token === 'demo') return true;
    return body.action === 'login' && String(body.familyId || '').trim().toUpperCase() === String(CFG.DEMO_ID).toUpperCase() && body.password === CFG.DEMO_PASSWORD;
  }
  function api(body) {
    if (isDemo(body)) return window.MFDemo.api(body);
    if (!CFG.API_URL) return Promise.resolve({ ok: false, error: CFG.ALLOW_DEMO ? 'The portal is not connected to the sheet yet. Use the demo login below.' : 'Portal not configured.' });
    // text/plain avoids a CORS preflight; Apps Script reads the JSON body from e.postData.contents.
    return fetch(CFG.API_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body), redirect: 'follow' })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });
  }

  /* ---------------- views */
  function show(view) {
    $('#login-view').hidden = view !== 'login';
    $('#app-view').hidden = view !== 'app';
  }
  function loading(on) { $('#loading').hidden = !on; }

  function waLink(text) { return 'https://wa.me/' + String(CFG.ADVISOR_PHONE || '').replace(/\D/g, '') + '?text=' + encodeURIComponent(text); }

  function initBrand() {
    document.querySelectorAll('[data-brand]').forEach(function (el) { el.textContent = CFG.BRAND_NAME || 'Family Wealth Portal'; });
    document.querySelectorAll('[data-tagline]').forEach(function (el) { el.textContent = CFG.BRAND_TAGLINE || ''; });
    document.querySelectorAll('[data-advisor-phone]').forEach(function (el) { el.textContent = CFG.ADVISOR_PHONE_DISPLAY || ''; });
    document.querySelectorAll('[data-call]').forEach(function (el) { el.href = 'tel:+' + String(CFG.ADVISOR_PHONE || '').replace(/\D/g, ''); });
    document.querySelectorAll('[data-whatsapp-help]').forEach(function (el) { el.href = waLink(CFG.WHATSAPP_HELP_TEXT || 'Hi'); });
    var c = document.querySelector('[data-contact]');
    if (c && CFG.ADVISOR_PHONE_DISPLAY) c.textContent = 'Need help? Call or WhatsApp ' + CFG.ADVISOR_PHONE_DISPLAY;
    document.title = CFG.BRAND_NAME || document.title;
    if (CFG.ALLOW_DEMO) {
      var h = $('#demo-hint'); h.hidden = false;
      h.innerHTML = 'Try the demo: Family ID <b>' + esc(CFG.DEMO_ID) + '</b>, password <b>' + esc(CFG.DEMO_PASSWORD) + '</b>';
    }
  }

  /* ---------------- auth screens */
  function setMode(mode) {
    document.querySelectorAll('#login-view [data-mode]').forEach(function (el) { el.hidden = el.dataset.mode !== mode; });
    document.querySelectorAll('#login-view .error').forEach(function (el) { el.hidden = true; });
    if (mode === 'forgot') {
      var who = $('#family-id').value.trim() || $('#setup-phone').value.trim() || $('#setup-name').value.trim();
      var text = (CFG.WHATSAPP_FORGOT_TEXT || 'Hi, I forgot my password.') + (who ? '\nMy phone / Family ID: ' + who : '');
      document.querySelectorAll('[data-whatsapp]').forEach(function (el) { el.href = waLink(text); });
    }
    if (mode === 'setup' && !$('#setup-phone').value && /^[\d\s+()-]{10,}$/.test($('#family-id').value)) $('#setup-phone').value = $('#family-id').value.trim();
    var first = document.querySelector('#login-view [data-mode="' + mode + '"] input');
    if (first) first.focus();
  }
  function showError(form, msg) { var e = form.querySelector('.error'); e.textContent = msg; e.hidden = !msg; }
  function netMsg(ex) {
    return ex && ex.message && ex.message.indexOf('HTTP') !== 0 && ex.message !== 'Failed to fetch' ? ex.message : 'Could not reach the server. Check your connection and try again.';
  }
  function busy(btn, on, label) { btn.disabled = on; if (on) { btn.dataset.label = btn.textContent; btn.textContent = label; } else if (btn.dataset.label) btn.textContent = btn.dataset.label; }
  function signedIn(res) {
    state.token = res.token; store.set('mfp_token', res.token);
    document.querySelectorAll('#login-view input[type=password]').forEach(function (i) { i.value = ''; });
    setData(res.data);
  }

  function onLogin(e) {
    e.preventDefault();
    var form = $('#login-form'), btn = form.querySelector('button[type=submit]');
    var id = $('#family-id').value.trim(), pw = $('#password').value;
    showError(form, ''); busy(btn, true, 'Signing in…');
    api({ action: 'login', familyId: id, password: pw }).then(function (res) {
      if (!res.ok) throw new Error(res.error || 'Sign in failed.');
      signedIn(res);
    }).catch(function (ex) { showError(form, netMsg(ex)); })
      .then(function () { busy(btn, false); });
  }

  function onSetup(e) {
    e.preventDefault();
    var form = $('#setup-form'), btn = form.querySelector('button[type=submit]');
    var pw = $('#setup-pw').value, pw2 = $('#setup-pw2').value;
    if (pw.length < 6) return showError(form, 'Password must be at least 6 characters.');
    if (pw !== pw2) return showError(form, 'The two passwords don’t match.');
    showError(form, ''); busy(btn, true, 'Setting password…');
    api({ action: 'setup', name: $('#setup-name').value.trim(), phone: $('#setup-phone').value.trim(), password: pw }).then(function (res) {
      if (!res.ok) throw new Error(res.error || 'Could not set the password.');
      $('#family-id').value = $('#setup-phone').value.trim();
      signedIn(res);
    }).catch(function (ex) { showError(form, netMsg(ex)); })
      .then(function () { busy(btn, false); });
  }

  function onChangePassword(e) {
    e.preventDefault();
    var form = $('#pw-form'), btn = form.querySelector('button[type=submit]'), ok = form.querySelector('.ok');
    var oldPw = $('#pw-old').value, n1 = $('#pw-new').value, n2 = $('#pw-new2').value;
    ok.hidden = true;
    if (n1.length < 6) return showError(form, 'New password must be at least 6 characters.');
    if (n1 !== n2) return showError(form, 'The two new passwords don’t match.');
    showError(form, ''); busy(btn, true, 'Saving…');
    api({ action: 'change', token: state.token, oldPassword: oldPw, newPassword: n1 }).then(function (res) {
      if (!res.ok) { if (res.expired) { $('#pw-dialog').close(); return logout(res.error); } throw new Error(res.error || 'Could not change the password.'); }
      form.reset(); ok.textContent = 'Password changed.'; ok.hidden = false;
      setTimeout(function () { $('#pw-dialog').close(); ok.hidden = true; }, 1400);
    }).catch(function (ex) { showError(form, netMsg(ex)); })
      .then(function () { busy(btn, false); });
  }

  function reload() {
    if (!state.token) return show('login');
    loading(true);
    return api({ action: 'data', token: state.token }).then(function (res) {
      if (!res.ok) { if (res.expired) return logout(res.error); throw new Error(res.error); }
      setData(res.data);
    }).catch(function (ex) {
      if (!state.data) { show('login'); setMode('signin'); showError($('#login-form'), netMsg(ex)); }
      else banner('Could not refresh: ' + (ex.message || 'network error'));
    }).then(function () { loading(false); });
  }

  function logout(msg) {
    if (state.token) api({ action: 'logout', token: state.token }).catch(function () { });
    state.token = null; state.data = null; store.del('mfp_token');
    Object.keys(charts).forEach(function (k) { charts[k].destroy(); delete charts[k]; });
    show('login'); setMode('signin');
    if (typeof msg === 'string' && msg) showError($('#login-form'), msg);
  }

  function banner(text) { var b = $('#banner'); b.textContent = text || ''; b.hidden = !text; }

  function setData(data) {
    state.data = data;
    var members = {}; data.transactions.forEach(function (t) { members[t.member] = 1; });
    var ms = $('#member-select'), names = Object.keys(members).sort();
    if (state.member !== 'ALL' && !members[state.member]) state.member = 'ALL';
    ms.innerHTML = '<option value="ALL">All members (' + names.length + ')</option>' + names.map(function (m) { return '<option>' + esc(m) + '</option>'; }).join('');
    ms.value = state.member;
    var bs = $('#bench-select');
    bs.innerHTML = data.benchmarks.map(function (b) { return '<option value="' + esc(b.key) + '">' + esc(b.name) + '</option>'; }).join('');
    if (!state.bench || !data.benchmarks.some(function (b) { return b.key === state.bench; })) state.bench = data.defaultBenchmark || (data.benchmarks[0] && data.benchmarks[0].key);
    bs.value = state.bench;
    $('#family-name').textContent = data.family.name;
    var navDates = Object.keys(data.nav || {}).map(function (k) { return data.nav[k].latest && data.nav[k].latest.date; }).filter(Boolean).sort();
    $('#as-of').textContent = 'NAV as of ' + dmy(navDates[navDates.length - 1] || data.asOf) + ' · Family ID ' + data.family.id;
    banner((data.warnings || []).filter(function (w) { return !/No AMFI scheme code/.test(w); }).join(' '));
    show('app');
    render();
  }

  /* ---------------- render */
  function render() {
    if (!state.data) return;
    var a = state.a = MF.analyze(state.data, { member: state.member, benchKey: state.bench });
    renderKpis(a);
    renderGrowth(a);
    renderAlloc(a);
    renderMembers(a);
    renderBench(a);
    renderHoldings(a);
    renderTx(a);
  }

  function kpi(label, value, sub, subCls) {
    return '<div class="kpi"><div class="label">' + label + '</div><div class="value">' + value + '</div>' +
      (sub ? '<div class="sub ' + (subCls || 'muted') + '">' + sub + '</div>' : '') + '</div>';
  }

  function renderKpis(a) {
    var t = a.totals, b = a.benchCompare.filter(function (x) { return x.key === state.bench; })[0] || {};
    var bName = b.name || 'benchmark';
    $('#kpis').innerHTML = [
      kpi('Current value', compact(t.value), t.dayChange ? signedMoney(t.dayChange) + ' (' + pct(t.dayChangePct, true) + ') last day' : t.holdings + ' funds', t.dayChange ? cls(t.dayChange) : ''),
      kpi('Invested', compact(t.cost), 'Total put in ' + compact(t.grossInvested) + (t.redeemed ? ' · withdrawn ' + compact(t.redeemed) : '')),
      kpi('Gain', '<span class="' + cls(t.gain) + '">' + signedMoney(t.gain).replace(/₹([\d,]+)/, function (m) { return m; }) + '</span>', pct(t.gainPct, true) + ' absolute' + (t.realized ? ' · realised ' + compact(t.realized) : ''), cls(t.gain)),
      kpi('Portfolio XIRR', '<span class="' + cls(t.xirr) + '">' + pct(t.xirr) + '</span>', 'Annualised, since ' + dmy(t.firstDate)),
      kpi(esc(bName) + ' XIRR', b.available ? pct(b.xirr) : '—', b.available ? 'Same amounts, same dates' : esc(b.note || '')),
      kpi('Vs ' + esc(bName), '<span class="' + cls(b.diffXirr) + '">' + pp(b.diffXirr) + '</span>',
        b.available ? (b.diffValue >= 0 ? 'Ahead by ' : 'Behind by ') + compact(Math.abs(b.diffValue)) : '', b.available ? cls(b.diffValue) : '')
    ].join('');
  }

  function baseOpts() {
    var text = cssVar('--muted'), grid = cssVar('--grid');
    return {
      responsive: true, maintainAspectRatio: false, animation: { duration: 300 },
      plugins: { legend: { labels: { color: text, boxWidth: 12, boxHeight: 12, usePointStyle: true } }, tooltip: { mode: 'index', intersect: false } },
      scales: {
        x: { ticks: { color: text, maxRotation: 0, autoSkipPadding: 18 }, grid: { color: grid, display: false } },
        y: { ticks: { color: text, callback: function (v) { return compact(v); } }, grid: { color: grid }, border: { display: false } }
      }
    };
  }
  function chart(id, cfg) {
    if (charts[id]) charts[id].destroy();
    charts[id] = new Chart(document.getElementById(id), cfg);
  }

  function renderGrowth(a) {
    var g = a.growth;
    var bm = a.benchCompare.filter(function (x) { return x.key === state.bench; })[0];
    $('#growth-sub').textContent = g ? 'Value of the ' + (state.member === 'ALL' ? 'family' : state.member + "'s") + ' portfolio vs the same cash flows in ' + (bm ? bm.name : 'the benchmark') + '.' : 'No transactions yet.';
    if (!g) { if (charts['growth-chart']) charts['growth-chart'].destroy(); return; }
    var o = baseOpts();
    o.interaction = { mode: 'index', intersect: false };
    o.elements = { point: { radius: 0, hoverRadius: 4 }, line: { tension: 0.15, borderWidth: 2 } };
    o.plugins.tooltip.callbacks = { title: function (it) { return dmy(it[0].label); }, label: function (c) { return ' ' + c.dataset.label + ': ' + money(c.raw); } };
    o.scales.x.ticks.callback = function (v) { var l = this.getLabelForValue(v); return MONTHS[+l.slice(5, 7) - 1] + ' ' + l.slice(2, 4); };
    var c1 = cssVar('--c1');
    chart('growth-chart', {
      type: 'line',
      data: {
        labels: g.labels,
        datasets: [
          { label: 'Portfolio value', data: g.value, borderColor: c1, backgroundColor: c1 + '22', fill: true },
          { label: (bm ? bm.name : 'Benchmark') + ' (same cash flows)', data: g.bench, borderColor: cssVar('--c2'), borderDash: [6, 4], fill: false, spanGaps: false },
          { label: 'Net invested', data: g.invested, borderColor: cssVar('--bench'), stepped: true, fill: false, borderWidth: 1.5 }
        ]
      },
      options: o
    });
  }

  function renderAlloc(a) {
    var items = a.alloc[state.alloc] || [];
    var top = items.slice(0, 7);
    if (items.length > 7) top.push({ label: 'Others', value: items.slice(7).reduce(function (s, x) { return s + x.value; }, 0) });
    var total = top.reduce(function (s, x) { return s + x.value; }, 0);
    var pal = palette();
    chart('alloc-chart', {
      type: 'doughnut',
      data: { labels: top.map(function (x) { return x.label; }), datasets: [{ data: top.map(function (x) { return x.value; }), backgroundColor: pal, borderColor: cssVar('--surface'), borderWidth: 2 }] },
      options: { responsive: true, maintainAspectRatio: false, cutout: '62%', plugins: { legend: { display: false }, tooltip: { callbacks: { label: function (c) { return ' ' + c.label + ': ' + money(c.raw) + ' (' + pct(c.raw / total) + ')'; } } } } }
    });
    $('#alloc-legend').innerHTML = top.map(function (x, i) {
      return '<li><span class="sw" style="background:' + pal[i % pal.length] + '"></span><span>' + esc(x.label) + '</span><span class="pc">' + pct(x.value / total) + '</span></li>';
    }).join('') || '<li class="muted">No holdings</li>';
  }

  function renderMembers(a) {
    var o = baseOpts();
    o.plugins.tooltip.callbacks = { label: function (c) { return ' ' + c.dataset.label + ': ' + money(c.raw); } };
    var ms = a.members;
    chart('member-chart', {
      type: 'bar',
      data: {
        labels: ms.map(function (m) { return m.member; }),
        datasets: [
          { label: 'Invested', data: ms.map(function (m) { return Math.round(m.cost); }), backgroundColor: cssVar('--bench'), borderRadius: 4, maxBarThickness: 28 },
          { label: 'Current value', data: ms.map(function (m) { return Math.round(m.value); }), backgroundColor: cssVar('--c1'), borderRadius: 4, maxBarThickness: 28 }
        ]
      },
      options: o
    });

    var t = a.totals;
    $('#members-table').innerHTML =
      '<thead><tr><th>Member</th><th>Funds</th><th>Invested</th><th>Current value</th><th>Gain</th><th>Gain %</th><th>XIRR</th><th>' + esc(benchName()) + ' XIRR</th><th>Share</th></tr></thead><tbody>' +
      a.members.map(function (m) {
        return '<tr><td>' + esc(m.member) + '</td><td>' + m.schemes + '</td><td>' + money(m.cost) + '</td><td>' + money(m.value) + '</td>' +
          '<td class="' + cls(m.gain) + '">' + signedMoney(m.gain) + '</td><td class="' + cls(m.gainPct) + '">' + pct(m.gainPct, true) + '</td>' +
          '<td class="' + cls(m.xirr) + '">' + pct(m.xirr) + '</td><td>' + pct(m.benchXirr) + '</td><td>' + pct(m.weight) + '</td></tr>';
      }).join('') + '</tbody>' +
      '<tfoot><tr><td>Total</td><td>' + t.holdings + '</td><td>' + money(t.cost) + '</td><td>' + money(t.value) + '</td><td class="' + cls(t.gain) + '">' + signedMoney(t.gain) +
      '</td><td class="' + cls(t.gainPct) + '">' + pct(t.gainPct, true) + '</td><td class="' + cls(t.xirr) + '">' + pct(t.xirr) + '</td><td></td><td>100%</td></tr></tfoot>';
  }

  function benchName() { var b = state.data.benchmarks.filter(function (x) { return x.key === state.bench; })[0]; return b ? b.name : 'Benchmark'; }

  function renderBench(a) {
    var t = a.totals;
    $('#bench-table').innerHTML =
      '<thead><tr><th>Compared with</th><th>Value today</th><th>XIRR</th><th>Your edge</th></tr></thead><tbody>' +
      '<tr><td><b>Your portfolio</b></td><td><b>' + money(t.value) + '</b></td><td><b>' + pct(t.xirr) + '</b></td><td></td></tr>' +
      a.benchCompare.map(function (b) {
        if (!b.available) return '<tr><td>' + esc(b.name) + '</td><td colspan="3" class="muted">' + esc(b.note) + '</td></tr>';
        return '<tr' + (b.key === state.bench ? ' style="font-weight:600"' : '') + '><td>' + esc(b.name) + '</td><td>' + money(b.value) + '</td><td>' + pct(b.xirr) +
          '</td><td class="' + cls(b.diffXirr) + '">' + pp(b.diffXirr) + '<div class="small ' + cls(b.diffValue) + '">' + signedMoney(b.diffValue) + '</div></td></tr>';
      }).join('') + '</tbody>';

    var rows = [{ name: 'Your portfolio', x: t.xirr, me: true }].concat(a.benchCompare.filter(function (b) { return b.available; }).map(function (b) { return { name: b.name, x: b.xirr }; }));
    var o = baseOpts();
    o.indexAxis = 'y';
    o.plugins.legend.display = false;
    o.plugins.tooltip.callbacks = { label: function (c) { return ' XIRR: ' + pct(c.raw / 100); } };
    o.scales.x = { ticks: { color: cssVar('--muted'), callback: function (v) { return v + '%'; } }, grid: { color: cssVar('--grid') } };
    o.scales.y = { ticks: { color: cssVar('--text') }, grid: { display: false } };
    chart('bench-chart', {
      type: 'bar',
      data: { labels: rows.map(function (r) { return r.name; }), datasets: [{ data: rows.map(function (r) { return r.x == null ? null : +(r.x * 100).toFixed(2); }), backgroundColor: rows.map(function (r) { return r.me ? cssVar('--c1') : cssVar('--bench'); }), borderRadius: 4, maxBarThickness: 26 }] },
      options: o
    });
  }

  var HOLD_COLS = [
    { k: 'name', h: 'Fund', l: true, v: function (s) { return s.meta.name; } },
    { k: 'members', h: 'Held by', l: true, v: function (s) { return s.members.join(', '); } },
    { k: 'units', h: 'Units', v: function (s) { return s.units; } },
    { k: 'avg', h: 'Avg cost', v: function (s) { return s.avgCost; } },
    { k: 'nav', h: 'NAV', v: function (s) { return s.nav; } },
    { k: 'cost', h: 'Invested', v: function (s) { return s.cost; } },
    { k: 'value', h: 'Value', v: function (s) { return s.value; } },
    { k: 'gain', h: 'Gain', v: function (s) { return s.gain; } },
    { k: 'gainPct', h: 'Gain %', v: function (s) { return s.gainPct; } },
    { k: 'xirr', h: 'XIRR', v: function (s) { return s.xirr; } },
    { k: 'bx', h: 'Benchmark XIRR', v: function (s) { return s.bench ? s.bench.xirr : null; } },
    { k: 'alpha', h: 'Alpha', v: function (s) { return s.alpha; } },
    { k: 'weight', h: 'Weight', v: function (s) { return s.weight; } }
  ];

  function holdingsRows(a) {
    var col = HOLD_COLS.filter(function (c) { return c.k === state.sort.key; })[0] || HOLD_COLS[6];
    return a.schemes.filter(function (s) { return s.units > 0 || s.value > 0; }).sort(function (x, y) {
      var p = col.v(x), q = col.v(y);
      if (p == null) return 1; if (q == null) return -1;
      return (typeof p === 'string' ? p.localeCompare(q) : p - q) * state.sort.dir;
    });
  }

  function renderHoldings(a) {
    var rows = holdingsRows(a), t = a.totals;
    var head = '<thead><tr>' + HOLD_COLS.map(function (c) {
      var on = c.k === state.sort.key;
      return '<th data-k="' + c.k + '" class="' + (c.l ? 'l ' : '') + (on ? 'sorted' + (state.sort.dir > 0 ? ' asc' : '') : '') + '">' + c.h + '</th>';
    }).join('') + '</tr></thead>';
    var body = rows.map(function (s) {
      return '<tr><td class="fund">' + esc(s.meta.name) + '<div class="sub">' + esc(s.meta.category) + ' · ' + esc(s.meta.amc) + '</div></td>' +
        '<td class="l">' + s.members.map(function (m) { return '<span class="tag">' + esc(m) + '</span>'; }).join('') + '</td>' +
        '<td>' + num3.format(s.units) + '</td><td>' + (s.avgCost ? num2.format(s.avgCost) : '—') + '</td>' +
        '<td title="' + (s.navDate ? 'as of ' + dmy(s.navDate) : 'purchase NAV') + '">' + (s.nav ? num2.format(s.nav) : '—') + '</td>' +
        '<td>' + money(s.cost) + '</td><td>' + money(s.value) + '</td>' +
        '<td class="' + cls(s.gain) + '">' + signedMoney(s.gain) + '</td><td class="' + cls(s.gainPct) + '">' + pct(s.gainPct, true) + '</td>' +
        '<td class="' + cls(s.xirr) + '">' + pct(s.xirr) + '</td>' +
        '<td title="' + esc(s.bench ? s.bench.name : '') + '">' + (s.bench ? pct(s.bench.xirr) + '<div class="small muted">' + esc(s.bench.name) + '</div>' : '—') + '</td>' +
        '<td class="' + cls(s.alpha) + '">' + pp(s.alpha) + '</td><td>' + pct(s.weight) + '</td></tr>';
    }).join('');
    var foot = '<tfoot><tr><td>Total</td><td></td><td></td><td></td><td></td><td>' + money(t.cost) + '</td><td>' + money(t.value) + '</td><td class="' + cls(t.gain) + '">' + signedMoney(t.gain) +
      '</td><td class="' + cls(t.gainPct) + '">' + pct(t.gainPct, true) + '</td><td class="' + cls(t.xirr) + '">' + pct(t.xirr) + '</td><td></td><td></td><td>100%</td></tr></tfoot>';
    $('#holdings-table').innerHTML = head + '<tbody>' + (body || '<tr><td colspan="13" class="muted">No holdings</td></tr>') + '</tbody>' + foot;
  }

  function renderTx(a) {
    var q = state.txQuery.toLowerCase();
    var schemes = state.data.schemes || {};
    var list = a.txns.slice().reverse().filter(function (t) {
      if (!q) return true;
      var n = (schemes[t.code] && schemes[t.code].name) || t.code;
      return (n + ' ' + t.member + ' ' + (t.label || t.type)).toLowerCase().indexOf(q) >= 0;
    });
    var shown = state.txAll ? list : list.slice(0, 25);
    $('#tx-table').innerHTML = '<thead><tr><th>Date</th><th class="l">Member</th><th class="l">Fund</th><th class="l">Type</th><th>Amount</th><th>Units</th><th>NAV</th></tr></thead><tbody>' +
      shown.map(function (t) {
        var n = (schemes[t.code] && schemes[t.code].name) || t.code;
        var sell = t.type === 'SELL';
        return '<tr><td>' + dmy(t.date) + '</td><td class="l">' + esc(t.member) + '</td><td class="l fund">' + esc(n) + '</td><td class="l">' + esc(t.label || t.type) +
          (t.pending ? ' <span class="tag">pending</span>' : '') + '</td><td class="' + (sell ? 'neg' : '') + '">' + (sell ? '−' : '') + money(t.amount) + '</td>' +
          '<td>' + (t.units ? num3.format(t.units) : '—') + '</td><td>' + (t.units ? num2.format(t.amount / t.units) : '—') + '</td></tr>';
      }).join('') + '</tbody>';
    var more = $('#tx-more');
    more.hidden = list.length <= 25;
    more.textContent = state.txAll ? 'Show fewer' : 'Show all ' + list.length + ' transactions';
  }

  function downloadCsv() {
    var a = state.a; if (!a) return;
    var head = ['Fund', 'Category', 'AMC', 'Held by', 'Units', 'Avg cost', 'NAV', 'Invested', 'Current value', 'Gain', 'Gain %', 'XIRR %', 'Benchmark', 'Benchmark XIRR %', 'Alpha pp', 'Weight %'];
    var f = function (v, d) { return v == null || !isFinite(v) ? '' : (+v).toFixed(d); };
    var lines = [head].concat(holdingsRows(a).map(function (s) {
      return [s.meta.name, s.meta.category, s.meta.amc, s.members.join('; '), f(s.units, 3), f(s.avgCost, 4), f(s.nav, 4), f(s.cost, 2), f(s.value, 2), f(s.gain, 2),
        f(s.gainPct * 100, 2), f(s.xirr * 100, 2), s.bench ? s.bench.name : '', s.bench ? f(s.bench.xirr * 100, 2) : '', f(s.alpha * 100, 2), f(s.weight * 100, 2)];
    })).map(function (r) { return r.map(function (c) { c = String(c); return /[",\n]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c; }).join(','); }).join('\r\n');
    var blob = new Blob(['\ufeff' + lines], { type: 'text/csv;charset=utf-8' });
    var link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = 'holdings-' + state.data.family.id + '-' + state.data.asOf + (state.member !== 'ALL' ? '-' + state.member : '') + '.csv';
    document.body.appendChild(link); link.click(); link.remove();
    setTimeout(function () { URL.revokeObjectURL(link.href); }, 1000);
  }

  /* ---------------- wire up */
  function init() {
    initBrand();
    $('#login-form').addEventListener('submit', onLogin);
    $('#setup-form').addEventListener('submit', onSetup);
    document.querySelectorAll('[data-go]').forEach(function (b) { b.addEventListener('click', function () { setMode(b.dataset.go); }); });
    document.querySelectorAll('.pw-toggle').forEach(function (b) {
      b.addEventListener('click', function () {
        var p = document.getElementById(b.dataset.for), showIt = p.type === 'password';
        p.type = showIt ? 'text' : 'password'; b.textContent = showIt ? 'Hide' : 'Show';
        b.setAttribute('aria-label', showIt ? 'Hide password' : 'Show password');
      });
    });
    $('#pw-btn').addEventListener('click', function () {
      var f = $('#pw-form'); f.reset(); showError(f, ''); f.querySelector('.ok').hidden = true;
      $('#pw-dialog').showModal();
    });
    $('#pw-cancel').addEventListener('click', function () { $('#pw-dialog').close(); });
    $('#pw-form').addEventListener('submit', onChangePassword);
    $('#logout-btn').addEventListener('click', function () { logout(); });
    $('#refresh-btn').addEventListener('click', reload);
    $('#member-select').addEventListener('change', function () { state.member = this.value; render(); });
    $('#bench-select').addEventListener('change', function () { state.bench = this.value; render(); });
    $('#alloc-seg').addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      state.alloc = b.dataset.k;
      this.querySelectorAll('button').forEach(function (x) { x.classList.toggle('on', x === b); });
      renderAlloc(state.a);
    });
    $('#holdings-table').addEventListener('click', function (e) {
      var th = e.target.closest('th'); if (!th) return;
      var k = th.dataset.k;
      state.sort = { key: k, dir: state.sort.key === k ? -state.sort.dir : (k === 'name' || k === 'members' ? 1 : -1) };
      renderHoldings(state.a);
    });
    $('#csv-btn').addEventListener('click', downloadCsv);
    $('#tx-search').addEventListener('input', function () { state.txQuery = this.value; renderTx(state.a); });
    $('#tx-more').addEventListener('click', function () { state.txAll = !state.txAll; renderTx(state.a); });
    if (window.matchMedia) window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', render);

    setMode('signin');
    if (!window.Chart) { show('login'); showError($('#login-form'), 'Could not load the chart library. Check your connection and reload.'); return; }
    state.token = store.get('mfp_token');
    if (state.token) reload(); else show('login');
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
