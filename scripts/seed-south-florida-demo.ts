/**
 * Seeds a South Florida test environment so the consumer app can be
 * evaluated end to end: partner retailers with real inventory and humidor
 * layouts (imported through the same bulk-import code retailers use, from
 * the Humidor411 retailer upload template) plus stores that are only listed
 * on the map (not on Humidor411).
 *
 * Everything it creates is test data: store names end in "(Demo)" and slugs
 * start with "demo-sfl-", so it can be removed again with --remove.
 *
 *   DEMO_RETAILER_PASSWORD=... npm run seed:south-florida-demo
 *   npm run seed:south-florida-demo -- --remove
 *   options: --dry-run (print the plan only), --qr (create store QR codes)
 */
import 'reflect-metadata';
import fs from 'fs';
import path from 'path';
import { NestFactory } from '@nestjs/core';
import { getModelToken } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import * as XLSX from 'xlsx';
import { AppModule } from '../src/app.module';
import { User } from '../src/app/module/user/entities/user.entity';
import { Retailer } from '../src/app/module/retailer/entities/retailer.entity';
import { Humidor } from '../src/app/module/humidor/entities/humidor.entity';
import { Inventory } from '../src/app/module/inventory/entities/inventory.entity';
import { Qrcode } from '../src/app/module/qrcodes/entities/qrcode.entity';
import { InventoryService } from '../src/app/module/inventory/inventory.service';
import { BulkInventoryRowDto } from '../src/app/module/inventory/dto/bulk-inventory.dto';
import {
  buildStoreQrTarget,
  generateAndUploadQrCode,
} from '../src/app/helpers/qrcodeGenerator';

const SLUG_PREFIX = 'demo-sfl-';
const TEMPLATE = path.join(
  __dirname,
  '..',
  'Humidor411_Full_Retailer_Upload_Template.xlsx',
);

type Store = {
  key: string;
  name: string;
  address: string;
  city: string;
  phone: string;
  lat: number;
  lng: number;
  description: string;
  /** Share of template rows stocked (partners only), and a price factor. */
  stock?: { share: number; priceFactor: number };
};

const partners: Store[] = [
  {
    key: 'wellington-cigar-lounge',
    name: 'Wellington Cigar Lounge (Demo)',
    address: 'W Forest Hill Blvd',
    city: 'Wellington, FL 33414',
    phone: '+1 561-555-0141',
    lat: 26.6497,
    lng: -80.2531,
    description:
      'Demo partner store for testing: full walk-in humidor with the complete Humidor411 test catalog.',
    stock: { share: 1, priceFactor: 1 },
  },
  {
    key: 'palm-beach-humidor-co',
    name: 'Palm Beach Humidor Co. (Demo)',
    address: 'Clematis St',
    city: 'West Palm Beach, FL 33401',
    phone: '+1 561-555-0177',
    lat: 26.7135,
    lng: -80.0546,
    description:
      'Demo partner store for testing: downtown lounge with a curated premium selection.',
    stock: { share: 0.7, priceFactor: 1.05 },
  },
  {
    key: 'boca-raton-cigar-club',
    name: 'Boca Raton Cigar Club (Demo)',
    address: 'E Palmetto Park Rd',
    city: 'Boca Raton, FL 33432',
    phone: '+1 561-555-0123',
    lat: 26.3505,
    lng: -80.0855,
    description:
      'Demo partner store for testing: members lounge with aged and limited releases.',
    stock: { share: 0.6, priceFactor: 1.1 },
  },
  {
    key: 'jupiter-cigar-bar',
    name: 'Jupiter Cigar Bar (Demo)',
    address: 'W Indiantown Rd',
    city: 'Jupiter, FL 33458',
    phone: '+1 561-555-0190',
    lat: 26.934,
    lng: -80.0942,
    description:
      'Demo partner store for testing: neighborhood cigar bar with everyday favorites.',
    stock: { share: 0.5, priceFactor: 0.95 },
  },
  {
    key: 'fort-lauderdale-smoke-house',
    name: 'Fort Lauderdale Smoke House (Demo)',
    address: 'E Las Olas Blvd',
    city: 'Fort Lauderdale, FL 33301',
    phone: '+1 954-555-0158',
    lat: 26.1191,
    lng: -80.1373,
    description:
      'Demo partner store for testing: full-service shop with a large Nicaraguan selection.',
    stock: { share: 0.65, priceFactor: 1 },
  },
];

const listedOnly: Store[] = [
  {
    key: 'royal-palm-cigars',
    name: 'Royal Palm Cigars (Demo)',
    address: 'Okeechobee Blvd',
    city: 'Royal Palm Beach, FL 33411',
    phone: '+1 561-555-0102',
    lat: 26.7056,
    lng: -80.2265,
    description: 'Demo listing for testing: a store that is not on Humidor411.',
  },
  {
    key: 'delray-tobacco-shop',
    name: 'Delray Tobacco Shop (Demo)',
    address: 'E Atlantic Ave',
    city: 'Delray Beach, FL 33444',
    phone: '+1 561-555-0116',
    lat: 26.4615,
    lng: -80.0728,
    description: 'Demo listing for testing: a store that is not on Humidor411.',
  },
  {
    key: 'lake-worth-cigar-corner',
    name: 'Lake Worth Cigar Corner (Demo)',
    address: 'Lake Ave',
    city: 'Lake Worth Beach, FL 33460',
    phone: '+1 561-555-0164',
    lat: 26.6168,
    lng: -80.0565,
    description: 'Demo listing for testing: a store that is not on Humidor411.',
  },
  {
    key: 'palm-beach-gardens-cigars',
    name: 'Palm Beach Gardens Cigars (Demo)',
    address: 'PGA Blvd',
    city: 'Palm Beach Gardens, FL 33410',
    phone: '+1 561-555-0185',
    lat: 26.8418,
    lng: -80.1094,
    description: 'Demo listing for testing: a store that is not on Humidor411.',
  },
  {
    key: 'miami-habano-house',
    name: 'Miami Habano House (Demo)',
    address: 'SW 8th St',
    city: 'Miami, FL 33135',
    phone: '+1 305-555-0133',
    lat: 25.7656,
    lng: -80.2195,
    description: 'Demo listing for testing: a store that is not on Humidor411.',
  },
];

const slugOf = (s: Store) => `${SLUG_PREFIX}${s.key}`;
const emailOf = (s: Store) => `demo.${s.key}@humidor411.com`;

/** Stable pseudo-random in [0, 1) so reruns produce the same stock. */
function seeded(text: string): number {
  let h = 2166136261;
  for (const ch of text) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return ((h >>> 0) % 10000) / 10000;
}

function templateRows(): BulkInventoryRowDto[] {
  const wb = XLSX.readFile(TEMPLATE);
  const sheet = wb.Sheets[wb.SheetNames[0]];
  return XLSX.utils
    .sheet_to_json<Record<string, unknown>>(sheet, { defval: '' })
    .filter((r) => String(r.UPC ?? '').trim())
    .map((r) => ({
      upc: String(r.UPC).trim(),
      quantity: Number(r.Quantity),
      price: Number(r.Price),
      pricePerBox: Number(r['Price Per Box']),
      humidor: String(r.Humidor),
      wall: String(r.Wall),
      shelf: String(r.Shelf),
      shelfRow: Number(r['Shelf Row']) || 1,
      shelfColumn: Number(r.Column) || 1,
    }));
}

// Extra test cigars (scripts/data/test-cigars.json, added by cigars:test) are
// stocked in a "Showcase Humidor": 8 walls x 3 shelves x 6 columns.
function testCigarRows(): BulkInventoryRowDto[] {
  const file = path.join(process.cwd(), 'scripts/data/test-cigars.json');
  if (!fs.existsSync(file)) return [];
  const list = JSON.parse(fs.readFileSync(file, 'utf8')) as {
    suggestedRetailPriceEach?: number;
  }[];
  const shelves = ['Top Shelf', 'Middle Shelf', 'Bottom Shelf'];
  return list.map((cigar, i) => {
    const price = Math.round((cigar.suggestedRetailPriceEach ?? 12) * 2) / 2;
    const slot = i % 18;
    return {
      upc: `712345001${String(i + 1).padStart(3, '0')}`,
      quantity: 12,
      price,
      pricePerBox: Math.round(price * 20),
      humidor: 'Showcase Humidor',
      wall: `Wall ${Math.floor(i / 18) + 1}`,
      shelf: shelves[Math.floor(slot / 6)],
      shelfRow: 1,
      shelfColumn: (slot % 6) + 1,
    };
  });
}

function rowsFor(store: Store, all: BulkInventoryRowDto[]) {
  const { share, priceFactor } = store.stock!;
  const round = (n: number) => Math.round(n * 2) / 2;
  return all
    .filter((r) => share >= 1 || seeded(`${store.key}:${r.upc}`) < share)
    .map((r) => {
      const roll = seeded(`${store.key}:qty:${r.upc}`);
      return {
        ...r,
        // About 1 in 12 items sold out, so stock states are visible.
        quantity:
          roll < 0.08
            ? 0
            : Math.max(2, Math.round(Number(r.quantity) * (0.5 + roll))),
        price: round(Number(r.price) * priceFactor),
        pricePerBox: round(Number(r.pricePerBox) * priceFactor),
      };
    });
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const remove = args.has('--remove');
  const dryRun = args.has('--dry-run');
  const withQr = args.has('--qr');
  const password = process.env.DEMO_RETAILER_PASSWORD ?? '';
  if (!remove && !dryRun && password.length < 8) {
    throw new Error(
      'Set DEMO_RETAILER_PASSWORD (8+ characters) for the demo retailer logins.',
    );
  }

  const all = [...templateRows(), ...testCigarRows()];
  if (dryRun) {
    for (const s of partners)
      console.log(
        `partner  ${s.name}: ${rowsFor(s, all).length} inventory rows`,
      );
    for (const s of listedOnly) console.log(`listed   ${s.name}`);
    return;
  }

  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn'],
  });
  try {
    const users = app.get<Model<User>>(getModelToken(User.name));
    const retailers = app.get<Model<Retailer>>(getModelToken(Retailer.name));
    const humidors = app.get<Model<Humidor>>(getModelToken(Humidor.name));
    const inventory = app.get<Model<Inventory>>(getModelToken(Inventory.name));
    const qrcodes = app.get<Model<Qrcode>>(getModelToken(Qrcode.name));

    if (remove) {
      const demo = await retailers
        .find({ storeSlug: { $regex: `^${SLUG_PREFIX}` } })
        .select('_id userId')
        .lean();
      const ids = demo.map((r) => r._id);
      const userIds = demo.map((r) => r.userId).filter(Boolean);
      const inv = await inventory.deleteMany({ retailerId: { $in: ids } });
      const hum = await humidors.deleteMany({ userId: { $in: userIds } });
      await qrcodes.deleteMany({ retailerId: { $in: ids } });
      await retailers.deleteMany({ _id: { $in: ids } });
      const usr = await users.deleteMany({
        _id: { $in: userIds },
        email: { $regex: '^demo\\..*@humidor411\\.com$' },
      });
      console.log(
        `Removed ${ids.length} demo stores, ${usr.deletedCount} logins, ${hum.deletedCount} humidors, ${inv.deletedCount} inventory items.`,
      );
      return;
    }

    const inventoryService = app.get(InventoryService);
    const location = (s: Store) => ({
      type: 'Point' as const,
      coordinates: [s.lng, s.lat] as [number, number],
    });

    for (const store of partners) {
      let user = await users.findOne({ email: emailOf(store) });
      if (!user) {
        user = await users.create({
          fullName: store.name.replace(' (Demo)', ''),
          email: emailOf(store),
          password,
          role: 'retailer',
          verfied: 'verified',
          status: 'active',
          isRelailer: true,
          isHumidor: true,
          isSubscription: true,
        });
      }
      const retailer = await retailers.findOneAndUpdate(
        { storeSlug: slugOf(store) },
        {
          $set: {
            userId: user._id,
            storeName: store.name,
            storeSlug: slugOf(store),
            address: store.address,
            city: store.city,
            phoneNumber: store.phone,
            description: store.description,
            status: 'approved',
            participating: true,
            subscriptionPlan: 'monthly',
            subscriptionStatus: 'active',
            location: location(store),
          },
        },
        { upsert: true, returnDocument: 'after' },
      );
      if (!retailer) throw new Error(`Could not save ${store.name}`);
      if (withQr && !retailer.qrCodeUrl) {
        const { url } = await generateAndUploadQrCode(
          buildStoreQrTarget(retailer.storeSlug),
        );
        retailer.qrCodeUrl = url;
        await retailer.save();
        await qrcodes.create({
          userId: user._id,
          retailerId: retailer._id,
          qrcodeUrl: url,
        });
      }
      const rows = rowsFor(store, all);
      const result = await inventoryService.importBulkInventory(
        String(user._id),
        { rows },
      );
      console.log(
        `partner  ${store.name}: imported ${result.imported}/${rows.length} items` +
          (result.failed ? `, ${result.failed} failed` : ''),
      );
      for (const e of result.errors.slice(0, 3))
        console.log(`         row ${e.row} (${e.upc}): ${e.reason}`);
    }

    for (const store of listedOnly) {
      await retailers.updateOne(
        { storeSlug: slugOf(store) },
        {
          // Listed stores have no Humidor411 account.
          $setOnInsert: { userId: new Types.ObjectId() },
          $set: {
            storeName: store.name,
            storeSlug: slugOf(store),
            address: store.address,
            city: store.city,
            phoneNumber: store.phone,
            description: store.description,
            status: 'approved',
            participating: false,
            location: location(store),
          },
        },
        { upsert: true },
      );
      console.log(`listed   ${store.name}`);
    }
  } finally {
    await app.close();
  }
}

// The app context starts background jobs (cron, sockets) that keep the
// process alive, so exit explicitly once the work is done.
main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
