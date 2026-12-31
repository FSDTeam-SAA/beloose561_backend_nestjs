import { HttpException, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import buildWhereConditions from '../../helpers/buildWhereConditions';
import { fileUpload } from '../../helpers/fileUploder';
import paginationHelper, { IOptions } from '../../helpers/pagenation';
import { IFilterParams } from '../../helpers/pick';
import {
  buildStoreQrTarget,
  generateAndUploadQrCode,
} from '../../helpers/qrcodeGenerator';
import type { JwtPayload } from '../../middlewares/auth.guard';
import { NotifationService } from '../notifation/notifation.service';
import { Qrcode, QrcodeDocument } from '../qrcodes/entities/qrcode.entity';
import { User, UserDocument } from '../user/entities/user.entity';
import { CreateRetailerDto, RetailerStatus } from './dto/create-retailer.dto';
import { UpdateRetailerDto } from './dto/update-retailer.dto';
import { Retailer, RetailerDocument } from './entities/retailer.entity';
import {
  NearbyRetailersDto,
  UpdateRetailerLocationDto,
} from './dto/retailer-location.dto';

import { geocodeAddress } from '../../helpers/geocode';
@Injectable()
export class RetailerService {
  constructor(
    @InjectModel(Retailer.name) private retailerModel: Model<RetailerDocument>,

    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,

    @InjectModel(Qrcode.name)
    private readonly qrCodeModel: Model<QrcodeDocument>,

    private readonly notifationService: NotifationService,
  ) {}

  async updateLocation(userId: string, dto: UpdateRetailerLocationDto) {
    const retailer = await this.retailerModel.findOneAndUpdate(
      { userId },
      {
        $set: {
          location: {
            type: 'Point',
            coordinates: [dto.longitude, dto.latitude],
          },
        },
      },
      { new: true, runValidators: true },
    );
    if (!retailer) throw new HttpException('Retailer not found', 404);
    return retailer;
  }

  // Stores rarely set GPS by hand, so derive it from the address when it
  // is missing or the address changed. Failures leave the store unchanged.
  private async ensureLocation(
    retailer: RetailerDocument,
    addressChanged = false,
  ): Promise<RetailerDocument> {
    if (retailer.location?.coordinates?.length === 2 && !addressChanged) {
      return retailer;
    }
    const point = await geocodeAddress(retailer.address, retailer.city);
    if (!point) return retailer;
    const updated = await this.retailerModel.findByIdAndUpdate(
      retailer._id,
      {
        $set: {
          location: {
            type: 'Point',
            coordinates: [point.longitude, point.latitude],
          },
        },
      },
      { new: true },
    );
    return updated ?? retailer;
  }

  // Fills in coordinates for every store that has none yet.
  async backfillMissingLocations() {
    const missing = await this.retailerModel.find({
      $or: [{ location: { $exists: false } }, { location: null }],
    });
    let located = 0;
    for (const retailer of missing) {
      const updated = await this.ensureLocation(retailer);
      if (updated.location) located++;
      // Nominatim allows one request per second.
      await new Promise((resolve) => setTimeout(resolve, 1100));
    }
    return { checked: missing.length, located };
  }

  async nearby(dto: NearbyRetailersDto) {
    const { lat, lng, radius, page, limit } = dto;
    const [result] = await this.retailerModel.aggregate<{
      data: Record<string, unknown>[];
      count: { total: number }[];
    }>([
      {
        $geoNear: {
          near: { type: 'Point', coordinates: [lng, lat] },
          key: 'location',
          distanceField: 'distance',
          maxDistance: radius,
          spherical: true,
          query: { status: 'approved' },
        },
      },
      { $sort: { distance: 1, _id: 1 } },
      {
        $facet: {
          count: [{ $count: 'total' }],
          data: [
            { $skip: (page - 1) * limit },
            { $limit: limit },
            {
              $project: {
                _id: 0,
                retailerId: '$_id',
                storeName: 1,
                storeSlug: 1,
                logo: 1,
                address: 1,
                city: 1,
                location: 1,
                distance: 1,
                participating: { $ne: ['$participating', false] },
              },
            },
          ],
        },
      },
    ]);
    return {
      meta: { page, limit, total: result?.count[0]?.total ?? 0 },
      data: result?.data ?? [],
    };
  }

  async createRetailer(userId: string, createRetailerDto: CreateRetailerDto) {
    const user = await this.userModel.findById(userId);
    if (!user) throw new HttpException('User not found', 404);
    const existingRetailer = await this.retailerModel.findOne({ userId });
    if (existingRetailer) return existingRetailer;
    const slage = createRetailerDto.storeName
      .replace(/\s+/g, '-')
      .toLowerCase();
    const retailer = await this.retailerModel.create({
      ...createRetailerDto,
      userId: user._id,
      storeSlug: slage,
    });

    const storeUrl = buildStoreQrTarget(retailer.storeSlug);
    const { url: qrCodeUrl } = await generateAndUploadQrCode(storeUrl);

    retailer.qrCodeUrl = qrCodeUrl;
    await retailer.save();

    await this.qrCodeModel.create({
      userId: user._id,
      retailerId: retailer._id,
      qrcodeUrl: qrCodeUrl,
    });

    await this.userModel.findByIdAndUpdate(
      userId,
      { isRelailer: true },
      { new: true },
    );

    await this.ensureLocation(retailer);

    await this.notifationService.notifyAdmin(
      'new_retailer_signup',
      'New Retailer Signup',
      `${retailer.storeName} just signed up and is awaiting approval`,
      retailer._id,
      'newRetailerSignups',
    );

    return retailer;
  }

  async getMyRetailer(userId: string) {
    const retailer = await this.retailerModel
      .findOne({ userId })
      .populate('userId');
    if (!retailer) throw new HttpException('Retailer not found', 404);
    return retailer;
  }

  async getAllRetailers(params: IFilterParams, options: IOptions) {
    const { limit, page, skip, sortBy, sortOrder } = paginationHelper(options);
    const whereConditions = buildWhereConditions(params, [
      'storeName',
      'email',
      'address',
      'phoneNumber',
      'city',
      'description',
      'storeSlug',
      'status',
    ]);
    const result = await this.retailerModel
      .find(whereConditions)
      .sort({ [sortBy]: sortOrder })
      .skip(skip)
      .limit(limit)
      .populate('userId');
    const total = await this.retailerModel.countDocuments(whereConditions);
    return {
      meta: {
        page,
        limit,
        total,
      },
      data: result,
    };
  }

  async getRetailerById(id: string) {
    const retailer = await this.retailerModel.findById(id).populate('userId');
    if (!retailer) throw new HttpException('Retailer not found', 404);
    return retailer;
  }

  async getRetailerBySlug(slug: string) {
    const retailer = await this.retailerModel
      .findOne({ storeSlug: slug })
      .populate('userId');
    if (!retailer) throw new HttpException('Retailer not found', 404);
    return retailer;
  }

  async updateRetailer(
    id: string,
    updateRetailerDto: UpdateRetailerDto,
    files?: { logo?: Express.Multer.File[]; banner?: Express.Multer.File[] },
    actor?: JwtPayload,
  ) {
    const updatePayload: Partial<UpdateRetailerDto> =
      actor?.role === 'admin'
        ? { ...updateRetailerDto }
        : {
            storeName: updateRetailerDto.storeName,
            address: updateRetailerDto.address,
            phoneNumber: updateRetailerDto.phoneNumber,
            city: updateRetailerDto.city,
            description: updateRetailerDto.description,
          };

    if (files?.logo?.[0]) {
      const uploadedLogo = await fileUpload.uploadToCloudinary(files.logo[0]);
      updatePayload.logo = uploadedLogo.url;
    }
    if (files?.banner?.[0]) {
      const uploadedBanner = await fileUpload.uploadToCloudinary(
        files.banner[0],
      );
      updatePayload.banner = uploadedBanner.url;
    }

    Object.keys(updatePayload).forEach((key) => {
      if (updatePayload[key as keyof UpdateRetailerDto] === undefined)
        delete updatePayload[key as keyof UpdateRetailerDto];
    });

    const retailer = await this.retailerModel.findOneAndUpdate(
      {
        _id: id,
        ...(actor?.role !== 'admin' && { userId: actor?.id }),
      },
      updatePayload,
      { new: true },
    );
    if (!retailer) throw new HttpException('Retailer not found', 404);
    const located = await this.ensureLocation(
      retailer,
      updatePayload.address !== undefined || updatePayload.city !== undefined,
    );
    retailer.location = located.location;

    if (
      actor?.role === 'admin' &&
      updatePayload.status === RetailerStatus.APPROVED
    ) {
      await this.notifationService.notifyRetailer(
        retailer.userId,
        'retailer_approved',
        'Retailer Approved',
        `Your store "${retailer.storeName}" has been approved`,
        retailer._id,
        'retailerApprovalNotifications',
      );
    } else if (
      actor?.role === 'admin' &&
      updatePayload.status === RetailerStatus.REJECTED
    ) {
      await this.notifationService.notifyRetailer(
        retailer.userId,
        'retailer_rejected',
        'Retailer Application Rejected',
        retailer.rejectionReason
          ? `Your store "${retailer.storeName}" was rejected: ${retailer.rejectionReason}`
          : `Your store "${retailer.storeName}" was rejected`,
        retailer._id,
        'retailerApprovalNotifications',
      );
    }

    return retailer;
  }

  async deleteRetailer(id: string) {
    const retailer = await this.retailerModel.findByIdAndDelete(id);
    if (!retailer) throw new HttpException('Retailer not found', 404);
    return retailer;
  }
}
