// The restaurant (name, table count, printer) is loaded once and shared by the table screen
// and the receipt. The table count is also kept on the device for the next app start.

const mockQuery = jest.fn();
const mockStorage: Record<string, string> = {};
let mockAuthListener: ((data: any) => void) | null = null;

jest.mock('../src/services/GraphQLService', () => ({
  query: (...args: any[]) => mockQuery(...args),
}));

jest.mock('@react-native-async-storage/async-storage', () => ({
  setItem: jest.fn(async (key: string, value: string) => {
    mockStorage[key] = value;
  }),
  getItem: jest.fn(async (key: string) => mockStorage[key] ?? null),
  removeItem: jest.fn(async (key: string) => {
    delete mockStorage[key];
  }),
}));

jest.mock('aws-amplify/utils', () => ({
  Hub: {
    listen: (_channel: string, listener: (data: any) => void) => {
      mockAuthListener = listener;
    },
  },
}));

jest.mock('react-native', () => ({
  AppState: { currentState: 'active', addEventListener: jest.fn(() => ({ remove: jest.fn() })) },
}));

const restaurant = (tableCount: number) => ({
  id: 'r1',
  name: 'Forks & Chopsticks',
  address: '1 Main St',
  logoUrl: null,
  subscriptionPlan: tableCount > 8 ? 'PRO' : 'FREE',
  tableCount,
  printer: { host: null, port: 9100, paperWidth: 80 },
});

const flush = () => new Promise<void>(resolve => setImmediate(() => resolve()));

describe('restaurant loading', () => {
  let mod: typeof import('../src/hooks/useRestaurant');

  beforeEach(() => {
    jest.resetModules();
    mockQuery.mockReset();
    Object.keys(mockStorage).forEach(key => delete mockStorage[key]);
    mod = require('../src/hooks/useRestaurant');
  });

  it('removes the printer IP that older versions saved on the phone', async () => {
    jest.resetModules();
    mockStorage['@emenu/printer_config'] = '{"host":"192.168.1.50","port":9100}';
    require('../src/hooks/useRestaurant');
    await flush();
    expect(mockStorage['@emenu/printer_config']).toBeUndefined();
  });

  it('sends one request when several screens ask at the same time', async () => {
    mockQuery.mockResolvedValue({ getRestaurant: restaurant(12) });

    const [a, b] = await Promise.all([mod.fetchRestaurant(), mod.fetchRestaurant()]);

    expect(mockQuery).toHaveBeenCalledTimes(1);
    expect(a.tableCount).toBe(12);
    expect(b).toBe(a);
  });

  it('reuses the loaded restaurant, and fetchRestaurant loads it again', async () => {
    mockQuery.mockResolvedValueOnce({ getRestaurant: restaurant(12) });
    await mod.getRestaurant();
    await mod.getRestaurant();
    expect(mockQuery).toHaveBeenCalledTimes(1);

    mockQuery.mockResolvedValueOnce({ getRestaurant: restaurant(20) });
    expect((await mod.fetchRestaurant()).tableCount).toBe(20);
    expect((await mod.getRestaurant()).tableCount).toBe(20);
  });

  it('keeps the table count on the device for the next start', async () => {
    mockQuery.mockResolvedValue({ getRestaurant: restaurant(12) });
    await mod.fetchRestaurant();
    await flush();
    expect(mockStorage['@emenu/table_count']).toBe('12');
  });

  it('fails without a restaurant, and the next call tries again', async () => {
    mockQuery.mockResolvedValueOnce({ getRestaurant: null });
    await expect(mod.fetchRestaurant()).rejects.toThrow('Restaurant not found.');

    mockQuery.mockResolvedValueOnce({ getRestaurant: restaurant(8) });
    expect((await mod.fetchRestaurant()).tableCount).toBe(8);
  });

  it('forgets the restaurant and the saved count on sign-out', async () => {
    mockQuery.mockResolvedValue({ getRestaurant: restaurant(12) });
    await mod.getRestaurant();
    await flush();

    mockAuthListener!({ payload: { event: 'signedOut' } });
    await flush();

    expect(mockStorage['@emenu/table_count']).toBeUndefined();
    await mod.getRestaurant();
    expect(mockQuery).toHaveBeenCalledTimes(2); // loaded again for the next waiter
  });

  it('throws away a load that finishes after a sign-out', async () => {
    let answer!: (value: any) => void;
    mockQuery.mockReturnValueOnce(new Promise(resolve => (answer = resolve)));
    const oldLoad = mod.fetchRestaurant();

    mockAuthListener!({ payload: { event: 'signedOut' } });
    answer({ getRestaurant: restaurant(12) }); // the old restaurant arrives late
    await expect(oldLoad).rejects.toThrow('Signed out while loading the restaurant.');
    await flush();
    expect(mockStorage['@emenu/table_count']).toBeUndefined();

    // The next waiter gets their own restaurant, not the old one.
    mockQuery.mockResolvedValueOnce({ getRestaurant: { ...restaurant(8), id: 'r2' } });
    expect((await mod.getRestaurant()).id).toBe('r2');
    expect(mockQuery).toHaveBeenCalledTimes(2);
  });

  it('keeps sharing the new load when the one from before sign-out finishes', async () => {
    let answerOld!: (value: any) => void;
    let answerNew!: (value: any) => void;
    mockQuery
      .mockReturnValueOnce(new Promise(resolve => (answerOld = resolve)))
      .mockReturnValueOnce(new Promise(resolve => (answerNew = resolve)));

    const oldLoad = mod.fetchRestaurant();
    mockAuthListener!({ payload: { event: 'signedOut' } });
    const newLoad = mod.fetchRestaurant(); // the next waiter signed in

    answerOld({ getRestaurant: restaurant(12) });
    await expect(oldLoad).rejects.toThrow('Signed out while loading the restaurant.');
    await flush();

    const again = mod.fetchRestaurant(); // must join the new load, not start a third
    expect(mockQuery).toHaveBeenCalledTimes(2);

    answerNew({ getRestaurant: { ...restaurant(8), id: 'r2' } });
    expect((await newLoad).id).toBe('r2');
    expect((await again).id).toBe('r2');
  });
});

describe('getPrinterTarget', () => {
  const { getPrinterTarget } = jest.requireActual('../src/hooks/useRestaurant');

  it('is null when the owner has not set a printer', () => {
    expect(getPrinterTarget(null)).toBeNull();
    expect(getPrinterTarget({ host: null, port: 9100, paperWidth: 80 })).toBeNull();
    expect(getPrinterTarget({ host: '   ', port: 9100, paperWidth: 80 })).toBeNull();
  });

  it('uses the host, port and paper width set in admin', () => {
    expect(getPrinterTarget({ host: ' 192.168.1.50 ', port: 9101, paperWidth: 58 })).toEqual({
      host: '192.168.1.50',
      port: 9101,
      paperWidth: 58,
    });
  });

  it('falls back to port 9100 and 80 mm paper', () => {
    expect(getPrinterTarget({ host: '192.168.1.50', port: 0, paperWidth: 0 } as any)).toEqual({
      host: '192.168.1.50',
      port: 9100,
      paperWidth: 80,
    });
  });
});
