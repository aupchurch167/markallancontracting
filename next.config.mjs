/** @type {import('next').NextConfig} */

import { INSIGHT_CANONICAL_REDIRECTS } from './lib/insight-redirects.mjs';

/**
 * Redirect map from the existing macont.com (Webflow) site.
 *
 * Built by crawling the live sitemap (889 URLs). The legacy site was dominated
 * by an 862-page /service-city/* matrix across ~41 service phrases × 18 cities.
 * The new site deliberately gates thin matrix pages, so every legacy
 * service-city URL 301s to the most relevant new SERVICE HUB (city matrix pages
 * only exist where real local content backs them). Nothing 404s on cutover.
 *
 * Each legacy service phrase maps to a new destination. Order matters: specific
 * rules first, catch-alls last. The `:city` param swallows the trailing city
 * token (including Webflow's random hash suffixes) within the single segment.
 */

const SERVICE_CITY_MAP = {
  'commercial-flooring': '/project-types/flooring-interior-trades',
  'commercial-general-construction': '/general-contracting',
  'commercial-general-contracting': '/general-contracting',
  'commercial-general-repairs': '/project-types/building-repair',
  'commercial-lighting-install': '/general-contracting',
  'commercial-painting': '/project-types/flooring-interior-trades',
  'commercial-remodeling': '/remodeling',
  'commercial-repairs': '/project-types/building-repair',
  'commercial-roof': '/project-types/building-repair',
  construction: '/general-contracting',
  'facility-maintenance': '/markets/facility-managers',
  'industrial-construction': '/project-types/warehouse-conversion',
  'industrial-general-contracting': '/general-contracting',
  'industrial-general-repairs': '/project-types/building-repair',
  'industrial-maintenance': '/markets/facility-managers',
  'industrial-repairs': '/project-types/building-repair',
  'industrial-roof': '/project-types/building-repair',
  'office-build-out': '/project-types/office-renovation',
  'office-maintenance': '/project-types/office-renovation',
  'office-painting': '/project-types/office-renovation',
  'office-repairs': '/project-types/building-repair',
  'residential-roof': '/general-contracting',
  'restaurant-buildout': '/project-types/restaurant-buildout',
  'restaurant-construction': '/project-types/restaurant-buildout',
  'restaurant-maintenance': '/project-types/restaurant-buildout',
  'restaurant-repairs': '/project-types/building-repair',
  'restaurant-roof': '/project-types/building-repair',
  'retail-build-out': '/project-types/retail-buildout',
  'retail-maintenance': '/project-types/retail-buildout',
  'retail-white-boxing': '/project-types/retail-buildout',
  'roll-up-door-installation': '/project-types/warehouse-conversion',
  'tenant-build-out': '/project-types/tenant-improvements',
  'tenant-improvement': '/project-types/tenant-improvements',
  'warehouse-construction': '/project-types/warehouse-conversion',
  'warehouse-general-contracting': '/project-types/warehouse-conversion',
  'warehouse-general-repairs': '/project-types/building-repair',
  'warehouse-maintenance': '/project-types/warehouse-conversion',
  'warehouse-painting': '/project-types/warehouse-conversion',
  'warehouse-repairs': '/project-types/building-repair',
  'warehouse-roof': '/project-types/building-repair',
  'warehouse-white-boxing': '/project-types/warehouse-conversion',
};

// Longer phrases first so a shorter phrase never shadows a more specific one.
const serviceCityRedirects = Object.entries(SERVICE_CITY_MAP)
  .sort((a, b) => b[0].length - a[0].length)
  .map(([phrase, destination]) => ({
    source: `/service-city/${phrase}-:city`,
    destination,
    statusCode: 301,
  }));

// Short insurance URLs people type or that old links used. The hub page is
// /insurance-claim-rebuilds. Exact paths only, so a future page under one of
// these prefixes is not swallowed.
const insuranceHubRedirects = [
  '/insurance',
  '/insurance-claims',
  '/insurance-claim',
  '/insurance-restoration',
  '/insurance-rebuilds',
].map((source) => ({
  source,
  destination: '/insurance-claim-rebuilds',
  statusCode: 301,
}));

// Apex host → www, same path and query. Harmless while GoDaddy still answers
// the apex (that forwarder drops the path before Railway sees it). If the
// apex is later pointed at this app, the request lands on www in one hop.
// Host-conditional, so it does not chain with the path rules below: those
// run on www, where this rule does not match.
const apexHostRedirects = [
  {
    source: '/',
    has: [{ type: 'host', value: 'macont.com' }],
    destination: 'https://www.macont.com',
    statusCode: 301,
  },
  {
    source: '/:path*',
    has: [{ type: 'host', value: 'macont.com' }],
    destination: 'https://www.macont.com/:path*',
    statusCode: 301,
  },
];

const staticRedirects = [
  { source: '/our-services', destination: '/services', statusCode: 301 },
  { source: '/blog', destination: '/insights', statusCode: 301 },
  { source: '/glossary', destination: '/construction-process', statusCode: 301 },
  { source: '/faq', destination: '/how-we-build', statusCode: 301 },
  {
    source: '/faq-what-to-expect-when-working-with-mac',
    destination: '/construction-process',
    statusCode: 301,
  },
  // Legacy "products" — specific rules before the /product/:slug* catch-all.
  { source: '/product/general-contracting', destination: '/general-contracting', statusCode: 301 },
  { source: '/product/electrical', destination: '/general-contracting', statusCode: 301 },
  { source: '/product/estimating-and-planning', destination: '/pre-construction', statusCode: 301 },
  { source: '/product/facility-maintenance', destination: '/markets/facility-managers', statusCode: 301 },
  { source: '/product/tenant-buildout', destination: '/project-types/tenant-improvements', statusCode: 301 },
  { source: '/product/tenant-buildouts', destination: '/project-types/tenant-improvements', statusCode: 301 },
  { source: '/product/commercial-construction', destination: '/general-contracting', statusCode: 301 },
  { source: '/product/kitchen-renovation', destination: '/project-types/restaurant-buildout', statusCode: 301 },
  { source: '/product/roof-replacement', destination: '/project-types/building-repair', statusCode: 301 },
  // No painting/repaint project type. /remodeling is the live service page.
  { source: '/product/painting', destination: '/remodeling', statusCode: 301 },
  { source: '/calendar', destination: '/contact', statusCode: 301 },
  { source: '/untitled', destination: '/', statusCode: 301 },
  // Must precede /services/:type, which would send this to a missing project type.
  { source: '/services/general-contracting', destination: '/general-contracting', statusCode: 301 },
  // Legacy blog posts — map to the closest new article where one exists.
  // Destinations are the long-form keepers (not the thin twins that 301 away).
  {
    source: '/post/who-pays-for-tenant-improvements--landlord-or-tenant',
    destination: '/insights/tenant-improvement',
    statusCode: 301,
  },
  {
    source: '/post/how-to-prevent-budget-overruns-delays-and-disputes-on-your-next-construction-project',
    destination: '/insights/comparing-commercial-construction-bids',
    statusCode: 301,
  },
  {
    source: '/post/3-things-to-look-out-for-when-choosing-a-general-contractor',
    destination: '/insights/compare-commercial-construction-bids',
    statusCode: 301,
  },
  // Thin insight twins → long-form keepers (see lib/insight-redirects.mjs).
  ...INSIGHT_CANONICAL_REDIRECTS,
  {
    source: '/post/what-to-expect-during-a-tenant-buildout',
    destination: '/project-types/tenant-improvements',
    statusCode: 301,
  },
  { source: '/post/we-are-mark-allan-contracting', destination: '/how-we-build', statusCode: 301 },
];

// The project types moved from /services/* to /project-types/*. Redirect the old
// internal URLs so nothing that briefly linked to them 404s. ('/services' itself
// is a live page now — the service-lines hub — so only sub-paths redirect.)
const movedProjectTypeRedirects = [
  { source: '/services/:type/:city', destination: '/project-types/:type/:city', statusCode: 301 },
  { source: '/services/:type', destination: '/project-types/:type', statusCode: 301 },
];

// Catch-alls — must come AFTER the specific rules above.
const fallbackRedirects = [
  { source: '/product/:slug*', destination: '/services', statusCode: 301 },
  { source: '/service-city/:slug*', destination: '/project-types', statusCode: 301 },
  { source: '/project/:slug*', destination: '/projects', statusCode: 301 },
  { source: '/post/:slug*', destination: '/insights', statusCode: 301 },
  { source: '/categories-posts/:slug*', destination: '/insights', statusCode: 301 },
  { source: '/category/:slug*', destination: '/insights', statusCode: 301 },
];

/**
 * Content Security Policy. One pragmatic policy for the whole site — permissive
 * on inline/eval (the embedded Sanity Studio and CallRail need it) but strict on
 * *where* things can load from: locks script/connect/frame to self + the known
 * third parties (GTM, GA4, Google Ads, CallRail, Sanity, Calendly), blocks framing and plugins,
 * and pins base-uri/form-action. Meaningful hardening without breaking Studio.
 */
const csp = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'self'",
  "form-action 'self' mailto:",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval' blob: https://www.googletagmanager.com https://*.googletagmanager.com https://tagmanager.google.com https://www.google-analytics.com https://*.google-analytics.com https://www.googleadservices.com https://googleads.g.doubleclick.net https://www.google.com https://cdn.callrail.com https://*.callrail.com https://assets.calendly.com",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  // A host wildcard does not match the bare host: `*.analytics.google.com` allows
  // `region1.analytics.google.com` and still blocks `analytics.google.com`. GA4
  // posts to that bare host, and Google Ads posts to `ad.doubleclick.net`.
  "connect-src 'self' https://*.sanity.io wss://*.sanity.io https://www.google-analytics.com https://*.google-analytics.com https://analytics.google.com https://*.analytics.google.com https://www.googletagmanager.com https://*.googletagmanager.com https://www.google.com https://www.googleadservices.com https://googleads.g.doubleclick.net https://ad.doubleclick.net https://*.doubleclick.net https://*.g.doubleclick.net https://pagead2.googlesyndication.com https://*.callrail.com https://calendly.com https://*.calendly.com",
  "frame-src 'self' https://www.googletagmanager.com https://bid.g.doubleclick.net https://td.doubleclick.net https://calendly.com https://*.calendly.com https://www.openstreetmap.org https://openstreetmap.org",
  "media-src 'self' https:",
  "worker-src 'self' blob:",
].join('; ');

const securityHeaders = [
  { key: 'Content-Security-Policy', value: csp },
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), browsing-topics=()' },
  { key: 'X-DNS-Prefetch-Control', value: 'on' },
];

// Cloudflare R2 public host for admin-uploaded media. Covers the default
// pub-*.r2.dev domains and, if a custom domain is set on the public base URL,
// that host too (derived at build time from S3_PUBLIC_URL).
const r2Patterns = [{ protocol: 'https', hostname: '*.r2.dev' }];
try {
  const base = process.env.S3_PUBLIC_URL;
  if (base) {
    const host = new URL(base).hostname;
    if (!host.endsWith('.r2.dev')) r2Patterns.push({ protocol: 'https', hostname: host });
  }
} catch {
  // ignore a malformed S3_PUBLIC_URL — the *.r2.dev pattern still applies.
}

const nextConfig = {
  images: {
    remotePatterns: [{ protocol: 'https', hostname: 'cdn.sanity.io' }, ...r2Patterns],
  },
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
  },
  async redirects() {
    return [
      ...apexHostRedirects,
      ...insuranceHubRedirects,
      ...staticRedirects,
      ...serviceCityRedirects,
      ...movedProjectTypeRedirects,
      ...fallbackRedirects,
    ];
  },
};

export default nextConfig;
