import { GTM_ID, gtmHeadScript, gtmNoScriptHtml } from '@/lib/gtm';

/**
 * Standard GTM snippet. Render this as the first node in <head> so the
 * container is in the server HTML, ahead of other tags. Do not switch this
 * to next/script afterInteractive — that injects the container after load.
 *
 * GA4 (G-Z9YX6SX90M) is intentionally not loaded here.
 */
export function GoogleTagManager() {
  return (
    <script
      id="google-tag-manager"
      dangerouslySetInnerHTML={{ __html: gtmHeadScript(GTM_ID) }}
    />
  );
}

/**
 * GTM noscript iframe. Render this as the first node inside <body>.
 * dangerouslySetInnerHTML is used so the iframe markup is literal in the
 * response (React will not escape it inside noscript).
 */
export function GoogleTagManagerNoScript() {
  return (
    <noscript
      id="google-tag-manager-noscript"
      dangerouslySetInnerHTML={{ __html: gtmNoScriptHtml(GTM_ID) }}
    />
  );
}
