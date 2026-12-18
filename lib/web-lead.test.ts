import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  buildLeadEmail,
  coachPayload,
  ingestWebLead,
  type IngestResult,
  type LeadDeps,
  type LeadPersist,
  type PersistedWebLead,
} from './web-lead.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

interface Call {
  url: string;
  init: RequestInit;
}

function validBody(overrides: Record<string, unknown> = {}) {
  return {
    form_source: 'homepage',
    name: 'Ada Lovelace',
    email: 'Ada@Example.com',
    phone: '(404) 555-0100',
    company: 'Analytical Engines',
    website: '',
    job_type: 'TI_office_retail',
    message: 'Suite build-out on Piedmont',
    leadSource: 'web_form',
    attribution: {
      gclid: 'GCLID',
      gbraid: 'GB',
      wbraid: 'WB',
      utm_source: 'google',
      utm_medium: 'cpc',
      utm_campaign: 'spring',
      utm_term: 'tenant improvement',
      utm_content: 'ad',
      landing_page: 'https://www.macont.com/?gclid=GCLID',
      referrer: 'https://www.google.com/',
      first_touch_at: '2026-03-01T00:00:00.000Z',
      last_touch_at: '2026-04-01T00:00:00.000Z',
      submitted_from: 'https://www.macont.com/',
    },
    ...overrides,
  };
}

function harness(partial: Partial<LeadDeps> & { fetchImpl?: typeof fetch; persist?: LeadPersist | null } = {}): {
  deps: LeadDeps;
  calls: Call[];
  saved: PersistedWebLead[];
  updates: { id: string; patch: { status: string; dealId: string | null; error: string | null } }[];
} {
  const calls: Call[] = [];
  const saved: PersistedWebLead[] = [];
  const updates: { id: string; patch: { status: string; dealId: string | null; error: string | null } }[] = [];
  const fetchImpl: typeof fetch = partial.fetchImpl ?? (async (url, init) => {
    calls.push({ url: String(url), init: init ?? {} });
    if (String(url).includes('api.resend.com')) {
      return new Response(JSON.stringify({ id: 'email_1' }), { status: 200 });
    }
    return new Response(JSON.stringify({ deal_id: 'deal_42' }), { status: 200 });
  });
  const persist: LeadPersist | null =
    partial.persist === undefined
      ? {
          async save(lead) {
            saved.push(lead);
          },
          async updateCoach(id, patch) {
            updates.push({ id, patch });
          },
        }
      : partial.persist;
  return {
    calls,
    saved,
    updates,
    deps: {
      now: new Date('2026-04-01T15:00:00.000Z'),
      ip: '203.0.113.10',
      env: {
        COACH_API_URL: 'https://coach.macont.com',
        COACH_WEB_LEAD_SECRET: 'test-secret',
        RESEND_API_KEY: 're_test',
        RESEND_FROM_EMAIL: 'leads@macont.com',
        LEAD_NOTIFY_EMAIL: 'hello@macont.com',
      },
      fetchImpl,
      persist,
      rateStore: new Map(),
      id: '11111111-1111-1111-1111-111111111111',
      ...partial,
      fetchImpl,
      persist,
    },
  };
}

describe('web lead schema', () => {
  it('keeps a durable web_leads table with coach sync columns', () => {
    const ddl = readFileSync(join(root, 'lib/db.ts'), 'utf8');
    assert.match(ddl, /CREATE TABLE IF NOT EXISTS web_leads/);
    assert.match(ddl, /form_source/);
    assert.match(ddl, /coach_sync_status/);
    assert.match(ddl, /coach_deal_id/);
    assert.match(ddl, /coach_error/);
    assert.match(ddl, /attribution\s+JSONB/);
  });
});

function notificationLead(form: PersistedWebLead['form_source'], name: string): PersistedWebLead {
  return {
    id: '11111111-1111-1111-1111-111111111111',
    form_source: form,
    name,
    email: 'ada@example.com',
    phone: '',
    company: '',
    project_type: '',
    job_type: '',
    budget_range: '',
    timeline: '',
    message: '',
    lead_source: 'web_form',
    lead_date: '2026-04-01T15:00:00.000Z',
    attribution: {
      gclid: '',
      gbraid: '',
      wbraid: '',
      utm_source: '',
      utm_medium: '',
      utm_campaign: '',
      utm_term: '',
      utm_content: '',
      landing_page: '',
      referrer: '',
      first_touch_at: '',
      last_touch_at: '',
      fbclid: '',
      submitted_from: '',
    },
  };
}

describe('lead notification subject', () => {
  it('starts every form alert with [MAC] NEW Lead and appends the company', () => {
    const cases = [
      ['homepage', '[MAC] NEW Lead — Homepage: Ada Lovelace'],
      ['contact', '[MAC] NEW Lead — Contact: Ada Lovelace'],
      ['links', '[MAC] NEW Lead — Links: Ada Lovelace'],
    ] as const;
    for (const [form, subject] of cases) {
      const email = buildLeadEmail(notificationLead(form, 'Ada Lovelace'));
      assert.equal(email.subject, subject);
      assert.equal(email.subject.includes(notificationLead(form, 'Ada Lovelace').id), false);
    }
    const withCompany = notificationLead('contact', 'Ada Lovelace');
    withCompany.company = 'Analytical Engines';
    assert.equal(
      buildLeadEmail(withCompany).subject,
      '[MAC] NEW Lead — Contact: Ada Lovelace — Analytical Engines',
    );
    const homepageCompany = notificationLead('homepage', 'Ada Lovelace');
    homepageCompany.company = 'Analytical Engines';
    assert.equal(
      buildLeadEmail(homepageCompany).subject,
      '[MAC] NEW Lead — Homepage: Ada Lovelace — Analytical Engines',
    );
    const linksCompany = notificationLead('links', 'Ada Lovelace');
    linksCompany.company = 'Analytical Engines';
    assert.equal(
      buildLeadEmail(linksCompany).subject,
      '[MAC] NEW Lead — Links: Ada Lovelace — Analytical Engines',
    );
  });

  it('keeps the prefix when a long name is trimmed to 180 characters', () => {
    const subject = buildLeadEmail(notificationLead('contact', 'A'.repeat(200))).subject;
    assert.equal(subject.length, 180);
    assert.equal(subject.startsWith('[MAC] NEW Lead — Contact: '), true);
    assert.equal(subject.includes('11111111'), false);
  });
});

function salespersonLead(overrides: Partial<PersistedWebLead> = {}): PersistedWebLead {
  return {
    id: 'lead-SHOULD-NOT-LEAK',
    form_source: 'contact',
    name: 'Jane Example',
    email: 'jane@example.com',
    phone: '404-555-0100',
    company: 'Example Retail Co',
    project_type: 'Corner suite',
    job_type: 'TI_office_retail',
    budget_range: '$180,000',
    timeline: 'Lease starts March 1',
    message: 'Line one & two\n<script>alert("x")</script>\nThird line',
    lead_source: 'referral',
    lead_date: '2026-12-18T00:52:00.000Z',
    attribution: {
      gclid: 'click-gclid-ZZZ',
      gbraid: 'click-gbraid-ZZZ',
      wbraid: 'click-wbraid-ZZZ',
      fbclid: 'click-fbclid-ZZZ',
      utm_source: 'utm-source-ZZZ',
      utm_medium: 'utm-medium-ZZZ',
      utm_campaign: 'utm-campaign-ZZZ',
      utm_term: 'utm-term-ZZZ',
      utm_content: 'utm-content-MSCLKID-ZZZ',
      landing_page: 'https://tracking.example/land?gclid=click-gclid-ZZZ',
      referrer: 'https://tracking.example/ref',
      first_touch_at: '1999-01-01T00:00:00.000Z',
      last_touch_at: '1999-06-01T00:00:00.000Z',
      submitted_from: 'https://www.macont.com/contact?utm_source=google&gclid=click-gclid-ZZZ',
    },
    ...overrides,
  };
}

const TRACKING_MARKERS = [
  'lead-SHOULD-NOT-LEAK',
  'click-gclid-ZZZ',
  'click-gbraid-ZZZ',
  'click-wbraid-ZZZ',
  'click-fbclid-ZZZ',
  'utm-source-ZZZ',
  'utm-medium-ZZZ',
  'utm-campaign-ZZZ',
  'utm-term-ZZZ',
  'utm-content-MSCLKID-ZZZ',
  'tracking.example',
  '1999-01-01',
  '1999-06-01',
  'gclid',
  'gbraid',
  'wbraid',
  'fbclid',
  'msclkid',
  'utm_',
  'utm-',
  'landing_page',
  'Landing page',
  'referrer',
  'Referrer',
  'submitted_from',
  'Submitted from',
  'first_touch',
  'last_touch',
  'First touch',
  'Last touch',
  'user agent',
  'User-Agent',
  'Lead ID',
  'consent',
  '203.0.113.10',
  'TI_office_retail',
];

describe('lead notification email', () => {
  it('renders a salesperson note and leaves every tracking field out', () => {
    const email = buildLeadEmail(salespersonLead());
    const expected = [
      'New website lead',
      '',
      'Jane Example',
      'Example Retail Co',
      '',
      '(404) 555-0100',
      'jane@example.com',
      '',
      'Line one & two',
      '<script>alert("x")</script>',
      'Third line',
      '',
      'Job type: Office / Retail Build-Out (TI)',
      'Project type: Corner suite',
      'Timeline: Lease starts March 1',
      'Budget: $180,000',
      '',
      'Submitted: Thu, Dec 17, 2026 at 7:52 PM ET',
      'Form: Contact form',
    ].join('\n');
    assert.equal(email.text, expected);
    assert.equal(email.subject, '[MAC] NEW Lead — Contact: Jane Example — Example Retail Co');

    assert.match(email.html, /href="tel:\+14045550100"/);
    assert.match(email.html, /href="mailto:jane@example.com"/);
    assert.match(email.html, /\(404\) 555-0100/);
    assert.match(email.html, /Line one &amp; two<br>&lt;script&gt;alert\(&quot;x&quot;\)&lt;\/script&gt;<br>Third line/);
    assert.doesNotMatch(email.html, /<script>/);
    assert.match(email.html, /Job type/);
    assert.match(email.html, /Office \/ Retail Build-Out \(TI\)/);
    assert.match(email.html, /Project type/);
    assert.match(email.html, /Corner suite/);
    assert.match(email.html, /Timeline/);
    assert.match(email.html, /Budget/);
    assert.doesNotMatch(email.text, /How they heard/);
    assert.doesNotMatch(email.html, /How they heard/);
    assert.doesNotMatch(email.text, /Referral from someone I know/);
    assert.doesNotMatch(email.html, /Referral from someone I know/);
    assert.doesNotMatch(`${email.text}\n${email.html}`, /lead_source|web_form/);
    assert.match(email.html, /Submitted: Thu, Dec 17, 2026 at 7:52 PM ET/);
    assert.match(email.html, /Form: Contact form/);
    assert.match(email.html, /viewport/);
    assert.match(email.html, /max-width:560px/);

    const blob = `${email.subject}\n${email.text}\n${email.html}`;
    for (const marker of TRACKING_MARKERS) {
      assert.equal(blob.toLowerCase().includes(marker.toLowerCase()), false, marker);
    }
  });

  it('formats Eastern Time for both standard time and daylight saving', () => {
    const winter = buildLeadEmail(salespersonLead({ lead_date: '2026-01-15T05:00:00.000Z', message: 'Winter' }));
    assert.match(winter.text, /Submitted: Thu, Jan 15, 2026 at 12:00 AM ET/);
    assert.match(winter.html, /Submitted: Thu, Jan 15, 2026 at 12:00 AM ET/);

    const summer = buildLeadEmail(salespersonLead({ lead_date: '2026-07-17T23:52:00.000Z', message: 'Summer' }));
    assert.match(summer.text, /Submitted: Fri, Jul 17, 2026 at 7:52 PM ET/);
    assert.match(summer.html, /Submitted: Fri, Jul 17, 2026 at 7:52 PM ET/);
  });

  it('skips empty fields instead of leaving blank labels', () => {
    const email = buildLeadEmail(
      salespersonLead({
        company: '',
        phone: '',
        project_type: '',
        job_type: '',
        budget_range: '   ',
        timeline: '',
        message: '',
        form_source: 'homepage',
        lead_date: '2026-04-01T15:00:00.000Z',
        lead_source: 'web_form',
        name: 'Ada Lovelace',
        email: 'ada@example.com',
      }),
    );
    assert.equal(
      email.text,
      [
        'New website lead',
        '',
        'Ada Lovelace',
        '',
        'ada@example.com',
        '',
        'Submitted: Wed, Apr 1, 2026 at 11:00 AM ET',
        'Form: Homepage form',
      ].join('\n'),
    );
    assert.equal(email.subject, '[MAC] NEW Lead — Homepage: Ada Lovelace');
    assert.doesNotMatch(email.text, /Company|Phone|Job type|Project type|Timeline|Budget|Message|How they heard|Found you online/);
    assert.doesNotMatch(email.html, /tel:|Company|Phone|Job type|Project type|Timeline|Budget|Message|How they heard|Found you online/);
    assert.match(email.html, /href="mailto:ada@example.com"/);
    assert.match(email.html, /Form: Homepage form/);
  });

  it('does not repeat project type when it is only the job label', () => {
    const email = buildLeadEmail(
      salespersonLead({
        project_type: 'Office / Retail Build-Out (TI)',
        message: 'Just the job',
      }),
    );
    assert.match(email.text, /Job type: Office \/ Retail Build-Out \(TI\)/);
    assert.doesNotMatch(email.text, /Project type/);
    assert.doesNotMatch(email.html, /Project type/);
    const copies = email.text.match(/Office \/ Retail Build-Out \(TI\)/g);
    assert.equal(copies?.length, 1);
  });

  it('keeps the full message, including line breaks, and escapes HTML', () => {
    const body = `${'A'.repeat(2500)}\nSecond & <third>\n"quoted"`;
    const email = buildLeadEmail(salespersonLead({ message: body, phone: '', company: '', project_type: '', job_type: '', budget_range: '', timeline: '' }));
    assert.ok(email.text.includes(body));
    assert.equal(email.text.includes(body.slice(0, 2500)), true);
    assert.match(email.html, new RegExp(`${'A'.repeat(2500)}<br>Second &amp; &lt;third&gt;<br>&quot;quoted&quot;`));
    assert.doesNotMatch(email.html, /<third>/);
  });

  it('links a US number as E.164 and leaves an international number unforced', () => {
    const fromDigits = buildLeadEmail(salespersonLead({ phone: '1 (404) 555-0100' }));
    assert.match(fromDigits.html, /href="tel:\+14045550100"/);
    assert.match(fromDigits.text, /\(404\) 555-0100/);

    const international = buildLeadEmail(salespersonLead({ phone: '+44 20 7946 0958', email: 'jane@example.com' }));
    assert.match(international.html, /href="tel:\+442079460958"/);
    assert.match(international.html, /\+44 20 7946 0958/);
    assert.match(international.text, /\+44 20 7946 0958/);
    assert.doesNotMatch(international.html, /\(442\)/);

    const local = buildLeadEmail(salespersonLead({ phone: '555-0100' }));
    assert.match(local.text, /555-0100/);
    assert.doesNotMatch(local.html, /tel:/);
  });

  it('names each form without a URL', () => {
    const forms = [
      ['homepage', 'Homepage form'],
      ['contact', 'Contact form'],
      ['links', 'Links form'],
    ] as const;
    for (const [form, label] of forms) {
      const email = buildLeadEmail(salespersonLead({ form_source: form, message: 'Hello' }));
      assert.match(email.text, new RegExp(`Form: ${label}`));
      assert.match(email.html, new RegExp(`Form: ${label}`));
      assert.doesNotMatch(email.text, /https?:\/\//);
      assert.doesNotMatch(email.html, /https?:\/\//);
    }
  });
});

describe('POST /api/leads intake', () => {
  it('saves the lead, forwards it to Coach, and emails the office', async () => {
    const { deps, calls, saved, updates } = harness();
    const result = await ingestWebLead(validBody(), deps);
    assert.equal(result.status, 200);
    assert.deepEqual(result.body, {
      ok: true,
      lead_id: '11111111-1111-1111-1111-111111111111',
      coach_synced: true,
      coach_deal_id: 'deal_42',
    });
    assert.equal(saved.length, 1);
    assert.equal(saved[0].email, 'ada@example.com');
    assert.equal(saved[0].form_source, 'homepage');
    assert.equal(saved[0].job_type, 'TI_office_retail');
    assert.equal(updates[0].patch.status, 'synced');
    assert.equal(updates[0].patch.dealId, 'deal_42');
    assert.equal(updates[0].patch.error, null);

    const coach = calls.find((call) => call.url === 'https://coach.macont.com/api/leads/web');
    assert.ok(coach);
    const headers = coach.init.headers as Record<string, string>;
    assert.equal(headers.Authorization, 'Bearer test-secret');
    const payload = JSON.parse(String(coach.init.body));
    assert.equal(payload.idempotency_key, '11111111-1111-1111-1111-111111111111');
    assert.equal(payload.form_source, 'homepage');
    assert.equal(payload.name, 'Ada Lovelace');
    assert.equal(payload.email, 'ada@example.com');
    assert.equal(payload.phone, '(404) 555-0100');
    assert.equal(payload.company, 'Analytical Engines');
    assert.equal(payload.job_type, 'TI_office_retail');
    assert.equal(payload.project_type, 'Office / Retail Build-Out (TI)');
    assert.equal(payload.message, 'Suite build-out on Piedmont');
    assert.equal(payload.lead_date, '2026-04-01T15:00:00.000Z');
    assert.equal(payload.attribution.gclid, 'GCLID');
    assert.equal(payload.attribution.gbraid, 'GB');
    assert.equal(payload.attribution.wbraid, 'WB');
    assert.equal(payload.attribution.utm_source, 'google');
    assert.equal(payload.attribution.landing_page, 'https://www.macont.com/?gclid=GCLID');
    assert.equal(payload.attribution.first_touch_at, '2026-03-01T00:00:00.000Z');
    assert.equal(payload.attribution.submitted_from, undefined);
    assert.deepEqual(Object.keys(payload.attribution).sort(), [
      'first_touch_at',
      'gbraid',
      'gclid',
      'landing_page',
      'last_touch_at',
      'referrer',
      'utm_campaign',
      'utm_content',
      'utm_medium',
      'utm_source',
      'utm_term',
      'wbraid',
    ]);

    const email = calls.find((call) => call.url === 'https://api.resend.com/emails');
    assert.ok(email);
    const emailHeaders = email.init.headers as Record<string, string>;
    assert.equal(emailHeaders['Idempotency-Key'], 'lead-email/11111111-1111-1111-1111-111111111111');
    const emailBody = JSON.parse(String(email.init.body));
    assert.equal(emailBody.from, 'leads@macont.com');
    assert.deepEqual(emailBody.to, ['hello@macont.com']);
    assert.equal(emailBody.reply_to, 'ada@example.com');
    assert.equal(emailBody.subject, '[MAC] NEW Lead — Homepage: Ada Lovelace — Analytical Engines');
    assert.doesNotMatch(`${emailBody.text}\n${emailBody.html}`, /How they heard|Found you online/);
    assert.match(emailBody.text, /Job type: Office \/ Retail Build-Out \(TI\)/);
    assert.match(emailBody.text, /\(404\) 555-0100/);
    assert.match(emailBody.text, /Suite build-out on Piedmont/);
    assert.match(emailBody.html, /href="tel:\+14045550100"/);
    assert.match(emailBody.html, /href="mailto:ada@example.com"/);
    assert.doesNotMatch(emailBody.text, /gclid|utm_|Lead ID|11111111-1111-1111-1111-111111111111|deal_42/i);
    assert.doesNotMatch(emailBody.html, /gclid|utm_|Lead ID|11111111-1111-1111-1111-111111111111|deal_42/i);
    assert.equal(payload.attribution.gclid, 'GCLID');
  });

  it('truncates long click ids and urls to Coach limits without rejecting the lead', async () => {
    const { deps, calls, saved } = harness();
    const result = await ingestWebLead(
      validBody({
        attribution: {
          gclid: 'g'.repeat(800),
          gbraid: 'b'.repeat(800),
          wbraid: 'w'.repeat(800),
          landing_page: 'https://www.macont.com/' + 'l'.repeat(4000),
          referrer: 'https://www.google.com/' + 'r'.repeat(4000),
          first_touch_at: '2026-03-01T00:00:00.000Z',
          last_touch_at: '2026-04-01T00:00:00.000Z',
        },
      }),
      deps,
    );
    assert.equal(result.status, 200);
    assert.equal(result.body.ok, true);
    assert.equal(saved.length, 1);
    assert.equal(saved[0].attribution.gclid, 'g'.repeat(512));
    assert.equal(saved[0].attribution.gbraid, 'b'.repeat(512));
    assert.equal(saved[0].attribution.wbraid, 'w'.repeat(512));
    assert.equal(saved[0].attribution.landing_page.length, 2000);
    assert.equal(saved[0].attribution.referrer.length, 2000);

    const coach = calls.find((call) => call.url === 'https://coach.macont.com/api/leads/web');
    assert.ok(coach);
    const payload = JSON.parse(String(coach.init.body));
    assert.equal(payload.attribution.gclid.length, 512);
    assert.equal(payload.attribution.gbraid.length, 512);
    assert.equal(payload.attribution.wbraid.length, 512);
    assert.equal(payload.attribution.landing_page.length, 2000);
    assert.equal(payload.attribution.referrer.length, 2000);
  });

  it('drops a honeypot without saving, syncing, or emailing', async () => {
    const { deps, calls, saved } = harness();
    const result = await ingestWebLead(validBody({ website: 'https://spam.example' }), deps);
    assert.equal(result.status, 200);
    assert.equal(result.body.ok, false);
    assert.equal(result.body.dropped, true);
    assert.equal(result.body.lead_id, undefined);
    assert.equal(calls.length, 0);
    assert.equal(saved.length, 0);
  });

  it('still treats company as the honeypot when an older form did not send website', async () => {
    const { deps, calls, saved } = harness();
    const body = validBody({ company: 'Spam Co', form_source: 'links' });
    delete (body as { website?: string }).website;
    const result = await ingestWebLead(body, deps);
    assert.equal(result.body.dropped, true);
    assert.equal(calls.length, 0);
    assert.equal(saved.length, 0);
  });

  it('keeps a real company name when the honeypot field is present and blank', async () => {
    const { deps, saved } = harness();
    const result = await ingestWebLead(validBody({ company: 'Analytical Engines', website: '' }), deps);
    assert.equal(result.body.ok, true);
    assert.equal(saved[0].company, 'Analytical Engines');
  });

  it('rejects an invalid lead before it touches Coach', async () => {
    const { deps, calls, saved } = harness();
    const cases: Record<string, unknown>[] = [
      validBody({ name: '  ' }),
      validBody({ email: 'not-an-email' }),
      validBody({ email: '' }),
      validBody({ form_source: 'contact', message: '   ' }),
      validBody({ form_source: 'links', email: '', phone: '' }),
      validBody({ job_type: 'handyman' }),
      validBody({ leadSource: 'billboard' }),
      validBody({ form_source: 'nope' }),
    ];
    for (const body of cases) {
      const result = await ingestWebLead(body, deps);
      assert.equal(result.status, 422, JSON.stringify(body));
      assert.equal(result.body.ok, undefined);
    }
    assert.equal(calls.length, 0);
    assert.equal(saved.length, 0);
  });

  it('accepts a links lead with a phone and no email, including the legacy field names', async () => {
    const { deps, saved, calls } = harness();
    const result = await ingestWebLead(
      {
        name: 'Pat Lee',
        phone: '4045550199',
        projectType: 'Restaurant patio',
        notes: 'Need a walkthrough',
        leadSource: 'referral',
        company: '',
      },
      { ...deps, defaultFormSource: 'links' },
    );
    assert.equal(result.status, 200);
    assert.equal(result.body.ok, true);
    assert.equal(saved[0].form_source, 'links');
    assert.equal(saved[0].email, '');
    assert.equal(saved[0].project_type, 'Restaurant patio');
    assert.equal(saved[0].message, 'Need a walkthrough');
    assert.equal(saved[0].lead_source, 'referral');
    const coach = calls.find((call) => call.url.endsWith('/api/leads/web'));
    assert.ok(coach);
    const payload = JSON.parse(String(coach.init.body));
    assert.equal(payload.form_source, 'links');
    assert.equal(payload.email, null);
    assert.equal(payload.project_type, 'Restaurant patio');
    const email = calls.find((call) => call.url === 'https://api.resend.com/emails');
    assert.ok(email);
    const emailBody = JSON.parse(String(email.init.body));
    assert.equal(emailBody.reply_to, undefined);
    assert.match(emailBody.html, /href="tel:\+14045550199"/);
    assert.doesNotMatch(emailBody.html, /mailto:/);
  });

  it('records a Coach failure and still returns the saved lead', async () => {
    const calls: Call[] = [];
    const fetchImpl: typeof fetch = async (url, init) => {
      calls.push({ url: String(url), init: init ?? {} });
      if (String(url).includes('api.resend.com')) return new Response('{}', { status: 200 });
      return new Response('nope', { status: 502 });
    };
    const { deps, updates, saved } = harness({ fetchImpl });
    const result = await ingestWebLead(validBody(), deps);
    assert.equal(result.status, 200);
    assert.equal(result.body.ok, true);
    assert.equal(result.body.coach_synced, false);
    assert.equal(result.body.coach_deal_id, null);
    assert.equal(saved.length, 1);
    assert.equal(updates[0].patch.status, 'failed');
    assert.match(updates[0].patch.error || '', /502/);
    const email = calls.find((call) => call.url.includes('resend'));
    assert.ok(email);
    const emailed = JSON.parse(String(email.init.body));
    assert.match(emailed.text, /Ada Lovelace/);
    assert.equal(emailed.reply_to, 'ada@example.com');
    assert.doesNotMatch(emailed.text, /not synced|gclid/i);
  });

  it('succeeds from Coach alone when the database is not configured', async () => {
    const { deps } = harness({ persist: null });
    const result = await ingestWebLead(validBody(), deps);
    assert.equal(result.status, 200);
    assert.equal(result.body.coach_synced, true);
    assert.equal(result.body.coach_deal_id, 'deal_42');
  });

  it('does not claim success when nothing durable happened', async () => {
    const { deps, calls } = harness({
      persist: null,
      env: { COACH_WEB_LEAD_SECRET: '', RESEND_API_KEY: '' },
    });
    const result = await ingestWebLead(validBody(), deps);
    assert.equal(result.status, 503);
    assert.notEqual(result.body.ok, true);
    assert.equal(calls.length, 0);
  });

  it('syncs to Coach when the database write throws', async () => {
    const persist: LeadPersist = {
      async save() {
        throw new Error('connection refused');
      },
      async updateCoach() {
        throw new Error('should not be called');
      },
    };
    const { deps } = harness({ persist });
    const result = await ingestWebLead(validBody(), deps);
    assert.equal(result.status, 200);
    assert.equal(result.body.ok, true);
    assert.equal(result.body.coach_synced, true);
  });

  it('returns an error when both the database and Coach fail', async () => {
    const persist: LeadPersist = {
      async save() {
        throw new Error('connection refused');
      },
      async updateCoach() {},
    };
    const fetchImpl: typeof fetch = async () => new Response('down', { status: 500 });
    const { deps } = harness({ persist, fetchImpl });
    const result = await ingestWebLead(validBody(), deps);
    assert.equal(result.status, 503);
    assert.notEqual(result.body.ok, true);
  });

  it('still confirms the lead when the notification email fails', async () => {
    const fetchImpl: typeof fetch = async (url) => {
      if (String(url).includes('resend')) throw new Error('resend down');
      return new Response(JSON.stringify({ id: 'deal_9' }), { status: 200 });
    };
    const { deps } = harness({ fetchImpl });
    const result = await ingestWebLead(validBody(), deps);
    assert.equal(result.status, 200);
    assert.equal(result.body.ok, true);
    assert.equal(result.body.coach_deal_id, 'deal_9');
  });

  it('rate limits a single IP before another Coach post', async () => {
    const { deps, calls, saved } = harness();
    let last: IngestResult | null = null;
    for (let i = 0; i < 8; i += 1) {
      last = await ingestWebLead(validBody(), { ...deps, id: `id-${i}` });
      assert.equal(last.status, 200);
    }
    const blocked = await ingestWebLead(validBody(), { ...deps, id: 'id-blocked' });
    assert.equal(blocked.status, 429);
    assert.notEqual(blocked.body.ok, true);
    assert.equal(saved.length, 8);
    assert.equal(calls.filter((call) => call.url.endsWith('/api/leads/web')).length, 8);
  });

  it('marks Coach failed when the secret is not set and still keeps the saved lead', async () => {
    const { deps, calls, updates } = harness({
      env: {
        COACH_API_URL: 'https://coach.example.test/',
        COACH_WEB_LEAD_SECRET: '',
        RESEND_API_KEY: '',
      },
    });
    const result = await ingestWebLead(validBody(), deps);
    assert.equal(result.status, 200);
    assert.equal(result.body.coach_synced, false);
    assert.equal(result.body.coach_deal_id, null);
    assert.equal(calls.length, 0);
    assert.equal(updates[0].patch.status, 'failed');
    assert.match(updates[0].patch.error || '', /COACH_WEB_LEAD_SECRET/);
  });

  it('builds a null-filled Coach attribution from a partial touch', () => {
    const payload = coachPayload({
      id: 'abc',
      form_source: 'contact',
      name: 'Ada',
      email: '',
      phone: '',
      company: '',
      project_type: '',
      job_type: '',
      budget_range: '',
      timeline: '',
      message: '',
      lead_source: 'web_form',
      lead_date: '2026-04-01T15:00:00.000Z',
      attribution: {
        gclid: '',
        gbraid: '',
        wbraid: '',
        utm_source: '',
        utm_medium: '',
        utm_campaign: '',
        utm_term: '',
        utm_content: '',
        landing_page: '',
        referrer: '',
        first_touch_at: '',
        last_touch_at: '',
        fbclid: 'fb',
        submitted_from: 'https://www.macont.com/contact',
      },
    });
    assert.equal(payload.email, null);
    assert.equal(payload.attribution.gclid, null);
    assert.equal(payload.attribution.landing_page, null);
    assert.equal((payload.attribution as { fbclid?: string }).fbclid, undefined);
  });

  it('keeps the Coach request body shape, including attribution', () => {
    const payload = coachPayload({
      id: '11111111-1111-1111-1111-111111111111',
      form_source: 'homepage',
      name: 'Ada Lovelace',
      email: 'ada@example.com',
      phone: '(404) 555-0100',
      company: 'Analytical Engines',
      project_type: 'Office / Retail Build-Out (TI)',
      job_type: 'TI_office_retail',
      budget_range: '$50k',
      timeline: 'Spring',
      message: 'Suite build-out',
      lead_source: 'web_form',
      lead_date: '2026-04-01T15:00:00.000Z',
      attribution: {
        gclid: 'GCLID',
        gbraid: 'GB',
        wbraid: 'WB',
        utm_source: 'google',
        utm_medium: 'cpc',
        utm_campaign: 'spring',
        utm_term: 'tenant improvement',
        utm_content: 'ad',
        landing_page: 'https://www.macont.com/?gclid=GCLID',
        referrer: 'https://www.google.com/',
        first_touch_at: '2026-03-01T00:00:00.000Z',
        last_touch_at: '2026-04-01T00:00:00.000Z',
        fbclid: 'FB',
        submitted_from: 'https://www.macont.com/contact',
      },
    });
    assert.equal(
      JSON.stringify(payload),
      '{"idempotency_key":"11111111-1111-1111-1111-111111111111","form_source":"homepage","name":"Ada Lovelace","email":"ada@example.com","phone":"(404) 555-0100","company":"Analytical Engines","project_type":"Office / Retail Build-Out (TI)","job_type":"TI_office_retail","budget_range":"$50k","timeline":"Spring","message":"Suite build-out","lead_date":"2026-04-01T15:00:00.000Z","attribution":{"gclid":"GCLID","gbraid":"GB","wbraid":"WB","utm_source":"google","utm_medium":"cpc","utm_campaign":"spring","utm_term":"tenant improvement","utm_content":"ad","landing_page":"https://www.macont.com/?gclid=GCLID","referrer":"https://www.google.com/","first_touch_at":"2026-03-01T00:00:00.000Z","last_touch_at":"2026-04-01T00:00:00.000Z"}}',
    );
  });
});
