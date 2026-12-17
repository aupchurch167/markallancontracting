import 'server-only';
import { NextResponse } from 'next/server';
import { isDbConfigured } from './db';
import { evaluateLeadRequest } from './lead-attribution';
import type { FormSource } from './lead-attribution';
import { saveWebLead, updateWebLeadCoach } from './web-leads-db';
import { clientIpFromHeaders, ingestWebLead, isLegacyContactGate, type RateLimitStore } from './web-lead';

const rateStore: RateLimitStore = new Map();

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function backLink(req: Request): string {
  const referer = req.headers.get('referer');
  const host = req.headers.get('host');
  if (!referer || !host) return '/';
  try {
    const url = new URL(referer);
    if (url.host !== host) return '/';
    return `${url.pathname}${url.search}` || '/';
  } catch {
    return '/';
  }
}

function wantsHtml(req: Request): boolean {
  const type = req.headers.get('content-type') || '';
  if (type.includes('application/json')) return false;
  return (req.headers.get('accept') || '').includes('text/html');
}

function htmlPage(status: number, title: string, message: string, back: string): NextResponse {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title></head><body style="font-family:Georgia,serif;max-width:36rem;margin:4rem auto;padding:0 1.25rem;color:#1d1517"><h1 style="font-size:2rem">${escapeHtml(title)}</h1><p>${escapeHtml(message)}</p><p><a href="${escapeHtml(back)}">Back</a></p></body></html>`;
  return new NextResponse(html, {
    status,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

async function readBody(req: Request): Promise<{ ok: true; body: unknown } | { ok: false; response: NextResponse }> {
  const type = req.headers.get('content-type') || '';
  try {
    if (type.includes('application/json') || type === '') {
      return { ok: true, body: await req.json() };
    }
    if (type.includes('form')) {
      const form = await req.formData();
      const body: Record<string, unknown> = {};
      for (const [key, value] of form.entries()) {
        if (typeof value === 'string') body[key] = value;
      }
      if (typeof body.attribution === 'string') {
        try {
          body.attribution = JSON.parse(body.attribution);
        } catch {
          /* leave the string; sanitize treats it as empty */
        }
      }
      return { ok: true, body };
    }
    return { ok: true, body: await req.json() };
  } catch {
    return { ok: false, response: NextResponse.json({ error: 'Bad request.' }, { status: 400, headers: { 'Cache-Control': 'no-store' } }) };
  }
}

/**
 * Shared POST handler. `legacyGate` keeps the old mailto validation response
 * for a cached homepage or /contact page that still posts only `{ leadSource }`.
 */
export async function handleLeadPost(
  req: Request,
  options: { defaultFormSource?: FormSource; legacyGate?: boolean } = {},
): Promise<NextResponse> {
  const parsed = await readBody(req);
  if (!parsed.ok) return parsed.response;

  if (options.legacyGate && isLegacyContactGate(parsed.body)) {
    const decision = evaluateLeadRequest(parsed.body);
    if (decision.action === 'drop') return NextResponse.json({ ok: true, dropped: true });
    if (decision.action === 'reject') {
      return NextResponse.json({ error: decision.error }, { status: 422 });
    }
    return NextResponse.json({
      ok: true,
      leadSource: decision.leadSource,
      label: decision.label,
      attribution: decision.attribution,
    });
  }

  const result = await ingestWebLead(parsed.body, {
    ip: clientIpFromHeaders(req.headers),
    env: {
      COACH_API_URL: process.env.COACH_API_URL,
      COACH_WEB_LEAD_SECRET: process.env.COACH_WEB_LEAD_SECRET,
      RESEND_API_KEY: process.env.RESEND_API_KEY,
      RESEND_FROM_EMAIL: process.env.RESEND_FROM_EMAIL,
      LEAD_NOTIFY_EMAIL: process.env.LEAD_NOTIFY_EMAIL,
    },
    persist: isDbConfigured ? { save: saveWebLead, updateCoach: updateWebLeadCoach } : null,
    rateStore,
    defaultFormSource: options.defaultFormSource,
  });

  if (wantsHtml(req)) {
    const back = backLink(req);
    if (result.status === 200 && (result.body.ok || result.body.dropped)) {
      return htmlPage(200, 'We got it.', "Thanks — we'll get back to you within one business day.", back);
    }
    return htmlPage(result.status, 'Message not sent', result.body.error || 'Please call the office and we will take it from there.', back);
  }

  return NextResponse.json(result.body, { status: result.status, headers: { 'Cache-Control': 'no-store' } });
}
