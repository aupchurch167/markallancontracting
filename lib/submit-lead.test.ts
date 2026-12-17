import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildGenerateLeadPayload, type DataLayerObject } from './datalayer.ts';
import { toE164 } from './lead-contact.ts';
import { decideLeadTracking, submitWebsiteLead } from './submit-lead.ts';

describe('generate_lead fires only after a confirmed save', () => {
  it('tracks a 200 ok response and ignores everything else', () => {
    assert.equal(decideLeadTracking(200, { ok: true, lead_id: 'lead-1' }), 'track');
    assert.equal(decideLeadTracking(200, { ok: false, dropped: true }), 'silent');
    assert.equal(decideLeadTracking(200, { ok: false }), 'error');
    assert.equal(decideLeadTracking(200, { ok: true }), 'error');
    assert.equal(decideLeadTracking(422, { error: 'Name is required.' }), 'error');
    assert.equal(decideLeadTracking(500, { ok: true, lead_id: 'lead-1' }), 'error');
    assert.equal(decideLeadTracking(200, null), 'error');
  });

  it('normalizes US phones to E.164 and leaves junk blank', () => {
    assert.equal(toE164('(404) 724-8709'), '+14047248709');
    assert.equal(toE164('4047248709'), '+14047248709');
    assert.equal(toE164('+1 404 724 8709'), '+14047248709');
    assert.equal(toE164('123'), '');
  });

  it('pushes generate_lead only when the server confirms the lead', async () => {
    const host = globalThis as typeof globalThis & { dataLayer?: DataLayerObject[]; fetch: typeof fetch };
    const originalFetch = globalThis.fetch;
    host.dataLayer = [];
    const calls: string[] = [];

    const respond = (status: number, body: unknown) => {
      host.fetch = (async (url) => {
        calls.push(String(url));
        return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
      }) as typeof fetch;
    };

    const payload = {
      form_source: 'contact' as const,
      name: 'Ada Lovelace',
      email: 'Ada@Example.com',
      phone: '(404) 724-8709',
      job_type: 'residential',
      website: '',
      leadSource: 'web_form',
    };

    try {
      respond(422, { error: 'Tell us about the project.' });
      const rejected = await submitWebsiteLead(payload);
      assert.equal(rejected.outcome, 'error');
      assert.equal(host.dataLayer.length, 0);

      respond(200, { ok: false, dropped: true });
      const dropped = await submitWebsiteLead(payload);
      assert.equal(dropped.outcome, 'silent');
      assert.equal(host.dataLayer.length, 0);

      respond(503, { error: 'We could not save that.' });
      const failed = await submitWebsiteLead(payload);
      assert.equal(failed.outcome, 'error');
      assert.equal(host.dataLayer.length, 0);

      respond(200, { ok: true, lead_id: 'lead-9', coach_synced: true, coach_deal_id: 'deal_9' });
      const saved = await submitWebsiteLead(payload);
      assert.deepEqual(saved, { outcome: 'tracked', leadId: 'lead-9', coachSynced: true, coachDealId: 'deal_9' });
      assert.equal(host.dataLayer.length, 1);
      assert.deepEqual(host.dataLayer[0], buildGenerateLeadPayload({
        form_source: 'contact',
        job_type: 'residential',
        lead_id: 'lead-9',
        email: 'ada@example.com',
        phone_number: '+14047248709',
        first_name: 'Ada',
        last_name: 'Lovelace',
      }));
      assert.deepEqual(calls, ['/api/leads', '/api/leads', '/api/leads', '/api/leads']);
    } finally {
      globalThis.fetch = originalFetch;
      delete host.dataLayer;
    }
  });
});
