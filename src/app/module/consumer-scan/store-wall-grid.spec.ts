import { Types } from 'mongoose';
import { ConsumerScanService } from './consumer-scan.service';

const id = () => new Types.ObjectId();

function chain(result: unknown) {
  const q: Record<string, jest.Mock> = {};
  for (const k of ['select', 'populate', 'sort']) q[k] = jest.fn(() => q);
  q.lean = jest.fn().mockResolvedValue(result);
  return q;
}

describe('ConsumerScanService.getStoreAvailability wall grid', () => {
  it('returns the whole wall with this cigar highlighted', async () => {
    const retailerId = id();
    const shelfA = { _id: id(), name: 'Top Shelf' };
    const shelfB = { _id: id(), name: 'Middle Shelf' };
    const wall = {
      _id: id(),
      name: 'Wall 1',
      columns: 3,
      shelves: [shelfA, shelfB],
    };
    const humidor = { _id: id(), name: 'Main Humidor', walls: [wall] };
    const item = {
      _id: id(),
      quantity: 5,
      price: 12,
      status: 'active',
      humidorId: humidor,
      wallId: wall._id,
      shelfId: shelfB._id,
      shelfColumn: 2,
    };
    const neighbours = [
      {
        shelfId: shelfA._id,
        shelfColumn: 1,
        masterCigarId: { name: 'Padron 1964' },
      },
      {
        shelfId: shelfB._id,
        shelfColumn: 2,
        masterCigarId: { name: 'Montecristo No. 2' },
      },
    ];
    const find = jest
      .fn()
      .mockReturnValueOnce(chain([item]))
      .mockReturnValueOnce(chain(neighbours));
    const service = new ConsumerScanService(
      {} as never,
      { find } as never,
      { findOne: () => chain({ _id: retailerId, storeName: 'Demo' }) } as never,
      {} as never,
      {} as never,
    );

    const result = await service.getStoreAvailability(
      String(id()),
      String(retailerId),
    );

    expect(result.wallGrid?.columns).toBe(3);
    expect(result.wallGrid?.cells).toHaveLength(6);
    expect(result.wallGrid?.cells[0]).toMatchObject({
      code: 'A-1',
      label: 'Padron 1964',
      selected: false,
    });
    const selected = result.wallGrid?.cells.filter((c) => c.selected);
    expect(selected).toEqual([
      expect.objectContaining({
        code: 'B-2',
        label: 'Montecristo No. 2',
        shelf: 'Middle Shelf',
      }),
    ]);
  });
});
