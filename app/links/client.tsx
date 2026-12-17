'use client';

import { useRef, useState } from 'react';
import { JobTypeField } from '@/components/JobTypeField';
import { LeadFormFields } from '@/components/LeadFormFields';
import { attributionForSubmit } from '@/lib/first-touch';
import { submitWebsiteLead } from '@/lib/submit-lead';
import {
  PhoneCall,
  EnvelopeSimple,
  Globe,
  FileText,
  CalendarCheck,
  Buildings,
  LinkSimple,
  ArrowRight,
  ArrowUpRight,
  DownloadSimple,
  InstagramLogo,
  LinkedinLogo,
  FacebookLogo,
  Check,
  type Icon,
} from '@phosphor-icons/react';

const ICONS: Record<string, Icon> = {
  phone: PhoneCall,
  envelope: EnvelopeSimple,
  globe: Globe,
  'file-text': FileText,
  'calendar-check': CalendarCheck,
  buildings: Buildings,
  link: LinkSimple,
  instagram: InstagramLogo,
  linkedin: LinkedinLogo,
  facebook: FacebookLogo,
};

const FIELD =
  'mt-1.5 w-full rounded-[2px] border border-hairline bg-paper px-3.5 py-3 text-[15px] text-ink outline-none transition-colors placeholder:text-faint focus:border-maroon';

export interface PublicButton {
  id: string;
  label: string;
  sublabel: string;
  href: string;
  icon: string;
  primary?: boolean;
}

function trackClick(id: string) {
  try {
    const body = JSON.stringify({ id });
    if (navigator.sendBeacon) {
      navigator.sendBeacon('/api/links/click', new Blob([body], { type: 'application/json' }));
    } else {
      fetch('/api/links/click', { method: 'POST', body, keepalive: true, headers: { 'Content-Type': 'application/json' } });
    }
  } catch {
    /* never block navigation on analytics */
  }
}

export function LinkButtons({ buttons }: { buttons: PublicButton[] }) {
  return (
    <div className="flex flex-col gap-2.5">
      {buttons.map((b, i) => {
        const primary = b.primary ?? i === 0;
        const IconCmp = ICONS[b.icon] || LinkSimple;
        const external = /^https?:/.test(b.href);
        const Trailing = primary ? ArrowRight : b.icon === 'file-text' ? DownloadSimple : ArrowUpRight;
        return (
          <a
            key={b.id}
            href={b.href}
            onClick={() => trackClick(b.id)}
            target={external ? '_blank' : undefined}
            rel={external ? 'noreferrer' : undefined}
            className={
              primary
                ? 'group flex min-h-[62px] items-center gap-4 rounded-[2px] bg-ink px-5 py-4 text-cream transition-colors hover:bg-maroon'
                : 'group flex min-h-[62px] items-center gap-4 rounded-[2px] border border-hairline bg-[#FFFFFF] px-5 py-4 text-ink transition-colors hover:border-maroon'
            }
          >
            <IconCmp size={22} weight="regular" className={primary ? 'text-cream' : 'text-maroon'} />
            <span className="flex flex-1 flex-col">
              <span className="text-[15px] font-semibold uppercase tracking-[0.02em]">{b.label}</span>
              {b.sublabel && (
                <span className={`mt-0.5 text-[13px] ${primary ? 'text-cream-muted' : 'text-muted'}`}>{b.sublabel}</span>
              )}
            </span>
            <Trailing size={17} className={primary ? 'text-cream-muted' : 'text-faint'} />
          </a>
        );
      })}
    </div>
  );
}

export interface PublicSocial {
  label: string;
  href: string;
  icon: string;
}

export function SocialRow({ socials, shareUrl }: { socials: PublicSocial[]; shareUrl: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* non-secure context — no-op */
    }
  }
  const tile =
    'flex h-11 w-11 items-center justify-center rounded-[2px] border border-hairline bg-[#FFFFFF] text-ink transition-colors hover:border-maroon hover:text-maroon';
  return (
    <div className="flex justify-center gap-2.5">
      {socials
        .filter((s) => s.href)
        .map((s) => {
          const IconCmp = ICONS[s.icon] || Globe;
          return (
            <a key={s.label} href={s.href} target="_blank" rel="noreferrer" aria-label={s.label} className={tile}>
              <IconCmp size={20} />
            </a>
          );
        })}
      <button type="button" onClick={copy} aria-label="Copy link to this page" className={tile}>
        {copied ? <Check size={20} className="text-maroon" /> : <LinkSimple size={20} />}
      </button>
      <span aria-live="polite" className="sr-only">
        {copied ? 'Link copied' : ''}
      </span>
    </div>
  );
}

export function ContactForm() {
  const [state, setState] = useState<'idle' | 'submitting' | 'sent' | 'error'>('idle');
  const [error, setError] = useState('');
  const lock = useRef(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (lock.current) return;
    const fd = new FormData(e.currentTarget);
    const value = (name: string) => {
      const raw = fd.get(name);
      return typeof raw === 'string' ? raw : '';
    };
    lock.current = true;
    setState('submitting');
    setError('');
    try {
      const result = await submitWebsiteLead({
        form_source: 'links',
        name: value('name'),
        email: value('email'),
        phone: value('phone'),
        company: value('company'),
        website: value('website'),
        job_type: value('job_type'),
        message: value('notes'),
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
      setError("Something went wrong. Please call (404) 724-8709 and we'll take it from there.");
      setState('error');
      lock.current = false;
    }
  }

  if (state === 'sent') {
    return (
      <div className="flex items-center gap-3 rounded-[2px] border border-hairline border-l-2 border-l-maroon bg-paper px-4 py-3 text-[15px] text-ink">
        <Check size={20} className="text-maroon" />
        <span>Thanks — we&apos;ll be in touch today or tomorrow.</span>
      </div>
    );
  }

  const Label = ({ children }: { children: React.ReactNode }) => (
    <span className="text-[13px] font-semibold uppercase tracking-[0.08em] text-muted">{children}</span>
  );

  return (
    <form onSubmit={onSubmit} action="/api/leads" method="post" className="space-y-4">
      <input type="hidden" name="form_source" value="links" />
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block">
          <Label>Name</Label>
          <input name="name" type="text" required autoComplete="name" className={FIELD} />
        </label>
        <label className="block">
          <Label>Phone</Label>
          <input name="phone" type="tel" required autoComplete="tel" className={FIELD} />
        </label>
      </div>
      <label className="block">
        <Label>Email (optional)</Label>
        <input name="email" type="email" autoComplete="email" className={FIELD} />
      </label>
      <LeadFormFields />
      <JobTypeField
        labelClassName="text-[13px] font-semibold uppercase tracking-[0.08em] text-muted"
        selectClassName={FIELD}
      />
      <label className="block">
        <Label>What needs doing</Label>
        <textarea name="notes" rows={3} placeholder="Address, square footage, target open date" className={`${FIELD} resize-y`} />
      </label>
      {state === 'error' && (
        <p className="text-[14px] text-muted" role="alert">{error}</p>
      )}
      <button type="submit" disabled={state === 'submitting'} aria-busy={state === 'submitting'} className="btn-maroon w-full disabled:opacity-60">
        {state === 'submitting' ? 'Sending…' : 'Send it over'}
      </button>
    </form>
  );
}

export function SignupForm() {
  const [state, setState] = useState<'idle' | 'submitting' | 'sent' | 'error'>('idle');

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    setState('submitting');
    try {
      const res = await fetch('/api/links/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: fd.get('email'), company: fd.get('company') }),
      });
      if (!res.ok) throw new Error();
      setState('sent');
    } catch {
      setState('error');
    }
  }

  if (state === 'sent') {
    return (
      <div className="flex items-center gap-2 text-[15px] text-ink">
        <Check size={18} className="text-maroon" />
        You&apos;re on the list.
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-wrap gap-3">
      <input name="email" type="email" placeholder="you@company.com" required className={`${FIELD} mt-0 min-w-[200px] flex-1`} />
      <input type="text" name="company" tabIndex={-1} autoComplete="off" aria-hidden="true" className="absolute -left-[9999px] h-px w-px opacity-0" />
      <button type="submit" disabled={state === 'submitting'} className="btn-line disabled:opacity-60">
        {state === 'submitting' ? '…' : 'Subscribe'}
      </button>
      {state === 'error' && <p className="w-full text-[14px] text-muted">Could not subscribe — try again.</p>}
    </form>
  );
}
