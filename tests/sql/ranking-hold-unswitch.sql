-- Disposable copy only. Do not remove a paused gate or unrelated triggers.
BEGIN;
SET LOCAL search_path=pg_catalog;
DO $$ BEGIN
  IF current_database() <> 'ranking_hold_test' THEN RAISE EXCEPTION 'wrong test database'; END IF;
END $$;
LOCK TABLE public.events, public.predictions, public.results, public.scores IN ACCESS EXCLUSIVE MODE NOWAIT;
DO $$ BEGIN
  IF (SELECT paused OR (comparison_required AND ranking_v1_private.comparison_intact() IS NOT TRUE) FROM ranking_v1_private.write_gate WHERE singleton FOR UPDATE NOWAIT)
     IS DISTINCT FROM false OR
     NOT ranking_v1_private.gate_intact() THEN
    RAISE EXCEPTION 'cannot remove write gate';
  END IF;
END $$;
DROP TRIGGER hold_ranking ON public.events;
DROP TRIGGER hold_ranking ON public.predictions;
DROP TRIGGER hold_ranking ON public.results;
DROP TRIGGER hold_ranking ON public.scores;
DROP FUNCTION public.ranking_v1_api_write_status(uuid,uuid);
DROP FUNCTION ranking_v1_private.gate_intact();
DROP FUNCTION ranking_v1_private.guard_write_gate();
DROP FUNCTION ranking_v1_private.set_hold(boolean);
DROP FUNCTION ranking_v1_private.comparison_intact();
DROP TABLE ranking_v1_private.write_gate;
COMMIT;
