import TcpSocket from 'react-native-tcp-socket';
import type { PrinterTarget } from '../hooks/useRestaurant';

// A printer on the local network answers in well under a second; if it hasn't in 5, it's off,
// unplugged or at another address.
export const PRINT_TIMEOUT_MS = 5000;

export type PrinterErrorReason = 'UNREACHABLE' | 'TIMEOUT' | 'SEND_FAILED';

export class PrinterError extends Error {
  constructor(message: string, readonly reason: PrinterErrorReason) {
    super(message);
    this.name = 'PrinterError';
  }
}

/**
 * Sends ESC/POS bytes to the kitchen printer over the local network (raw TCP, usually
 * port 9100). Resolves once the bytes are written; rejects with a PrinterError if the
 * printer can't be reached or doesn't answer within the time limit.
 */
export function sendToPrinter(
  bytes: Uint8Array,
  printer: PrinterTarget,
  timeoutMs: number = PRINT_TIMEOUT_MS,
): Promise<void> {
  const { host, port } = printer;
  return new Promise<void>((resolve, reject) => {
    let socket: ReturnType<typeof TcpSocket.createConnection> | null = null;
    let settled = false;

    const finish = (error?: PrinterError) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) {
        socket?.destroy();
        reject(error);
      } else {
        socket?.end(); // close once the printer has everything
        resolve();
      }
    };

    // Covers connecting and sending together, so a print never hangs.
    const timer = setTimeout(() => {
      finish(new PrinterError(`The printer at ${host}:${port} didn't answer.`, 'TIMEOUT'));
    }, timeoutMs);

    try {
      socket = TcpSocket.createConnection({ host, port, connectTimeout: timeoutMs }, () => {
        socket?.write(bytes, undefined, (error?: Error) => {
          finish(
            error
              ? new PrinterError(`Couldn't send the ticket to ${host}:${port}.`, 'SEND_FAILED')
              : undefined,
          );
        });
      });
      socket.on('error', () => {
        finish(new PrinterError(`Couldn't reach the printer at ${host}:${port}.`, 'UNREACHABLE'));
      });
    } catch {
      finish(new PrinterError(`Couldn't reach the printer at ${host}:${port}.`, 'UNREACHABLE'));
    }
  });
}
