ALTER TABLE "import_batch" DROP CONSTRAINT "import_batch_status_check";
ALTER TABLE "import_batch" ADD CONSTRAINT "import_batch_status_check"
  CHECK ("status" IN ('preview', 'committed', 'reversed', 'discarded', 'expired'));
ALTER TABLE "migration_batch" DROP CONSTRAINT "migration_batch_status_check";
ALTER TABLE "migration_batch" ADD CONSTRAINT "migration_batch_status_check"
  CHECK ("status" IN ('preview', 'committed', 'discarded', 'expired'));

CREATE TABLE "temporary_files" (
  "key" TEXT PRIMARY KEY,
  "userId" TEXT NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "workspaceId" TEXT NOT NULL REFERENCES "workspace" ("id") ON DELETE CASCADE,
  "importBatchId" TEXT UNIQUE REFERENCES "import_batch" ("id") ON DELETE CASCADE,
  "migrationBatchId" TEXT UNIQUE REFERENCES "migration_batch" ("id") ON DELETE CASCADE,
  "contents" BYTEA NOT NULL,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (num_nonnulls("importBatchId", "migrationBatchId") = 1)
);
CREATE INDEX "temporary_files_userId_idx" ON "temporary_files" ("userId");
CREATE INDEX "temporary_files_workspaceId_idx" ON "temporary_files" ("workspaceId");
REVOKE ALL ON TABLE "temporary_files" FROM PUBLIC;

CREATE FUNCTION "remove_finished_temporary_file"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status <> 'preview' THEN
    IF TG_TABLE_NAME = 'import_batch' THEN
      DELETE FROM "temporary_files" WHERE "importBatchId" = NEW.id;
    ELSE
      DELETE FROM "temporary_files" WHERE "migrationBatchId" = NEW.id;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "import_batch_remove_temporary_file"
AFTER UPDATE OF "status" ON "import_batch"
FOR EACH ROW EXECUTE FUNCTION "remove_finished_temporary_file"();

CREATE TRIGGER "migration_batch_remove_temporary_file"
AFTER UPDATE OF "status" ON "migration_batch"
FOR EACH ROW EXECUTE FUNCTION "remove_finished_temporary_file"();

CREATE FUNCTION "expire_deleted_user_temporary_files"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  UPDATE "import_batch" SET "status" = 'expired'
    WHERE "status" = 'preview'
      AND id IN (SELECT "importBatchId" FROM "temporary_files" WHERE "userId" = OLD.id);
  UPDATE "migration_batch" SET "status" = 'expired'
    WHERE "status" = 'preview'
      AND id IN (SELECT "migrationBatchId" FROM "temporary_files" WHERE "userId" = OLD.id);
  RETURN OLD;
END;
$$;

CREATE TRIGGER "user_expire_temporary_files"
BEFORE DELETE ON "user"
FOR EACH ROW EXECUTE FUNCTION "expire_deleted_user_temporary_files"();
