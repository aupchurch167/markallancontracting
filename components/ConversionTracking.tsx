'use client';

import { useEffect } from 'react';
import { GENERATE_LEAD_EVENT, PHONE_CALL_CLICK_EVENT, pushDataLayerEvent } from '@/lib/datalayer';

/**
 * Sitewide conversion events. The whole site's goal is phone calls, so every
 * tap-to-call click and every lead-form submit pushes a dataLayer event.
 * Rendered once in the root layout. Uses event delegation so the phone links
 * stay server components.
 *
 * These used to be sent with the direct GA4 helper, which only ran while that
 * snippet was on the page. They are dataLayer pushes now so the GTM container
 * can fire GA4 (and, if wanted, Ads) tags. Nothing reaches Google until the
 * container has a Custom Event trigger for each name below.
 */
export function ConversionTracking() {
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      const link = target?.closest<HTMLAnchorElement>('a[href^="tel:"]');
      if (link) {
        pushDataLayerEvent(PHONE_CALL_CLICK_EVENT, {
          link_url: link.getAttribute('href'),
          link_text: link.textContent?.trim().slice(0, 80),
          page_path: window.location.pathname,
        });
      }
    };

    const onSubmit = (e: SubmitEvent) => {
      const form = e.target as HTMLElement | null;
      if (form?.closest('[data-lead-form]')) {
        pushDataLayerEvent(GENERATE_LEAD_EVENT, {
          form_id: 'scope',
          page_path: window.location.pathname,
        });
      }
    };

    document.addEventListener('click', onClick);
    document.addEventListener('submit', onSubmit);
    return () => {
      document.removeEventListener('click', onClick);
      document.removeEventListener('submit', onSubmit);
    };
  }, []);

  return null;
}
