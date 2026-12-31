import { ConsumerCatalogService } from './consumer-catalog.service';
import { CatalogQueryDto } from './dto/catalog-query.dto';

// Values as stored in the live master database.
const countries = [
  'Nicaragua',
  'Dominican Republic',
  'Honduras',
  'Cuba',
  'Dominican Republic / Nicaragua',
];
const wrappers = [
  'Connecticut Shade',
  'Ecuadorian Connecticut',
  'Connecticut Broadleaf Maduro',
  'Ecuadorian Habano',
  'Nicaraguan Sun Grown',
];

async function filterFor(query: Partial<CatalogQueryDto>) {
  const service = new ConsumerCatalogService(
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
  );
  const dto = Object.assign(new CatalogQueryDto(), query);
  const { filter } = await (
    service as unknown as {
      buildCatalogFilter: (
        q: CatalogQueryDto,
      ) => Promise<{ filter: Record<string, RegExp> }>;
    }
  ).buildCatalogFilter(dto);
  return filter;
}

describe('catalog origin and wrapper filters', () => {
  it('matches every country containing the selected origin', async () => {
    const { country } = await filterFor({ origin: 'Nicaragua' });
    expect(countries.filter((value) => country.test(value))).toEqual([
      'Nicaragua',
      'Dominican Republic / Nicaragua',
    ]);
  });

  it('matches multi-word origins', async () => {
    const { country } = await filterFor({ origin: 'Dominican Republic' });
    expect(countries.filter((value) => country.test(value))).toEqual([
      'Dominican Republic',
      'Dominican Republic / Nicaragua',
    ]);
  });

  it('matches Connecticut wrappers of every kind', async () => {
    const { wrapper } = await filterFor({ wrapper: 'Connecticut' });
    expect(wrappers.filter((value) => wrapper.test(value))).toEqual([
      'Connecticut Shade',
      'Ecuadorian Connecticut',
      'Connecticut Broadleaf Maduro',
    ]);
  });

  it('matches whole words only', async () => {
    const { country } = await filterFor({ origin: 'Nicaragu' });
    expect(countries.some((value) => country.test(value))).toBe(false);
  });

  it('escapes regex characters in user input', async () => {
    const { country } = await filterFor({ origin: 'Cuba.*' });
    expect(countries.some((value) => country.test(value))).toBe(false);
  });

  it('keeps brand and strength as exact matches', async () => {
    const filter = await filterFor({ brand: 'Padron', strength: 'full' });
    expect(filter.brand.test('Padron')).toBe(true);
    expect(filter.brand.test('Padron Family Reserve')).toBe(false);
    expect(filter.strength.test('medium-full')).toBe(false);
  });
});
