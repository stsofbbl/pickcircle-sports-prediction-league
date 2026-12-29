-- Disposable fixture only. If a reader is still active, leave the entire hold in place.
BEGIN;
SET LOCAL search_path=pg_catalog;
DO $$ BEGIN
  IF current_database() <> 'ranking_hold_test' AND NOT (
    current_database()='yoso_ranking_v1_test' AND to_regrole('yoso_ranking_authenticator') IS NOT NULL
    AND current_setting('yoso.http_fixture',true) IS NOT DISTINCT FROM 'on'
  ) THEN RAISE EXCEPTION 'wrong test database'; END IF;
END $$;
LOCK TABLE public.events, public.predictions, public.results, public.scores IN ACCESS EXCLUSIVE MODE NOWAIT;
DROP TRIGGER hold_ranking ON public.events;
DROP TRIGGER hold_ranking ON public.predictions;
DROP TRIGGER hold_ranking ON public.results;
DROP TRIGGER hold_ranking ON public.scores;
DROP FUNCTION ranking_v1_private.hold_writes();
COMMIT;
