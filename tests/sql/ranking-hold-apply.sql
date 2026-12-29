-- Disposable fixture only. Stop all four write paths in one transaction.
BEGIN;
SET LOCAL search_path=pg_catalog;
DO $$ BEGIN
  IF current_database() <> 'ranking_hold_test' AND NOT (
    current_database()='yoso_ranking_v1_test' AND to_regrole('yoso_ranking_authenticator') IS NOT NULL
    AND current_setting('yoso.http_fixture',true) IS NOT DISTINCT FROM 'on'
  ) THEN RAISE EXCEPTION 'wrong test database'; END IF;
END $$;
LOCK TABLE public.events, public.predictions, public.results, public.scores IN SHARE ROW EXCLUSIVE MODE NOWAIT;

-- Management and finalization run as their owner. Check the rows themselves,
-- including both sides of an update, independently of caller visibility.
CREATE FUNCTION ranking_v1_private.hold_writes() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $f$
DECLARE blocked boolean;
BEGIN
  IF TG_TABLE_NAME='events' THEN
    blocked := OLD.preset_type='ranking_v1' OR NEW.preset_type='ranking_v1';
  ELSE
    SELECT EXISTS (SELECT FROM public.events
      WHERE id IN (OLD.event_id,NEW.event_id) AND preset_type='ranking_v1') INTO blocked;
  END IF;
  IF blocked THEN
    RAISE EXCEPTION 'ranking writes paused' USING ERRCODE='55000';
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $f$;
REVOKE ALL ON FUNCTION ranking_v1_private.hold_writes() FROM PUBLIC,anon,authenticated;

CREATE TRIGGER hold_ranking BEFORE INSERT OR UPDATE OR DELETE ON public.events
  FOR EACH ROW EXECUTE FUNCTION ranking_v1_private.hold_writes();
CREATE TRIGGER hold_ranking BEFORE INSERT OR UPDATE OR DELETE ON public.predictions
  FOR EACH ROW EXECUTE FUNCTION ranking_v1_private.hold_writes();
CREATE TRIGGER hold_ranking BEFORE INSERT OR UPDATE OR DELETE ON public.results
  FOR EACH ROW EXECUTE FUNCTION ranking_v1_private.hold_writes();
CREATE TRIGGER hold_ranking BEFORE INSERT OR UPDATE OR DELETE ON public.scores
  FOR EACH ROW EXECUTE FUNCTION ranking_v1_private.hold_writes();
COMMIT;
