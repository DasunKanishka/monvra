export type RolloverMode = 'none' | 'positive' | 'positive_and_negative';

export function rolloverMinor(
  mode: RolloverMode | undefined,
  availableMinor: number,
): number {
  if (!Number.isInteger(availableMinor)) {
    throw new Error('Amount must use integer minor units');
  }
  const resolved = mode ?? 'none';
  if (resolved === 'none') {
    return 0;
  }
  if (resolved === 'positive') {
    return availableMinor > 0 ? availableMinor : 0;
  }
  if (resolved === 'positive_and_negative') {
    return availableMinor;
  }
  throw new Error('Rollover mode is invalid');
}
