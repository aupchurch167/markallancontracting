/**
 * Events pushed for Google Tag Manager. Names are the Custom Event trigger
 * values the container must listen for. This does not call gtag(), so nothing
 * is sent to GA4 or Google Ads until the container has a tag on that trigger.
 */
export const PHONE_CALL_CLICK_EVENT = 'phone_call_click';
export const GENERATE_LEAD_EVENT = 'generate_lead';

export type DataLayerObject = Record<string, unknown> & { event: string };

type DataLayerHost = { dataLayer?: DataLayerObject[] };

/**
 * Push a named event onto the existing dataLayer. Reuses the array GTM
 * installed (and its overridden push) instead of replacing it.
 */
export function pushDataLayerEvent(
  event: string,
  params: Record<string, unknown> = {},
): DataLayerObject {
  const host = globalThis as typeof globalThis & DataLayerHost;
  if (!host.dataLayer) host.dataLayer = [];
  const rest = { ...params };
  delete rest.event;
  const payload: DataLayerObject = { ...rest, event };
  host.dataLayer.push(payload);
  return payload;
}

export type LeadFormSource = 'homepage' | 'contact' | 'links';

export interface GenerateLeadInput {
  form_source: LeadFormSource;
  job_type?: string;
  lead_id: string;
  email?: string;
  phone_number?: string;
  first_name?: string;
  last_name?: string;
}

/** Enhanced-conversion payload. Empty values stay `undefined` so GTM can drop them. */
export function buildGenerateLeadPayload(input: GenerateLeadInput): DataLayerObject {
  return {
    event: GENERATE_LEAD_EVENT,
    form_source: input.form_source,
    job_type: input.job_type || undefined,
    lead_id: input.lead_id,
    user_data: {
      email: input.email || undefined,
      phone_number: input.phone_number || undefined,
      address: {
        first_name: input.first_name || undefined,
        last_name: input.last_name || undefined,
      },
    },
  };
}

export function pushGenerateLead(input: GenerateLeadInput): DataLayerObject {
  const payload = buildGenerateLeadPayload(input);
  const { event, ...rest } = payload;
  return pushDataLayerEvent(event, rest);
}
