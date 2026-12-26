import { inflateSync } from 'node:zlib';

function unicode(hex: string): string {
  const bytes = Buffer.from(hex.replace(/\s/g, ''), 'hex');
  return Buffer.from(bytes).swap16().toString('utf16le');
}

export function readReportPdf(buffer: Buffer): {
  pages: string[];
  rectangles: number;
} {
  const source = buffer.toString('latin1');
  const objects = new Map<number, { body: string; stream?: string }>();
  const objectPattern = /(\d+) 0 obj\r?\n/g;
  let match: RegExpExecArray | null;
  while ((match = objectPattern.exec(source))) {
    const id = Number(match[1]);
    const start = objectPattern.lastIndex;
    const end = source.indexOf('endobj', start);
    const streamStart = source.indexOf('stream\n', start);
    if (streamStart !== -1 && streamStart < end) {
      const body = source.slice(start, streamStart);
      const length = Number(/\/Length (\d+)/.exec(body)?.[1] ?? 0);
      const dataStart = streamStart + 'stream\n'.length;
      const data = buffer.subarray(dataStart, dataStart + length);
      let stream = '';
      if (!body.includes('/Length1')) {
        stream = (
          body.includes('/FlateDecode') ? inflateSync(data) : data
        ).toString('latin1');
      }
      objects.set(id, { body, stream });
      objectPattern.lastIndex = source.indexOf('endobj', dataStart + length);
    } else {
      objects.set(id, { body: source.slice(start, end) });
    }
  }

  const pages: string[] = [];
  let rectangles = 0;
  for (const object of objects.values()) {
    if (!/\/Type \/Page\b/.test(object.body)) continue;
    const contentId = Number(/\/Contents (\d+) 0 R/.exec(object.body)?.[1]);
    const resourceId = Number(/\/Resources (\d+) 0 R/.exec(object.body)?.[1]);
    const content = objects.get(contentId)?.stream ?? '';
    const resources = objects.get(resourceId)?.body ?? '';
    const fonts = new Map<string, Map<number, string>>();
    for (const font of resources.matchAll(/\/(F\d+) (\d+) 0 R/g)) {
      const definition = objects.get(Number(font[2]))?.body ?? '';
      const mapId = Number(/\/ToUnicode (\d+) 0 R/.exec(definition)?.[1]);
      const cmap = objects.get(mapId)?.stream ?? '';
      const mapping = new Map<number, string>();
      for (const range of cmap.matchAll(
        /<([\da-f]+)>\s*<([\da-f]+)>\s*\[([^\]]*)\]/gi,
      )) {
        const first = parseInt(range[1]!, 16);
        [...range[3]!.matchAll(/<([\da-f\s]*)>/gi)].forEach((entry, index) => {
          mapping.set(first + index, unicode(entry[1]!));
        });
      }
      for (const block of cmap.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
        for (const entry of block[1]!.matchAll(
          /<([\da-f]+)>\s*<([\da-f\s]+)>/gi,
        )) {
          mapping.set(parseInt(entry[1]!, 16), unicode(entry[2]!));
        }
      }
      fonts.set(font[1]!, mapping);
    }
    let current = new Map<number, string>();
    let text = '';
    for (const token of content.matchAll(
      /\/(F\d+) [\d.]+ Tf|\[(.*?)\]\s*TJ|\bBT\b|\bET\b|\bre\b/gs,
    )) {
      if (token[1]) {
        current = fonts.get(token[1]) ?? new Map();
      } else if (token[2] !== undefined) {
        for (const hex of token[2].matchAll(/<([\da-f]+)>/gi)) {
          const value = hex[1]!;
          for (let i = 0; i < value.length; i += 4) {
            text += current.get(parseInt(value.slice(i, i + 4), 16)) ?? '';
          }
        }
      } else if (token[0] === 'ET') {
        text += '\n';
      } else if (token[0] === 're') {
        rectangles += 1;
      }
    }
    pages.push(text);
  }
  return { pages, rectangles };
}
