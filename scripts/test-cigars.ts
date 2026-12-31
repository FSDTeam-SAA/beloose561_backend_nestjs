// TEST ONLY: adds extra demo cigars (real products, web images) to the master
// database so the catalog looks full while the client prepares his own data.
// Every row is marked testData: true; --remove deletes exactly those rows.
// Usage: npm run cigars:test -- --apply | --remove [--dry-run]
import 'reflect-metadata';
import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import mongoose from 'mongoose';
import {
  MasterDatabase,
  MasterDatabaseSchema,
} from '../src/app/module/master-database/entities/master-database.entity';

dotenv.config({ path: path.join(process.cwd(), '.env') });

type TestCigar = {
  brand: string;
  productLine: string;
  name: string;
  manufacturer?: string;
  country?: string;
  strength?: string;
  wrapper?: string;
  binder?: string;
  filler?: string[];
  length?: string;
  ringGauge?: number;
  vitola?: string;
  flavorNotes?: string[];
  description?: string;
  whyYoullLikeThis?: string;
  estimatedSmokingTime?: string;
  pairingSuggestions?: string[];
  suggestedRetailPriceEach?: number;
  image: string;
};

// UPCs 712345001001.. are reserved for test cigars.
const upcFor = (index: number) =>
  `712345001${String(index + 1).padStart(3, '0')}`;

async function main() {
  const apply = process.argv.includes('--apply');
  const remove = process.argv.includes('--remove');
  const dryRun = process.argv.includes('--dry-run');
  if (apply === remove) throw new Error('Pass --apply or --remove.');
  if (!process.env.MONGO_URI) throw new Error('MONGO_URI is required.');
  await mongoose.connect(process.env.MONGO_URI);
  const Master = mongoose.model(MasterDatabase.name, MasterDatabaseSchema);

  if (remove) {
    const count = await Master.countDocuments({ testData: true });
    if (!dryRun) await Master.collection.deleteMany({ testData: true });
    console.log(`Removed ${count} test cigar(s)${dryRun ? ' (dry run)' : ''}.`);
    await mongoose.disconnect();
    return;
  }

  const file = path.join(process.cwd(), 'scripts/data/test-cigars.json');
  const rows = JSON.parse(fs.readFileSync(file, 'utf8')) as TestCigar[];
  let added = 0;
  let updated = 0;
  for (const [index, row] of rows.entries()) {
    const upc = upcFor(index);
    const price = row.suggestedRetailPriceEach ?? 12;
    const doc = {
      brand: row.brand,
      productLine: row.productLine,
      name: row.name,
      manufacturer: row.manufacturer,
      country: row.country,
      vitola: row.vitola,
      strength: row.strength,
      wrapper: row.wrapper,
      binder: row.binder,
      filler: row.filler ?? [],
      length: row.length,
      ringGauge: row.ringGauge,
      size:
        row.length && row.ringGauge
          ? `${row.length} x ${row.ringGauge}`
          : undefined,
      flavorNotes: row.flavorNotes ?? [],
      description: row.description,
      whyYoullLikeThis: row.whyYoullLikeThis,
      estimatedSmokingTime: row.estimatedSmokingTime,
      pairingSuggestions: row.pairingSuggestions ?? [],
      suggestedRetailPriceEach: price,
      suggestedRetailPricePerBox: Math.round(price * 20),
      image: row.image,
      thumbnail: row.image,
      available: true,
      status: 'active',
      upcCodes: [upc],
      testData: true,
    };
    const existing = await Master.collection.findOne({ upcCodes: upc });
    if (existing) updated++;
    else added++;
    if (!dryRun) {
      await Master.collection.updateOne(
        { upcCodes: upc },
        {
          $set: doc,
          $setOnInsert: { createdAt: new Date() },
          $currentDate: { updatedAt: true },
        },
        { upsert: true },
      );
    }
  }
  console.log(
    `Test cigars: ${added} added, ${updated} updated (${rows.length} in file)${dryRun ? ' (dry run)' : ''}.`,
  );
  await mongoose.disconnect();
}

main().catch(async (error) => {
  console.error(error);
  await mongoose.disconnect();
  process.exit(1);
});
