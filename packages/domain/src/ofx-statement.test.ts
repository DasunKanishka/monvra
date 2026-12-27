import { expect, test } from 'vitest';
import { parseOfxStatement } from './ofx-statement.js';

const ofx = `OFXHEADER:100
<OFX>
<BANKMSGSRSV1>
<STMTTRNRS>
<STMTRS>
<CURDEF>LKR
<BANKTRANLIST>
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>20261223
<TRNAMT>-25.00
<FITID>1001
<NAME>Market
</STMTTRN>
<STMTTRN>
<TRNTYPE>CREDIT
<DTPOSTED>20261224120000
<TRNAMT>100.00
<FITID>1002
<MEMO>Salary
</STMTTRN>
</BANKTRANLIST>
</STMTRS>
</STMTTRNRS>
</BANKMSGSRSV1>
</OFX>
`;

test('parses a synthetic OFX file into dated statement lines', () => {
  const parsed = parseOfxStatement(ofx);

  expect(parsed.warnings).toEqual([]);
  expect(parsed.lines).toEqual([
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

test('parses QFX with the OFX parser and reports unread extensions', () => {
  const parsed = parseOfxStatement(
    ofx.replace('<NAME>Market', '<NAME>Market\n<INTU.BID>12345'),
  );

  expect(parsed.lines).toHaveLength(2);
  expect(parsed.warnings).toEqual(['Unread QFX extension: INTU.BID']);
});

test('fails closed when a required OFX field is missing', () => {
  expect(() => parseOfxStatement(ofx.replace('<TRNAMT>-25.00\n', ''))).toThrow(
    /TRNAMT|amount/i,
  );
});
