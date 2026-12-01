-- REVIEW DRAFT ONLY. NOT A MIGRATION. DO NOT EXECUTE OR DEPLOY.
-- Assumes Reservation.ledgerRevision and RefundOperation/RefundEvent from the
-- separate unapproved draft. Deliberately incomplete security and rollout:
-- invoking role can update the revision; privileged roles can bypass triggers;
-- future financial tables, restore invalidation and direct edits to revision
-- remain unresolved. See the review package. This is NOT activation-ready.
-- Trigger handlers below are a concrete review candidate, not proof of safety.

-- Lock affected reservation rows in a deterministic tenant/id order. Multiple
-- increments in one transaction are permitted; rollback rolls them all back.
-- PostgreSQL bigint overflow raises an error, aborting the whole mutation.
CREATE FUNCTION "candidate_bump_reservation_revisions"(
  old_hotel text, old_reservation text, new_hotel text, new_reservation text
) RETURNS void LANGUAGE plpgsql AS $$
DECLARE row_record record;
BEGIN
  FOR row_record IN
    SELECT r.id, r."hotelId" FROM "Reservation" r
    WHERE (r.id = old_reservation AND r."hotelId" = old_hotel)
       OR (r.id = new_reservation AND r."hotelId" = new_hotel)
    ORDER BY r."hotelId", r.id FOR UPDATE
  LOOP
    UPDATE "Reservation" SET "ledgerRevision" = "ledgerRevision" + 1
      WHERE id = row_record.id AND "hotelId" = row_record."hotelId";
  END LOOP;
END;
$$;

-- Folio insert/delete and reassociation or state changes, including all other
-- updates conservatively. BEFORE delete preserves the old parent association.
CREATE FUNCTION "candidate_folio_revision"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM "candidate_bump_reservation_revisions"(NULL, NULL, NEW."hotelId", NEW."reservationId"); RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    PERFORM "candidate_bump_reservation_revisions"(OLD."hotelId", OLD."reservationId", NULL, NULL); RETURN OLD;
  ELSE
    PERFORM "candidate_bump_reservation_revisions"(OLD."hotelId", OLD."reservationId", NEW."hotelId", NEW."reservationId"); RETURN NEW;
  END IF;
END;
$$;
CREATE TRIGGER "candidate_folio_revision" BEFORE INSERT OR UPDATE OR DELETE ON "Folio"
FOR EACH ROW EXECUTE FUNCTION "candidate_folio_revision"();

-- Child writes bump both old and new folio reservations when reparented.
-- Unassociated folios are not checkout-relevant under the current model; if
-- that changes, a separate persistent folio revision must be added.
CREATE FUNCTION "candidate_folio_child_revision"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE old_hotel text; old_reservation text; new_hotel text; new_reservation text;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    SELECT "hotelId", "reservationId" INTO old_hotel, old_reservation FROM "Folio" WHERE id = OLD."folioId";
  END IF;
  IF TG_OP <> 'DELETE' THEN
    SELECT "hotelId", "reservationId" INTO new_hotel, new_reservation FROM "Folio" WHERE id = NEW."folioId";
  END IF;
  PERFORM "candidate_bump_reservation_revisions"(old_hotel, old_reservation, new_hotel, new_reservation);
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "candidate_folio_item_revision" BEFORE INSERT OR UPDATE OR DELETE ON "FolioItem"
FOR EACH ROW EXECUTE FUNCTION "candidate_folio_child_revision"();
CREATE TRIGGER "candidate_payment_revision" BEFORE INSERT OR UPDATE OR DELETE ON "Payment"
FOR EACH ROW EXECUTE FUNCTION "candidate_folio_child_revision"();
CREATE TRIGGER "candidate_refund_operation_revision" BEFORE INSERT OR UPDATE OR DELETE ON "RefundOperation"
FOR EACH ROW EXECUTE FUNCTION "candidate_folio_child_revision"();
CREATE TRIGGER "candidate_refund_event_revision" BEFORE INSERT OR UPDATE OR DELETE ON "RefundEvent"
FOR EACH ROW EXECUTE FUNCTION "candidate_folio_child_revision"();

-- REQUIRED BEFORE THIS BECOMES A PROPOSED MIGRATION:
-- * schema-qualify/security-harden all SECURITY DEFINER functions and revoke
--   dangerous direct revision/trigger/DDL access without breaking existing grants;
-- * audit deployed and future writers and account for TRUNCATE, replication,
--   bulk load, parent deletion/cascades, tenant/folio reparenting, malformed
--   legacy relations, competing lock orders, performance and bigint overflow;
-- * prevent mutations after checkout by unauthorized writers, not just detect
--   them, and cover restore/recovery so old acknowledgements cannot be reused;
-- * run controlled native PostgreSQL/Prisma race tests on a disposable restored
--   schema only AFTER separate migration-execution authorization, including
--   both writer orders, all mutations and all rollback/security cases;
-- * use a quiescent cutover: no old writer may coexist with revision-enabled
--   checkout. A feature flag by itself is not a database invariant.
