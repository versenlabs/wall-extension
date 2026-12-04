'use strict';

// Content filter — pure functions only, so tests/filter-test.js in wall-desktop
// can load this file under Node. background.js pulls it in with importScripts.
//
// The rule is "judge intent, not mentions": a keyword is matched against the
// HOSTNAME (a site named after the word) and the QUERY-STRING VALUES (where
// Google, Bing, DDG, YouTube and Reddit put what you searched for) — never the
// path, so an ordinary article that only mentions the word still loads.

// Query keys that name a page rather than search for one. MediaWiki's
// index.php?title=Pornography&action=history is the article, not a search.
const NOT_A_SEARCH = new Set(['title']);

// A query value that is itself a link — a redirect's destination, like
// google.com/url?q=https://… or youtube.com/redirect?q=… — is judged by the same
// rule as any address (its host + its query values, never its path), not read
// as search text. Returns the parsed URL, or null when the value is just text.
// A relative path (?next=/wiki/…) has no host to judge and only its own query.
const RELATIVE_BASE = 'https://relative.invalid';

function asLink(value) {
  const v = value.trim();
  try {
    if (/^https?:\/\//i.test(v)) return new URL(v);
    if (/^\/(?!\/)/.test(v)) return new URL(v, RELATIVE_BASE);
    // a bare "host.tld/path" with no scheme
    if (/^[a-z0-9-]+(\.[a-z0-9-]+)+\//i.test(v)) return new URL('https://' + v);
  } catch (e) { /* not a link after all — read it as text */ }
  return null;
}

// URLSearchParams decodes %xx and '+' — "free+porn" reads as "free porn".
// depth stops a link nested in a link nested in a link from going on forever.
function collectHaystacks(u, out, depth) {
  if (u.origin !== RELATIVE_BASE) out.push(u.hostname.toLowerCase());
  for (const [key, value] of u.searchParams) {
    if (!value || NOT_A_SEARCH.has(key.toLowerCase())) continue;
    const link = asLink(value);
    if (link) {
      if (depth < 3) collectHaystacks(link, out, depth + 1);
    } else {
      out.push(value.toLowerCase());
    }
  }
  return out;
}

// Returns the first keyword found, or null.
function keywordHit(url, keywords) {
  if (!Array.isArray(keywords) || keywords.length === 0) return null;
  let u;
  try { u = new URL(url); } catch (e) { return null; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  const haystacks = collectHaystacks(u, [], 0);
  for (const word of keywords) {
    if (typeof word !== 'string' || !word) continue;
    if (haystacks.some((h) => h.includes(word))) return word;
  }
  return null;
}

// The adult check asks AdGuard's family resolver for the host's A record. It
// answers 94.140.14.35 for adult sites, 0.0.0.0 for ads and trackers, and the
// real address otherwise, so only the first counts as adult.
//
// Not Cloudflare's family resolver (1.1.1.3): it answers the same 0.0.0.0 for
// porn, piracy and shadow libraries (Anna's Archive, libgen, The Pirate Bay)
// and drug sites, so it can't be narrowed to porn.
const FAMILY_DOH = 'https://family.adguard-dns.com/resolve';
const ADULT_ADDRESS = '94.140.14.35';

function familyQueryUrl(hostname) {
  return FAMILY_DOH + '?name=' + encodeURIComponent(hostname) + '&type=A';
}

function parseFamilyAnswer(json) {
  const answers = (json && Array.isArray(json.Answer)) ? json.Answer : [];
  return answers.some((a) => a && a.type === 1 && a.data === ADULT_ADDRESS);
}

// Hosts that are never worth asking about: IP literals, localhost and private
// dev suffixes. They can't be categorised and must not leak to a resolver.
function skipAdultCheck(hostname) {
  const h = (hostname || '').toLowerCase();
  if (!h || h === 'localhost') return true;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(h) || h.startsWith('[')) return true;
  return /\.(localhost|local|test|internal|lan)$/.test(h) || !h.includes('.');
}

if (typeof module !== 'undefined') {
  module.exports = { keywordHit, familyQueryUrl, parseFamilyAnswer, skipAdultCheck };
}
