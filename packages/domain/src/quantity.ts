export const QUANTITY_SCALE = 1_000_000;

const QUANTITY_PATTERN = /^(0|[1-9]\d*)(?:\.(\d+))?$/;

export function parseQuantityDecimal(value: string): number {
  const match = QUANTITY_PATTERN.exec(value.trim());
  if (!match) {
    throw new Error('Quantity must be a positive decimal');
  }
  const whole = match[1] ?? '0';
  const fraction = match[2] ?? '';
  if (fraction.length > 6) {
    throw new Error('Quantity must be a positive decimal');
  }
  const padded = fraction.padEnd(6, '0');
  const quantityScale = Number(`${whole}${padded}`);
  if (!Number.isSafeInteger(quantityScale) || quantityScale <= 0) {
    throw new Error('Quantity must be a positive decimal');
  }
  return quantityScale;
}
