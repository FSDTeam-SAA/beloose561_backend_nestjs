import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { ApiBody, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ConsumerScanService } from './consumer-scan.service';
import { ScanUpcDto, StoreContextDto } from './dto/scan-upc.dto';
import type { Request } from 'express';
import AuthGuard from '../../middlewares/auth.guard';
import { ScanQuotaService } from './scan-quota.service';
import { OptionalConsumerAuthGuard } from '../../middlewares/optional-consumer-auth.guard';
import { ConsumerActivityService } from '../consumer-activity/consumer-activity.service';

@ApiTags('consumer-scans')
@Controller('consumer/scans')
@UseGuards(OptionalConsumerAuthGuard)
export class ConsumerScanController {
  constructor(
    private readonly scanService: ConsumerScanService,
    private readonly activityService: ConsumerActivityService,
    private readonly scanQuota: ScanQuotaService,
  ) {}

  @Post('upc')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Identify a cigar and optionally resolve store stock and locations',
  })
  async scan(@Body() dto: ScanUpcDto, @Req() req: Request) {
    const result = await this.scanService.scan(dto.code, dto.retailerId);
    if (req.user?.role === 'customer') {
      await this.activityService.record(req.user.id, 'scan_upc', {
        cigarId: String(result.cigar.id),
        retailerId: dto.retailerId,
      });
    }
    return {
      message: 'Cigar identified successfully',
      data: result,
    };
  }

  // Each photo scan is a paid AI call: signed-in users only, with a daily cap.
  @Post('image')
  @HttpCode(200)
  @UseGuards(AuthGuard('customer', 'retailer', 'admin'))
  @ApiOperation({
    summary:
      'Identify a cigar from a photo of its band or label (AI) and match it to the master database',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['image'],
      properties: {
        image: { type: 'string', format: 'binary' },
        retailerId: { type: 'string' },
      },
    },
  })
  @UseInterceptors(
    FileInterceptor('image', {
      storage: memoryStorage(),
      limits: { fileSize: 10 * 1024 * 1024 },
    }),
  )
  async scanImage(
    @UploadedFile() image: Express.Multer.File | undefined,
    @Body() dto: StoreContextDto,
    @Req() req: Request,
  ) {
    if (!image?.buffer?.length) {
      throw new BadRequestException('Attach a photo of the cigar band.');
    }
    this.scanQuota.consume(req.user!.id);
    const result = await this.scanService.scanImage(
      image.buffer,
      image.mimetype,
      dto.retailerId,
    );
    const top = result.matches[0];
    if (req.user?.role === 'customer' && top) {
      await this.activityService.record(req.user.id, 'scan_upc', {
        cigarId: String(top.cigar.id),
        retailerId: dto.retailerId,
      });
    }
    return {
      message: result.matches.length
        ? 'Cigar identified successfully'
        : 'No matching cigar found',
      data: result,
    };
  }

  @Get('upc/:code')
  @ApiOperation({ summary: 'Look up a UPC with optional retailer contexts' })
  async lookup(
    @Param('code') code: string,
    @Query() query: StoreContextDto,
    @Req() req: Request,
  ) {
    return this.scan({ code, retailerId: query.retailerId }, req);
  }
}
