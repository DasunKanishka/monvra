import { expect, test } from 'vitest';
import { parseCamtStatement } from './camt-statement.js';

const camt = `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.02">
  <BkToCstmrStmt>
    <Stmt>
      <Ntry>
        <Amt Ccy="LKR">25.00</Amt>
        <CdtDbtInd>DBIT</CdtDbtInd>
        <BookgDt><Dt>2026-12-23</Dt></BookgDt>
        <NtryDtls>
          <TxDtls>
            <RmtInf><Ustrd>Market</Ustrd></RmtInf>
          </TxDtls>
        </NtryDtls>
      </Ntry>
      <Ntry>
        <Amt Ccy="LKR">100.00</Amt>
        <CdtDbtInd>CRDT</CdtDbtInd>
        <BookgDt><Dt>2026-12-24</Dt></BookgDt>
        <AddtlNtryInf>Salary</AddtlNtryInf>
      </Ntry>
    </Stmt>
  </BkToCstmrStmt>
</Document>
`;

test('parses a synthetic CAMT.053 file into dated statement lines', () => {
  expect(parseCamtStatement(camt)).toEqual([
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

test('fails closed when a CAMT.053 amount or currency cannot be read', () => {
  expect(() =>
    parseCamtStatement(
      camt.replace('<Amt Ccy="LKR">25.00</Amt>', '<Amt>25.00</Amt>'),
    ),
  ).toThrow(/currency/i);
});

test('reads tags with attributes, mixed case, and nested markup', () => {
  expect(
    parseCamtStatement(`<Ntry>
      <Amt Ccy="LKR">12.50</Amt>
      <cdtdbtind>crdt</cdtdbtind>
      <BookgDt><Dt type="booked">2026-12-25T10:00:00</Dt></BookgDt>
      <Ustrd>Market <b>stall</b>
         7</Ustrd>
    </Ntry>`),
  ).toEqual([
    {
      postedOn: '2026-12-25',
      amountMinor: 1250,
      currency: 'LKR',
      description: 'Market stall 7',
      sourceRow: 1,
    },
  ]);
});

// The API accepts statements of up to 512,000 characters. Each input below
// made one of the parser's expressions backtrack quadratically at that size.
test.each([
  [
    'unterminated markup inside a tag',
    `<Amt Ccy="LKR">1.00</Amt><CdtDbtInd>${'<'.repeat(500_000)}</CdtDbtInd>`,
    /indicator/,
  ],
  [
    'opening tags that never close',
    `<Amt Ccy="LKR">1.00</Amt>${'<CdtDbtInd>'.repeat(45_000)}`,
    /indicator/,
  ],
  ['amount tags that never end', '<Amt '.repeat(100_000), /amount/],
])('rejects %s at the statement size limit promptly', (_, entry, error) => {
  const started = performance.now();
  expect(() => parseCamtStatement(`<Ntry>${entry}`)).toThrow(error);
  expect(performance.now() - started).toBeLessThan(1000);
});
