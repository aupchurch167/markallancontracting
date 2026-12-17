import { CONTACT } from './constants.ts';
import { pushGenerateLead, type LeadFormSource } from './datalayer.ts';
import { normalizeEmail, splitPersonName, toE164 } from './lead-contact.ts';
import type { Attribution, FormSource } from './lead-attribution.ts';

export const LEAD_ERROR_FALLBACK = `Something went wrong. Please call ${CONTACT.phone} and we'll take it from there.`;

export interface WebsiteLeadPayload {
  form_source: FormSource;
  name: string;
  email?: string;
  phone?: string;
  company?: string;
  website?: string;
  project_type?: string;
  job_type?: string;
  budget_range?: string;
  timeline?: string;
  message?: string;
  leadSource?: string;
  attribution?: Attribution;
}

export type LeadSubmitOutcome =
  | { outcome: 'tracked'; leadId: string; coachSynced: boolean; coachDealId: string | null }
  | { outcome: 'silent' }
  | { outcome: 'error'; message: string };

/**
 * `generate_lead` is allowed only after the server returns 200 and `ok: true`.
 * A honeypot response (`dropped`) shows the thank-you and does not count.
 */
export function decideLeadTracking(status: number, body: unknown): 'track' | 'silent' | 'error' {
  if (!body || typeof body !== 'object') return 'error';
  const record = body as Record<string, unknown>;
  if (record.dropped === true) return 'silent';
  if (status === 200 && record.ok === true && typeof record.lead_id === 'string' && record.lead_id) return 'track';
  return 'error';
}

export async function submitWebsiteLead(payload: WebsiteLeadPayload): Promise<LeadSubmitOutcome> {
  let response: Response;
  try {
    response = await fetch('/api/leads', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ ...payload, website: payload.website ?? '' }),
    });
  } catch {
    return { outcome: 'error', message: LEAD_ERROR_FALLBACK };
  }

  const data = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  const decision = decideLeadTracking(response.status, data);
  if (decision === 'silent') return { outcome: 'silent' };
  if (decision === 'track' && data) {
    const name = typeof payload.name === 'string' ? payload.name : '';
    const { first, last } = splitPersonName(name);
    pushGenerateLead({
      form_source: payload.form_source as LeadFormSource,
      job_type: payload.job_type || undefined,
      lead_id: data.lead_id as string,
      email: normalizeEmail(payload.email) || undefined,
      phone_number: toE164(payload.phone) || undefined,
      first_name: first || undefined,
      last_name: last || undefined,
    });
    return {
      outcome: 'tracked',
      leadId: data.lead_id as string,
      coachSynced: data.coach_synced === true,
      coachDealId: typeof data.coach_deal_id === 'string' ? data.coach_deal_id : null,
    };
  }
  const message = data && typeof data.error === 'string' && data.error ? data.error : LEAD_ERROR_FALLBACK;
  return { outcome: 'error', message };
}
