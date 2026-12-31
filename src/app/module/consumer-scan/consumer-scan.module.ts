import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Humidor, HumidorSchema } from '../humidor/entities/humidor.entity';
import {
  Inventory,
  InventorySchema,
} from '../inventory/entities/inventory.entity';
import { Retailer, RetailerSchema } from '../retailer/entities/retailer.entity';
import { MasterDatabaseModule } from '../master-database/master-database.module';
import { ConsumerScanController } from './consumer-scan.controller';
import { ConsumerScanService } from './consumer-scan.service';
import {
  MasterDatabase,
  MasterDatabaseSchema,
} from '../master-database/entities/master-database.entity';
import { CigarVisionService } from './cigar-vision.service';
import { ScanQuotaService } from './scan-quota.service';
import { ConsumerActivityModule } from '../consumer-activity/consumer-activity.module';

@Module({
  imports: [
    ConsumerActivityModule,
    MasterDatabaseModule,
    MongooseModule.forFeature([
      { name: Inventory.name, schema: InventorySchema },
      { name: Retailer.name, schema: RetailerSchema },
      { name: Humidor.name, schema: HumidorSchema },
      { name: MasterDatabase.name, schema: MasterDatabaseSchema },
    ]),
  ],
  controllers: [ConsumerScanController],
  providers: [
    ConsumerScanService,
    CigarVisionService,
    { provide: ScanQuotaService, useFactory: () => new ScanQuotaService() },
  ],
  exports: [ConsumerScanService],
})
export class ConsumerScanModule {}
