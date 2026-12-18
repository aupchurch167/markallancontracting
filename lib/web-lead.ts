import { CONTACT } from './constants.ts';
import { isEmail, normalizeEmail, toE164 } from './lead-contact.ts';
import {
  type Attribution,
  type FormSource,
  type LeadSourceKey,
  isFormSource,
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

/** Plain label for the salesperson. Never a URL. */
const FORM_LABEL: Record<FormSource, string> = {
  homepage: 'Homepage form',
  contact: 'Contact form',
  links: 'Links form',
};

/** Short form name for the notification subject. Body copy still uses FORM_LABEL. */
const SUBJECT_FORM: Record<FormSource, string> = {
  homepage: 'Homepage',
  contact: 'Contact',
  links: 'Links',
};

function oneLine(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function leadSubject(lead: PersistedWebLead): string {
  const name = oneLine(lead.name);
  const company = oneLine(lead.company);
  const who = company ? `${name} — ${company}` : name;
  return `[MAC] NEW Lead — ${SUBJECT_FORM[lead.form_source]}: ${who}`.slice(0, 180);
}

/**
 * America/New_York, so daylight saving is applied, labeled ET either way.
 * Example: Thu, Dec 17, 2026 at 7:52 PM ET
 */
export function formatLeadSubmitted(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso.trim();
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? '';
  return `${get('weekday')}, ${get('month')} ${get('day')}, ${get('year')} at ${get('hour')}:${get('minute')} ${get('dayPeriod').toUpperCase()} ET`;
}

function phoneForEmail(raw: string): { display: string; href: string | null } | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const digits = trimmed.replace(/\D/g, '');
  if (!digits) return null;
  const national = digits.length === 10 ? digits : digits.length === 11 && digits.startsWith('1') ? digits.slice(1) : '';
  const display = national
    ? `(${national.slice(0, 3)}) ${national.slice(3, 6)}-${national.slice(6)}`
    : trimmed;
  const e164 = toE164(trimmed);
  return { display, href: e164 ? `tel:${e164}` : null };
}

/**
 * Project facts the form actually stored. Job type is the human label.
 * Project type is omitted when it only repeats that label. Empty values are skipped.
 */
function leadDetailRows(lead: PersistedWebLead): [string, string][] {
  const rows: [string, string][] = [];
  const jobLabel = lead.job_type ? labelForJob(lead.job_type) || lead.job_type : '';
  const project = lead.project_type.trim();
  if (jobLabel) rows.push(['Job type', jobLabel]);
  if (project && project !== jobLabel) rows.push(['Project type', project]);
  if (lead.timeline.trim()) rows.push(['Timeline', lead.timeline.trim()]);
  if (lead.budget_range.trim()) rows.push(['Budget', lead.budget_range.trim()]);
  return rows;
}

function messageText(raw: string): string {
  return raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

export function buildLeadEmail(lead: PersistedWebLead): { subject: string; text: string; html: string } {
  const name = lead.name.trim();
  const company = lead.company.trim();
  const email = lead.email.trim();
  const phone = phoneForEmail(lead.phone);
  const message = messageText(lead.message);
  const hasMessage = message.trim().length > 0;
  const details = leadDetailRows(lead);
  const submitted = formatLeadSubmitted(lead.lead_date);
  const formLabel = FORM_LABEL[lead.form_source];

  const lines: string[] = ['New website lead', ''];
  if (name) lines.push(name);
  if (company) lines.push(company);
  if (name || company) lines.push('');
  if (phone) lines.push(phone.display);
  if (email) lines.push(email);
  if (phone || email) lines.push('');
  if (hasMessage) {
    lines.push(message);
    lines.push('');
  }
  for (const [label, value] of details) lines.push(`${label}: ${value}`);
  if (details.length) lines.push('');
  lines.push(`Submitted: ${submitted}`);
  lines.push(`Form: ${formLabel}`);

  const htmlParts: string[] = [
    '<!doctype html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<meta name="color-scheme" content="light">',
    '<title>New website lead</title>',
    '</head>',
    '<body style="margin:0;padding:0;background:#F7F4F1;">',
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F7F4F1;border-collapse:collapse;">',
    '<tr><td align="center" style="padding:24px 12px;">',
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#ffffff;border:1px solid #E4DCD8;border-collapse:collapse;">',
    '<tr><td align="left" style="padding:28px 24px;font-family:-apple-system,BlinkMacSystemFont,\'Segoe UI\',Helvetica,Arial,sans-serif;color:#1D1517;line-height:1.5;">',
    '<p style="margin:0 0 18px;font-size:12px;letter-spacing:0.08em;text-transform:uppercase;color:#6B5D60;">New website lead</p>',
  ];
  if (name) {
    htmlParts.push(
      `<p style="margin:0;font-size:26px;line-height:1.25;font-weight:700;">${escapeHtml(name)}</p>`,
    );
  }
  if (company) {
    htmlParts.push(
      `<p style="margin:${name ? '4px' : '0'} 0 0;font-size:16px;line-height:1.4;color:#3D3234;">${escapeHtml(company)}</p>`,
    );
  }
  if (phone) {
    const display = escapeHtml(phone.display);
    const phoneHtml = phone.href
      ? `<a href="${escapeHtml(phone.href)}" style="color:#5A2634;text-decoration:underline;">${display}</a>`
      : display;
    htmlParts.push(`<p style="margin:18px 0 0;font-size:20px;line-height:1.3;">${phoneHtml}</p>`);
  }
  if (email) {
    htmlParts.push(
      `<p style="margin:${phone ? '8px' : '18px'} 0 0;font-size:16px;line-height:1.4;"><a href="${escapeHtml(`mailto:${email.replace(/[\r\n]/g, '')}`)}" style="color:#5A2634;text-decoration:underline;">${escapeHtml(email)}</a></p>`,
    );
  }
  if (hasMessage) {
    htmlParts.push(
      '<p style="margin:24px 0 8px;font-size:12px;letter-spacing:0.08em;text-transform:uppercase;color:#6B5D60;">Message</p>',
      `<p style="margin:0;font-size:16px;line-height:1.55;word-break:break-word;">${escapeHtml(message).replace(/\n/g, '<br>')}</p>`,
    );
  }
  if (details.length) {
    htmlParts.push('<div style="margin-top:22px;">');
    details.forEach(([label, value], index) => {
      htmlParts.push(
        `<p style="margin:${index === 0 ? '0' : '14px'} 0 0;">` +
          `<span style="display:block;font-size:12px;letter-spacing:0.06em;text-transform:uppercase;color:#6B5D60;">${escapeHtml(label)}</span>` +
          `<span style="display:block;margin-top:2px;font-size:16px;line-height:1.4;word-break:break-word;">${escapeHtml(value)}</span>` +
          '</p>',
      );
    });
    htmlParts.push('</div>');
  }
  htmlParts.push(
    `<p style="margin:22px 0 0;padding-top:16px;border-top:1px solid #E4DCD8;font-size:14px;line-height:1.5;color:#6B5D60;">Submitted: ${escapeHtml(submitted)}<br>Form: ${escapeHtml(formLabel)}</p>`,
    '</td></tr></table>',
    '</td></tr></table>',
    '</body></html>',
  );

  return {
    subject: leadSubject(lead),
    text: lines.join('\n'),
    html: htmlParts.join(''),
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

  try {
    await notifyLead(lead, env, fetchImpl);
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
): Promise<{ synced: boolean; dealId: string | null; error: string | null }> {
  const secret = env.COACH_WEB_LEAD_SECRET?.trim();
  if (!secret) {
    return { synced: false, dealId: null, error: 'COACH_WEB_LEAD_SECRET is not set' };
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
        error: `Coach responded ${res.status}${snippet ? `: ${snippet}` : ''}`.slice(0, 500),
      };
    }
    return {
      synced: true,
      dealId: extractDealId(parsed),
      error: null,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Coach request failed';
    return { synced: false, dealId: null, error: message.slice(0, 500) };
  }
}

async function notifyLead(lead: PersistedWebLead, env: LeadEnv, fetchImpl: typeof fetch): Promise<void> {
  const key = env.RESEND_API_KEY?.trim();
  if (!key) return;
  const from = env.RESEND_FROM_EMAIL?.trim() || 'leads@macont.com';
  const to = (env.LEAD_NOTIFY_EMAIL?.trim() || 'hello@macont.com')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  const email = buildLeadEmail(lead);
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
