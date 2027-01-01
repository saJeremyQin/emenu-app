import { EscPosBuilder } from './escpos';
import type { PrinterTarget } from '../hooks/useRestaurant';

/**
 * A short ticket to check the printer: that it prints at all, the paper width (the ruler
 * should fill exactly one line), bold, large text, columns and the cut.
 */
export function buildTestTicket(
  restaurantName: string,
  printer: PrinterTarget,
  printedAt: Date = new Date(),
): EscPosBuilder {
  const b = new EscPosBuilder(printer.paperWidth);
  const width = b.lineWidth;
  const ruler = Array.from({ length: width }, (_, i) => String((i + 1) % 10)).join('');

  b.align('center')
    .bold()
    .size(2)
    .line('TEST TICKET')
    .size(1)
    .bold(false)
    .line(restaurantName || 'eMenu')
    .line(
      printedAt.toLocaleString('en-AU', { dateStyle: 'medium', timeStyle: 'short' }),
    )
    .align('left')
    .divider()
    .columns('Printer', `${printer.host}:${printer.port}`)
    .columns('Paper', `${printer.paperWidth} mm, ${width} characters a line`)
    .divider()
    .line(ruler)
    .columns('Kung Pao beef x3', '$25.50')
    .bold()
    .line('Bold text')
    .bold(false)
    .divider()
    .align('center')
    .line('If the ruler fills one line and the paper is cut below, the printer is ready.')
    .cut();

  return b;
}
