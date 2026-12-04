importScripts('filter.js'); // keywordHit, familyQueryUrl, parseFamilyAnswer, skipAdultCheck

const BASE = 'http://127.0.0.1:8737';

// The desktop app can be configured to close the browser when these
// heartbeats stop while sites are blocked, so this must fire on every poll.
// The app being down is normal and must stay silent — all errors swallowed.
async function postHeartbeat() {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 3000);
    await fetch(BASE + '/heartbeat', { method: 'POST', signal: ctrl.signal });
    clearTimeout(timer);
  } catch (e) { /* fail silent */ }
}

async function fetchState() {
  // Fail open: if the desktop app is unreachable we block nothing on our own
  // authority. The hosts file keeps enforcing at DNS level regardless.
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 3000);
    const res = await fetch(BASE + '/state', { signal: ctrl.signal });
    clearTimeout(timer);
    if (!res.ok) throw new Error('bad status ' + res.status);
    const state = await res.json();
    await chrome.storage.session.set({ wall: { state, ts: Date.now(), online: true } });
    await saveFilter(state);
    return state;
  } catch (e) {
    try {
      await chrome.storage.session.set({ wall: { state: null, ts: Date.now(), online: false } });
    } catch (e2) { /* never throw */ }
    return null;
  }
}

// --- content filter -----------------------------------------------------------
// The one exception to fail-open. A site block has an unlock the app might have
// granted since we last heard, so stale info must not block; a filter has no
// unlock and is only loosened from inside the app, which then broadcasts. So the
// last filter the app sent is kept in storage.local and applied even while the
// app is down — otherwise quitting the app would be the way through.
async function saveFilter(state) {
  try {
    await chrome.storage.local.set({
      filter: {
        keywords: Array.isArray(state.keywords) ? state.keywords : [],
        adultFilter: state.adultFilter === true,
      },
    });
  } catch (e) { /* never throw */ }
}

async function getFilter() {
  try {
    const { filter } = await chrome.storage.local.get('filter');
    return filter || null;
  } catch (e) {
    return null;
  }
}

// host -> { adult, ts }. Memory first, storage.session second (the service
// worker is killed when idle and loses the Map), the resolver last.
const ADULT_TTL_MS = 24 * 60 * 60 * 1000;
const adultMem = new Map();

async function isAdultHost(hostname) {
  if (skipAdultCheck(hostname)) return false;
  const key = 'adult2:' + hostname; // 2: AdGuard's verdicts, never Cloudflare's stale ones
  const now = Date.now();
  let hit = adultMem.get(hostname);
  if (!hit) {
    try { hit = (await chrome.storage.session.get(key))[key]; } catch (e) { /* lookup below */ }
  }
  if (hit && now - hit.ts < ADULT_TTL_MS) {
    adultMem.set(hostname, hit);
    return hit.adult;
  }
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 3000);
    const res = await fetch(familyQueryUrl(hostname), {
      headers: { accept: 'application/dns-json' },
      signal: ctrl.signal,
    });
    clearTimeout(timer);
    if (!res.ok) throw new Error('bad status ' + res.status);
    const entry = { adult: parseFamilyAnswer(await res.json()), ts: now };
    adultMem.set(hostname, entry);
    chrome.storage.session.set({ [key]: entry }).catch(() => {});
    return entry.adult;
  } catch (e) {
    return false; // resolver unreachable: let it through, and don't cache, so the next visit asks again
  }
}

// Returns { reason: 'keyword', word } | { reason: 'adult' } | null.
async function filterHit(url, filter) {
  if (!filter) return null;
  const word = keywordHit(url, filter.keywords);
  if (word) return { reason: 'keyword', word };
  if (filter.adultFilter) {
    let hostname;
    try { hostname = new URL(url).hostname; } catch (e) { return null; }
    if (await isAdultHost(hostname)) return { reason: 'adult' };
  }
  return null;
}

// No original URL is passed: a filter page never returns to where it came from.
function filterPageUrl(url, hit) {
  let host = '';
  try { host = new URL(url).hostname; } catch (e) { /* page shows "this page" */ }
  return chrome.runtime.getURL('block.html') +
    '?kind=filter&reason=' + hit.reason +
    '&site=' + encodeURIComponent(host) +
    (hit.word ? '&word=' + encodeURIComponent(hit.word) : '');
}

async function getCached() {
  try {
    const { wall } = await chrome.storage.session.get('wall');
    return wall || null;
  } catch (e) {
    return null;
  }
}

function isBlockedHost(hostname, blockedNow) {
  const h = (hostname || '').toLowerCase();
  return blockedNow.find((entry) => h === entry || h.endsWith('.' + entry)) || null;
}

function blockPageUrl(site, originalUrl) {
  return chrome.runtime.getURL('block.html') +
    '?site=' + encodeURIComponent(site) +
    '&url=' + encodeURIComponent(originalUrl);
}

// The filter comes first: it has no way through, so a filtered page that is
// also a listed site must not offer a stare door that leads to another wall.
// Returns the block-page URL this tab should be on, or null.
async function wallFor(url, state, filter) {
  const hit = await filterHit(url, filter);
  if (hit) return filterPageUrl(url, hit);
  if (state) {
    const entry = isBlockedHost(new URL(url).hostname, state.blockedNow || []);
    if (entry) return blockPageUrl(entry, url);
  }
  return null;
}

async function enforceTabs(state) {
  const filter = await getFilter();
  if (!state && !filter) return;
  // Only http/https queried: tabs already on the block page are
  // chrome-extension:// URLs, so they can never match and never loop.
  const tabs = await chrome.tabs.query({ url: ['http://*/*', 'https://*/*'] });
  for (const tab of tabs) {
    try {
      const wall = await wallFor(tab.url, state, filter);
      if (wall) await chrome.tabs.update(tab.id, { url: wall });
    } catch (e) { /* one bad tab must not stop the sweep */ }
  }
}

async function poll() {
  postHeartbeat();
  const state = await fetchState();
  await enforceTabs(state);
}

// The 0.5-minute period means up to ~30s of lag before an already-open tab is
// swept after a site re-blocks (e.g. an unlock expires). That lag is the
// accepted worst case; the navigation guard below covers fresh loads instantly.
function armPollAlarm() {
  chrome.alarms.create('wall-poll', { periodInMinutes: 0.5 });
  postHeartbeat();
  poll();
}

chrome.runtime.onInstalled.addListener(armPollAlarm);
chrome.runtime.onStartup.addListener(armPollAlarm);

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === 'wall-poll') poll();
});

async function guardNavigation(details) {
  if (details.frameId !== 0) return; // iframes must not wall the whole tab
  try {
    const cached = await getCached();
    const state = (cached && cached.online && cached.state) ? cached.state : null;
    const wall = await wallFor(details.url, state, await getFilter());
    if (wall) chrome.tabs.update(details.tabId, { url: wall });
  } catch (e) { /* fail open */ }
}

const HTTP_ONLY = { url: [{ schemes: ['http', 'https'] }] };

chrome.webNavigation.onBeforeNavigate.addListener((details) => {
  guardNavigation(details);
  // Keep the cache warm without blocking this navigation on the network.
  fetchState();
}, HTTP_ONLY);

// Single-page apps change the URL without navigating — a YouTube search is a
// pushState to /results?search_query=… — so the filter must watch that too.
chrome.webNavigation.onHistoryStateUpdated.addListener(guardNavigation, HTTP_ONLY);

// No message handling: block.html talks to BASE directly.
