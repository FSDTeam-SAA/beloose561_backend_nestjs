import { Types } from 'mongoose';
import { geocodeAddress } from '../../helpers/geocode';
import { RetailerService } from './retailer.service';

jest.mock('../../helpers/geocode');
const geocode = geocodeAddress as jest.Mock;

function buildService(retailer: Record<string, unknown>) {
  const retailerModel = {
    findOneAndUpdate: jest.fn().mockResolvedValue(retailer),
    findByIdAndUpdate: jest.fn(
      (_id: unknown, update: { $set: Record<string, unknown> }) =>
        Promise.resolve({ ...retailer, ...update.$set }),
    ),
  };
  const notifications = {
    notifyRetailer: jest.fn(),
    notifyAdmin: jest.fn(),
  };
  const service = new RetailerService(
    retailerModel as never,
    {} as never,
    {} as never,
    notifications as never,
  );
  return { service, retailerModel };
}

const admin = { id: 'admin', role: 'admin' } as never;

describe('retailer store coordinates', () => {
  afterEach(() => geocode.mockReset());

  it('locates a store that has no coordinates', async () => {
    geocode.mockResolvedValue({ latitude: 40.758, longitude: -73.9855 });
    const { service, retailerModel } = buildService({
      _id: new Types.ObjectId(),
      address: '200 W 40th St',
      city: 'New York',
    });

    const result = await service.updateRetailer(
      'id',
      { status: 'approved' } as never,
      undefined,
      admin,
    );

    expect(geocode).toHaveBeenCalledWith('200 W 40th St', 'New York');
    expect(retailerModel.findByIdAndUpdate).toHaveBeenCalled();
    expect(result.location).toEqual({
      type: 'Point',
      coordinates: [-73.9855, 40.758],
    });
  });

  it('re-locates a store when its address changes', async () => {
    geocode.mockResolvedValue({ latitude: 1, longitude: 2 });
    const { service } = buildService({
      _id: new Types.ObjectId(),
      address: 'New address',
      city: 'City',
      location: { type: 'Point', coordinates: [9, 9] },
    });

    const result = await service.updateRetailer(
      'id',
      { address: 'New address' },
      undefined,
      admin,
    );

    expect(geocode).toHaveBeenCalled();
    expect(result.location).toEqual({ type: 'Point', coordinates: [2, 1] });
  });

  it('keeps existing coordinates when the address is unchanged', async () => {
    const { service, retailerModel } = buildService({
      _id: new Types.ObjectId(),
      address: 'Same',
      city: 'City',
      location: { type: 'Point', coordinates: [9, 9] },
    });

    await service.updateRetailer(
      'id',
      { description: 'New text' },
      undefined,
      admin,
    );

    expect(geocode).not.toHaveBeenCalled();
    expect(retailerModel.findByIdAndUpdate).not.toHaveBeenCalled();
  });

  it('still saves the update when the address cannot be found', async () => {
    geocode.mockResolvedValue(null);
    const { service, retailerModel } = buildService({
      _id: new Types.ObjectId(),
      address: 'Unknown',
      city: 'Nowhere',
    });

    const result = await service.updateRetailer(
      'id',
      { status: 'approved' } as never,
      undefined,
      admin,
    );

    expect(retailerModel.findByIdAndUpdate).not.toHaveBeenCalled();
    expect(result.location).toBeUndefined();
  });
});
