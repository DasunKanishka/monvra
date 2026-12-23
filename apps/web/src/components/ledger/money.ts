export function parseMajorToMinor(
  value: string,
  minorUnit: number,
): number | null {
  const match = /^(0|[1-9]\d*)(?:\.(\d+))?$/.exec(value.trim());
  if (!match) {
    return null;
  }
  const whole = match[1] ?? '0';
  const fraction = match[2] ?? '';
  if (fraction.length > minorUnit) {
    return null;
  }
  const padded = fraction.padEnd(minorUnit, '0');
  const minor = Number(`${whole}${padded}`);
  return Number.isSafeInteger(minor) && minor > 0 ? minor : null;
}

export function formatMinor(amountMinor: number, minorUnit: number): string {
  const negative = amountMinor < 0;
  const absolute = Math.abs(amountMinor);
  if (minorUnit === 0) {
    return `${negative ? '-' : ''}${absolute}`;
  }
  const padded = String(absolute).padStart(minorUnit + 1, '0');
  return `${negative ? '-' : ''}${padded.slice(0, -minorUnit)}.${padded.slice(-minorUnit)}`;
}
