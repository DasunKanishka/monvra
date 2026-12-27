export type SpreadsheetEpoch = '1900' | '1904';

function isoFromUtc(utc: Date): string {
  const year = String(utc.getUTCFullYear()).padStart(4, '0');
  const month = String(utc.getUTCMonth() + 1).padStart(2, '0');
  const day = String(utc.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function addUtcDays(isoDate: string, days: number): string {
  const [year, month, day] = isoDate.split('-').map(Number);
  const utc = new Date(
    Date.UTC(year ?? 0, (month ?? 1) - 1, (day ?? 1) + days),
  );
  return isoFromUtc(utc);
}

// Excel 1900 serials follow the Lotus leap-year bug documented by Microsoft:
// https://learn.microsoft.com/en-us/office/troubleshoot/excel/wrongly-assumes-1900-is-leap-year
// Serial 1 is 1900-01-01. Serial 60 is the fictitious 1900-02-29 and is refused.
export function parseSpreadsheetSerialDate(input: {
  serial: number;
  epoch: SpreadsheetEpoch;
}): string | null {
  if (!Number.isFinite(input.serial) || input.serial < 0) {
    return null;
  }

  const wholeDays = Math.trunc(input.serial);
  if (input.epoch === '1904') {
    return addUtcDays('1904-01-01', wholeDays);
  }

  if (wholeDays < 1 || wholeDays === 60) {
    return null;
  }
  if (wholeDays < 60) {
    return addUtcDays('1899-12-31', wholeDays);
  }
  return addUtcDays('1899-12-30', wholeDays);
}
