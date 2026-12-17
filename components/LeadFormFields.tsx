'use client';

import { useEffect, useId } from 'react';
import { captureFirstTouch } from '@/lib/first-touch';
import { ATTRIBUTION_FIELDS, HEARD_ABOUT_FIELD, LEAD_SOURCES, labelFor } from '@/lib/lead-attribution';

type Variant = 'light' | 'dark';

/**
 * Required "How did you hear about us?" control, hidden attribution fields,
 * and a honeypot (`website`) that real visitors never fill.
 */
export function LeadFormFields({ variant = 'light' }: { variant?: Variant }) {
  const selectId = useId();

  useEffect(() => {
    const select = document.getElementById(selectId);
    const form = select?.closest('form');
    if (!form || !select) return;

    const apply = () => {
      const touch = captureFirstTouch();
      for (const field of ATTRIBUTION_FIELDS) {
        const input = form.elements.namedItem(field.key);
        if (!(input instanceof HTMLInputElement)) continue;
        if (field.key === 'submitted_from') input.value = window.location.href;
        else input.value = touch[field.key];
      }
      const heard = form.elements.namedItem(HEARD_ABOUT_FIELD);
      const source = form.elements.namedItem('leadSource');
      if (heard instanceof HTMLInputElement && source instanceof HTMLSelectElement) {
        heard.value = labelFor(source.value);
      }
    };

    apply();
    select.addEventListener('change', apply);
    return () => select.removeEventListener('change', apply);
  }, [selectId]);

  const labelClass =
    variant === 'dark'
      ? 'text-[13px] font-semibold uppercase tracking-[0.08em] text-cream-muted'
      : 'field-label';
  const selectClass =
    variant === 'dark'
      ? 'w-full rounded-[2px] border border-cream/15 bg-ink px-3.5 py-3 text-[15px] text-cream outline-none focus:border-rose'
      : 'field-input';

  return (
    <div className="relative flex flex-col gap-1.5">
      <label htmlFor={selectId} className={labelClass}>
        How did you hear about us?
      </label>
      <select
        id={selectId}
        name="leadSource"
        required
        defaultValue=""
        aria-required="true"
        autoComplete="off"
        className={selectClass}
      >
        <option value="" disabled>
          Select one
        </option>
        {LEAD_SOURCES.map((source) => (
          <option key={source.key} value={source.key}>
            {source.label}
          </option>
        ))}
      </select>
      <input type="hidden" name={HEARD_ABOUT_FIELD} defaultValue="" />
      {ATTRIBUTION_FIELDS.map((field) => (
        <input key={field.key} type="hidden" name={field.key} defaultValue="" />
      ))}
      <input
        type="text"
        name="website"
        tabIndex={-1}
        autoComplete="off"
        aria-hidden="true"
        defaultValue=""
        className="pointer-events-none absolute h-px w-px overflow-hidden opacity-0"
        style={{ clipPath: 'inset(50%)' }}
      />
    </div>
  );
}
