import { foldHinglishPhonetics, normalizeText } from '../normalizers/hinglish.js';

export function buildTrigrams(text) {
  const norm = normalizeText(text);
  if (!norm) return new Set();
  const padded = `  ${norm} `;
  const set = new Set();
  for (let i = 0; i <= padded.length - 3; i += 1) {
    set.add(padded.slice(i, i + 3));
  }
  return set;
}

export function trigramJaccard(aRaw, bRaw) {
  const ga = buildTrigrams(aRaw);
  const gb = buildTrigrams(bRaw);
  if (ga.size === 0 || gb.size === 0) return 0;
  let shared = 0;
  for (const g of ga) {
    if (gb.has(g)) shared += 1;
  }
  return shared / (ga.size + gb.size - shared);
}

export function damerauLevenshtein(aRaw, bRaw, maxDist = 4) {
  const a = String(aRaw || '');
  const b = String(bRaw || '');
  if (a === b) return 0;
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > maxDist) return maxDist + 1;
  if (la === 0) return lb;
  if (lb === 0) return la;

  const prev2 = new Int32Array(lb + 1);
  const prev1 = new Int32Array(lb + 1);
  const curr = new Int32Array(lb + 1);
  for (let j = 0; j <= lb; j += 1) prev1[j] = j;

  for (let i = 1; i <= la; i += 1) {
    curr[0] = i;
    let rowMin = curr[0];
    const ai = a.charCodeAt(i - 1);
    for (let j = 1; j <= lb; j += 1) {
      const cost = ai === b.charCodeAt(j - 1) ? 0 : 1;
      let val = Math.min(prev1[j] + 1, curr[j - 1] + 1, prev1[j - 1] + cost);
      if (i > 1 && j > 1 && ai === b.charCodeAt(j - 2) && a.charCodeAt(i - 2) === b.charCodeAt(j - 1)) {
        val = Math.min(val, prev2[j - 2] + 1);
      }
      curr[j] = val;
      if (val < rowMin) rowMin = val;
    }
    if (rowMin > maxDist) return maxDist + 1;
    prev2.set(prev1);
    prev1.set(curr);
  }
  return prev1[lb];
}

export function scoreStringSimilarity(aRaw, bRaw) {
  const a = normalizeText(aRaw);
  const b = normalizeText(bRaw);
  if (!a || !b) return 0;
  if (a === b) return 1.0;

  const tri = trigramJaccard(a, b);
  const maxLen = Math.max(a.length, b.length);
  const maxDist = Math.min(6, Math.max(2, Math.floor(maxLen * 0.35)));
  const dist = damerauLevenshtein(a, b, maxDist);
  const editRatio = dist <= maxDist ? 1 - dist / maxLen : 0;

  const aTokens = new Set(a.split(' ').filter(Boolean));
  const bTokens = new Set(b.split(' ').filter(Boolean));
  let inter = 0;
  for (const t of aTokens) {
    if (bTokens.has(t)) inter += 1;
  }
  const tokenJaccard = aTokens.size && bTokens.size ? inter / (aTokens.size + bTokens.size - inter) : 0;
  const direct = Math.max(tri, editRatio, tokenJaccard * 0.95, (tri + editRatio) / 2);

  // Secondary Hinglish phonetic score capped slightly below exact literal match so exact always wins
  const fa = foldHinglishPhonetics(a);
  const fb = foldHinglishPhonetics(b);
  if (fa && fb && fa === fb) {
    return Math.max(direct, 0.92);
  }
  const foldTri = fa && fb ? trigramJaccard(fa, fb) * 0.88 : 0;
  return Math.min(1, Math.max(direct, foldTri));
}

export function scoreArtistOverlap(sourceArtists = [], candidateArtists = []) {
  const src = sourceArtists.map(normalizeText).filter(Boolean);
  const cand = candidateArtists.map(normalizeText).filter(Boolean);
  if (src.length === 0 || cand.length === 0) return 0;

  let matched = 0;
  for (const sa of src) {
    let best = 0;
    for (const ca of cand) {
      if (sa === ca) {
        best = 1.0;
        break;
      }
      best = Math.max(best, scoreStringSimilarity(sa, ca));
    }
    matched += best;
  }
  // Weight recall of source artists heavily while lightly rewarding exact set tightness
  const recall = matched / src.length;
  const lead = scoreStringSimilarity(src[0], cand[0]);
  return Math.min(1, Math.max(recall, recall * 0.75 + lead * 0.25));
}
