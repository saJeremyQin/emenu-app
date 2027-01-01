// sendToPrinter talks to react-native-tcp-socket; here a fake socket stands in for the printer.
type FakeSocket = {
  on: (event: string, handler: (arg?: unknown) => void) => FakeSocket;
  emit: (event: string, arg?: unknown) => void;
  write: jest.Mock;
  end: jest.Mock;
  destroy: jest.Mock;
};

const makeFakeSocket = (): FakeSocket => {
  const handlers: Record<string, Array<(arg?: unknown) => void>> = {};
  const socket: FakeSocket = {
    on: (event, handler) => {
      (handlers[event] ||= []).push(handler);
      return socket;
    },
    emit: (event, arg) => (handlers[event] || []).forEach(h => h(arg)),
    write: jest.fn((_data: Uint8Array, _enc: unknown, cb: (err?: Error) => void) => cb()),
    end: jest.fn(),
    destroy: jest.fn(),
  };
  return socket;
};

let mockSocket: FakeSocket;
let mockOnConnect: (() => void) | undefined;
const mockCreateConnection = jest.fn();

jest.mock('react-native-tcp-socket', () => ({
  __esModule: true,
  default: {
    createConnection: (options: any, onConnect: () => void) => {
      mockCreateConnection(options);
      mockOnConnect = onConnect;
      return mockSocket;
    },
  },
}));

import { PrinterError, sendToPrinter } from '../src/printing/sendToPrinter';
import { buildTestTicket } from '../src/printing/testTicket';

const printer = { host: '192.168.1.50', port: 9100, paperWidth: 80 as const };
const bytes = Uint8Array.from([0x1b, 0x40, 0x41, 0x0a]);

beforeEach(() => {
  jest.useFakeTimers();
  mockCreateConnection.mockReset();
  mockOnConnect = undefined;
  mockSocket = makeFakeSocket();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('sendToPrinter', () => {
  it('connects to the printer, sends the bytes and closes the connection', async () => {
    const sent = sendToPrinter(bytes, printer);
    expect(mockCreateConnection).toHaveBeenCalledWith({
      host: '192.168.1.50',
      port: 9100,
      connectTimeout: 5000,
    });

    mockOnConnect!();
    await expect(sent).resolves.toBeUndefined();
    expect(mockSocket.write.mock.calls[0][0]).toBe(bytes);
    expect(mockSocket.end).toHaveBeenCalled();
    expect(mockSocket.destroy).not.toHaveBeenCalled();
  });

  it('fails when the printer cannot be reached', async () => {
    const sent = sendToPrinter(bytes, printer);
    mockSocket.emit('error', new Error('Connection refused'));

    await expect(sent).rejects.toMatchObject({
      name: 'PrinterError',
      reason: 'UNREACHABLE',
      message: "Couldn't reach the printer at 192.168.1.50:9100.",
    });
    expect(mockSocket.destroy).toHaveBeenCalled();
  });

  it('gives up after 5 seconds without an answer', async () => {
    const sent = sendToPrinter(bytes, printer);
    jest.advanceTimersByTime(4999);
    mockSocket.emit('ping'); // nothing yet
    jest.advanceTimersByTime(1);

    await expect(sent).rejects.toMatchObject({ reason: 'TIMEOUT' });
    expect(mockSocket.destroy).toHaveBeenCalled();
  });

  it('fails when the bytes cannot be written', async () => {
    mockSocket.write.mockImplementation((_d: unknown, _e: unknown, cb: (err?: Error) => void) =>
      cb(new Error('Broken pipe')),
    );
    const sent = sendToPrinter(bytes, printer);
    mockOnConnect!();

    await expect(sent).rejects.toMatchObject({ reason: 'SEND_FAILED' });
  });

  it('reports only the first problem', async () => {
    const sent = sendToPrinter(bytes, printer);
    mockSocket.emit('error', new Error('Connection refused'));
    jest.advanceTimersByTime(5000); // the time limit passes too, later

    const error = await sent.catch(e => e);
    expect(error).toBeInstanceOf(PrinterError);
    expect(error.reason).toBe('UNREACHABLE');
    expect(mockSocket.destroy).toHaveBeenCalledTimes(1);
  });
});

describe('buildTestTicket', () => {
  const at = new Date(2027, 0, 6, 12, 30);

  it.each([
    [80, 48],
    [58, 32],
  ] as const)('on %i mm paper, the ruler fills exactly one line of %i characters', (paper, width) => {
    const lines = buildTestTicket('Forks & Chopsticks', { ...printer, paperWidth: paper }, at)
      .preview()
      .split('\n');
    const ruler = lines.find(l => /^\d+$/.test(l));
    expect(ruler).toHaveLength(width);
    expect(lines.every(l => l.length <= width)).toBe(true);
  });

  it('shows the restaurant and the printer, and ends with a cut', () => {
    const text = buildTestTicket('Forks & Chopsticks', printer, at).preview();
    expect(text).toContain('TEST TICKET');
    expect(text).toContain('Forks & Chopsticks');
    expect(text).toContain('192.168.1.50:9100');
    expect(text).toContain('80 mm, 48 characters a line');
    expect(text.endsWith('-- cut --')).toBe(true);
  });
});
