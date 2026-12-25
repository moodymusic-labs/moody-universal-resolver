// ISO 3901:2019 International Standard Recording Code (ISRC) validation & normalization.
// Canonical unhyphenated format: CC XXX YY NNNNN (12 chars).

const CANONICAL_ISRC_RE = /^[A-Z]{2}[A-Z0-9]{3}\d{2}\d{5}$/;
const FLEXIBLE_ISRC_RE = /^[A-Z]{2}-?[A-Z0-9]{3}-?\d{2}-?\d{5}$/;

export function normalizeIsrc(raw) {
  if (raw === null || raw === undefined) return null;
  const trimmed = String(raw).trim().toUpperCase();
  if (!trimmed) return null;
  if (!FLEXIBLE_ISRC_RE.test(trimmed)) return null;
  const compact = trimmed.replace(/-/g, '');
  return CANONICAL_ISRC_RE.test(compact) ? compact : null;
}

export function isValidIsrc(raw) {
  return normalizeIsrc(raw) !== null;
}

export function formatIsrc(raw) {
  const clean = normalizeIsrc(raw);
  if (!clean) return null;
  return `${clean.slice(0, 2)}-${clean.slice(2, 5)}-${clean.slice(5, 7)}-${clean.slice(7, 12)}`;
}
