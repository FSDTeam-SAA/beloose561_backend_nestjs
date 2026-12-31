/**
 * TEST ONLY. Sets product photos found on retailer sites onto the test
 * cigars (matched by UPC from scripts/data/test-cigar-images.json) so the
 * client can evaluate the app with realistic images. These photos belong to
 * their owners: remove them before launch, when the client loads the real
 * catalog and images.
 *
 *   npm run images:test -- --apply     set the test photos
 *   npm run images:test -- --remove    take every test photo off again
 *
 * Applied documents are marked imageSource: 'test-web', and --remove only
 * touches those, restoring the image they had before.
 */
import 'reflect-metadata';
import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import mongoose from 'mongoose';

dotenv.config({ path: path.join(process.cwd(), '.env') });

type Entry = { upc: string; url: string };
const MAP_FILE = path.join(__dirname, 'data', 'test-cigar-images.json');

async function main() {
  const apply = process.argv.includes('--apply');
  const remove = process.argv.includes('--remove');
  if (apply === remove)
    throw new Error('Pass exactly one of --apply or --remove.');
  if (!process.env.MONGO_URI) throw new Error('MONGO_URI is required.');
  await mongoose.connect(process.env.MONGO_URI);
  const cigars = mongoose.connection.collection('masterdatabases');

  if (remove) {
    const marked = await cigars.find({ imageSource: 'test-web' }).toArray();
    for (const doc of marked) {
      await cigars.updateOne(
        { _id: doc._id },
        {
          $set: {
            image: doc.imageBeforeTest?.image ?? '',
            thumbnail: doc.imageBeforeTest?.thumbnail ?? '',
          },
          $unset: { imageSource: '', imageBeforeTest: '' },
        },
      );
    }
    console.log(`Removed test photos from ${marked.length} cigars.`);
    return;
  }

  const entries = (
    JSON.parse(fs.readFileSync(MAP_FILE, 'utf8')) as Entry[]
  ).filter((e) => e.upc && e.url);
  let updated = 0;
  for (const { upc, url } of entries) {
    const doc = await cigars.findOne({ upcCodes: upc });
    if (!doc) continue;
    const backup =
      doc.imageSource === 'test-web'
        ? doc.imageBeforeTest
        : { image: doc.image ?? '', thumbnail: doc.thumbnail ?? '' };
    await cigars.updateOne(
      { _id: doc._id },
      {
        $set: {
          image: url,
          thumbnail: url,
          imageSource: 'test-web',
          imageBeforeTest: backup,
        },
      },
    );
    updated++;
  }
  console.log(`Applied test photos to ${updated} of ${entries.length} cigars.`);
}

main()
  .then(() => mongoose.disconnect())
  .catch(async (error) => {
    console.error(error);
    process.exitCode = 1;
    await mongoose.disconnect();
  });
