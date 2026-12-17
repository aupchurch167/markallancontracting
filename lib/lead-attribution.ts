/**
 * Lead source, job type, and first-party attribution shared by the public
 * scope forms and the /links contact form.
 *
 * Canonical keys are what we store and submit. Visitor-facing labels stay on
 * the <option> text. Click IDs and UTMs are captured in the browser
 * (`mac_attr`, 90 days) and copied onto the lead at submit time.
 */

export const LEAD_SOURCES = [
  { key: 'referral', label: 'Referral from someone I know' },
  { key: 'inbound_call', label: 'I called you' },
  { key: 'web_form', label: 'Found you online / website' },
  { key: 'outbound', label: 'You reached out to me' },
  { key: 'repeat_client', label: "I'm a past client" },
  { key: 'walk_in_other', label: 'Other' },
] as const;

export type LeadSourceKey = (typeof LEAD_SOURCES)[number]['key'];

export const LEAD_SOURCE_KEYS: readonly LeadSourceKey[] = LEAD_SOURCES.map((s) => s.key);

/** Structured project types forwarded to Coach as `job_type`. */
export const JOB_TYPES = [
  { key: 'TI_office_retail', label: 'Office / Retail Build-Out (TI)' },
  { key: 'warehouse_industrial', label: 'Warehouse / Industrial' },
  { key: 'restaurant_food', label: 'Restaurant / Food Service' },
  { key: 'insurance_fire_water', label: 'Insurance / Fire & Water Restoration' },
  { key: 'small_commercial', label: 'Small Commercial / Other' },
  { key: 'residential', label: 'Residential' },
] as const;

export type JobTypeKey = (typeof JOB_TYPES)[number]['key'];

export const FORM_SOURCES = ['homepage', 'contact', 'links'] as const;
export type FormSource = (typeof FORM_SOURCES)[number];

/**
 * Coach stores click IDs at 512 characters and landing/referrer URLs at 2000.
 * Longer values are truncated on the way in. A lead is never rejected for length.
 */
export const CLICK_ID_MAX = 512;
export const URL_MAX = 2000;

/** Hidden-field / payload names. `submitted_from` is the page at submit time, not first touch. */
export const ATTRIBUTION_FIELDS = [
  { key: 'utm_source', label: 'UTM source', max: 512 },
  { key: 'utm_medium', label: 'UTM medium', max: 512 },
  { key: 'utm_campaign', label: 'UTM campaign', max: 512 },
  { key: 'utm_term', label: 'UTM term', max: 512 },
  { key: 'utm_content', label: 'UTM content', max: 512 },
  { key: 'gclid', label: 'Google click ID', max: CLICK_ID_MAX },
  { key: 'gbraid', label: 'Google gbraid', max: CLICK_ID_MAX },
  { key: 'wbraid', label: 'Google wbraid', max: CLICK_ID_MAX },
  { key: 'fbclid', label: 'Facebook click ID', max: 512 },
  { key: 'landing_page', label: 'Landing page', max: URL_MAX },
  { key: 'referrer', label: 'Referrer', max: URL_MAX },
  { key: 'first_touch_at', label: 'First touch', max: 64 },
  { key: 'last_touch_at', label: 'Last touch', max: 64 },
  { key: 'submitted_from', label: 'Submitted from', max: URL_MAX },
] as const;

export type AttributionKey = (typeof ATTRIBUTION_FIELDS)[number]['key'];

export type Attribution = Record<AttributionKey, string>;

/** Values persisted on the browser. Excludes `submitted_from` (captured at submit). */
export const FIRST_TOUCH_KEYS = ATTRIBUTION_FIELDS.map((f) => f.key).filter(
  (key): key is Exclude<AttributionKey, 'submitted_from'> => key !== 'submitted_from',
);

export type TouchRecord = Record<Exclude<AttributionKey, 'submitted_from'>, string>;

/** Previous sessionStorage key. Read once so an in-tab visit survives the cookie cutover. */
export const FIRST_TOUCH_STORAGE_KEY = 'mac_first_touch';

/** First-party cookie + localStorage key. 90 days. */
export const ATTR_COOKIE_NAME = 'mac_attr';
export const ATTR_STORAGE_KEY = 'mac_attr';
export const ATTR_MAX_AGE_SECONDS = 60 * 60 * 24 * 90;
/** Same window as the cookie. localStorage has no expiry of its own, so callers check this. */
export const ATTR_TTL_MS = 90 * 24 * 60 * 60 * 1000;

export const CLICK_ID_KEYS = ['gclid', 'gbraid', 'wbraid'] as const satisfies readonly AttributionKey[];
export const UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'] as const satisfies readonly AttributionKey[];

/** Mailto body label so the office email shows the visitor wording next to the key. */
export const HEARD_ABOUT_FIELD = 'How did you hear about us';

const CAMEL_ALIASES: Partial<Record<AttributionKey, string>> = {
  landing_page: 'landingPage',
  submitted_from: 'submittedFrom',
};

export function emptyAttribution(): Attribution {
  return {
    utm_source: '',
    utm_medium: '',
    utm_campaign: '',
    utm_term: '',
    utm_content: '',
    gclid: '',
    gbraid: '',
    wbraid: '',
    fbclid: '',
    landing_page: '',
    referrer: '',
    first_touch_at: '',
    last_touch_at: '',
    submitted_from: '',
  };
}

export function touchRecord(attribution: Attribution): TouchRecord {
  const out = {} as TouchRecord;
  for (const key of FIRST_TOUCH_KEYS) out[key] = attribution[key];
  return out;
}

export function labelForJob(key: string): string {
  return JOB_TYPES.find((job) => job.key === key)?.label ?? '';
}

/** Empty is allowed. An unknown non-empty value is rejected by the caller. */
export function parseJobType(value: unknown): JobTypeKey | '' | null {
  if (value == null) return '';
  if (typeof value !== 'string') return null;
  const key = value.trim();
  if (!key) return '';
  return JOB_TYPES.some((job) => job.key === key) ? (key as JobTypeKey) : null;
}

export function isFormSource(value: string): value is FormSource {
  return (FORM_SOURCES as readonly string[]).includes(value);
}

export function labelFor(key: string): string {
  return LEAD_SOURCES.find((s) => s.key === key)?.label ?? '';
}

export function isLeadSource(value: string): value is LeadSourceKey {
  return (LEAD_SOURCE_KEYS as readonly string[]).includes(value);
}

/** Trim, strip control / zero-width characters, and cap length. Non-strings become ''. */
export function cleanAttributionValue(value: unknown, max: number): string {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[\u0000-\u001F\u007F\u200B-\u200D\uFEFF]/g, '')
    .trim()
    .slice(0, max);
}

export function parseLeadSource(value: unknown): LeadSourceKey | null {
  if (typeof value !== 'string') return null;
  const key = value.trim();
  return isLeadSource(key) ? key : null;
}

/**
 * Build a complete attribution object from a nested `attribution` object when
 * present, otherwise from flat fields on the same record. Unknown keys are
 * dropped. Camel-case aliases are accepted for the two URL fields.
 */
export function sanitizeAttribution(input: unknown): Attribution {
  const out = emptyAttribution();
  if (!input || typeof input !== 'object' || Array.isArray(input)) return out;
  const record = input as Record<string, unknown>;
  for (const field of ATTRIBUTION_FIELDS) {
    const alias = CAMEL_ALIASES[field.key];
    const raw = record[field.key] ?? (alias ? record[alias] : undefined);
    out[field.key] = cleanAttributionValue(raw, field.max);
  }
  return out;
}

export type LeadDecision =
  | { action: 'drop' }
  | { action: 'reject'; error: string }
  | { action: 'accept'; leadSource: LeadSourceKey; label: string; attribution: Attribution };

/**
 * Honeypot (`company`) drops the submission. `leadSource` must be one of the
 * canonical keys. Attribution strings are sanitized either way.
 */
export function evaluateLeadRequest(body: unknown): LeadDecision {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { action: 'reject', error: 'Bad request.' };
  }
  const record = body as Record<string, unknown>;
  if (typeof record.company === 'string' && record.company.trim()) {
    return { action: 'drop' };
  }
  const leadSource = parseLeadSource(record.leadSource);
  if (!leadSource) {
    return { action: 'reject', error: 'Tell us how you heard about us.' };
  }
  const nested = record.attribution;
  const hasNested = !!nested && typeof nested === 'object' && !Array.isArray(nested);
  const attribution = sanitizeAttribution(hasNested ? nested : record);
  return { action: 'accept', leadSource, label: labelFor(leadSource), attribution };
}

function fieldMax(key: AttributionKey): number {
  return ATTRIBUTION_FIELDS.find((field) => field.key === key)?.max ?? 512;
}

/**
 * Keep the original landing page, referrer, and first_touch_at.
 * A later visit that carries a click ID replaces gclid/gbraid/wbraid together
 * (only the latest converting click should be sent to Google Ads). A later
 * visit that carries any UTM replaces the UTM set. Either update refreshes
 * last_touch_at. A return visit with neither leaves the stored touch alone.
 */
export function mergeTouchAttribution(previous: Attribution | null, visit: Attribution, nowIso: string): Attribution {
  const now = cleanAttributionValue(nowIso, fieldMax('first_touch_at'));
  if (!previous) {
    return {
      ...emptyAttribution(),
      utm_source: visit.utm_source,
      utm_medium: visit.utm_medium,
      utm_campaign: visit.utm_campaign,
      utm_term: visit.utm_term,
      utm_content: visit.utm_content,
      gclid: visit.gclid,
      gbraid: visit.gbraid,
      wbraid: visit.wbraid,
      fbclid: visit.fbclid,
      landing_page: visit.landing_page,
      referrer: visit.referrer,
      first_touch_at: now,
      last_touch_at: now,
    };
  }

  const next: Attribution = { ...previous, submitted_from: '' };
  if (!next.landing_page) next.landing_page = visit.landing_page;
  if (!next.referrer) next.referrer = visit.referrer;

  let touched = false;
  // The landing URL still carries the click that was just stored. Re-reading it
  // (a second effect run, or the form submit on that same page) is not a new visit.
  if (CLICK_ID_KEYS.some((key) => visit[key]) && CLICK_ID_KEYS.some((key) => next[key] !== visit[key])) {
    for (const key of CLICK_ID_KEYS) next[key] = visit[key];
    touched = true;
  }
  if (UTM_KEYS.some((key) => visit[key]) && UTM_KEYS.some((key) => next[key] !== visit[key])) {
    for (const key of UTM_KEYS) next[key] = visit[key];
    touched = true;
  }
  if (visit.fbclid && next.fbclid !== visit.fbclid) {
    next.fbclid = visit.fbclid;
    touched = true;
  }

  if (!next.first_touch_at) next.first_touch_at = now;
  if (touched) next.last_touch_at = now;
  else if (!next.last_touch_at) next.last_touch_at = next.first_touch_at;
  return next;
}

/** Cookie values read from `document.cookie` are already decoded. A raw Set-Cookie value is not. */
export function decodeCookieJson(raw: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('{')) return trimmed;
  try {
    return decodeURIComponent(trimmed);
  } catch {
    return trimmed;
  }
}

export function readCookieValue(cookieHeader: string, name: string): string | null {
  for (const part of cookieHeader.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() !== name) continue;
    return part.slice(eq + 1).trim();
  }
  return null;
}

export function parseStoredAttribution(raw: string | null): Attribution | null {
  const text = decodeCookieJson(raw);
  if (!text) return null;
  try {
    const parsed = sanitizeAttribution(JSON.parse(text));
    const meaningful =
      parsed.landing_page ||
      parsed.first_touch_at ||
      parsed.gclid ||
      parsed.gbraid ||
      parsed.wbraid ||
      parsed.fbclid ||
      parsed.utm_source ||
      parsed.utm_medium ||
      parsed.utm_campaign ||
      parsed.utm_term ||
      parsed.utm_content ||
      parsed.referrer;
    return meaningful ? parsed : null;
  } catch {
    return null;
  }
}

export function attributionCookieHeader(json: string, secure: boolean): string {
  const parts = [
    `${ATTR_COOKIE_NAME}=${encodeURIComponent(json)}`,
    `Max-Age=${ATTR_MAX_AGE_SECONDS}`,
    'Path=/',
    'SameSite=Lax',
  ];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

/**
 * localStorage outlives the 90-day cookie. Age is last_touch_at, or
 * first_touch_at when the last touch was never recorded. A touch that is
 * 90 days old or older is expired and must not be copied into a new cookie.
 */
export function storedTouchExpired(attribution: Attribution, nowIso: string): boolean {
  const stamp = attribution.last_touch_at || attribution.first_touch_at;
  if (!stamp) return false;
  const touchedMs = Date.parse(stamp);
  const nowMs = Date.parse(nowIso);
  if (!Number.isFinite(touchedMs) || !Number.isFinite(nowMs)) return false;
  return nowMs - touchedMs >= ATTR_TTL_MS;
}

export function resolveStoredAttribution(input: {
  cookieRaw: string | null;
  localRaw: string | null;
  legacySessionRaw: string | null;
  search: string;
  pageUrl: string;
  referrer: string;
  nowIso: string;
  secure: boolean;
}): { attribution: Attribution; cookie: string; storageJson: string; discardedLocal: boolean } {
  const fromCookie = parseStoredAttribution(input.cookieRaw);
  const fromLocal = parseStoredAttribution(input.localRaw);
  // Only the localStorage fallback is age-checked. A live cookie is still inside its Max-Age.
  const discardedLocal = !fromCookie && !!fromLocal && storedTouchExpired(fromLocal, input.nowIso);
  const previous =
    fromCookie ||
    (discardedLocal ? null : fromLocal) ||
    parseStoredAttribution(input.legacySessionRaw);

  const params = new URLSearchParams(input.search.startsWith('?') ? input.search.slice(1) : input.search);
  const visit = sanitizeAttribution({
    utm_source: params.get('utm_source'),
    utm_medium: params.get('utm_medium'),
    utm_campaign: params.get('utm_campaign'),
    utm_term: params.get('utm_term'),
    utm_content: params.get('utm_content'),
    gclid: params.get('gclid'),
    gbraid: params.get('gbraid'),
    wbraid: params.get('wbraid'),
    fbclid: params.get('fbclid'),
    landing_page: input.pageUrl,
    referrer: input.referrer,
  });
  const attribution = mergeTouchAttribution(previous, visit, input.nowIso);
  const storageJson = JSON.stringify(touchRecord(attribution));
  return {
    attribution,
    storageJson,
    discardedLocal,
    cookie: attributionCookieHeader(storageJson, input.secure),
  };
}
