// ESC/POS: the byte commands nearly every receipt printer understands (Epson, Xprinter, Star
// in ESC/POS mode). The builder collects text and commands for one ticket and gives back the
// bytes to send to the printer, plus a plain-text preview of the same layout.
//
// Only printable ASCII is sent, so a ticket prints the same whatever character table the
// printer starts in (Chinese printers often start in a Chinese one).

export type PaperWidth = 58 | 80;
export type Align = 'left' | 'center' | 'right';

/** Characters per line in the printer's normal font. */
export const CHARS_PER_LINE: Record<PaperWidth, number> = { 58: 32, 80: 48 };

const ESC = 0x1b;
const GS = 0x1d;
const LF = 0x0a;
const ALIGN_CODE: Record<Align, number> = { left: 0, center: 1, right: 2 };

// Common characters outside ASCII, written the way a receipt printer can print them.
const REPLACEMENTS: Record<string, string> = {
  '\u2018': "'", '\u2019': "'", '\u201a': "'", '\u2032': "'",
  '\u201c': '"', '\u201d': '"', '\u201e': '"', '\u2033': '"',
  '\u2013': '-', '\u2014': '-', '\u2212': '-', '\u00b7': '-', '\u2022': '*',
  '\u2026': '...', '\u00d7': 'x', '\u2192': '->', '\u2190': '<-',
  '\u20ac': 'EUR', '\u00a3': 'GBP', '\u00b0': 'deg',
  '\u00a0': ' ', '\u2009': ' ', '\u202f': ' ', '\t': ' ',
};

// é → e + accent mark → e. "?" when there is no plain letter (or no normalize() in this engine).
function withoutAccents(ch: string): string {
  try {
    const base = ch.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
    return /^[ -~]+$/.test(base) ? base : '?';
  } catch {
    return '?';
  }
}

/**
 * Text as the printer can print it: accents dropped (café → cafe), common symbols replaced
 * (· → -, … → ...), and anything else outside printable ASCII shown as "?".
 * Line breaks become spaces; use line() for each line.
 */
export function toPrintable(text: string): string {
  let out = '';
  for (const ch of String(text ?? '').replace(/\r\n?|\n/g, ' ')) {
    if (ch >= ' ' && ch <= '~') {
      out += ch;
    } else if (REPLACEMENTS[ch] !== undefined) {
      out += REPLACEMENTS[ch];
    } else {
      out += withoutAccents(ch);
    }
  }
  return out;
}

/** Splits text into lines of at most `width` characters, breaking at spaces where it can. */
export function wrapText(text: string, width: number): string[] {
  const words = toPrintable(text).split(' ').filter(Boolean);
  const lines: string[] = [];
  let current = '';
  for (let word of words) {
    while (word.length > width) {
      // A word longer than a line: fill the current line, then split the word.
      const room = current ? width - current.length - 1 : width;
      if (room <= 0) {
        lines.push(current);
        current = '';
        continue;
      }
      const head = word.slice(0, room);
      lines.push(current ? `${current} ${head}` : head);
      current = '';
      word = word.slice(room);
    }
    if (!current) {
      current = word;
    } else if (current.length + 1 + word.length <= width) {
      current += ` ${word}`;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines.length ? lines : [''];
}

export class EscPosBuilder {
  readonly paperWidth: PaperWidth;
  private readonly bytesOut: number[] = [];
  private readonly previewLines: string[] = [];
  private currentAlign: Align = 'left';
  private widthScale = 1;
  private pendingText = '';

  constructor(paperWidth: PaperWidth = 80) {
    this.paperWidth = paperWidth === 58 ? 58 : 80;
    this.bytesOut.push(ESC, 0x40); // reset the printer to its defaults
  }

  /** Characters that fit on one line at the current text size. */
  get lineWidth(): number {
    return Math.floor(CHARS_PER_LINE[this.paperWidth] / this.widthScale);
  }

  align(align: Align): this {
    this.currentAlign = align;
    this.bytesOut.push(ESC, 0x61, ALIGN_CODE[align]);
    return this;
  }

  bold(on = true): this {
    this.bytesOut.push(ESC, 0x45, on ? 1 : 0);
    return this;
  }

  /** Text size: 1 = normal, 2 = double, up to 8. A wider size fits fewer characters a line. */
  size(width = 1, height = width): this {
    const w = Math.min(8, Math.max(1, Math.round(width)));
    const h = Math.min(8, Math.max(1, Math.round(height)));
    this.widthScale = w;
    this.bytesOut.push(GS, 0x21, (w - 1) * 16 + (h - 1));
    return this;
  }

  /** Text on the current line, without ending it. */
  text(value: string): this {
    const printable = toPrintable(value);
    this.pushAscii(printable);
    this.pendingText += printable;
    return this;
  }

  /** Ends the current line. With text, prints it first, wrapped at spaces if it's too long. */
  line(value = ''): this {
    if (!value) {
      this.endLine();
      return this;
    }
    const lead = this.pendingText;
    const wrapped = wrapText(value, this.lineWidth - (lead ? lead.length + 1 : 0));
    wrapped.forEach((part, i) => {
      if (i === 0 && lead) this.text(' ');
      this.text(part);
      this.endLine();
    });
    return this;
  }

  /**
   * Text on the left and on the right of the same line, e.g. a dish and its price.
   * A long left side wraps onto the next lines, under itself.
   */
  columns(left: string, right: string): this {
    if (this.pendingText) this.endLine();
    const width = this.lineWidth;
    const rightText = toPrintable(right).slice(0, width);
    const leftWidth = Math.max(1, width - rightText.length - 1);
    const leftLines = wrapText(left, leftWidth);
    leftLines.forEach((part, i) => {
      this.text(i === 0 ? part.padEnd(width - rightText.length) + rightText : part);
      this.endLine();
    });
    return this;
  }

  /** A line across the paper, e.g. "------". */
  divider(char = '-'): this {
    if (this.pendingText) this.endLine();
    const c = toPrintable(char).charAt(0) || '-';
    this.text(c.repeat(this.lineWidth));
    return this.endLine();
  }

  /** Feeds blank lines. */
  feed(lines = 1): this {
    const n = Math.min(255, Math.max(0, Math.round(lines)));
    if (this.pendingText) this.endLine();
    this.bytesOut.push(ESC, 0x64, n);
    for (let i = 0; i < n; i++) this.previewLines.push('');
    return this;
  }

  /** Feeds the ticket past the cutter and cuts it. */
  cut(): this {
    this.feed(4);
    this.bytesOut.push(GS, 0x56, 0x00);
    this.previewLines.push('-- cut --');
    return this;
  }

  /** The bytes to send to the printer. */
  bytes(): Uint8Array {
    return Uint8Array.from(this.bytesOut);
  }

  /** The ticket as plain text, with alignment applied: for previews and tests. */
  preview(): string {
    const lines = [...this.previewLines];
    if (this.pendingText) lines.push(this.alignForPreview(this.pendingText));
    return lines.join('\n');
  }

  private endLine(): this {
    this.bytesOut.push(LF);
    this.previewLines.push(this.alignForPreview(this.pendingText));
    this.pendingText = '';
    return this;
  }

  private alignForPreview(text: string): string {
    // The preview is in normal-size characters; a double-width line still takes twice the room.
    const room = CHARS_PER_LINE[this.paperWidth] - text.length * this.widthScale;
    if (room <= 0 || this.currentAlign === 'left') return text.trimEnd();
    const pad = this.currentAlign === 'center' ? Math.floor(room / 2) : room;
    return (' '.repeat(pad) + text).trimEnd();
  }

  private pushAscii(text: string) {
    for (let i = 0; i < text.length; i++) this.bytesOut.push(text.charCodeAt(i));
  }
}
