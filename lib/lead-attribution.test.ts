import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ATTR_MAX_AGE_SECONDS,
  ATTR_TTL_MS,
  ATTRIBUTION_FIELDS,
  CLICK_ID_MAX,
  LEAD_SOURCES,
  URL_MAX,
  attributionCookieHeader,
  cleanAttributionValue,
  evaluateLeadRequest,
  labelFor,
  resolveStoredAttribution,
  sanitizeAttribution,
} from './lead-attribution.ts';

describe('evaluateLeadRequest', () => {
  it('locks the public option list to the canonical keys and visitor labels', () => {
    assert.deepEqual(
      LEAD_SOURCES.map((s) => s.key),
      ['referral', 'inbound_call', 'web_form', 'outbound', 'repeat_client', 'walk_in_other'],
    );
    assert.deepEqual(
      LEAD_SOURCES.map((s) => s.label),
      [
        'Referral from someone I know',
        'I called you',
        'Found you online / website',
        'You reached out to me',
        "I'm a past client",
        'Other',
      ],
    );
  });

  it('accepts every canonical lead source key', () => {
    for (const source of LEAD_SOURCES) {
      const decision = evaluateLeadRequest({ leadSource: source.key, utm_source: 'google' });
      assert.equal(decision.action, 'accept');
      if (decision.action !== 'accept') return;
      assert.equal(decision.leadSource, source.key);
      assert.equal(decision.label, source.label);
      assert.equal(decision.attribution.utm_source, 'google');
    }
  });

  it('rejects a missing, blank, or unknown lead source', () => {
    for (const body of [{}, { leadSource: '' }, { leadSource: '  ' }, { leadSource: 'Referral' }, { leadSource: 'apollo' }, { leadSource: 1 }]) {
      const decision = evaluateLeadRequest(body);
      assert.equal(decision.action, 'reject');
    }
  });

  it('trims a valid key and ignores surrounding space', () => {
    const decision = evaluateLeadRequest({ leadSource: '  referral  ' });
    assert.equal(decision.action, 'accept');
    if (decision.action !== 'accept') return;
    assert.equal(decision.leadSource, 'referral');
  });

  it('drops honeypot submissions without validating the rest', () => {
    const decision = evaluateLeadRequest({ company: 'Acme Bots', leadSource: 'not-a-key' });
    assert.deepEqual(decision, { action: 'drop' });
  });

  it('does not treat a blank honeypot as spam', () => {
    const decision = evaluateLeadRequest({ company: '   ', leadSource: 'walk_in_other' });
    assert.equal(decision.action, 'accept');
  });

  it('rejects a non-object body', () => {
    assert.equal(evaluateLeadRequest(null).action, 'reject');
    assert.equal(evaluateLeadRequest(['referral']).action, 'reject');
    assert.equal(evaluateLeadRequest('referral').action, 'reject');
  });
});

describe('sanitizeAttribution', () => {
  it('returns every field, empty when absent', () => {
    const attribution = sanitizeAttribution({});
    assert.deepEqual(Object.keys(attribution), ATTRIBUTION_FIELDS.map((f) => f.key));
    assert.equal(attribution.utm_campaign, '');
    assert.equal(attribution.landing_page, '');
  });

  it('reads a nested attribution object and ignores unknown keys', () => {
    const decision = evaluateLeadRequest({
      leadSource: 'web_form',
      utm_source: 'should-not-win',
      attribution: {
        utm_source: 'newsletter',
        utm_medium: 'email',
        password: 'nope',
        landingPage: 'https://www.macont.com/contact',
        submittedFrom: 'https://www.macont.com/',
      },
    });
    assert.equal(decision.action, 'accept');
    if (decision.action !== 'accept') return;
    assert.equal(decision.attribution.utm_source, 'newsletter');
    assert.equal(decision.attribution.utm_medium, 'email');
    assert.equal(decision.attribution.landing_page, 'https://www.macont.com/contact');
    assert.equal(decision.attribution.submitted_from, 'https://www.macont.com/');
    assert.equal((decision.attribution as Record<string, string>).password, undefined);
  });

  it('reads flat fields and camel-case URL aliases when no nested object is present', () => {
    const attribution = sanitizeAttribution({
      gclid: 'abc',
      fbclid: 'def',
      landingPage: 'https://www.macont.com/?gclid=abc',
      submittedFrom: 'https://www.macont.com/contact',
    });
    assert.equal(attribution.gclid, 'abc');
    assert.equal(attribution.fbclid, 'def');
    assert.equal(attribution.landing_page, 'https://www.macont.com/?gclid=abc');
    assert.equal(attribution.submitted_from, 'https://www.macont.com/contact');
  });

  it('strips control characters and enforces the field length cap', () => {
    const long = 'x'.repeat(600);
    assert.equal(cleanAttributionValue(`  hello\nworld\u0000\u200B  `, 512), 'helloworld');
    assert.equal(cleanAttributionValue(long, 512).length, 512);
    assert.equal(cleanAttributionValue(12, 512), '');

    const urlMax = ATTRIBUTION_FIELDS.find((f) => f.key === 'landing_page')!.max;
    const attribution = sanitizeAttribution({ landing_page: 'https://example.com/' + 'a'.repeat(5000) });
    assert.equal(attribution.landing_page.length, urlMax);
    assert.equal(attribution.utm_source.length, 0);
  });

  it('truncates click ids to 512 and urls to 2000 and still accepts the lead', () => {
    assert.equal(CLICK_ID_MAX, 512);
    assert.equal(URL_MAX, 2000);
    assert.equal(ATTRIBUTION_FIELDS.find((field) => field.key === 'gclid')!.max, 512);
    assert.equal(ATTRIBUTION_FIELDS.find((field) => field.key === 'gbraid')!.max, 512);
    assert.equal(ATTRIBUTION_FIELDS.find((field) => field.key === 'wbraid')!.max, 512);
    assert.equal(ATTRIBUTION_FIELDS.find((field) => field.key === 'landing_page')!.max, 2000);
    assert.equal(ATTRIBUTION_FIELDS.find((field) => field.key === 'referrer')!.max, 2000);

    const decision = evaluateLeadRequest({
      leadSource: 'web_form',
      name: 'Ada Lovelace',
      email: 'ada@example.com',
      attribution: {
        gclid: 'g'.repeat(800),
        gbraid: 'b'.repeat(800),
        wbraid: 'w'.repeat(800),
        landing_page: 'https://www.macont.com/' + 'l'.repeat(4000),
        referrer: 'https://www.google.com/' + 'r'.repeat(4000),
      },
    });
    assert.equal(decision.action, 'accept');
    if (decision.action !== 'accept') return;
    assert.equal(decision.attribution.gclid, 'g'.repeat(512));
    assert.equal(decision.attribution.gbraid, 'b'.repeat(512));
    assert.equal(decision.attribution.wbraid, 'w'.repeat(512));
    assert.equal(decision.attribution.landing_page.length, 2000);
    assert.equal(decision.attribution.referrer.length, 2000);
    assert.equal(decision.attribution.landing_page.startsWith('https://www.macont.com/'), true);
    assert.equal(decision.attribution.referrer.startsWith('https://www.google.com/'), true);
  });
});

describe('labelFor', () => {
  it('maps keys to visitor labels and returns empty for anything else', () => {
    assert.equal(labelFor('outbound'), 'You reached out to me');
    assert.equal(labelFor('repeat_client'), "I'm a past client");
    assert.equal(labelFor('nope'), '');
  });
});

function cookiePayload(cookie: string): string {
  return decodeURIComponent(cookie.slice('mac_attr='.length).split(';')[0]);
}

describe('90-day attribution persistence', () => {
  const now = '2026-01-01T00:00:00.000Z';
  const later = '2026-02-01T00:00:00.000Z';
  const landing =
    'https://www.macont.com/?gclid=G1&gbraid=B1&wbraid=W1&utm_source=google&utm_medium=cpc&utm_campaign=spring&utm_term=gc&utm_content=ad1';

  function firstVisit(secure: boolean) {
    return resolveStoredAttribution({
      cookieRaw: null,
      localRaw: null,
      legacySessionRaw: null,
      search: '?gclid=G1&gbraid=B1&wbraid=W1&utm_source=google&utm_medium=cpc&utm_campaign=spring&utm_term=gc&utm_content=ad1',
      pageUrl: landing,
      referrer: 'https://www.google.com/',
      nowIso: now,
      secure,
    });
  }

  it('stores click ids, UTMs, landing page, and referrer for 90 days', () => {
    assert.equal(ATTR_MAX_AGE_SECONDS, 7776000);
    const stored = firstVisit(true);
    assert.equal(stored.attribution.gclid, 'G1');
    assert.equal(stored.attribution.gbraid, 'B1');
    assert.equal(stored.attribution.wbraid, 'W1');
    assert.equal(stored.attribution.utm_source, 'google');
    assert.equal(stored.attribution.utm_medium, 'cpc');
    assert.equal(stored.attribution.utm_campaign, 'spring');
    assert.equal(stored.attribution.utm_term, 'gc');
    assert.equal(stored.attribution.utm_content, 'ad1');
    assert.equal(stored.attribution.landing_page, landing);
    assert.equal(stored.attribution.referrer, 'https://www.google.com/');
    assert.equal(stored.attribution.first_touch_at, now);
    assert.equal(stored.attribution.last_touch_at, now);
    assert.match(stored.cookie, /^mac_attr=/);
    assert.match(stored.cookie, /Max-Age=7776000/);
    assert.match(stored.cookie, /Path=\//);
    assert.match(stored.cookie, /SameSite=Lax/);
    assert.match(stored.cookie, /Secure$/);
    assert.equal(stored.cookie.includes('HttpOnly'), false);
    assert.equal(stored.cookie.includes('Domain='), false);
    assert.equal(attributionCookieHeader('{}', false).includes('Secure'), false);
  });

  it('keeps the first touch when the visitor returns without new campaign parameters', () => {
    const stored = firstVisit(true);
    const returned = resolveStoredAttribution({
      cookieRaw: null,
      localRaw: stored.storageJson,
      legacySessionRaw: null,
      search: '',
      pageUrl: 'https://www.macont.com/contact',
      referrer: 'https://www.macont.com/',
      nowIso: later,
      secure: true,
    });
    assert.equal(returned.attribution.landing_page, landing);
    assert.equal(returned.attribution.referrer, 'https://www.google.com/');
    assert.equal(returned.attribution.first_touch_at, now);
    assert.equal(returned.attribution.last_touch_at, now);
    assert.equal(returned.attribution.gclid, 'G1');
    assert.equal(returned.attribution.gbraid, 'B1');
    assert.equal(returned.attribution.wbraid, 'W1');
    assert.equal(returned.attribution.utm_campaign, 'spring');
  });

  it('replaces click ids from a fresh ad click and preserves first-touch context', () => {
    const stored = firstVisit(true);
    const encoded = stored.cookie.slice('mac_attr='.length).split(';')[0];
    const next = resolveStoredAttribution({
      cookieRaw: encoded,
      localRaw: null,
      legacySessionRaw: null,
      search: '?gclid=G2',
      pageUrl: 'https://www.macont.com/?gclid=G2',
      referrer: 'https://www.google.com/aclk',
      nowIso: later,
      secure: false,
    });
    assert.equal(next.attribution.gclid, 'G2');
    assert.equal(next.attribution.gbraid, '');
    assert.equal(next.attribution.wbraid, '');
    assert.equal(next.attribution.utm_source, 'google');
    assert.equal(next.attribution.utm_campaign, 'spring');
    assert.equal(next.attribution.landing_page, landing);
    assert.equal(next.attribution.referrer, 'https://www.google.com/');
    assert.equal(next.attribution.first_touch_at, now);
    assert.equal(next.attribution.last_touch_at, later);
    assert.equal(next.cookie.includes('Secure'), false);
  });

  it('replaces the UTM set when a new campaign arrives and keeps the latest click id', () => {
    const stored = firstVisit(false);
    const withClick = resolveStoredAttribution({
      cookieRaw: null,
      localRaw: stored.storageJson,
      legacySessionRaw: null,
      search: '?gclid=G2',
      pageUrl: 'https://www.macont.com/?gclid=G2',
      referrer: 'https://www.google.com/',
      nowIso: later,
      secure: true,
    });
    const next = resolveStoredAttribution({
      cookieRaw: null,
      localRaw: withClick.storageJson,
      legacySessionRaw: null,
      search: '?utm_source=newsletter&utm_medium=email',
      pageUrl: 'https://www.macont.com/?utm_source=newsletter&utm_medium=email',
      referrer: '',
      nowIso: '2026-03-01T00:00:00.000Z',
      secure: true,
    });
    assert.equal(next.attribution.utm_source, 'newsletter');
    assert.equal(next.attribution.utm_medium, 'email');
    assert.equal(next.attribution.utm_campaign, '');
    assert.equal(next.attribution.utm_term, '');
    assert.equal(next.attribution.utm_content, '');
    assert.equal(next.attribution.gclid, 'G2');
    assert.equal(next.attribution.landing_page, landing);
    assert.equal(next.attribution.first_touch_at, now);
    assert.equal(next.attribution.last_touch_at, '2026-03-01T00:00:00.000Z');
  });

  it('does not refresh last_touch_at when the same click ids are still in the URL', () => {
    const stored = firstVisit(true);
    const encoded = stored.cookie.slice('mac_attr='.length).split(';')[0];
    const again = resolveStoredAttribution({
      cookieRaw: encoded,
      localRaw: null,
      legacySessionRaw: null,
      search: '?gclid=G1&gbraid=B1&wbraid=W1&utm_source=google&utm_medium=cpc&utm_campaign=spring&utm_term=gc&utm_content=ad1',
      pageUrl: landing,
      referrer: 'https://www.google.com/',
      nowIso: later,
      secure: true,
    });
    assert.equal(again.attribution.first_touch_at, now);
    assert.equal(again.attribution.last_touch_at, now);
    assert.equal(again.attribution.gclid, 'G1');
    assert.equal(again.attribution.gbraid, 'B1');
    assert.equal(again.attribution.wbraid, 'W1');
  });

  it('restores a legacy session snapshot into the 90-day cookie', () => {
    const legacy = JSON.stringify({
      landing_page: 'https://www.macont.com/old',
      referrer: 'https://www.bing.com/',
      gclid: 'OLD',
      utm_source: 'google',
    });
    const migrated = resolveStoredAttribution({
      cookieRaw: null,
      localRaw: null,
      legacySessionRaw: legacy,
      search: '',
      pageUrl: 'https://www.macont.com/contact',
      referrer: '',
      nowIso: now,
      secure: true,
    });
    assert.equal(migrated.attribution.landing_page, 'https://www.macont.com/old');
    assert.equal(migrated.attribution.referrer, 'https://www.bing.com/');
    assert.equal(migrated.attribution.gclid, 'OLD');
    assert.equal(migrated.attribution.first_touch_at, now);
    assert.match(migrated.cookie, /Max-Age=7776000/);
    assert.match(migrated.cookie, /Secure$/);
  });

  it('clears localStorage attribution older than 90 days and does not copy it into a new cookie', () => {
    assert.equal(ATTR_TTL_MS, 90 * 24 * 60 * 60 * 1000);
    assert.equal(ATTR_TTL_MS, ATTR_MAX_AGE_SECONDS * 1000);
    const touched = '2026-01-01T00:00:00.000Z';
    const now = new Date(Date.parse(touched) + ATTR_TTL_MS + 1).toISOString();
    const local = JSON.stringify({
      gclid: 'STALE',
      gbraid: 'STALEB',
      wbraid: 'STALEW',
      utm_source: 'google',
      utm_campaign: 'spring',
      landing_page: 'https://www.macont.com/old-ad',
      referrer: 'https://ads.example/',
      first_touch_at: touched,
      last_touch_at: touched,
    });
    const resolved = resolveStoredAttribution({
      cookieRaw: null,
      localRaw: local,
      legacySessionRaw: null,
      search: '',
      pageUrl: 'https://www.macont.com/contact',
      referrer: '',
      nowIso: now,
      secure: true,
    });
    assert.equal(resolved.discardedLocal, true);
    assert.equal(resolved.attribution.gclid, '');
    assert.equal(resolved.attribution.gbraid, '');
    assert.equal(resolved.attribution.wbraid, '');
    assert.equal(resolved.attribution.utm_source, '');
    assert.equal(resolved.attribution.utm_campaign, '');
    assert.equal(resolved.attribution.referrer, '');
    assert.equal(resolved.attribution.landing_page, 'https://www.macont.com/contact');
    assert.equal(resolved.attribution.first_touch_at, now);
    assert.equal(resolved.attribution.last_touch_at, now);
    const revived = cookiePayload(resolved.cookie);
    assert.equal(revived.includes('STALE'), false);
    assert.equal(revived.includes('old-ad'), false);
    assert.equal(revived.includes('ads.example'), false);
    assert.equal(resolved.storageJson.includes('STALE'), false);
    assert.equal(resolved.storageJson.includes('old-ad'), false);
  });

  it('ages a localStorage mirror from first_touch_at when last_touch_at is absent', () => {
    const touched = '2026-01-01T00:00:00.000Z';
    const now = new Date(Date.parse(touched) + ATTR_TTL_MS).toISOString();
    const resolved = resolveStoredAttribution({
      cookieRaw: null,
      localRaw: JSON.stringify({
        gclid: 'STALE',
        landing_page: 'https://www.macont.com/old-ad',
        first_touch_at: touched,
      }),
      legacySessionRaw: null,
      search: '',
      pageUrl: 'https://www.macont.com/contact',
      referrer: '',
      nowIso: now,
      secure: true,
    });
    assert.equal(resolved.discardedLocal, true);
    assert.equal(resolved.attribution.gclid, '');
    assert.equal(cookiePayload(resolved.cookie).includes('STALE'), false);
  });

  it('hydrates localStorage attribution that is still inside the 90-day window', () => {
    const touched = '2026-01-01T00:00:00.000Z';
    const now = new Date(Date.parse(touched) + ATTR_TTL_MS - 1).toISOString();
    const resolved = resolveStoredAttribution({
      cookieRaw: null,
      localRaw: JSON.stringify({
        gclid: 'G1',
        gbraid: 'B1',
        wbraid: 'W1',
        utm_source: 'google',
        landing_page: 'https://www.macont.com/old-ad',
        referrer: 'https://www.google.com/',
        first_touch_at: touched,
        last_touch_at: touched,
      }),
      legacySessionRaw: null,
      search: '',
      pageUrl: 'https://www.macont.com/contact',
      referrer: 'https://www.macont.com/',
      nowIso: now,
      secure: true,
    });
    assert.equal(resolved.discardedLocal, false);
    assert.equal(resolved.attribution.gclid, 'G1');
    assert.equal(resolved.attribution.gbraid, 'B1');
    assert.equal(resolved.attribution.wbraid, 'W1');
    assert.equal(resolved.attribution.utm_source, 'google');
    assert.equal(resolved.attribution.landing_page, 'https://www.macont.com/old-ad');
    assert.equal(resolved.attribution.referrer, 'https://www.google.com/');
    assert.equal(resolved.attribution.first_touch_at, touched);
    assert.equal(resolved.attribution.last_touch_at, touched);
    assert.match(resolved.cookie, /Max-Age=7776000/);
    assert.equal(cookiePayload(resolved.cookie).includes('G1'), true);
    assert.equal(cookiePayload(resolved.cookie).includes('old-ad'), true);
  });

  it('keeps a live cookie when the localStorage mirror is already past 90 days', () => {
    const stored = firstVisit(true);
    const encoded = stored.cookie.slice('mac_attr='.length).split(';')[0];
    const resolved = resolveStoredAttribution({
      cookieRaw: encoded,
      localRaw: JSON.stringify({
        gclid: 'STALE',
        landing_page: 'https://www.macont.com/old-ad',
        first_touch_at: '2020-01-01T00:00:00.000Z',
        last_touch_at: '2020-01-01T00:00:00.000Z',
      }),
      legacySessionRaw: null,
      search: '',
      pageUrl: 'https://www.macont.com/contact',
      referrer: '',
      nowIso: '2026-06-01T00:00:00.000Z',
      secure: true,
    });
    assert.equal(resolved.discardedLocal, false);
    assert.equal(resolved.attribution.gclid, 'G1');
    assert.equal(resolved.attribution.landing_page, landing);
    assert.equal(cookiePayload(resolved.cookie).includes('STALE'), false);
  });
});
