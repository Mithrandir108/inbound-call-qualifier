// E.164 normalization. Deterministic, no model involved.
export function toE164(raw) {
  if (typeof raw !== 'string') return null;
  const digits = raw.replace(/[^\d+]/g, '');
  return /^\+\d{8,15}$/.test(digits) ? digits : null;
}
