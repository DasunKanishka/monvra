CREATE FUNCTION "remove_deleted_user_unlinked_data"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM "verification"
    WHERE "identifier" IN (
      SELECT '2fa-attempts-' || "identifier"
      FROM "verification"
      WHERE "value" = OLD.id
    );
  DELETE FROM "verification" WHERE "value" = OLD.id;
  DELETE FROM "workspace_invitation"
    WHERE lower("inviteeEmail") = lower(OLD.email);
  RETURN OLD;
END;
$$;

CREATE TRIGGER "user_remove_unlinked_data"
BEFORE DELETE ON "user"
FOR EACH ROW EXECUTE FUNCTION "remove_deleted_user_unlinked_data"();
