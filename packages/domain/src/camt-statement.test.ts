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
