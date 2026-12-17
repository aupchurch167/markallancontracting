import 'server-only';
import { ensureSchema, query } from './db';
import { labelForJob } from './lead-attribution';
import { createLead } from './links';
import type { CoachPatch, PersistedWebLead } from './web-lead';

/**
 * Durable website-lead store. The row is written before Coach is called.
 * link_leads gets a copy so the existing /admin inbox still lists every form.
 */

function timestampOrNull(value: string): string | null {
  if (!value) return null;
  const parsed = Date.parse(value);
  if (Number.isNaN(parsed)) return null;
  return new Date(parsed).toISOString();
}

function blankToNull(value: string): string | null {
  return value ? value : null;
}

function inboxNotes(lead: PersistedWebLead): string {
  const lines: string[] = [];
  if (lead.email) lines.push(`Email: ${lead.email}`);
  if (lead.company) lines.push(`Company: ${lead.company}`);
  if (lead.job_type) lines.push(`Job type: ${labelForJob(lead.job_type)} (${lead.job_type})`);
  if (lead.budget_range) lines.push(`Budget: ${lead.budget_range}`);
  if (lead.timeline) lines.push(`Timeline: ${lead.timeline}`);
  if (lead.message) lines.push(lead.message);
  return lines.join('\n\n').slice(0, 4000);
}

export async function saveWebLead(lead: PersistedWebLead): Promise<void> {
  await ensureSchema();
  const attribution = lead.attribution;
  await query(
    `INSERT INTO web_leads (
      id, form_source, name, email, phone, company, project_type, job_type,
      budget_range, timeline, message, lead_source, attribution,
      gclid, gbraid, wbraid, utm_source, utm_medium, utm_campaign, utm_term, utm_content,
      landing_page, referrer, first_touch_at, last_touch_at, coach_sync_status, lead_date
    ) VALUES (
      $1,$2,$3,$4,$5,$6,$7,$8,
      $9,$10,$11,$12,$13::jsonb,
      $14,$15,$16,$17,$18,$19,$20,$21,
      $22,$23,$24,$25,'pending',$26
    )`,
    [
      lead.id,
      lead.form_source,
      lead.name,
      blankToNull(lead.email),
      blankToNull(lead.phone),
      blankToNull(lead.company),
      blankToNull(lead.project_type),
      blankToNull(lead.job_type),
      blankToNull(lead.budget_range),
      blankToNull(lead.timeline),
      blankToNull(lead.message),
      lead.lead_source,
      JSON.stringify(attribution),
      blankToNull(attribution.gclid),
      blankToNull(attribution.gbraid),
      blankToNull(attribution.wbraid),
      blankToNull(attribution.utm_source),
      blankToNull(attribution.utm_medium),
      blankToNull(attribution.utm_campaign),
      blankToNull(attribution.utm_term),
      blankToNull(attribution.utm_content),
      blankToNull(attribution.landing_page),
      blankToNull(attribution.referrer),
      timestampOrNull(attribution.first_touch_at),
      timestampOrNull(attribution.last_touch_at),
      lead.lead_date,
    ],
  );

  try {
    await createLead({
      id: lead.id,
      name: lead.name,
      phone: lead.phone,
      projectType: lead.project_type,
      notes: inboxNotes(lead),
      source: lead.form_source,
      leadSource: lead.lead_source,
      attribution,
    });
  } catch (err) {
    console.warn('[leads] link inbox mirror failed:', err instanceof Error ? err.message : 'unknown');
  }
}

export async function updateWebLeadCoach(id: string, patch: CoachPatch): Promise<void> {
  await query(
    `UPDATE web_leads
     SET coach_sync_status = $2, coach_deal_id = $3, coach_error = $4
     WHERE id = $1`,
    [id, patch.status, patch.dealId, patch.error ? patch.error.slice(0, 500) : null],
  );
}
