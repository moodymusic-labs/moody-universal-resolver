// Video/upload noise stripping vs. strictly preserved edition/version qualifiers.
// Distinct recordings (remix, slowed, reverb, acoustic, live, instrumental, radio edit, clean/explicit)
// must NEVER silently merge onto the original studio track.

const UPLOAD_NOISE_PATTERNS = [
  /[\(\[]\s*(?:official\s+)?(?:music\s+)?video(?:\s+song)?\s*[\)\]]/gi,
  /[\(\[]\s*(?:official\s+)?audio\s*[\)\]]/gi,
  /[\(\[]\s*(?:official\s+)?lyric(?:al|s)?(?:\s+video)?\s*[\)\]]/gi,
  /[\(\[]\s*visualizer\s*[\)\]]/gi,
  /[\(\[]\s*(?:4k|8k|hd|uhd|hq|full\s+song|full\s+video|video\s+song|mv|teaser|promo)\s*[\)\]]/gi,
  /[\(\[]\s*(?:official\s+)?mv\s*[\)\]]/gi,
];

const FEAT_RE = /\s*(?:[\(\[])?\b(?:feat\.?|ft\.?|featuring)\s+([^()\[\]|—–-]+?)(?:[\)\]]|(?=\s+[—–-]\s+|$|\|))/gi;
const FROM_FILM_RE = /\(\s*from\s+"[^"]+"\s*\)|\[\s*from\s+"[^"]+"\s*\]/gi;
const CHANNEL_NOISE_RE = /\s*-\s*topic\s*$/i;
const VEVO_SUFFIX_RE = /vevo$/i;
const LABEL_PIPE_RE = /\s*\|\s*(?:t-?series|sony\s*music(?:\s*india)?|zee\s*music(?:\s*company)?|saregama|tips(?:\s*official)?|yrf|yash\s*raj\s*films|speed\s*records|universal\s*music(?:\s*india)?|warner\s*music)\b.*$/i;

const QUALIFIER_RULES = [
  { key: 'remix', re: /\b(?:remix|mix|mashup)\b/i },
  { key: 'slowed', re: /\bslowed\b/i },
  { key: 'reverb', re: /\breverb\b/i },
  { key: 'lofi', re: /\blo[\s-]?fi\b/i },
  { key: 'sped_up', re: /\bsped[\s-]?up|nightcore\b/i },
  { key: 'acoustic', re: /\bacoustic\b/i },
  { key: 'live', re: /\blive(?:\s+at|\s+from|\s+session|\s+version)?\b/i },
  { key: 'instrumental', re: /\binstrumental|karaoke\b/i },
  { key: 'unplugged', re: /\bunplugged\b/i },
  { key: 'reprise', re: /\breprise\b/i },
  { key: 'radio_edit', re: /\bradio\s+edit\b/i },
  { key: 'extended', re: /\bextended(?:\s+mix|\s+version)?\b/i },
  { key: 'remastered', re: /\bremaster(?:ed)?(?:\s+\d{4})?\b/i },
  { key: 'cover', re: /\bcover\b/i },
  { key: 'female_version', re: /\bfemale(?:\s+version)?\b/i },
  { key: 'male_version', re: /\bmale(?:\s+version)?\b/i },
  { key: 'clean', re: /\bclean(?:\s+version|\s+edit)?\b/i },
  { key: 'explicit', re: /\bexplicit\b/i },
];

export function extractVersionQualifiers(rawTitle) {
  const text = String(rawTitle ?? '');
  const found = new Set();
  for (const rule of QUALIFIER_RULES) {
    if (rule.re.test(text)) found.add(rule.key);
  }
  return [...found].sort();
}

export function cleanArtistName(raw) {
  return String(raw ?? '')
    .trim()
    .replace(CHANNEL_NOISE_RE, '')
    .replace(VEVO_SUFFIX_RE, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function splitArtistList(raw) {
  if (Array.isArray(raw)) {
    return raw.flatMap((entry) => splitArtistList(entry));
  }
  const text = String(raw ?? '').trim();
  if (!text) return [];
  const parts = text
    .split(/\s*(?:;|,|&|\b(?:featuring|feat|ft)\b\.?|\bx\b|×)\s*/i)
    .map(cleanArtistName)
    .filter(Boolean);
  return [...new Set(parts)];
}

export function parseTitleAndArtists(rawTitle, rawArtists = [], { channelTitle = null } = {}) {
  let title = String(rawTitle ?? '').trim();
  const extractedArtists = [];
  const isTopicChannel = Boolean(channelTitle && CHANNEL_NOISE_RE.test(String(channelTitle)));

  // Preserve qualifiers BEFORE destructive pipe or feat splitting ("Song | Live", "Song feat. X - Remix")
  const qualifiers = extractVersionQualifiers(title);

  // Strip known trailing label pipes first ("Title | Artist | T-Series")
  title = title.replace(LABEL_PIPE_RE, '').trim();

  // If YouTube-style pipe segments remain ("Title | Artist ft. X"), move trailing non-parenthetical artist hint
  if (title.includes('|')) {
    const segments = title.split('|').map((s) => s.trim()).filter(Boolean);
    if (segments.length >= 2) {
      title = segments[0];
      if (!rawArtists || (Array.isArray(rawArtists) && rawArtists.length === 0)) {
        extractedArtists.push(...splitArtistList(segments[1]));
      }
    }
  }

  // Extract featured artists before stripping visual noise
  title = title.replace(FEAT_RE, (_m, featGroup) => {
    extractedArtists.push(...splitArtistList(featGroup));
    return ' ';
  });

  // Strip only pure upload/video noise tags
  for (const re of UPLOAD_NOISE_PATTERNS) {
    title = title.replace(re, ' ');
  }

  // Handle "Artist - Title" format when no explicit artists were supplied
  const suppliedArtists = splitArtistList(rawArtists);
  if (suppliedArtists.length === 0 && extractedArtists.length === 0 && !isTopicChannel) {
    const dashMatch = title.match(/^([^—–-]+?)\s+[—–-]\s+(.+)$/);
    if (dashMatch && dashMatch[1].trim().length >= 2 && dashMatch[2].trim().length >= 1) {
      extractedArtists.push(...splitArtistList(dashMatch[1]));
      title = dashMatch[2].trim();
    }
  }

  // Core title strips film tag "(From "...")" and collapses spacing for matching, keeping qualifiers separate
  const displayTitle = title.replace(/\s+/g, ' ').trim();
  const coreTitle = displayTitle
    .replace(FROM_FILM_RE, ' ')
    .replace(/\([^)]*\)/g, (m) => (extractVersionQualifiers(m).length > 0 ? m : ' '))
    .replace(/\[[^\]]*\]/g, (m) => (extractVersionQualifiers(m).length > 0 ? m : ' '))
    .replace(/\s+/g, ' ')
    .trim();

  const channelArtists =
    suppliedArtists.length === 0 && channelTitle ? splitArtistList(cleanArtistName(channelTitle)) : [];

  const artists = [...new Set([...suppliedArtists, ...extractedArtists, ...channelArtists])];

  return {
    title: displayTitle,
    coreTitle: coreTitle || displayTitle,
    artists,
    qualifiers,
    isTopicChannel,
  };
}
