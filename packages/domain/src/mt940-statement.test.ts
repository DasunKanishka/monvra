import { expect, test } from 'vitest';
import { parseMt940Statement } from './mt940-statement.js';

const mt940 = `:20:START
:25:123456
:28C:1/1
:60F:C261223LKR0,00
:61:2612231223D25,00NMSCNONREF
:86:Market
:61:2612241224C100,00NMSCNONREF
:86:Salary
:62F:C261224LKR75,00
`;

test('parses a synthetic MT940 file into dated statement lines', () => {
  expect(parseMt940Statement(mt940)).toEqual([
    {
      postedOn: '2026-12-23',
      amountMinor: -2500,
      currency: 'LKR',
      description: 'Market',
      sourceRow: 1,
    },
    {
      postedOn: '2026-12-24',
      amountMinor: 10000,
      currency: 'LKR',
      description: 'Salary',
      sourceRow: 2,
    },
  ]);
});

test('fails closed when a required MT940 field is missing', () => {
  expect(() => parseMt940Statement(mt940.replace(':86:Market\n', ''))).toThrow(
    /description/i,
  );
});
