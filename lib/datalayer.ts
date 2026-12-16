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
