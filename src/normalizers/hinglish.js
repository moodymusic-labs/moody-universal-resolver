// Common Romanized Hindi (Hinglish) phonetic folding for resilient cross-catalog matching
// (e.g. "apna bna le" <-> "apna bana le", "chana mereya" <-> "channa mereya", "kesaria" <-> "kesariya").

const WORD_ALIASES = Object.freeze({
  bna: 'bana',
  bnae: 'banae',
  mre: 'mere',
  tra: 'tera',
  tujh: 'tujhe',
  tumhe: 'tumhein',
  pyar: 'pyaar',
  pyaar: 'pyar',
  mohabat: 'mohabbat',
  ishq: 'isk',
  shreya: 'sreya',
  arijit: 'arjit',
  channa: 'chana',
  kesariya: 'kesaria',
  kesaria: 'kesaria',
  kabhi: 'kabi',
  zara: 'jara',
  zindagi: 'jindagi',
  khuda: 'kuda',
  khaab: 'khab',
  khwaab: 'khab',
});

export function normalizeText(raw) {
  return String(raw ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function foldHinglishPhonetics(raw) {
  const base = normalizeText(raw);
  if (!base) return '';
  const aliased = base
    .split(' ')
    .filter(Boolean)
    .map((w) => WORD_ALIASES[w] || w)
    .join(' ');
  return aliased
    .replace(/aa+/g, 'a')
    .replace(/(?:ee|ii)+/g, 'i')
    .replace(/(?:oo|uu)+/g, 'u')
    .replace(/ph/g, 'f')
    .replace(/sh/g, 's')
    .replace(/bh/g, 'b')
    .replace(/gh/g, 'g')
    .replace(/kh/g, 'k')
    .replace(/th/g, 't')
    .replace(/dh/g, 'd')
    .replace(/chh/g, 'ch')
    .replace(/([a-z])\1+/g, '$1')
    .trim();
}
