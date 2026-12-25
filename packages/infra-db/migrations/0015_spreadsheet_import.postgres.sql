-- Allow XLS and XLSX import parser values.
-- No sample batches.

ALTER TABLE "import_batch" DROP CONSTRAINT IF EXISTS "import_batch_parser_check";
ALTER TABLE "import_batch"
  ADD CONSTRAINT "import_batch_parser_check"
  CHECK ("parser" IN ('csv', 'ofx', 'qfx', 'qif', 'camt053', 'mt940', 'xls', 'xlsx'));
