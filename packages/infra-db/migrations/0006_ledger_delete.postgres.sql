-- Let password-confirmed account deletion remove books with the owner.
ALTER TABLE "posting" DROP CONSTRAINT IF EXISTS "posting_ledgerAccountId_fkey";
ALTER TABLE "posting"
  ADD CONSTRAINT "posting_ledgerAccountId_fkey"
  FOREIGN KEY ("ledgerAccountId") REFERENCES "ledger_account" ("id") ON DELETE CASCADE;

ALTER TABLE "ledger_transaction" DROP CONSTRAINT IF EXISTS "ledger_transaction_financialAccountId_fkey";
ALTER TABLE "ledger_transaction"
  ADD CONSTRAINT "ledger_transaction_financialAccountId_fkey"
  FOREIGN KEY ("financialAccountId") REFERENCES "financial_account" ("id") ON DELETE CASCADE;

ALTER TABLE "ledger_transaction_split" DROP CONSTRAINT IF EXISTS "ledger_transaction_split_categoryId_fkey";
ALTER TABLE "ledger_transaction_split"
  ADD CONSTRAINT "ledger_transaction_split_categoryId_fkey"
  FOREIGN KEY ("categoryId") REFERENCES "category" ("id") ON DELETE CASCADE;

ALTER TABLE "journal_entry" DROP CONSTRAINT IF EXISTS "journal_entry_reversedByJournalId_fkey";
ALTER TABLE "journal_entry"
  ADD CONSTRAINT "journal_entry_reversedByJournalId_fkey"
  FOREIGN KEY ("reversedByJournalId") REFERENCES "journal_entry" ("id") ON DELETE SET NULL;
