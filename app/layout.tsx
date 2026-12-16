import type { Metadata, Viewport } from 'next';
import { Barlow, Barlow_Condensed } from 'next/font/google';
import './globals.css';

// Jobsite Editorial type: Barlow (body) + Barlow Condensed (uppercase display).
const barlow = Barlow({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  style: ['normal', 'italic'],
  variable: '--font-sans',
  display: 'swap',
});
const barlowCondensed = Barlow_Condensed({
  subsets: ['latin'],
  weight: ['500', '600', '700'],
  variable: '--font-display',
  display: 'swap',
});
import { CallRail } from '@/components/CallRail';
import { GoogleTagManager, GoogleTagManagerNoScript } from '@/components/GoogleTagManager';
import { AttributionCapture } from '@/components/AttributionCapture';
import { ConversionTracking } from '@/components/ConversionTracking';
import { JsonLd } from '@/components/JsonLd';
import { localBusinessSchema } from '@/lib/schema';
import { CONTACT, SITE, TRACKING } from '@/lib/constants';

export const metadata: Metadata = {
  metadataBase: new URL(SITE.url),
  title: {
    default: `${SITE.name} — Commercial General Contractor, Metro Atlanta`,
    template: `%s · ${SITE.name}`,
  },
  description: SITE.oneLiner,
  alternates: {
    types: { 'application/rss+xml': `${SITE.url}/feed.xml` },
  },
  // Homepage/site default social card (per-page routes override via pageMetadata).
  openGraph: {
    type: 'website',
    siteName: SITE.name,
    url: SITE.url,
    title: `${SITE.name} — Commercial General Contractor, Metro Atlanta`,
    description: SITE.oneLiner,
    images: [{ url: '/api/og', width: 1200, height: 630 }],
  },
  twitter: {
    card: 'summary_large_image',
    title: `${SITE.name} — Commercial General Contractor, Metro Atlanta`,
    description: SITE.oneLiner,
    images: ['/api/og'],
  },
};

export const viewport: Viewport = {
  themeColor: '#5A2634',
};

/**
 * Root layout is intentionally chrome-free: html/body + sitewide tracking and
 * schema only. Header/footer live in the (site) route group so the /lp/*
 * campaign pages can render a locked, nav-free layout while still getting
 * Google Tag Manager and CallRail DNI in the initial HTML. The layout stays
 * synchronous so those tags are in the server HTML instead of waiting on an
 * async suspense boundary.
 */
export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={`${barlow.variable} ${barlowCondensed.variable}`}>
      <head>
        <GoogleTagManager />
        <CallRail
          callRailId={TRACKING.callRailId}
          resource={TRACKING.callRailResource}
        />
      </head>
      <body className="flex min-h-screen flex-col">
        <GoogleTagManagerNoScript />
        <JsonLd data={localBusinessSchema({ phone: CONTACT.phone, email: CONTACT.email })} />
        {children}
        <AttributionCapture />
        <ConversionTracking />
      </body>
    </html>
  );
}
