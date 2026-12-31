// Matches what the vision model read on a cigar band against master cigars.
// Pure functions only, so ranking can be unit tested without a model call.

export type BandIdentification = {
  brand: string | null;
  productLine: string | null;
  vitola: string | null;
};

export type MatchableCigar = {
  _id: unknown;
  brand: string;
  productLine: string;
  name?: string | null;
  vitola?: string | null;
  size?: string | null;
};

export type CigarMatch<T extends MatchableCigar> = {
  cigar: T;
  score: number;
};

// A brand-only match scores 0.5; anything weaker is noise.
export const MIN_MATCH_SCORE = 0.5;

export function normalizeLabel(value: string | null | undefined): string {
  return (value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function tokens(value: string | null | undefined): string[] {
  return normalizeLabel(value).split(' ').filter(Boolean);
}

// 1 for an exact match, otherwise the share of the shorter label's words
// found in the longer one ("Padron 1964" vs "1964 Anniversary Series").
export function labelSimilarity(
  a: string | null | undefined,
  b: string | null | undefined,
): number {
  const left = normalizeLabel(a);
  const right = normalizeLabel(b);
  if (!left || !right) return 0;
  if (left === right) return 1;
  if (left.includes(right) || right.includes(left)) return 0.9;
  const leftTokens = new Set(tokens(left));
  const rightTokens = new Set(tokens(right));
  const [small, large] =
    leftTokens.size <= rightTokens.size
      ? [leftTokens, rightTokens]
      : [rightTokens, leftTokens];
  let shared = 0;
  for (const token of small) if (large.has(token)) shared++;
  return small.size ? (shared / small.size) * 0.8 : 0;
}

export function scoreCigarMatch(
  id: BandIdentification,
  cigar: MatchableCigar,
): number {
  const brand = labelSimilarity(id.brand, cigar.brand);
  // Lines are sometimes printed with the brand ("Arturo Fuente Hemingway").
  const brandAndLine = [id.brand, id.productLine].filter(Boolean).join(' ');
  const line = Math.max(
    labelSimilarity(id.productLine, cigar.productLine),
    labelSimilarity(id.productLine, cigar.name),
    // Read as brand "Liga Privada" + line "T52"; filed as line "Liga Privada T52".
    id.productLine ? labelSimilarity(brandAndLine, cigar.productLine) : 0,
  );
  const vitola = Math.max(
    labelSimilarity(id.vitola, cigar.vitola),
    labelSimilarity(id.vitola, cigar.size),
    labelSimilarity(id.vitola, cigar.name),
  );
  if (brand < 0.6) {
    // Some bands print only the line ("Liga Privada" for Drew Estate), so a
    // near-exact line match stands on its own; a loose one is another maker's.
    return line >= 0.9 ? line * 0.55 + vitola * 0.1 : 0;
  }
  return brand * 0.5 + line * 0.4 + vitola * 0.1;
}

export function rankCigarMatches<T extends MatchableCigar>(
  id: BandIdentification,
  cigars: T[],
  limit = 5,
): CigarMatch<T>[] {
  return cigars
    .map((cigar) => ({ cigar, score: scoreCigarMatch(id, cigar) }))
    .filter((match) => match.score >= MIN_MATCH_SCORE)
    .sort(
      (a, b) =>
        b.score - a.score ||
        String(a.cigar._id).localeCompare(String(b.cigar._id)),
    )
    .slice(0, limit)
    .map((match) => ({ ...match, score: Math.round(match.score * 100) / 100 }));
}
