/**
 * TEST ONLY: proves the two Excel templates work at full size before the
 * client sends his own data.
 *
 *   --build   writes both templates filled with 1,200 test cigars
 *             (scripts/data/template-test-master.xlsx and
 *             scripts/data/template-test-retailer.xlsx)
 *   --upload  sends the master file through the admin bulk upload code and
 *             the retailer file through the retailer bulk import code (into
 *             the Wellington demo store, "Template Test Humidor")
 *   --remove  deletes exactly what --upload created
 *
 * Test cigars use UPCs 712346000001-712346001200, so removal touches nothing
 * else. Photos are reused from the existing catalog, same brand and line.
 */
import 'reflect-metadata';
import fs from 'fs';
import path from 'path';
import { NestFactory } from '@nestjs/core';
import { getModelToken } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import * as XLSX from 'xlsx';
import { AppModule } from '../src/app.module';
import { MasterDatabase } from '../src/app/module/master-database/entities/master-database.entity';
import { MasterDatabaseService } from '../src/app/module/master-database/master-database.service';
import { Retailer } from '../src/app/module/retailer/entities/retailer.entity';
import { Humidor } from '../src/app/module/humidor/entities/humidor.entity';
import { Inventory } from '../src/app/module/inventory/entities/inventory.entity';
import { InventoryService } from '../src/app/module/inventory/inventory.service';

const TOTAL = 1200;
const UPC_PREFIX = '712346';
const HUMIDOR = 'Template Test Humidor';
const STORE_SLUG = 'demo-sfl-wellington-cigar-lounge';
const ROOT = path.join(__dirname, '..');
const DATA = path.join(__dirname, 'data');
const MASTER_FILE = path.join(DATA, 'template-test-master.xlsx');
const RETAILER_FILE = path.join(DATA, 'template-test-retailer.xlsx');

type Base = {
  brand: string;
  productLine: string;
  manufacturer: string;
  country: string;
  strength: string;
  wrapper: string;
  binder: string;
  filler: string;
  flavors: string;
  pairing: string;
  price: number;
  image: string;
};

const VITOLAS = [
  { vitola: 'Robusto', length: 5, ring: 50, minutes: 50 },
  { vitola: 'Toro', length: 6, ring: 52, minutes: 70 },
  { vitola: 'Churchill', length: 7, ring: 48, minutes: 90 },
  { vitola: 'Torpedo', length: 6.125, ring: 52, minutes: 70 },
  { vitola: 'Corona', length: 5.5, ring: 42, minutes: 45 },
  { vitola: 'Gordo', length: 6, ring: 60, minutes: 80 },
];

const sheetRows = (file: string) => {
  const wb = XLSX.readFile(file);
  return XLSX.utils.sheet_to_json<Record<string, unknown>>(
    wb.Sheets[wb.SheetNames[0]],
    { defval: '', raw: false },
  );
};
const str = (v: unknown) => String(v ?? '').trim();
const money = (v: unknown) => Number(str(v).replace(/[^0-9.]/g, '')) || 10;

// Real brands and lines from the current catalog, each with its real photo.
function baseCigars(): Base[] {
  const photos = new Map<string, string>(
    (
      JSON.parse(
        fs.readFileSync(path.join(DATA, 'test-cigar-images.json'), 'utf8'),
      ) as { upc: string; url: string }[]
    ).map((p) => [p.upc, p.url]),
  );
  const fromTemplate = sheetRows(
    path.join(ROOT, 'Humidor411_Full_Master_Admin_Upload_Template.xlsx'),
  ).map((r) => ({
    brand: str(r['Brand']),
    productLine: str(r['Product Line']),
    manufacturer: str(r['Manufacturer']),
    country: str(r['Country of Origin']),
    strength: str(r['Strength']),
    wrapper: str(r['Wrapper']),
    binder: str(r['Binder']),
    filler: str(r['Filler']),
    flavors: str(r['Flavor Profiles']),
    pairing: str(r['Pairing Suggestions']),
    price: money(r['Suggested Retail Price Each']),
    image: photos.get(str(r['UPC Codes'])) ?? '',
  }));
  const fromTestCigars = (
    JSON.parse(
      fs.readFileSync(path.join(DATA, 'test-cigars.json'), 'utf8'),
    ) as Record<string, unknown>[]
  ).map((c) => ({
    brand: str(c.brand),
    productLine: str(c.productLine),
    manufacturer: str(c.manufacturer),
    country: str(c.country),
    strength: str(c.strength),
    wrapper: str(c.wrapper),
    binder: str(c.binder),
    filler: ((c.filler as string[]) ?? []).join('|'),
    flavors: ((c.flavorNotes as string[]) ?? []).join('|'),
    pairing: ((c.pairingSuggestions as string[]) ?? []).join('|'),
    price: Number(c.suggestedRetailPriceEach) || 10,
    image: str(c.image),
  }));
  const seen = new Set<string>();
  return [...fromTemplate, ...fromTestCigars].filter((b) => {
    const key = `${b.brand}|${b.productLine}`;
    if (!b.image || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function build() {
  const bases = baseCigars();
  const master: Record<string, unknown>[] = [];
  const retailer: Record<string, unknown>[] = [];
  const names = new Set<string>();
  for (let round = 0; master.length < TOTAL; round++) {
    for (const b of bases) {
      if (master.length >= TOTAL) break;
      const v = VITOLAS[round % VITOLAS.length];
      // After every vitola is used, add numbered editions to stay unique.
      const edition = round >= VITOLAS.length ? ` No. ${round}` : '';
      const name = `${b.brand} ${b.productLine} ${v.vitola}${edition}`;
      if (names.has(name)) continue;
      names.add(name);
      const i = master.length;
      const upc = `${UPC_PREFIX}${String(i + 1).padStart(6, '0')}`;
      const price = Math.round(b.price * (v.ring / 50) * 100) / 100;
      master.push({
        'Cigar Name': name,
        Brand: b.brand,
        'Product Line': b.productLine,
        Manufacturer: b.manufacturer,
        'Country of Origin': b.country,
        'Origin Region': b.country,
        'UPC Codes': upc,
        Images: b.image,
        Thumbnail: b.image,
        Strength: b.strength,
        Wrapper: b.wrapper,
        Binder: b.binder,
        Filler: b.filler,
        Vitola: v.vitola,
        Size: `${v.length} x ${v.ring}`,
        Length: v.length,
        'Ring Gauge': v.ring,
        'Estimated Smoking Time': v.minutes,
        'Flavor Profiles': b.flavors,
        'Tasting Notes': `Test data: ${b.flavors.replace(/\|/g, ', ')}`,
        'Pairing Suggestions': b.pairing,
        Description: `Test data. A ${v.vitola.toLowerCase()} from ${b.brand} ${b.productLine}, ${v.length} x ${v.ring}.`,
        "Why You'll Like This": `Test data. A ${b.strength} smoke with a ${b.wrapper} wrapper.`,
        'Suggested Retail Price Each': price,
        'Suggested Retail Price Per Box': Math.round(price * 20),
        Status: 'active',
      });
      retailer.push({
        UPC: upc,
        Quantity: 5 + (i % 20),
        Price: price,
        'Price Per Box': Math.round(price * 20),
        Humidor: HUMIDOR,
        Wall: `Wall ${Math.floor(i / 30) + 1}`,
        Shelf: ['Top Shelf', 'Middle Shelf', 'Bottom Shelf'][
          Math.floor(i / 10) % 3
        ],
        'Shelf Row': (Math.floor(i / 10) % 3) + 1,
        Column: (i % 10) + 1,
      });
    }
  }
  const write = (
    rows: Record<string, unknown>[],
    sheet: string,
    file: string,
  ) => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), sheet);
    XLSX.writeFile(wb, file);
  };
  write(master, 'Admin Master Cigar Upload', MASTER_FILE);
  write(retailer, 'Retailer Inventory Upload', RETAILER_FILE);
  console.log(
    `Built ${master.length} cigars from ${bases.length} brand/lines:\n  ${MASTER_FILE}\n  ${RETAILER_FILE}`,
  );
}

const asUpload = (file: string) =>
  ({
    buffer: fs.readFileSync(file),
    originalname: path.basename(file),
    mimetype:
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  }) as Express.Multer.File;

async function main() {
  const mode = ['--build', '--upload', '--remove'].find((m) =>
    process.argv.includes(m),
  );
  if (!mode) throw new Error('Pass --build, --upload or --remove.');
  if (mode === '--build') return build();

  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn'],
  });
  try {
    const masters = app.get<Model<MasterDatabase>>(
      getModelToken(MasterDatabase.name),
    );
    const retailers = app.get<Model<Retailer>>(getModelToken(Retailer.name));
    const humidors = app.get<Model<Humidor>>(getModelToken(Humidor.name));
    const inventory = app.get<Model<Inventory>>(getModelToken(Inventory.name));
    const store = await retailers.findOne({ storeSlug: STORE_SLUG }).lean();
    if (!store) throw new Error(`Store ${STORE_SLUG} not found.`);
    const testFilter = { upcCodes: { $regex: `^${UPC_PREFIX}` } };

    if (mode === '--remove') {
      const ids = (await masters.find(testFilter).select('_id').lean()).map(
        (m) => m._id,
      );
      const inv = await inventory.deleteMany({ masterCigarId: { $in: ids } });
      const hum = await humidors.deleteMany({
        userId: store.userId,
        name: HUMIDOR,
      });
      const mst = await masters.deleteMany(testFilter);
      console.log(
        `Removed ${mst.deletedCount} test cigars, ${inv.deletedCount} inventory items, ${hum.deletedCount} humidor.`,
      );
      return;
    }

    const masterResult = await app
      .get(MasterDatabaseService)
      .uploadBulkMasterDatabase(asUpload(MASTER_FILE));
    console.log('Master upload:', JSON.stringify(masterResult));
    const inv = await app
      .get(InventoryService)
      .importBulkInventory(String(store.userId), {}, asUpload(RETAILER_FILE));
    console.log(
      `Retailer import: ${inv.imported} imported, ${inv.failed} failed`,
    );
    for (const e of inv.errors.slice(0, 5))
      console.log(`  row ${e.row} (${e.upc}): ${e.reason}`);
  } finally {
    await app.close();
  }
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
