import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import type PDFDocument from 'pdfkit';
import {
  decimalAmount,
  reportAmount,
  reportDownloadSections,
  type ReportDownload,
  type ReportDownloadAmount,
} from './report-downloads.js';

export class UnsupportedReportCharactersError extends Error {
  constructor() {
    super(
      'This report contains characters that the PDF cannot display. Download the XLSX report to preserve those characters.',
    );
    this.name = 'UnsupportedReportCharactersError';
  }
}

const require = createRequire(import.meta.url);
type FontData = { id: string; data: Buffer };
let cachedFonts: FontData[] | undefined;
let bundledFont: ((path: string) => Buffer | undefined) | undefined;

export function setBundledReportFonts(
  loader: (path: string) => Buffer | undefined,
): void {
  bundledFont = loader;
  cachedFonts = undefined;
}

function readFont(path: string): Buffer {
  return bundledFont?.(path) ?? readFileSync(path);
}

function loadFonts(): FontData[] {
  if (cachedFonts) return cachedFonts;
  const inter = (subset: string, weight = 400) =>
    readFont(
      require.resolve(
        `@fontsource/inter/files/inter-${subset}-${weight}-normal.woff`,
      ),
    );
  cachedFonts = [
    { id: 'latin', data: inter('latin') },
    ...['latin-ext', 'cyrillic', 'cyrillic-ext', 'greek', 'vietnamese'].map(
      (subset) => ({ id: subset, data: inter(subset) }),
    ),
    {
      id: 'sinhala',
      data: readFont(
        fileURLToPath(
          new URL(
            '../assets/fonts/NotoSansSinhala-Regular.ttf',
            import.meta.url,
          ),
        ),
      ),
    },
    {
      id: 'tamil',
      data: readFont(
        fileURLToPath(
          new URL('../assets/fonts/NotoSansTamil-Regular.ttf', import.meta.url),
        ),
      ),
    },
    { id: 'bold', data: inter('latin', 600) },
  ];
  return cachedFonts;
}

export function formattedReportAmount(amount: ReportDownloadAmount): string {
  const decimal = decimalAmount(amount);
  const negative = decimal.startsWith('-');
  const [whole = '', fraction] = (negative ? decimal.slice(1) : decimal).split(
    '.',
  );
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${amount.currency} ${negative ? '-' : ''}${grouped}${fraction === undefined ? '' : `.${fraction}`}`;
}

type Run = { font: string; text: string };
const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

export async function generateReportPdf(
  report: ReportDownload,
): Promise<Buffer> {
  const Document = require('pdfkit') as typeof PDFDocument;
  const doc = new Document({
    size: 'A4',
    margin: 44,
    bufferPages: true,
    info: { Title: 'Monvra report', Author: 'Monvra' },
  });
  const chunks: Buffer[] = [];
  const completed = new Promise<Buffer>((resolve, reject) => {
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  const fonts = loadFonts();
  const coverage = new Map<string, (codePoint: number) => boolean>();
  for (const font of fonts) {
    doc.registerFont(font.id, font.data);
    doc.font(font.id);
    const loaded = (
      doc as unknown as {
        _font: { font: { hasGlyphForCodePoint(codePoint: number): boolean } };
      }
    )._font.font;
    coverage.set(font.id, (codePoint) =>
      loaded.hasGlyphForCodePoint(codePoint),
    );
  }

  const left = 44;
  const right = doc.page.width - 44;
  const width = right - left;
  const bottom = doc.page.height - 58;
  let y = 44;

  function supports(font: string, text: string): boolean {
    const check = coverage.get(font)!;
    for (const character of text) {
      const code = character.codePointAt(0)!;
      if (code === 0x200c || code === 0x200d) continue;
      if (!check(code)) return false;
    }
    return true;
  }

  function runs(text: string, bold = false): Run[] {
    const result: Run[] = [];
    for (const { segment } of segmenter.segment(text)) {
      const previous = result[result.length - 1];
      let font: string | undefined;
      if (
        previous &&
        (/^[\s\u200c\u200d]+$/u.test(segment) ||
          /[\u0d80-\u0dff\u0b80-\u0bff]/u.test(segment)) &&
        supports(previous.font, segment)
      ) {
        font = previous.font;
      }
      if (!font && bold && supports('bold', segment)) font = 'bold';
      if (!font) {
        font = fonts.find(
          (candidate) =>
            candidate.id !== 'bold' && supports(candidate.id, segment),
        )?.id;
      }
      if (!font) throw new UnsupportedReportCharactersError();
      if (previous?.font === font) previous.text += segment;
      else result.push({ font, text: segment });
    }
    return result;
  }

  function measure(text: string, size: number, bold = false): number {
    return runs(text, bold).reduce(
      (total, run) =>
        total + doc.font(run.font).fontSize(size).widthOfString(run.text),
      0,
    );
  }

  function normalize(text: string): string {
    const normalized = text
      .normalize('NFC')
      .replace(/\r\n?/g, '\n')
      .replace(/\t/g, ' ');
    for (const character of normalized) {
      const code = character.codePointAt(0)!;
      if ((code < 32 && character !== '\n') || (code >= 127 && code < 160)) {
        throw new UnsupportedReportCharactersError();
      }
    }
    return normalized;
  }

  function wrap(
    input: string,
    maxWidth: number,
    size: number,
    bold = false,
  ): string[] {
    const lines: string[] = [];
    for (const paragraph of normalize(input).split('\n')) {
      let line = '';
      const words = paragraph.match(/\s+|\S+/gu) ?? [];
      for (const word of words) {
        if (measure((line + word).trimEnd(), size, bold) <= maxWidth) {
          line += word;
          continue;
        }
        if (line.trim()) {
          lines.push(line.trimEnd());
          line = '';
        }
        if (!word.trim()) continue;
        if (measure(word.trimEnd(), size, bold) <= maxWidth) {
          line = word;
          continue;
        }
        for (const { segment } of segmenter.segment(word)) {
          if (line && measure(line + segment, size, bold) > maxWidth) {
            lines.push(line);
            line = '';
          }
          line += segment;
        }
      }
      lines.push(line.trimEnd());
    }
    return lines;
  }

  function draw(
    text: string,
    x: number,
    top: number,
    size = 10,
    options: {
      bold?: boolean;
      width?: number;
      align?: 'right';
      color?: string;
    } = {},
  ) {
    const bold = options.bold ?? false;
    let cursor = x;
    if (options.align === 'right' && options.width !== undefined) {
      cursor = x + options.width - measure(text, size, bold);
    }
    doc.fillColor(options.color ?? '#222222');
    doc.markContent('Span', { actual: text });
    for (const run of runs(text, bold)) {
      doc
        .font(run.font)
        .fontSize(size)
        .text(run.text, cursor, top + size, {
          lineBreak: false,
          baseline: 'alphabetic',
        });
      cursor += doc.font(run.font).fontSize(size).widthOfString(run.text);
    }
    doc.endMarkedContent();
  }

  function newPage() {
    doc.addPage();
    y = 44;
  }

  function ensure(height: number) {
    if (y + height > bottom) newPage();
  }

  function heading(text: string) {
    ensure(64);
    y += 12;
    draw(text, left, y, 14, { bold: true });
    y += 26;
  }

  try {
    draw('Monvra report', left, y, 22, { bold: true });
    y += 36;
    const sections = reportDownloadSections(report);

    for (const section of sections) {
      if (section.name === 'Categories') {
        const chartRows = [
          ...report.categories,
          ...(report.uncategorisedMinor !== 0
            ? [{ name: 'Uncategorised', spentMinor: report.uncategorisedMinor }]
            : []),
        ];
        const maximum = chartRows.reduce(
          (max, row) => Math.max(max, Math.abs(row.spentMinor)),
          0,
        );
        if (maximum > 0) {
          heading('Category spending chart');
          const nameWidth = width * 0.32;
          const amountWidth = 125;
          const barX = left + nameWidth + 10;
          const barWidth = width - nameWidth - amountWidth - 20;
          for (const row of chartRows) {
            const lines = wrap(row.name, nameWidth, 9);
            for (let index = 0; index < lines.length; index += 1) {
              if (y + 18 > bottom) {
                newPage();
                draw('Category spending chart (continued)', left, y, 12, {
                  bold: true,
                });
                y += 24;
              }
              draw(lines[index]!, left, y, 9);
              if (index === 0) {
                const length = (Math.abs(row.spentMinor) / maximum) * barWidth;
                if (length > 0) {
                  doc
                    .rect(barX, y + 2, length, 9)
                    .fill(row.spentMinor < 0 ? '#8a5a20' : '#333333');
                }
                draw(
                  formattedReportAmount(reportAmount(report, row.spentMinor)),
                  right - amountWidth,
                  y,
                  9,
                  { width: amountWidth, align: 'right' },
                );
              }
              y += 14;
            }
            y += 5;
          }
        }
      }

      heading(section.title);
      const firstWidth = width * 0.43;
      const secondX = left + firstWidth + 12;
      const secondWidth = width - firstWidth - 12;

      function drawHeader() {
        draw(section.headers[0], left + 4, y + 3, 10, { bold: true });
        draw(section.headers[1], secondX, y + 3, 10, {
          bold: true,
          ...(section.name === 'Summary'
            ? {}
            : { width: secondWidth - 4, align: 'right' as const }),
        });
        y += 21;
        doc.moveTo(left, y).lineTo(right, y).lineWidth(0.7).stroke('#777777');
        y += 3;
      }

      drawHeader();
      if (section.rows.length === 0) {
        draw(
          section.name === 'Unconverted'
            ? 'No unconverted amounts.'
            : 'No rows.',
          left + 4,
          y + 3,
        );
        y += 22;
      }
      for (const [label, value] of section.rows) {
        const numeric = typeof value !== 'string';
        const displayed = numeric ? formattedReportAmount(value) : value;
        const labels = wrap(label, firstWidth - 4, 10);
        const values = wrap(displayed, secondWidth - 4, 10);
        const count = Math.max(labels.length, values.length);
        const lineHeight = 15;
        if (count * lineHeight + 10 <= bottom - 44) {
          if (y + count * lineHeight + 10 > bottom) {
            newPage();
            drawHeader();
          }
        }
        for (let index = 0; index < count; index += 1) {
          if (y + lineHeight + 6 > bottom) {
            newPage();
            drawHeader();
          }
          draw(labels[index] ?? '', left + 4, y + 2);
          draw(values[index] ?? '', secondX, y + 2, 10, {
            ...(numeric && section.name !== 'Summary'
              ? { width: secondWidth - 4, align: 'right' as const }
              : {}),
          });
          y += lineHeight;
        }
        y += 4;
        doc.moveTo(left, y).lineTo(right, y).lineWidth(0.3).stroke('#dddddd');
        y += 3;
      }
    }

    const range = doc.bufferedPageRange();
    for (let index = 0; index < range.count; index += 1) {
      doc.switchToPage(range.start + index);
      doc.page.margins.bottom = 0;
      draw(
        `Page ${index + 1} of ${range.count}`,
        left,
        doc.page.height - 38,
        9,
        { width, align: 'right', color: '#555555' },
      );
    }
    doc.end();
    return await completed;
  } catch (error) {
    doc.destroy();
    throw error;
  }
}
