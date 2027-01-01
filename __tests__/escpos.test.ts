import { CHARS_PER_LINE, EscPosBuilder, toPrintable, wrapText } from '../src/printing/escpos';

const hex = (bytes: Uint8Array) => Array.from(bytes, b => b.toString(16).padStart(2, '0')).join(' ');
const ascii = (text: string) => hex(Uint8Array.from(text, c => c.charCodeAt(0)));

describe('toPrintable', () => {
  it('keeps plain ASCII as it is', () => {
    expect(toPrintable('Kung Pao beef x3 $25.50')).toBe('Kung Pao beef x3 $25.50');
  });

  it('drops accents and replaces common symbols', () => {
    expect(toPrintable('Café crème · Brûlée – “hot” … 2×')).toBe('Cafe creme - Brulee - "hot" ... 2x');
  });

  it('shows characters the printer cannot print as "?"', () => {
    expect(toPrintable('宫保鸡丁 Kung Pao')).toBe('???? Kung Pao');
    expect(toPrintable('🍜 Ramen')).toBe('? Ramen');
  });

  it('turns line breaks and tabs into spaces', () => {
    expect(toPrintable('no\nonion\r\nplease\tthanks')).toBe('no onion please thanks');
  });
});

describe('wrapText', () => {
  it('breaks at spaces', () => {
    expect(wrapText('Salt and pepper squid with chilli', 12)).toEqual([
      'Salt and',
      'pepper squid',
      'with chilli',
    ]);
  });

  it('splits a word longer than a line', () => {
    expect(wrapText('ABCDEFGHIJKLMNO', 6)).toEqual(['ABCDEF', 'GHIJKL', 'MNO']);
  });

  it('gives one empty line for empty text', () => {
    expect(wrapText('', 10)).toEqual(['']);
  });
});

describe('EscPosBuilder', () => {
  it('fits 48 characters a line on 80 mm paper and 32 on 58 mm', () => {
    expect(CHARS_PER_LINE).toEqual({ 58: 32, 80: 48 });
    expect(new EscPosBuilder(80).lineWidth).toBe(48);
    expect(new EscPosBuilder(58).lineWidth).toBe(32);
  });

  it('fits half as many characters at double width', () => {
    const b = new EscPosBuilder(80).size(2, 2);
    expect(b.lineWidth).toBe(24);
    b.size(1);
    expect(b.lineWidth).toBe(48);
  });

  it('writes the ESC/POS commands', () => {
    const b = new EscPosBuilder(80)
      .align('center')
      .bold()
      .size(2, 2)
      .line('T5')
      .size(1)
      .bold(false)
      .align('left')
      .cut();

    expect(hex(b.bytes())).toBe(
      [
        '1b 40', // reset
        '1b 61 01', // centre
        '1b 45 01', // bold on
        '1d 21 11', // double width and height
        ascii('T5'),
        '0a', // end of line
        '1d 21 00', // normal size
        '1b 45 00', // bold off
        '1b 61 00', // left
        '1b 64 04', // feed 4 lines
        '1d 56 00', // cut
      ].join(' '),
    );
  });

  it('lines up a dish and its price on one line', () => {
    const b = new EscPosBuilder(80).columns('Kung Pao beef x3', '$25.50');
    const line = b.preview();
    expect(line).toHaveLength(48);
    expect(line.startsWith('Kung Pao beef x3 ')).toBe(true);
    expect(line.endsWith(' $25.50')).toBe(true);
  });

  it('wraps a long dish name under itself, keeping the price on the first line', () => {
    const b = new EscPosBuilder(58).columns(
      'Salt and pepper squid with chilli and lime x2',
      '$38.00',
    );
    expect(b.preview().split('\n')).toEqual([
      'Salt and pepper squid     $38.00',
      'with chilli and lime x2',
    ]);
  });

  it('draws a divider across the paper', () => {
    expect(new EscPosBuilder(58).divider().preview()).toBe('-'.repeat(32));
    expect(new EscPosBuilder(80).divider('=').preview()).toBe('='.repeat(48));
  });

  it('wraps a long line at spaces', () => {
    const b = new EscPosBuilder(58).line('Note: no onion, extra chilli on the side please');
    expect(b.preview().split('\n')).toEqual([
      'Note: no onion, extra chilli on',
      'the side please',
    ]);
  });

  it('centres and right-aligns in the preview, counting double width', () => {
    const b = new EscPosBuilder(80)
      .align('center')
      .line('ORDER 2')
      .size(2)
      .line('TABLE 5')
      .size(1)
      .align('right')
      .line('12:30');
    expect(b.preview().split('\n')).toEqual([
      `${' '.repeat(20)}ORDER 2`, // (48 - 7) / 2
      `${' '.repeat(17)}TABLE 5`, // (48 - 7 × 2) / 2
      `${' '.repeat(43)}12:30`,
    ]);
  });

  it('continues text() on the same line until line()', () => {
    const b = new EscPosBuilder(80).text('Waiter:').line('mooji');
    expect(b.preview()).toBe('Waiter: mooji');
    expect(hex(b.bytes())).toBe(`1b 40 ${ascii('Waiter:')} ${ascii(' ')} ${ascii('mooji')} 0a`);
  });

  it('sends only printable ASCII', () => {
    const bytes = new EscPosBuilder(80).line('宫保鸡丁 · café').bytes();
    const text = Array.from(bytes.slice(2, -1));
    expect(text.every(b => b >= 0x20 && b <= 0x7e)).toBe(true);
    expect(String.fromCharCode(...text)).toBe('???? - cafe');
  });

  it('marks the cut in the preview', () => {
    expect(new EscPosBuilder(80).line('Bye').cut().preview()).toBe('Bye\n\n\n\n\n-- cut --');
  });
});
