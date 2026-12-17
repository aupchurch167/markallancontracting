/** Shared normalization for lead forms, Coach payloads, and enhanced-conversion user_data. */

export function normalizeEmail(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.trim().toLowerCase().slice(0, 200);
}

export function isEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

/**
 * US numbers become +1XXXXXXXXXX. Numbers that already include a country code
 * stay E.164. Anything we can't place confidently is blank so GA4 doesn't get
 * a malformed phone on the conversion.
 */
export function toE164(value: unknown): string {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed) return '';
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith('1')) return `+${digits}`;
  if (trimmed.startsWith('+') && digits.length >= 8 && digits.length <= 15) return `+${digits}`;
  return '';
}

export function splitPersonName(name: string): { first: string; last: string } {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { first: '', last: '' };
  if (parts.length === 1) return { first: parts[0].slice(0, 80), last: '' };
  return { first: parts[0].slice(0, 80), last: parts.slice(1).join(' ').slice(0, 80) };
}
