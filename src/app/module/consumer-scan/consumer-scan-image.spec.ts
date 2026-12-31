import {
  BadRequestException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Types } from 'mongoose';
import config from '../../config';
import { CigarVisionService, BandReading } from './cigar-vision.service';
import { ConsumerScanService } from './consumer-scan.service';

const masterRows = [
  {
    _id: new Types.ObjectId(),
    brand: 'Padron',
    productLine: '1964 Anniversary Series',
    name: 'Padron 1964 Anniversary Exclusivo',
    vitola: 'Robusto',
    status: 'active',
  },
  {
    _id: new Types.ObjectId(),
    brand: 'Padron',
    productLine: '1926 Series',
    name: 'Padron 1926 Series No. 9',
    vitola: 'Robusto',
    status: 'active',
  },
];

function reading(overrides: Partial<BandReading> = {}): BandReading {
  return {
    isCigar: true,
    brand: 'Padron',
    productLine: '1964 Anniversary',
    vitola: null,
    bandText: 'PADRON 1964 ANNIVERSARY SERIES',
    confidence: 'high',
    ...overrides,
  };
}

function buildService(read: jest.Mock) {
  const masterModel = {
    find: jest.fn().mockReturnValue({
      sort: jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue(masterRows),
      }),
    }),
    hydrate: jest.fn((row: Record<string, unknown>) => ({ ...row })),
  };
  const vision = { readBand: read } as unknown as CigarVisionService;
  const service = new ConsumerScanService(
    {} as never,
    {} as never,
    {} as never,
    masterModel as never,
    vision,
  );
  const availability = jest
    .spyOn(service, 'getStoreAvailability')
    .mockResolvedValue({ available: true } as never);
  return { service, masterModel, availability };
}

describe('ConsumerScanService.scanImage', () => {
  const image = Buffer.from('fake-jpeg');

  it('returns ranked master cigars for a recognised band', async () => {
    const read = jest.fn().mockResolvedValue(reading());
    const { service } = buildService(read);

    const result = await service.scanImage(image, 'image/jpeg');

    expect(result.recognized.brand).toBe('Padron');
    expect(result.matches.map((m) => m.cigar.productLine)).toEqual([
      '1964 Anniversary Series',
      '1926 Series',
    ]);
    expect(result.matches[0].matchScore).toBeGreaterThan(
      result.matches[1].matchScore,
    );
    expect(result.matches[0].store).toBeNull();
    // The model is anchored on the catalog's own spelling.
    expect(read).toHaveBeenCalledWith(image, 'image/jpeg', [
      { brand: 'Padron', productLine: '1964 Anniversary Series' },
      { brand: 'Padron', productLine: '1926 Series' },
    ]);
  });

  it('adds store availability when a store is selected', async () => {
    const { service, availability } = buildService(
      jest.fn().mockResolvedValue(reading()),
    );
    const retailerId = new Types.ObjectId().toHexString();

    const result = await service.scanImage(image, 'image/png', retailerId);

    expect(availability).toHaveBeenCalledWith(
      String(masterRows[0]._id),
      retailerId,
    );
    expect(result.matches[0].store).toEqual({ available: true });
  });

  it('returns no matches for a photo that is not a cigar', async () => {
    const { service } = buildService(
      jest
        .fn()
        .mockResolvedValue(
          reading({ isCigar: false, brand: null, productLine: null }),
        ),
    );
    const result = await service.scanImage(image, 'image/jpeg');
    expect(result.recognized.isCigar).toBe(false);
    expect(result.matches).toEqual([]);
  });

  it('returns no matches for a cigar missing from the catalog', async () => {
    const { service } = buildService(
      jest
        .fn()
        .mockResolvedValue(reading({ brand: 'Oliva', productLine: 'Serie V' })),
    );
    const result = await service.scanImage(image, 'image/jpeg');
    expect(result.recognized.brand).toBe('Oliva');
    expect(result.matches).toEqual([]);
  });

  it('rejects an invalid store id before calling the model', async () => {
    const read = jest.fn();
    const { service } = buildService(read);
    await expect(
      service.scanImage(image, 'image/jpeg', 'not-an-id'),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(read).not.toHaveBeenCalled();
  });
});

describe('CigarVisionService', () => {
  const originalKey = config.anthropic.apiKey;
  afterEach(() => {
    config.anthropic.apiKey = originalKey;
  });

  function withClient(parse: jest.Mock) {
    config.anthropic.apiKey = 'test-key';
    const service = new CigarVisionService();
    jest
      .spyOn(service as never, 'getClient' as never)
      .mockReturnValue({ beta: { messages: { parse } } } as never);
    return service;
  }

  it('reports a clear error when no API key is configured', async () => {
    config.anthropic.apiKey = undefined;
    await expect(
      new CigarVisionService().readBand(Buffer.from('x'), 'image/jpeg', []),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('rejects unsupported file types without calling the model', async () => {
    const parse = jest.fn();
    await expect(
      withClient(parse).readBand(Buffer.from('x'), 'application/pdf', []),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(parse).not.toHaveBeenCalled();
  });

  it('sends the photo and catalog and returns the parsed reading', async () => {
    const parsed = reading();
    const parse = jest
      .fn()
      .mockResolvedValue({ stop_reason: 'end_turn', parsed_output: parsed });

    const result = await withClient(parse).readBand(
      Buffer.from('jpeg-bytes'),
      'image/jpeg',
      [{ brand: 'Padron', productLine: '1964 Anniversary Series' }],
    );

    expect(result).toEqual(parsed);
    const request = parse.mock.calls[0][0];
    expect(request.model).toBe(config.anthropic.model);
    expect(request.fallbacks).toBe('default');
    expect(request.system[1].text).toContain(
      'Padron | 1964 Anniversary Series',
    );
    const imageBlock = request.messages[0].content[0];
    expect(imageBlock.source).toEqual({
      type: 'base64',
      media_type: 'image/jpeg',
      data: Buffer.from('jpeg-bytes').toString('base64'),
    });
  });

  it('turns a refusal or empty result into a retryable error', async () => {
    const parse = jest
      .fn()
      .mockResolvedValue({ stop_reason: 'refusal', parsed_output: null });
    await expect(
      withClient(parse).readBand(Buffer.from('x'), 'image/png', []),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
