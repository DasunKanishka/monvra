const KILOMETRE_PATTERN = /^(0|[1-9]\d*)(?:\.(\d+))?$/;

export function parseKilometresToMetres(value: string): number {
  const match = KILOMETRE_PATTERN.exec(value.trim());
  if (!match) {
    throw new Error('Distance must be a positive kilometre decimal');
  }
  const whole = match[1] ?? '0';
  const fraction = match[2] ?? '';
  if (fraction.length > 3) {
    throw new Error('Distance must be a positive kilometre decimal');
  }
  const padded = fraction.padEnd(3, '0');
  const metres = Number(`${whole}${padded}`);
  if (!Number.isSafeInteger(metres) || metres <= 0) {
    throw new Error('Distance must be a positive kilometre decimal');
  }
  return metres;
}

export function estimateMileageMinor(
  distanceMetres: number,
  rateMinorPerKilometre: number,
): number {
  if (
    !Number.isInteger(distanceMetres) ||
    distanceMetres <= 0 ||
    !Number.isInteger(rateMinorPerKilometre) ||
    rateMinorPerKilometre <= 0
  ) {
    throw new Error('Mileage estimate must stay in integer minor units');
  }
  const product = distanceMetres * rateMinorPerKilometre;
  if (!Number.isSafeInteger(product) || product % 1000 !== 0) {
    throw new Error('Mileage estimate must stay in integer minor units');
  }
  return product / 1000;
}
