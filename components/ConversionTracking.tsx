'use client';

import { useEffect } from 'react';
import { PHONE_CALL_CLICK_EVENT, pushDataLayerEvent } from '@/lib/datalayer';

/**
 * Sitewide phone-call clicks. Lead conversions are not fired here: a
 * `generate_lead` push happens only after POST /api/leads returns 200 with
 * `ok: true` (see lib/submit-lead.ts). Firing on the button click counted
 * visitors who never sent the form.
 *
 * Phone links stay server components; this listens for the click.
 * The GTM container needs a Custom Event trigger for `phone_call_click`
 * and for `generate_lead`. Nothing reaches GA4 until those tags exist.
 */
export function ConversionTracking() {
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      const link = target?.closest<HTMLAnchorElement>('a[href^="tel:"]');
      if (!link) return;
      pushDataLayerEvent(PHONE_CALL_CLICK_EVENT, {
        link_url: link.getAttribute('href'),
        link_text: link.textContent?.trim().slice(0, 80),
        page_path: window.location.pathname,
      });
    };

    document.addEventListener('click', onClick);
    return () => document.removeEventListener('click', onClick);
  }, []);

  return null;
}
