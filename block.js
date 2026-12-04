'use strict';

(function () {
  var BASE = 'http://127.0.0.1:8737';

  var params = new URLSearchParams(location.search);
  var site = params.get('site');
  var originalUrl = params.get('url');

  var siteNameEl = document.getElementById('siteName');
  var statusEl = document.getElementById('status');
  var stareBtn = document.getElementById('stareBtn');
  var stareRow = document.getElementById('stareRow');
  var creditRow = document.getElementById('creditRow');
  var balanceLineEl = document.getElementById('balanceLine');
  var spendBtn = document.getElementById('spendBtn');
  var spendMinutesEl = document.getElementById('spendMinutes');
  var notnowEl = document.getElementById('notnow');

  var spendPrefilled = false; // seed the amount from the setting once, then leave the user's typing alone

  function setStatus(msg) {
    statusEl.textContent = msg;
  }

  // credits are seconds; show them as "Xm Ys"
  function fmtDur(seconds) {
    var total = Math.max(0, Math.round(Number(seconds) || 0));
    var m = Math.floor(total / 60), s = total % 60;
    return m + 'm ' + (s < 10 ? '0' + s : s) + 's';
  }

  function requestedMinutes() {
    var n = Number(spendMinutesEl.value);
    return (isFinite(n) && n >= 1) ? Math.round(n) : 0;
  }

  function isNavigable(u) {
    return typeof u === 'string' && (u.startsWith('http://') || u.startsWith('https://'));
  }

  notnowEl.addEventListener('click', function (e) {
    e.preventDefault();
    try {
      if (typeof chrome !== 'undefined' && chrome.tabs && chrome.tabs.getCurrent) {
        chrome.tabs.getCurrent(function (t) {
          if (t && t.id != null) {
            chrome.tabs.remove(t.id);
          } else {
            history.back();
          }
        });
        return;
      }
    } catch (err) { /* fall through to history.back() */ }
    history.back();
  });

  // A content-filter hit (see filter.js) has no way through: no stare, no
  // spend, no polling for an unlock that can never come — only "not now".
  if (params.get('kind') === 'filter') {
    stareRow.hidden = true;
    creditRow.hidden = true;
    var word = params.get('word');
    document.getElementById('siteLine').textContent = (site || 'this page') + ' is filtered.';
    setStatus(params.get('reason') === 'adult'
      ? 'flagged as an adult site — there is no way through'
      : 'it contains “' + (word || '') + '” — there is no way through');
    return;
  }

  if (!site) {
    setStatus('this page opened without a site');
    stareBtn.disabled = true;
    return;
  }

  siteNameEl.textContent = site;

  function listed(hostname, list) {
    for (var i = 0; i < list.length; i++) {
      var s = list[i];
      if (hostname === s || hostname.endsWith('.' + s)) return true;
    }
    return false;
  }

  var returning = false;
  var poll = null;

  function check() {
    var ctrl = new AbortController();
    var timer = setTimeout(function () { ctrl.abort(); }, 3000);

    fetch(BASE + '/state', { signal: ctrl.signal, cache: 'no-store' })
      .then(function (res) {
        if (!res.ok) throw new Error('http ' + res.status);
        return res.json();
      })
      .then(function (data) {
        var blockedNow = (data && Array.isArray(data.blockedNow)) ? data.blockedNow : [];
        var credit = data && data.mode === 'credit';

        if (!listed(site, blockedNow)) {
          if (!isNavigable(originalUrl)) {
            setStatus('open — navigate freely');
            return;
          }
          setStatus('the wall has opened — returning');
          if (!returning) {
            returning = true;
            if (poll) clearInterval(poll);
            setTimeout(function () { location.replace(originalUrl); }, 600);
          }
          return;
        }

        // still blocked — show the control for the active mode
        if (credit) {
          stareRow.hidden = true;
          creditRow.hidden = false;
          var balance = (data && isFinite(data.creditBalance)) ? data.creditBalance : 0;
          if (!spendPrefilled) {
            var def = (data && isFinite(data.creditSpendMinutes)) ? data.creditSpendMinutes : 15;
            spendMinutesEl.value = def;
            spendPrefilled = true;
          }
          updateSpendState(balance);
          setStatus('spend banked minutes to open this site');
        } else {
          creditRow.hidden = true;
          stareRow.hidden = false;
          stareBtn.disabled = false;
          setStatus('hold your presence in the desktop gate to pass');
        }
      })
      .catch(function () {
        stareBtn.disabled = true;
        spendBtn.disabled = true;
        setStatus("the wall app isn't running — the hosts file still holds this site");
      })
      .finally(function () {
        clearTimeout(timer);
      });
  }

  stareBtn.addEventListener('click', function () {
    if (stareBtn.disabled) return;
    fetch(BASE + '/gate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ site: site })
    })
      .then(function (res) {
        if (!res.ok) throw new Error('http ' + res.status);
        setStatus('the gate is open on your desktop — go hold it');
      })
      .catch(function () {
        setStatus("couldn't reach the wall app");
      });
  });

  // Balance + affordability for the credit-mode spend control. Kept in sync from
  // the poll (fresh balance) and from typing (fresh requested amount).
  var lastBalance = 0;
  function updateSpendState(balance) {
    lastBalance = balance;
    balanceLineEl.textContent = fmtDur(balance) + ' banked';
    var mins = requestedMinutes();
    spendBtn.disabled = !(mins >= 1 && balance >= mins * 60);
  }

  spendMinutesEl.addEventListener('input', function () { updateSpendState(lastBalance); });

  spendBtn.addEventListener('click', function () {
    if (spendBtn.disabled) return;
    var mins = requestedMinutes();
    if (mins < 1) { setStatus('enter how many minutes to buy'); return; }
    spendBtn.disabled = true;
    fetch(BASE + '/spend', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ site: site, minutes: mins })
    })
      .then(function (res) { return res.json(); })
      .then(function (r) {
        if (r && r.ok) {
          setStatus('bought ' + (r.minutes || mins) + 'm — opening…');
          // the poll sees the site unblock next tick and returns to the page
        } else {
          setStatus((r && r.error) || "couldn't spend");
          updateSpendState(lastBalance); // re-enable if it's still affordable
        }
      })
      .catch(function () {
        setStatus("couldn't reach the wall app");
      });
  });

  check();
  poll = setInterval(check, 2000);
})();
