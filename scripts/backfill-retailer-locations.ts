// Adds GPS coordinates to stores that have none, from their street address.
// Usage: npm run backfill:retailer-locations [-- --dry-run]
import 'reflect-metadata';
import dotenv from 'dotenv';
import path from 'path';
import mongoose from 'mongoose';
import {
  Retailer,
  RetailerSchema,
} from '../src/app/module/retailer/entities/retailer.entity';
import { geocodeAddress } from '../src/app/helpers/geocode';

dotenv.config({ path: path.join(process.cwd(), '.env') });

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  if (!process.env.MONGO_URI) throw new Error('MONGO_URI is not set');
  await mongoose.connect(process.env.MONGO_URI);
  const RetailerModel = mongoose.model(Retailer.name, RetailerSchema);
  const missing = await RetailerModel.find({
    $or: [{ location: { $exists: false } }, { location: null }],
  });
  console.log(`${missing.length} store(s) without coordinates`);
  let located = 0;
  for (const retailer of missing) {
    const point = await geocodeAddress(retailer.address, retailer.city);
    const label = `${retailer.storeName} (${retailer.address}, ${retailer.city})`;
    if (!point) {
      console.log(`  not found: ${label}`);
    } else {
      located++;
      console.log(`  ${point.latitude}, ${point.longitude}: ${label}`);
      if (!dryRun) {
        await RetailerModel.updateOne(
          { _id: retailer._id },
          {
            $set: {
              location: {
                type: 'Point',
                coordinates: [point.longitude, point.latitude],
              },
            },
          },
        );
      }
    }
    // Nominatim allows one request per second.
    await new Promise((resolve) => setTimeout(resolve, 1100));
  }
  console.log(
    `${located}/${missing.length} located${dryRun ? ' (dry run, nothing saved)' : ''}`,
  );
  await mongoose.disconnect();
}

main().catch(async (error) => {
  console.error(error);
  await mongoose.disconnect();
  process.exit(1);
});
