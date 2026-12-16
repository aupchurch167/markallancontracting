/**
 * Google Tag Manager install for macont.com.
 *
 * The container ID is hardcoded on purpose. An empty env var must not strip
 * the snippet. GA4 is not loaded from the site: measurement ID
 * G-Z9YX6SX90M has to be a Google tag inside this container, or Analytics
 * stops when the direct gtag.js tag is gone.
 */
export const GTM_ID = 'GTM-NLNVWVWF';

/** Configured in the container. Never pass this to a gtag/js script URL. */
export const GA4_MEASUREMENT_ID = 'G-Z9YX6SX90M';

/**
 * Official GTM bootstrap. Kept as a string so the root layout can emit it in
 * the first HTML response (not via next/script afterInteractive).
 */
export function gtmHeadScript(id: string = GTM_ID): string {
  return `(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':
new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],
j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src=
'https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);
})(window,document,'script','dataLayer','${id}');`;
}

/** Body of the noscript iframe that follows the opening body tag. */
export function gtmNoScriptHtml(id: string = GTM_ID): string {
  return `<iframe src="https://www.googletagmanager.com/ns.html?id=${id}" height="0" width="0" style="display:none;visibility:hidden"></iframe>`;
}
