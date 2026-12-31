import {
  labelSimilarity,
  normalizeLabel,
  rankCigarMatches,
  MatchableCigar,
} from './cigar-matcher';

// Shapes copied from the live master database.
const catalog: MatchableCigar[] = [
  [
    'm1',
    'Montecristo',
    'Classic',
    'Montecristo No. 2',
    'Torpedo',
    '6.125 x 52',
  ],
  [
    'm2',
    'Montecristo',
    'White Series',
    'Montecristo White Churchill',
    'Churchill',
    '7 x 54',
  ],
  [
    'p1',
    'Padron',
    '1926 Series',
    'Padron 1926 Series No. 9',
    'Robusto',
    '5.25 x 56',
  ],
  [
    'p2',
    'Padron',
    '1964 Anniversary Series',
    'Padron 1964 Anniversary Exclusivo',
    'Robusto',
    '5.5 x 50',
  ],
  [
    'd1',
    'Drew Estate',
    'Liga Privada T52',
    'Liga Privada T52 Toro',
    'Toro',
    '6 x 52',
  ],
  [
    'r1',
    'RoMa Craft Tobac',
    'CroMagnon',
    'RoMa Craft CroMagnon Anthropoid',
    'Robusto Extra',
    '5.5 x 54',
  ],
  [
    'y1',
    'Romeo y Julieta',
    '1875',
    'Romeo y Julieta 1875 Churchill',
    'Churchill',
    '7 x 50',
  ],
  [
    'f1',
    'My Father',
    'The Judge',
    'My Father The Judge Grand Robusto',
    'Robusto Gordo',
    '5 x 60',
  ],
].map(([_id, brand, productLine, name, vitola, size]) => ({
  _id,
  brand,
  productLine,
  name,
  vitola,
  size,
}));

const ids = (matches: { cigar: MatchableCigar }[]) =>
  matches.map((match) => match.cigar._id);

describe('cigar matcher', () => {
  it('normalizes accents, case and punctuation', () => {
    expect(normalizeLabel('Padrón 1964 — Anniversary!')).toBe(
      'padron 1964 anniversary',
    );
    expect(normalizeLabel('A&B')).toBe('a and b');
    expect(normalizeLabel(null)).toBe('');
  });

  it('scores exact, contained and partial labels', () => {
    expect(labelSimilarity('Padron', 'PADRÓN')).toBe(1);
    expect(labelSimilarity('RoMa Craft', 'RoMa Craft Tobac')).toBe(0.9);
    expect(labelSimilarity('1964 Anniversary', '1964 Anniversary Series')).toBe(
      0.9,
    );
    expect(labelSimilarity('Padron', '')).toBe(0);
    expect(labelSimilarity('Oliva', 'Padron')).toBe(0);
  });

  it('puts the exact brand and line first', () => {
    const matches = rankCigarMatches(
      { brand: 'Padrón', productLine: '1964 Anniversary', vitola: 'Exclusivo' },
      catalog,
    );
    expect(ids(matches)[0]).toBe('p2');
    expect(matches[0].score).toBeGreaterThanOrEqual(0.85);
    // Same brand, other line, is still offered but ranked lower.
    expect(ids(matches)).toContain('p1');
    expect(matches[1].score).toBeLessThan(matches[0].score);
  });

  it('matches a band that prints only the product line', () => {
    const matches = rankCigarMatches(
      { brand: 'Liga Privada', productLine: 'T52', vitola: null },
      catalog,
    );
    expect(ids(matches)).toEqual(['d1']);
    const lineOnly = rankCigarMatches(
      { brand: null, productLine: 'Liga Privada T52', vitola: 'Toro' },
      catalog,
    );
    expect(ids(lineOnly)).toEqual(['d1']);
  });

  it('uses the vitola to separate lines of one brand', () => {
    const matches = rankCigarMatches(
      { brand: 'Montecristo', productLine: null, vitola: 'No. 2' },
      catalog,
    );
    expect(ids(matches)).toEqual(['m1', 'm2']);
  });

  it('accepts shortened brand names', () => {
    const matches = rankCigarMatches(
      { brand: 'RoMa Craft', productLine: 'CroMagnon', vitola: null },
      catalog,
    );
    expect(ids(matches)[0]).toBe('r1');
  });

  it('returns nothing for an unknown cigar', () => {
    expect(
      rankCigarMatches(
        { brand: 'Unknown Maker', productLine: 'Reserva', vitola: 'Toro' },
        catalog,
      ),
    ).toEqual([]);
    expect(
      rankCigarMatches(
        { brand: null, productLine: null, vitola: null },
        catalog,
      ),
    ).toEqual([]);
  });

  it('does not match a similar line from another maker', () => {
    // "Classic" is Montecristo's line; another brand's "Classic" must not hit.
    expect(
      rankCigarMatches(
        { brand: 'Macanudo', productLine: 'Café Classic', vitola: null },
        catalog,
      ),
    ).toEqual([]);
  });

  it('limits and orders results deterministically', () => {
    const matches = rankCigarMatches(
      { brand: 'Montecristo', productLine: null, vitola: null },
      catalog,
      1,
    );
    expect(ids(matches)).toEqual(['m1']);
  });
});
