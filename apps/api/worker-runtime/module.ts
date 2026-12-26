// Build-time adapter for Cloudflare Worker dependencies.
import * as excel from 'exceljs';
import * as pdf from 'pdfkit';
import { createRequire as nodeCreateRequire } from 'node:module';
// @ts-expect-error PDFKit standard font modules do not ship type declarations.
import Helvetica from 'pdfkit/standard-fonts/Helvetica';
// @ts-expect-error PDFKit standard font modules do not ship type declarations.
import HelveticaBold from 'pdfkit/standard-fonts/HelveticaBold';
// @ts-expect-error PDFKit standard font modules do not ship type declarations.
import HelveticaOblique from 'pdfkit/standard-fonts/HelveticaOblique';
// @ts-expect-error PDFKit standard font modules do not ship type declarations.
import HelveticaBoldOblique from 'pdfkit/standard-fonts/HelveticaBoldOblique';

(
  pdf as unknown as {
    registerStdFonts(...fonts: unknown[]): void;
  }
).registerStdFonts(
  Helvetica,
  HelveticaBold,
  HelveticaOblique,
  HelveticaBoldOblique,
);

function interop<T>(module: T): T {
  return ((module as { default?: T }).default ?? module) as T;
}

export function createRequire(filename: string | URL) {
  const load = (name: string): unknown => {
    if (name === 'exceljs') {
      const value = interop(excel) as typeof excel & { Workbook?: unknown };
      return value.Workbook ? value : excel;
    }
    if (name === 'pdfkit') return interop(pdf);
    return nodeCreateRequire(filename)(name);
  };
  load.resolve = (name: string): string => {
    if (name.startsWith('@fontsource/inter/')) return name;
    return nodeCreateRequire(filename).resolve(name);
  };
  return load;
}
