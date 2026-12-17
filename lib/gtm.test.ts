import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  GENERATE_LEAD_EVENT,
  PHONE_CALL_CLICK_EVENT,
  buildGenerateLeadPayload,
  pushDataLayerEvent,
  type DataLayerObject,
} from './datalayer.ts';
import { GA4_MEASUREMENT_ID, GTM_ID, gtmHeadScript, gtmNoScriptHtml } from './gtm.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

function read(path: string): string {
  return readFileSync(join(root, path), 'utf8');
}

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.next' || entry.name === '.git') continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) sourceFiles(path, out);
    else if (/\.(tsx?|jsx?|mjs|html)$/.test(entry.name) && !entry.name.endsWith('.test.ts')) out.push(path);
  }
  return out;
}

describe('Google Tag Manager snippet', () => {
  it('emits the standard head bootstrap for GTM-NLNVWVWF', () => {
    const snippet = gtmHeadScript();
    assert.match(snippet, /'https:\/\/www\.googletagmanager\.com\/gtm\.js\?id='\+i\+dl/);
    assert.match(snippet, /\)\(window,document,'script','dataLayer','GTM-NLNVWVWF'\);$/);
    assert.match(snippet, /event:'gtm\.js'/);
    assert.equal(snippet.includes(GA4_MEASUREMENT_ID), false);
    assert.equal(snippet.includes('gtag/js'), false);
    assert.equal(GTM_ID, 'GTM-NLNVWVWF');
  });

  it('emits the noscript iframe for the same container', () => {
    const html = gtmNoScriptHtml();
    assert.equal(
      html,
      '<iframe src="https://www.googletagmanager.com/ns.html?id=GTM-NLNVWVWF" height="0" width="0" style="display:none;visibility:hidden"></iframe>',
    );
  });

  it('places the script first in head and the noscript iframe first in body', () => {
    const layout = read('app/layout.tsx');
    assert.match(layout, /<head>\s*<GoogleTagManager \/>/);
    assert.match(layout, /<body[^>]*>\s*<GoogleTagManagerNoScript \/>/);
    assert.equal(layout.includes('<Analytics'), false);
    assert.equal(existsSync(join(root, 'components/Analytics.tsx')), false);

    const errorPage = read('app/global-error.tsx');
    assert.match(errorPage, /<head>\s*<GoogleTagManager \/>/);
    assert.match(errorPage, /<body[^>]*>\s*<GoogleTagManagerNoScript \/>/);
  });

  it('does not load gtag.js for the GA4 measurement ID anywhere in the site source', () => {
    const forbidden = `googletagmanager.com/gtag/js?id=${GA4_MEASUREMENT_ID}`;
    const hits = sourceFiles(root).filter((file) => readFileSync(file, 'utf8').includes(forbidden));
    assert.deepEqual(hits, []);
    assert.equal(read('components/GoogleTagManager.tsx').includes('gtag/js'), false);
    assert.equal(read('components/ConversionTracking.tsx').includes('gtag('), false);
  });

  it('allows the noscript iframe and container script in the content security policy', () => {
    const csp = read('next.config.mjs');
    assert.match(csp, /frame-src[^"]*https:\/\/www\.googletagmanager\.com/);
    assert.match(csp, /script-src[^"]*https:\/\/www\.googletagmanager\.com/);
  });

  it('allows GA4 and Google Ads collection hosts that a wildcard does not cover', () => {
    const source = read('next.config.mjs');
    const connect = cspSources(source, 'connect-src');
    const script = cspSources(source, 'script-src');
    const img = cspSources(source, 'img-src');

    for (const host of [
      'https://analytics.google.com',
      'https://*.analytics.google.com',
      'https://ad.doubleclick.net',
      'https://*.doubleclick.net',
      'https://*.g.doubleclick.net',
      'https://www.google.com',
      'https://www.googleadservices.com',
      'https://googleads.g.doubleclick.net',
      'https://*.google-analytics.com',
      'https://*.googletagmanager.com',
      'https://www.google-analytics.com',
      'https://www.googletagmanager.com',
    ]) {
      assert.equal(connect.includes(host), true, `connect-src missing ${host}`);
    }

    for (const host of [
      'https://www.google.com',
      'https://www.googleadservices.com',
      'https://googleads.g.doubleclick.net',
      'https://*.google-analytics.com',
      'https://*.googletagmanager.com',
      'https://www.google-analytics.com',
      'https://www.googletagmanager.com',
    ]) {
      assert.equal(script.includes(host), true, `script-src missing ${host}`);
    }

    // img-src https: covers the Ads and GA4 pixels on those same hosts.
    assert.equal(img.includes('https:'), true);
  });
});

function cspSources(source: string, directive: string): string[] {
  const match = source.match(new RegExp(`"${directive} ([^"]*)"`));
  assert.ok(match, `${directive} directive`);
  return match![1].split(/\s+/);
}

describe('dataLayer conversion events', () => {
  it('pushes phone and lead events with stable names and does not replace an existing dataLayer', () => {
    const host = globalThis as typeof globalThis & { dataLayer?: DataLayerObject[] };
    const existing: DataLayerObject[] = [{ event: 'gtm.js' }];
    host.dataLayer = existing;

    const phone = pushDataLayerEvent(PHONE_CALL_CLICK_EVENT, {
      link_url: 'tel:+14047248709',
      link_text: '(404) 724-8709',
      page_path: '/contact',
      event: 'should-not-override',
    });
    const lead = pushDataLayerEvent(GENERATE_LEAD_EVENT, {
      form_id: 'scope',
      page_path: '/contact',
    });

    assert.equal(host.dataLayer, existing);
    assert.deepEqual(phone, {
      event: 'phone_call_click',
      link_url: 'tel:+14047248709',
      link_text: '(404) 724-8709',
      page_path: '/contact',
    });
    assert.deepEqual(lead, {
      event: 'generate_lead',
      form_id: 'scope',
      page_path: '/contact',
    });
    assert.equal(existing.length, 3);
    delete host.dataLayer;
  });

  it('builds the enhanced-conversion payload and does not fire generate_lead from the click listener', () => {
    assert.deepEqual(
      buildGenerateLeadPayload({
        form_source: 'homepage',
        job_type: 'residential',
        lead_id: 'lead-1',
        email: 'ada@example.com',
        phone_number: '+14047248709',
        first_name: 'Ada',
        last_name: 'Lovelace',
      }),
      {
        event: 'generate_lead',
        form_source: 'homepage',
        job_type: 'residential',
        lead_id: 'lead-1',
        user_data: {
          email: 'ada@example.com',
          phone_number: '+14047248709',
          address: { first_name: 'Ada', last_name: 'Lovelace' },
        },
      },
    );

    const tracking = read('components/ConversionTracking.tsx');
    assert.equal(tracking.includes('pushGenerateLead'), false);
    assert.equal(tracking.includes('GENERATE_LEAD_EVENT'), false);
    assert.doesNotMatch(tracking, /pushDataLayerEvent\(\s*['"]generate_lead/);
    assert.equal(tracking.includes('data-lead-form'), false);
    assert.match(tracking, /PHONE_CALL_CLICK_EVENT/);
    assert.match(read('components/CallRail.tsx'), /swap\.js/);
    assert.match(read('components/GoogleTagManager.tsx'), /gtmHeadScript/);
    assert.match(read('app/layout.tsx'), /<CallRail/);
    assert.match(read('app/layout.tsx'), /<GoogleTagManager \/>/);
    assert.doesNotMatch(read('app/(site)/page.tsx'), /action=\{`mailto:/);
    assert.doesNotMatch(read('app/(site)/contact/page.tsx'), /action=\{`mailto:/);
    assert.doesNotMatch(read('components/LeadFormFields.tsx'), /mailto:/);
    assert.match(read('lib/submit-lead.ts'), /decideLeadTracking/);
    assert.match(read('lib/submit-lead.ts'), /pushGenerateLead/);
  });
});
