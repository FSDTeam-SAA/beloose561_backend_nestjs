/**
 * Replaces the random picsum.photos placeholders in the master cigar
 * database with real (generic) cigar photos, so the test catalog no longer
 * shows cameras and landscapes. Only placeholder URLs are touched; real
 * images uploaded later are never overwritten.
 *
 * Photos are from Unsplash under the Unsplash License (free for commercial
 * use, no attribution required). They are representative, not the exact
 * product: real product photos should come from the client or distributors.
 *
 *   npm run images:replace-placeholders [-- --dry-run]
 */
import 'reflect-metadata';
import dotenv from 'dotenv';
import path from 'path';
import mongoose from 'mongoose';

dotenv.config({ path: path.join(process.cwd(), '.env') });

const photo = (id: string) => `https://images.unsplash.com/photo-${id}`;
// unsplash.com/photos/ZWxKxRcxaas, tVJ_69NIO5E, rGPCfp1PyG4
const GENERIC = [
  photo('1749842839766-8b71630a627d'),
  photo('1777341485961-cbdf6db1a887'),
  photo('1778548646491-8afb9849e1df'),
];
// unsplash.com/photos/mi-UJyVlPq8: the bands read "Cohiba".
const COHIBA = photo('1777880015670-c82610e59233');

const sized = (url: string, w: number, h: number) =>
  `${url}?auto=format&fit=crop&w=${w}&h=${h}&q=80`;

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  if (!process.env.MONGO_URI) throw new Error('MONGO_URI is required.');
  await mongoose.connect(process.env.MONGO_URI);
  const cigars = mongoose.connection.collection('masterdatabases');
  const placeholder = /picsum\.photos/;
  const docs = await cigars
    .find({ $or: [{ image: placeholder }, { thumbnail: placeholder }] })
    .project({ name: 1, brand: 1 })
    .sort({ _id: 1 })
    .toArray();

  let i = 0;
  for (const doc of docs) {
    const base = /cohiba/i.test(String(doc.brand ?? ''))
      ? COHIBA
      : GENERIC[i++ % GENERIC.length];
    if (!dryRun) {
      await cigars.updateOne(
        { _id: doc._id },
        {
          $set: {
            image: sized(base, 800, 600),
            thumbnail: sized(base, 200, 200),
          },
        },
      );
    }
  }
  console.log(
    `${dryRun ? 'Would replace' : 'Replaced'} placeholder images on ${docs.length} cigars.`,
  );
}

main()
  .then(() => mongoose.disconnect())
  .catch(async (error) => {
    console.error(error);
    process.exitCode = 1;
    await mongoose.disconnect();
  });
