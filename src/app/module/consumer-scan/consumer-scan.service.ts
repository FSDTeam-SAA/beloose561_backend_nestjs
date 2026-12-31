import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isObjectIdOrHexString, Model, Types } from 'mongoose';
import { Humidor } from '../humidor/entities/humidor.entity';
import { Inventory } from '../inventory/entities/inventory.entity';
import {
  MasterDatabase,
  MasterDatabaseDocument,
} from '../master-database/entities/master-database.entity';
import { MasterDatabaseService } from '../master-database/master-database.service';
import { Retailer } from '../retailer/entities/retailer.entity';
import { rankCigarMatches } from './cigar-matcher';
import { CigarVisionService } from './cigar-vision.service';

@Injectable()
export class ConsumerScanService {
  constructor(
    private readonly masterDatabaseService: MasterDatabaseService,
    @InjectModel(Inventory.name)
    private readonly inventoryModel: Model<Inventory>,
    @InjectModel(Retailer.name) private readonly retailerModel: Model<Retailer>,
    @InjectModel(MasterDatabase.name)
    private readonly masterModel: Model<MasterDatabase>,
    private readonly visionService: CigarVisionService,
  ) {}

  // Photo of a band or label -> AI reading -> ranked master cigars.
  async scanImage(image: Buffer, mediaType: string, retailerId?: string) {
    if (retailerId !== undefined && !isObjectIdOrHexString(retailerId)) {
      throw new BadRequestException('Invalid retailerId');
    }
    const catalog = await this.masterModel
      .find({ status: 'active' })
      .sort({ brand: 1, productLine: 1, _id: 1 })
      .lean();
    const labels = [
      ...new Map(
        catalog.map((item) => [
          `${item.brand}|${item.productLine}`,
          { brand: item.brand, productLine: item.productLine },
        ]),
      ).values(),
    ];
    const reading = await this.visionService.readBand(image, mediaType, labels);
    const recognized = {
      isCigar: reading.isCigar,
      brand: reading.brand,
      productLine: reading.productLine,
      vitola: reading.vitola,
      bandText: reading.bandText,
      confidence: reading.confidence,
    };
    if (!reading.isCigar) return { recognized, matches: [] };

    const ranked = rankCigarMatches(reading, catalog);
    const matches = await Promise.all(
      ranked.map(async (match) => {
        const master = this.masterModel.hydrate(match.cigar);
        const store = retailerId
          ? await this.getStoreAvailability(String(master._id), retailerId)
          : null;
        return {
          cigar: this.getCigarDetails(master),
          matchScore: match.score,
          store,
        };
      }),
    );
    return { recognized, matches };
  }

  async scan(code: string, retailerId?: string) {
    if (retailerId !== undefined && !isObjectIdOrHexString(retailerId)) {
      throw new BadRequestException('Invalid retailerId');
    }
    const master = await this.masterDatabaseService.findByUpcCode(code);
    const cigar = this.getCigarDetails(master);
    const store = retailerId
      ? await this.getStoreAvailability(String(master._id), retailerId)
      : null;
    return { cigar, store };
  }

  // UPC scans and cigar detail pages share the same public cigar fields.
  getCigarDetails(master: MasterDatabaseDocument) {
    // Explicit public projection: do not expose submission ownership or admin data.
    return {
      id: master._id,
      brand: master.brand,
      productLine: master.productLine,
      upcCodes: master.upcCodes,
      name: master.name,
      manufacturer: master.manufacturer,
      country: master.country,
      strength: master.strength,
      wrapper: master.wrapper,
      binder: master.binder,
      filler: master.filler,
      size: master.size,
      length: master.length,
      ringGauge: master.ringGauge,
      flavorNotes: master.flavorNotes,
      description: master.description,
      whyYoullLikeThis: master.whyYoullLikeThis,
      image: master.image,
      estimatedSmokingTime: master.estimatedSmokingTime,
      pairingSuggestions: master.pairingSuggestions,
      suggestedRetailPriceEach: master.suggestedRetailPriceEach,
      suggestedRetailPricePerBox: master.suggestedRetailPricePerBox,
      available: master.available ?? true,
    };
  }

  // A store can keep the same cigar in more than one location.
  async getStoreAvailability(cigarId: string, retailerId: string) {
    if (!isObjectIdOrHexString(retailerId)) {
      throw new BadRequestException('Invalid retailerId');
    }
    const retailer = await this.retailerModel
      .findOne({ _id: retailerId, status: 'approved' })
      .select('storeName')
      .lean();
    if (!retailer) throw new NotFoundException('Approved retailer not found');

    const items = await this.inventoryModel
      .find({
        retailerId: new Types.ObjectId(retailerId),
        masterCigarId: new Types.ObjectId(cigarId),
        status: { $in: ['active', 'out_of_stock'] },
      })
      .select(
        'quantity price pricePerBox status humidorId wallId wallName shelfId shelfName shelfColumn',
      )
      .populate<{ humidorId: (Humidor & { _id: Types.ObjectId }) | null }>({
        path: 'humidorId',
        select: 'name walls shelfes',
        match: { retailerId: new Types.ObjectId(retailerId), isActive: true },
      })
      .sort({ _id: 1 })
      .lean();

    const locations = items
      .filter((item) => item.humidorId)
      .map((item) => {
        const humidor = item.humidorId!;
        const wall = humidor.walls?.find(
          (entry) => String(entry._id) === String(item.wallId),
        );
        const shelf = wall?.shelves?.find(
          (entry) => String(entry._id) === String(item.shelfId),
        );
        const available = item.status === 'active' && item.quantity > 0;
        return {
          inventoryId: item._id,
          available,
          quantity: available ? item.quantity : 0,
          price: item.price,
          pricePerBox: item.pricePerBox,
          location: {
            humidorId: humidor._id,
            humidor: humidor.name,
            wallId: item.wallId ?? null,
            wall: wall?.name ?? item.wallName ?? null,
            shelfId: item.shelfId ?? null,
            shelf: shelf?.name ?? item.shelfName ?? null,
            column: item.shelfColumn,
          },
        };
      });
    const primary = locations.find((item) => item.available) ?? locations[0];
    const primaryItem = primary
      ? items.find((item) => item._id === primary.inventoryId)
      : undefined;
    const wallGrid = primaryItem
      ? await this.buildWallGrid(retailerId, primaryItem)
      : null;
    return {
      retailerId: retailer._id,
      storeName: retailer.storeName,
      available: locations.some((item) => item.available),
      quantity: locations.reduce((sum, item) => sum + item.quantity, 0),
      price: primary?.price ?? null,
      pricePerBox: primary?.pricePerBox ?? null,
      location: primary?.location ?? null,
      locations,
      wallGrid,
    };
  }

  // Whole wall (shelves x columns) around the cigar's spot, so the app can
  // draw the humidor map and highlight where this cigar sits.
  private async buildWallGrid(
    retailerId: string,
    item: {
      humidorId: (Humidor & { _id: Types.ObjectId }) | null;
      wallId?: unknown;
      shelfId?: unknown;
      shelfColumn?: number;
    },
  ) {
    const wall = item.humidorId?.walls?.find(
      (entry) => String(entry._id) === String(item.wallId),
    );
    if (!wall || !wall.shelves?.length) return null;
    const columns = Math.max(1, Math.min(Number(wall.columns) || 1, 12));
    const neighbours = await this.inventoryModel
      .find({
        retailerId: new Types.ObjectId(retailerId),
        wallId: wall._id,
        status: { $in: ['active', 'out_of_stock'] },
      })
      .select('shelfId shelfColumn masterCigarId')
      .populate<{ masterCigarId: { name?: string } | null }>({
        path: 'masterCigarId',
        select: 'name',
      })
      .lean();
    const labels = new Map<string, string>();
    for (const entry of neighbours) {
      const key = `${String(entry.shelfId)}:${entry.shelfColumn ?? 1}`;
      if (!labels.has(key) && entry.masterCigarId?.name) {
        labels.set(key, entry.masterCigarId.name);
      }
    }
    return {
      wall: wall.name,
      columns,
      cells: wall.shelves.flatMap((shelf, row) =>
        Array.from({ length: columns }, (_, index) => {
          const column = index + 1;
          return {
            code: `${String.fromCharCode(65 + (row % 26))}-${column}`,
            shelf: shelf.name,
            column,
            label: labels.get(`${String(shelf._id)}:${column}`) ?? '',
            selected:
              String(shelf._id) === String(item.shelfId) &&
              column === (item.shelfColumn ?? 1),
          };
        }),
      ),
    };
  }
}
