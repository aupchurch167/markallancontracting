'use client';

import { useId } from 'react';
import { JOB_TYPES } from '@/lib/lead-attribution';

type Variant = 'light' | 'dark';

/** Optional structured project type. Blank is allowed. */
export function JobTypeField({
  variant = 'light',
  selectClassName,
  labelClassName,
}: {
  variant?: Variant;
  selectClassName?: string;
  labelClassName?: string;
}) {
  const selectId = useId();
  const labelClass =
    labelClassName ||
    (variant === 'dark'
      ? 'text-[13px] font-semibold uppercase tracking-[0.08em] text-cream-muted'
      : 'field-label');
  const selectClass =
    selectClassName ||
    (variant === 'dark'
      ? 'w-full rounded-[2px] border border-cream/15 bg-ink px-3.5 py-3 text-[15px] text-cream outline-none focus:border-rose'
      : 'field-input');

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={selectId} className={labelClass}>
        Project type
      </label>
      <select id={selectId} name="job_type" defaultValue="" className={selectClass}>
        <option value="">Select one (optional)</option>
        {JOB_TYPES.map((job) => (
          <option key={job.key} value={job.key}>
            {job.label}
          </option>
        ))}
      </select>
    </div>
  );
}
