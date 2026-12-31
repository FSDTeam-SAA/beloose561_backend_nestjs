// TEST ONLY: gives stores with fake or out-of-area addresses a real South
// Florida address so every store shows on the map. The original address is
// kept in addressBeforeDemo and restored by --remove.
// Usage: npm run demo:addresses [-- --dry-run | --remove]
import 'reflect-metadata';
import dotenv from 'dotenv';
import path from 'path';
import mongoose from 'mongoose';
import {
  Retailer,
  RetailerSchema,
} from '../src/app/module/retailer/entities/retailer.entity';

dotenv.config({ path: path.join(process.cwd(), '.env') });

// Public shopping plazas / streets in Palm Beach and Broward counties.
const ADDRESSES = [
  {
    address: '10300 W Forest Hill Blvd',
    city: 'Wellington',
    state: 'FL',
    zipCode: '33414',
    lat: 26.6466,
    lng: -80.2047,
  },
  {
    address: '150 Worth Ave',
    city: 'Palm Beach',
    state: 'FL',
    zipCode: '33480',
    lat: 26.7036,
    lng: -80.0378,
  },
  {
    address: '700 S Rosemary Ave',
    city: 'West Palm Beach',
    state: 'FL',
    zipCode: '33401',
    lat: 26.7056,
    lng: -80.0574,
  },
  {
    address: '3101 PGA Blvd',
    city: 'Palm Beach Gardens',
    state: 'FL',
    zipCode: '33410',
    lat: 26.8466,
    lng: -80.0861,
  },
  {
    address: '6000 Glades Rd',
    city: 'Boca Raton',
    state: 'FL',
    zipCode: '33431',
    lat: 26.3652,
    lng: -80.1312,
  },
  {
    address: '401 E Atlantic Ave',
    city: 'Delray Beach',
    state: 'FL',
    zipCode: '33483',
    lat: 26.4614,
    lng: -80.0681,
  },
  {
    address: '1000 N US Highway 1',
    city: 'Jupiter',
    state: 'FL',
    zipCode: '33477',
    lat: 26.9445,
    lng: -80.0739,
  },
  {
    address: '1 Lake Ave',
    city: 'Lake Worth Beach',
    state: 'FL',
    zipCode: '33460',
    lat: 26.6156,
    lng: -80.0559,
  },
  {
    address: '1515 N Federal Hwy',
    city: 'Boynton Beach',
    state: 'FL',
    zipCode: '33435',
    lat: 26.5484,
    lng: -80.059,
  },
  {
    address: '2401 E Las Olas Blvd',
    city: 'Fort Lauderdale',
    state: 'FL',
    zipCode: '33301',
    lat: 26.1194,
    lng: -80.1123,
  },
  {
    address: '11001 Southern Blvd',
    city: 'Royal Palm Beach',
    state: 'FL',
    zipCode: '33411',
    lat: 26.6832,
    lng: -80.2294,
  },
  {
    address: '9101 Lantana Rd',
    city: 'Lake Worth',
    state: 'FL',
    zipCode: '33467',
    lat: 26.5874,
    lng: -80.1905,
  },
  {
    address: '1801 N Military Trl',
    city: 'West Palm Beach',
    state: 'FL',
    zipCode: '33409',
    lat: 26.7302,
    lng: -80.1158,
  },
  {
    address: '7050 W Palmetto Park Rd',
    city: 'Boca Raton',
    state: 'FL',
    zipCode: '33433',
    lat: 26.3498,
    lng: -80.1774,
  },
  {
    address: '5100 Okeechobee Blvd',
    city: 'West Palm Beach',
    state: 'FL',
    zipCode: '33417',
    lat: 26.7084,
    lng: -80.1205,
  },
  {
    address: '2500 N Federal Hwy',
    city: 'Fort Lauderdale',
    state: 'FL',
    zipCode: '33305',
    lat: 26.1584,
    lng: -80.1182,
  },
];

// Rough South Florida box; stores already inside it keep their address.
function inSouthFlorida(coords?: number[]) {
  if (!coords || coords.length !== 2) return false;
  const [lng, lat] = coords;
  return lat > 25.0 && lat < 27.5 && lng > -81.5 && lng < -79.8;
}

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const remove = process.argv.includes('--remove');
  if (!process.env.MONGO_URI) throw new Error('MONGO_URI is not set');
  await mongoose.connect(process.env.MONGO_URI);
  const RetailerModel = mongoose.model(Retailer.name, RetailerSchema);
  const col = RetailerModel.collection;

  if (remove) {
    const marked = await col.find({ demoAddress: true }).toArray();
    for (const doc of marked) {
      const before = (doc.addressBeforeDemo ?? {}) as Record<string, unknown>;
      const set: Record<string, unknown> = {};
      const unset: Record<string, ''> = {
        demoAddress: '',
        addressBeforeDemo: '',
      };
      for (const key of ['address', 'city', 'state', 'zipCode', 'location']) {
        if (before[key] === undefined || before[key] === null) unset[key] = '';
        else set[key] = before[key];
      }
      delete unset.address;
      if (!dryRun)
        await col.updateOne({ _id: doc._id }, { $set: set, $unset: unset });
    }
    console.log(
      `Restored ${marked.length} store address(es)${dryRun ? ' (dry run)' : ''}.`,
    );
    await mongoose.disconnect();
    return;
  }

  const stores = await col
    .find({
      demoAddress: { $ne: true },
      storeSlug: { $not: /^demo-sfl-/ },
      // The client's own store keeps its real address.
      storeName: { $not: /bill/i },
    })
    .toArray();
  let index = 0;
  let changed = 0;
  for (const store of stores) {
    const coords = (store.location as { coordinates?: number[] } | undefined)
      ?.coordinates;
    if (inSouthFlorida(coords)) continue;
    const next = ADDRESSES[index++ % ADDRESSES.length];
    changed++;
    console.log(
      `  ${store.storeName}: ${store.address ?? '-'}, ${store.city ?? '-'} -> ${next.address}, ${next.city}`,
    );
    if (dryRun) continue;
    await col.updateOne(
      { _id: store._id },
      {
        $set: {
          demoAddress: true,
          addressBeforeDemo: {
            address: store.address ?? null,
            city: store.city ?? null,
            state: store.state ?? null,
            zipCode: store.zipCode ?? null,
            location: store.location ?? null,
          },
          address: next.address,
          city: next.city,
          state: next.state,
          zipCode: next.zipCode,
          location: { type: 'Point', coordinates: [next.lng, next.lat] },
        },
      },
    );
  }
  console.log(
    `${changed}/${stores.length} store(s) moved to South Florida${dryRun ? ' (dry run, nothing saved)' : ''}.`,
  );
  await mongoose.disconnect();
}

main().catch(async (error) => {
  console.error(error);
  await mongoose.disconnect();
  process.exit(1);
});
