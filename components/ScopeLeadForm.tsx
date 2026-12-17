'use client';

import { useRef, useState, type FormEvent } from 'react';
import { JobTypeField } from '@/components/JobTypeField';
import { LeadFormFields } from '@/components/LeadFormFields';
import { attributionForSubmit } from '@/lib/first-touch';
import type { FormSource } from '@/lib/lead-attribution';
import { LEAD_ERROR_FALLBACK, submitWebsiteLead } from '@/lib/submit-lead';

type Variant = 'light' | 'dark';

/**
 * Homepage and /contact scope form. Posts to /api/leads. The thank-you
 * replaces the form in place — nothing opens the visitor's mail client.
 */
export function ScopeLeadForm({
  source,
  variant,
  messageRequired = false,
  showHeading = false,
  footnote,
}: {
  source: Extract<FormSource, 'homepage' | 'contact'>;
  variant: Variant;
  messageRequired?: boolean;
  showHeading?: boolean;
  footnote?: string;
}) {
  const [state, setState] = useState<'idle' | 'submitting' | 'sent' | 'error'>('idle');
  const [error, setError] = useState('');
  const lock = useRef(false);

  const dark = variant === 'dark';
  const labelClass = dark
    ? 'text-[13px] font-semibold uppercase tracking-[0.08em] text-cream-muted'
    : 'field-label';
  const inputClass = dark
    ? 'rounded-[2px] border border-cream/15 bg-ink px-3.5 py-3 text-[15px] text-cream outline-none focus:border-rose'
    : 'field-input';
  const cardClass = dark
    ? 'flex flex-col gap-4 border border-cream/10 bg-darkcard p-9'
    : 'flex flex-col gap-[18px] border border-hairline bg-[#FFFFFF] p-10 shadow-[0_16px_40px_rgba(29,21,23,0.06)]';

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lock.current) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    lock.current = true;
    setState('submitting');
    setError('');
    const value = (name: string) => {
      const raw = data.get(name);
      return typeof raw === 'string' ? raw : '';
    };
    try {
      const result = await submitWebsiteLead({
        form_source: source,
        name: value('name'),
        email: value('email'),
        phone: value('phone'),
        company: value('company'),
        website: value('website'),
        job_type: value('job_type'),
        message: value('message'),
        leadSource: value('leadSource'),
        attribution: attributionForSubmit(),
      });
      if (result.outcome === 'error') {
        setError(result.message);
        setState('error');
        lock.current = false;
        return;
      }
      setState('sent');
    } catch {
      setError(LEAD_ERROR_FALLBACK);
      setState('error');
      lock.current = false;
    }
  }

  if (state === 'sent') {
    return (
      <div className={cardClass} role="status" aria-live="polite">
        {showHeading && <div className="font-display text-[26px] font-semibold uppercase text-ink">Send it over</div>}
        <p className={dark ? 'text-[17px] leading-relaxed text-cream' : 'text-[17px] leading-relaxed text-ink'}>
          Thanks — we got it. We&apos;ll get back to you within one business day.
        </p>
      </div>
    );
  }

  return (
    <form className={cardClass} action="/api/leads" method="post" onSubmit={onSubmit}>
      <input type="hidden" name="form_source" value={source} />
      {showHeading && <div className="font-display text-[26px] font-semibold uppercase text-ink">Send it over</div>}
      <div className={dark ? 'grid gap-4 sm:grid-cols-2' : 'grid gap-[18px] sm:grid-cols-2'}>
        <label className="flex flex-col gap-1.5">
          <span className={labelClass}>Name</span>
          <input name="name" type="text" required autoComplete="name" className={inputClass} />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className={labelClass}>Phone</span>
          <input name="phone" type="tel" autoComplete="tel" className={inputClass} />
        </label>
      </div>
      <label className="flex flex-col gap-1.5">
        <span className={labelClass}>Email</span>
        <input name="email" type="email" required autoComplete="email" className={inputClass} />
      </label>
      <label className="flex flex-col gap-1.5">
        <span className={labelClass}>Company <span className={dark ? 'text-cream-muted' : 'text-faint'}>(optional)</span></span>
        <input name="company" type="text" autoComplete="organization" className={inputClass} />
      </label>
      <LeadFormFields variant={variant} />
      <JobTypeField variant={variant} />
      <label className="flex flex-col gap-1.5">
        <span className={labelClass}>What&apos;s the project?</span>
        <textarea
          name="message"
          rows={dark ? 4 : 6}
          required={messageRequired}
          placeholder="Space, location, rough timeline"
          className={`${inputClass} resize-y`}
        />
      </label>
      {state === 'error' && (
        <p role="alert" className={dark ? 'text-[13px] text-rose' : 'text-[13px] text-maroon'}>
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={state === 'submitting'}
        aria-busy={state === 'submitting'}
        className={
          dark
            ? 'rounded-[2px] bg-paper py-4 text-[16px] font-semibold text-ink transition-colors hover:bg-cream disabled:opacity-60'
            : 'btn-maroon w-full disabled:opacity-60'
        }
      >
        {state === 'submitting' ? 'Sending…' : 'Send it over'}
      </button>
      {footnote && <div className="text-center text-[13px] text-faint">{footnote}</div>}
    </form>
  );
}
