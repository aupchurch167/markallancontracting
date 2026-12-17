import { CONTACT } from './constants.ts';
import { isEmail, normalizeEmail } from './lead-contact.ts';
import {
  type Attribution,
  type FormSource,
  type LeadSourceKey,
  isFormSource,
  labelFor,
  labelForJob,
  parseJobType,
  parseLeadSource,
  sanitizeAttribution,
} from './lead-attribution.ts';

/**
 * Website lead intake shared by POST /api/leads, /api/contact, and /api/links/lead.
 * Durable save and Coach sync are injected so this can run without a database
 * or a live Coach credential. A lead is a success when it was saved or Coach
 * accepted it. Honeypot hits never reach either.
 */

export const LEAD_RATE_LIMIT = 8;
export const LEAD_RATE_WINDOW_MS = 10 * 60 * 1000;

const CALL = `Please call ${CONTACT.phone} and we'll take it from there.`;

export interface PersistedWebLead {
  id: string;
  form_source: FormSource;
  name: string;
  email: string;
  phone: string;
  company: string;
  project_type: string;
  job_type: string;
  budget_range: string;
  timeline: string;
  message: string;
  lead_source: LeadSourceKey;
  attribution: Attribution;
  lead_date: string;
}

export interface LeadEnv {
  COACH_API_URL?: string;
  COACH_WEB_LEAD_SECRET?: string;
  RESEND_API_KEY?: string;
  RESEND_FROM_EMAIL?: string;
  LEAD_NOTIFY_EMAIL?: string;
}

export interface CoachPatch {
  status: 'synced' | 'failed';
  dealId: string | null;
  error: string | null;
}

export interface LeadPersist {
  save(lead: PersistedWebLead): Promise<void>;
  updateCoach(id: string, patch: CoachPatch): Promise<void>;
}

export type RateLimitStore = Map<string, number[]>;

export interface LeadDeps {
  now?: Date;
  ip?: string;
  env?: LeadEnv;
  fetchImpl?: typeof fetch;
  persist?: LeadPersist | null;
  rateStore?: RateLimitStore;
  /** Test seam. Production always generates a UUID. */
  id?: string;
  /** Used when an older client omits form_source (/api/links/lead, /api/contact). */
  defaultFormSource?: FormSource;
}

export interface IngestBody {
  ok?: boolean;
  dropped?: boolean;
  error?: string;
  lead_id?: string;
  coach_synced?: boolean;
  coach_deal_id?: string | null;
}

export interface IngestResult {
  status: number;
  body: IngestBody;
}

const defaultRateStore: RateLimitStore = new Map();

export function allowLeadAttempt(
  store: RateLimitStore,
  ip: string,
  nowMs: number,
  limit = LEAD_RATE_LIMIT,
  windowMs = LEAD_RATE_WINDOW_MS,
): boolean {
  const key = ip.trim() || 'unknown';
  const recent = (store.get(key) ?? []).filter((stamp) => nowMs - stamp < windowMs);
  if (recent.length >= limit) {
    store.set(key, recent);
    return false;
  }
  recent.push(nowMs);
  store.set(key, recent);
  return true;
}

export function clientIpFromHeaders(headers: Headers): string {
  const forwarded = headers.get('x-forwarded-for');
  const raw = (forwarded ? forwarded.split(',')[0] : headers.get('x-real-ip') || '').trim();
  return raw.slice(0, 80) || 'unknown';
}

/**
 * The pre-cutover /api/contact call only validated lead source, then the
 * browser opened a mailto draft. Cached pages can still do that for a while.
 * A real submission always sends form_source or a name/email/phone/message.
 */
export function isLegacyContactGate(input: unknown): boolean {
  const record = asRecord(input);
  if (!record) return false;
  if (record.form_source || record.formSource) return false;
  const blobs = ['name', 'email', 'phone', 'message', 'notes', 'scope', 'project', 'project_type', 'projectType'];
  return !blobs.some((key) => typeof record[key] === 'string' && record[key].trim());
}

export function coachAppBase(env: LeadEnv): string {
  return (env.COACH_API_URL?.trim() || 'https://coach.macont.com').replace(/\/$/, '');
}

export function coachPayload(lead: PersistedWebLead) {
  const attribution = lead.attribution;
  return {
    idempotency_key: lead.id,
    form_source: lead.form_source,
    name: lead.name,
    email: lead.email || null,
    phone: lead.phone || null,
    company: lead.company || null,
    project_type: lead.project_type || null,
    job_type: lead.job_type || null,
    budget_range: lead.budget_range || null,
    timeline: lead.timeline || null,
    message: lead.message || null,
    lead_date: lead.lead_date,
    attribution: {
      gclid: attribution.gclid || null,
      gbraid: attribution.gbraid || null,
      wbraid: attribution.wbraid || null,
      utm_source: attribution.utm_source || null,
      utm_medium: attribution.utm_medium || null,
      utm_campaign: attribution.utm_campaign || null,
      utm_term: attribution.utm_term || null,
      utm_content: attribution.utm_content || null,
      landing_page: attribution.landing_page || null,
      referrer: attribution.referrer || null,
      first_touch_at: attribution.first_touch_at || null,
      last_touch_at: attribution.last_touch_at || null,
    },
  };
}

export function extractDealId(payload: unknown): string | null {
  if (!payload || typeof payload !== 'object') return null;
  const record = payload as Record<string, unknown>;
  for (const key of ['coach_deal_id', 'deal_id', 'dealId', 'id']) {
    const value = record[key];
    if (typeof value === 'string' && value.trim()) return value.trim().slice(0, 200);
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  }
  const deal = record.deal;
  if (deal && typeof deal === 'object') {
    const id = (deal as Record<string, unknown>).id;
    if (typeof id === 'string' && id.trim()) return id.trim().slice(0, 200);
  }
  return null;
}

export function extractDealUrl(payload: unknown): string | null {
  if (!payload || typeof payload !== 'object') return null;
  const record = payload as Record<string, unknown>;
  for (const key of ['deal_url', 'dealUrl', 'url', 'link']) {
    const value = record[key];
    if (typeof value === 'string' && /^https?:\/\//i.test(value.trim())) return value.trim().slice(0, 500);
  }
  const data = record.data;
  if (data && typeof data === 'object') {
    for (const key of ['deal_url', 'dealUrl', 'url', 'link']) {
      const value = (data as Record<string, unknown>)[key];
      if (typeof value === 'string' && /^https?:\/\//i.test(value.trim())) return value.trim().slice(0, 500);
    }
  }
  return null;
}

export function dealLink(base: string, dealId: string | null, explicit: string | null): string | null {
  if (explicit) return explicit;
  if (!dealId) return null;
  return `${base.replace(/\/$/, '')}/deals/${encodeURIComponent(dealId)}`;
}

const SOURCE_LABEL: Record<FormSource, string> = {
  homepage: 'Homepage',
  contact: 'Contact page',
  links: 'Links page',
};

/** Short form name for the notification subject. Body copy still uses SOURCE_LABEL. */
const SUBJECT_FORM: Record<FormSource, string> = {
  homepage: 'Homepage',
  contact: 'Contact',
  links: 'Links',
};

export function buildLeadEmail(
  lead: PersistedWebLead,
  coach: { synced: boolean; dealId: string | null; dealUrl: string | null },
): { subject: string; text: string; html: string } {
  const job = lead.job_type ? `${labelForJob(lead.job_type)} (${lead.job_type})` : '—';
  const rows: [string, string][] = [
    ['Form', SOURCE_LABEL[lead.form_source]],
    ['Name', lead.name],
    ['Email', lead.email || '—'],
    ['Phone', lead.phone || '—'],
    ['Company', lead.company || '—'],
    ['Job type', job],
    ['Project', lead.project_type || '—'],
    ['Budget', lead.budget_range || '—'],
    ['Timeline', lead.timeline || '—'],
    ['How they heard about us', labelFor(lead.lead_source) || lead.lead_source],
    ['Lead ID', lead.id],
    ['Submitted', lead.lead_date],
  ];
  const attributionRows: [string, string][] = [
    ['gclid', lead.attribution.gclid || '—'],
    ['gbraid', lead.attribution.gbraid || '—'],
    ['wbraid', lead.attribution.wbraid || '—'],
    ['utm_source', lead.attribution.utm_source || '—'],
    ['utm_medium', lead.attribution.utm_medium || '—'],
    ['utm_campaign', lead.attribution.utm_campaign || '—'],
    ['utm_term', lead.attribution.utm_term || '—'],
    ['utm_content', lead.attribution.utm_content || '—'],
    ['landing_page', lead.attribution.landing_page || '—'],
    ['referrer', lead.attribution.referrer || '—'],
    ['first_touch_at', lead.attribution.first_touch_at || '—'],
    ['last_touch_at', lead.attribution.last_touch_at || '—'],
    ['submitted_from', lead.attribution.submitted_from || '—'],
  ];
  const coachLine = coach.synced
    ? `Coach: synced${coach.dealId ? ` (deal ${coach.dealId})` : ''}`
    : 'Coach: not synced yet — the lead is saved on the site.';

  const text = [
    `New website lead (${SOURCE_LABEL[lead.form_source]})`,
    '',
    ...rows.map(([label, value]) => `${label}: ${value}`),
    '',
    'Message:',
    lead.message || '—',
    '',
    'Attribution:',
    ...attributionRows.map(([label, value]) => `${label}: ${value}`),
    '',
    coachLine,
    coach.dealUrl ? `Deal: ${coach.dealUrl}` : '',
  ]
    .filter((line) => line !== '')
    .join('\n');

  const htmlRows = (items: [string, string][]) =>
    items
      .map(
        ([label, value]) =>
          `<tr><td style="padding:4px 12px 4px 0;color:#5c534f;vertical-align:top">${escapeHtml(label)}</td><td style="padding:4px 0;color:#1d1517">${escapeHtml(value)}</td></tr>`,
      )
      .join('');

  const html = `<!doctype html><html><body style="font-family:Georgia,serif;color:#1d1517;line-height:1.45">
<p style="font-size:18px;margin:0 0 12px">New website lead · ${escapeHtml(SOURCE_LABEL[lead.form_source])}</p>
<table style="border-collapse:collapse;font-size:14px">${htmlRows(rows)}</table>
<p style="margin:16px 0 4px;font-size:13px;letter-spacing:0.06em;text-transform:uppercase;color:#5c534f">Message</p>
<p style="margin:0;font-size:15px">${escapeHtml(lead.message || '—').replace(/\n/g, '<br>')}</p>
<p style="margin:16px 0 4px;font-size:13px;letter-spacing:0.06em;text-transform:uppercase;color:#5c534f">Attribution</p>
<table style="border-collapse:collapse;font-size:14px">${htmlRows(attributionRows)}</table>
<p style="margin:16px 0 0;font-size:15px">${escapeHtml(coachLine)}${
    coach.dealUrl ? `<br><a href="${escapeHtml(coach.dealUrl)}">Open the deal in Coach</a>` : ''
  }</p>
</body></html>`;

  return {
    subject: `[MAC] NEW Lead — ${SUBJECT_FORM[lead.form_source]}: ${lead.name}`.slice(0, 180),
    text,
    html,
  };
}

export async function ingestWebLead(input: unknown, deps: LeadDeps = {}): Promise<IngestResult> {
  const record = asRecord(input);
  if (!record) return { status: 400, body: { error: 'Bad request.' } };

  if (honeypotTripped(record)) {
    return { status: 200, body: { ok: false, dropped: true } };
  }

  const parsed = parseLead(record, deps.defaultFormSource);
  if (!parsed.ok) return { status: 422, body: { error: parsed.error } };

  const now = deps.now ?? new Date();
  const store = deps.rateStore ?? defaultRateStore;
  if (!allowLeadAttempt(store, deps.ip || 'unknown', now.getTime())) {
    return { status: 429, body: { error: `You've sent several notes in a short time. ${CALL}` } };
  }

  const lead: PersistedWebLead = {
    ...parsed.lead,
    id: deps.id || globalThis.crypto.randomUUID(),
    lead_date: now.toISOString(),
  };

  const env = deps.env ?? {};
  const fetchImpl = deps.fetchImpl ?? globalThis.fetch;
  const persist = deps.persist ?? null;

  let saved = false;
  if (persist) {
    try {
      await persist.save(lead);
      saved = true;
    } catch (err) {
      console.warn(`[leads] ${lead.id} save failed:`, err instanceof Error ? err.message : 'unknown');
    }
  }

  const coach = await forwardToCoach(lead, env, fetchImpl);
  if (saved && persist) {
    try {
      await persist.updateCoach(lead.id, {
        status: coach.synced ? 'synced' : 'failed',
        dealId: coach.dealId,
        error: coach.synced ? null : coach.error,
      });
    } catch (err) {
      console.warn(`[leads] ${lead.id} coach status update failed:`, err instanceof Error ? err.message : 'unknown');
    }
  }

  if (!saved && !coach.synced) {
    return { status: 503, body: { error: `We couldn't save that just now. ${CALL}` } };
  }

  const base = coachAppBase(env);
  const link = dealLink(base, coach.dealId, coach.dealUrl);
  try {
    await notifyLead(lead, env, fetchImpl, { synced: coach.synced, dealId: coach.dealId, dealUrl: link });
  } catch (err) {
    console.warn(`[leads] ${lead.id} notify failed:`, err instanceof Error ? err.message : 'unknown');
  }

  return {
    status: 200,
    body: {
      ok: true,
      lead_id: lead.id,
      coach_synced: coach.synced,
      coach_deal_id: coach.dealId,
    },
  };
}

function honeypotTripped(record: Record<string, unknown>): boolean {
  if (typeof record.website === 'string' && record.website.trim()) return true;
  // Older forms used `company` as the hidden honeypot and never sent `website`.
  // Current forms always send `website` (possibly blank) and use `company` for the real company name.
  const websitePresent = Object.prototype.hasOwnProperty.call(record, 'website');
  if (!websitePresent && typeof record.company === 'string' && record.company.trim()) return true;
  return false;
}

function parseLead(
  record: Record<string, unknown>,
  defaultFormSource?: FormSource,
): { ok: true; lead: Omit<PersistedWebLead, 'id' | 'lead_date'> } | { ok: false; error: string } {
  const rawSource = record.form_source ?? record.formSource ?? defaultFormSource;
  if (typeof rawSource !== 'string' || !isFormSource(rawSource.trim())) {
    return { ok: false, error: 'Bad request.' };
  }
  const formSource = rawSource.trim() as FormSource;

  const name = clip(record.name, 120);
  const email = normalizeEmail(record.email);
  const phone = clip(record.phone, 40);
  const company = clip(record.company, 160);
  const message = clipText(firstString(record, ['message', 'notes', 'scope', 'project']), 4000);
  const budget = clip(record.budget_range ?? record.budgetRange, 120);
  const timeline = clip(record.timeline, 160);
  const job = parseJobType(record.job_type ?? record.jobType);
  if (job === null) return { ok: false, error: 'Choose a project type from the list.' };

  const explicitProject = clip(record.project_type ?? record.projectType, 160);
  const projectType = explicitProject || (job ? labelForJob(job) : '');

  if (!name) return { ok: false, error: 'Name is required.' };
  if (email && !isEmail(email)) return { ok: false, error: 'Enter a valid email address.' };
  const digits = phone.replace(/\D/g, '');
  if (phone && digits.length < 7) return { ok: false, error: 'Enter a valid phone number.' };

  if (formSource === 'links') {
    if (digits.length < 7) return { ok: false, error: 'Name and phone are required.' };
  } else if (!email) {
    return { ok: false, error: 'Name and email are required.' };
  }
  if (formSource === 'contact' && !message) return { ok: false, error: 'Tell us about the project.' };

  const leadSource = parseLeadSource(record.lead_source ?? record.leadSource);
  if (!leadSource) return { ok: false, error: 'Tell us how you heard about us.' };

  const nested = record.attribution;
  const hasNested = !!nested && typeof nested === 'object' && !Array.isArray(nested);
  const attribution = sanitizeAttribution(hasNested ? nested : record);

  return {
    ok: true,
    lead: {
      form_source: formSource,
      name,
      email,
      phone,
      company,
      project_type: projectType,
      job_type: job,
      budget_range: budget,
      timeline,
      message,
      lead_source: leadSource,
      attribution,
    },
  };
}

async function forwardToCoach(
  lead: PersistedWebLead,
  env: LeadEnv,
  fetchImpl: typeof fetch,
): Promise<{ synced: boolean; dealId: string | null; dealUrl: string | null; error: string | null }> {
  const secret = env.COACH_WEB_LEAD_SECRET?.trim();
  if (!secret) {
    return { synced: false, dealId: null, dealUrl: null, error: 'COACH_WEB_LEAD_SECRET is not set' };
  }
  const url = `${coachAppBase(env)}/api/leads/web`;
  try {
    const res = await fetchImpl(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${secret}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(coachPayload(lead)),
      signal: AbortSignal.timeout(8000),
    });
    const text = await res.text();
    let parsed: unknown = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = null;
    }
    if (!res.ok) {
      const snippet = text.replace(/\s+/g, ' ').slice(0, 300);
      return {
        synced: false,
        dealId: null,
        dealUrl: null,
        error: `Coach responded ${res.status}${snippet ? `: ${snippet}` : ''}`.slice(0, 500),
      };
    }
    return {
      synced: true,
      dealId: extractDealId(parsed),
      dealUrl: extractDealUrl(parsed),
      error: null,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Coach request failed';
    return { synced: false, dealId: null, dealUrl: null, error: message.slice(0, 500) };
  }
}

async function notifyLead(
  lead: PersistedWebLead,
  env: LeadEnv,
  fetchImpl: typeof fetch,
  coach: { synced: boolean; dealId: string | null; dealUrl: string | null },
): Promise<void> {
  const key = env.RESEND_API_KEY?.trim();
  if (!key) return;
  const from = env.RESEND_FROM_EMAIL?.trim() || 'leads@macont.com';
  const to = (env.LEAD_NOTIFY_EMAIL?.trim() || 'hello@macont.com')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  const email = buildLeadEmail(lead, coach);
  const res = await fetchImpl('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
      'Idempotency-Key': `lead-email/${lead.id}`,
    },
    body: JSON.stringify({
      from,
      to,
      subject: email.subject,
      text: email.text,
      html: email.html,
      ...(lead.email ? { reply_to: lead.email } : {}),
    }),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    console.warn(`[leads] ${lead.id} resend responded ${res.status}`);
  }
}

function asRecord(input: unknown): Record<string, unknown> | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  return input as Record<string, unknown>;
}

function firstString(record: Record<string, unknown>, keys: string[]): unknown {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string' && value.trim()) return value;
  }
  return '';
}

function clip(value: unknown, max: number): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u001F\u007F\u200B-\u200D\uFEFF]/g, '').trim().slice(0, max);
}

function clipText(value: unknown, max: number): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000\u200B-\u200D\uFEFF]/g, '').trim().slice(0, max);
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
