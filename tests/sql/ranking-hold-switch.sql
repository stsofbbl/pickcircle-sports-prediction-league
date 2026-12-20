-- Isolated comparison only. Install once on the disposable ranking copy.
BEGIN;
SET LOCAL search_path=pg_catalog;
DO $$ BEGIN
  IF current_database()='yoso_ranking_v1_test' AND to_regrole('yoso_ranking_authenticator') IS NOT NULL
    AND current_setting('yoso.http_fixture',true) IS NOT DISTINCT FROM 'on' THEN
    -- Only exchange the known legacy stub in the disposable HTTP run.
    IF NOT EXISTS (SELECT FROM pg_proc WHERE oid='public.ranking_v1_api_write_status(uuid,uuid)'::regprocedure
      AND proowner='postgres'::regrole AND NOT prosecdef
      AND encode(sha256(convert_to(prosrc,'UTF8')),'hex')=
        '205e1bef9847ac42011608c5fa7da105e9fb2ad8f2ce07c9a530e7517e731bbe') THEN
      RAISE EXCEPTION 'unexpected status function';
    END IF;
    DROP FUNCTION public.ranking_v1_api_write_status(uuid,uuid);
  ELSIF current_database()<>'ranking_hold_test' THEN
    RAISE EXCEPTION 'wrong test database';
  END IF;
END $$;
LOCK TABLE public.events, public.predictions, public.results, public.scores IN SHARE ROW EXCLUSIVE MODE NOWAIT;

CREATE TABLE ranking_v1_private.write_gate (
  singleton boolean PRIMARY KEY CHECK (singleton),
  paused boolean NOT NULL
);
ALTER TABLE ranking_v1_private.write_gate ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ranking_v1_private.write_gate FROM PUBLIC,anon,authenticated;
INSERT INTO ranking_v1_private.write_gate VALUES (true,false);

-- Take the shared row lock only on ranking writes. No waiting behind a
-- transition, and no permission to proceed if the control row is missing.
CREATE FUNCTION ranking_v1_private.guard_write_gate() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $f$
DECLARE is_ranking boolean; stopped boolean;
BEGIN
  IF TG_TABLE_NAME='events' THEN
    is_ranking := OLD.preset_type='ranking_v1' OR NEW.preset_type='ranking_v1';
  ELSE
    SELECT EXISTS (SELECT FROM public.events
      WHERE id IN (OLD.event_id,NEW.event_id) AND preset_type='ranking_v1') INTO is_ranking;
  END IF;
  IF is_ranking THEN
    BEGIN
      SELECT paused INTO stopped FROM ranking_v1_private.write_gate WHERE singleton FOR SHARE NOWAIT;
    EXCEPTION WHEN lock_not_available THEN
      stopped := true;
    END;
    IF stopped IS DISTINCT FROM false THEN
      RAISE EXCEPTION 'ranking writes paused' USING ERRCODE='55000';
    END IF;
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $f$;
REVOKE ALL ON FUNCTION ranking_v1_private.guard_write_gate() FROM PUBLIC,anon,authenticated;

CREATE TRIGGER hold_ranking BEFORE INSERT OR UPDATE OR DELETE ON public.events
  FOR EACH ROW EXECUTE FUNCTION ranking_v1_private.guard_write_gate();
CREATE TRIGGER hold_ranking BEFORE INSERT OR UPDATE OR DELETE ON public.predictions
  FOR EACH ROW EXECUTE FUNCTION ranking_v1_private.guard_write_gate();
CREATE TRIGGER hold_ranking BEFORE INSERT OR UPDATE OR DELETE ON public.results
  FOR EACH ROW EXECUTE FUNCTION ranking_v1_private.guard_write_gate();
CREATE TRIGGER hold_ranking BEFORE INSERT OR UPDATE OR DELETE ON public.scores
  FOR EACH ROW EXECUTE FUNCTION ranking_v1_private.guard_write_gate();

-- tgtype 31 = row-level BEFORE INSERT, UPDATE and DELETE.
CREATE FUNCTION ranking_v1_private.gate_intact() RETURNS boolean
LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $f$
  SELECT count(*)=4 FROM pg_catalog.pg_trigger
    WHERE tgname='hold_ranking' AND tgenabled='O' AND tgtype=31 AND tgqual IS NULL
      AND tgattr=''::int2vector AND tgfoid='ranking_v1_private.guard_write_gate()'::regprocedure
      AND tgrelid IN ('public.events'::regclass,'public.predictions'::regclass,
        'public.results'::regclass,'public.scores'::regclass)
$f$;
REVOKE ALL ON FUNCTION ranking_v1_private.gate_intact() FROM PUBLIC,anon,authenticated;

-- Owner only. A successful transition never overtakes a ranking writer.
CREATE FUNCTION ranking_v1_private.set_hold(target boolean) RETURNS boolean
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $f$
DECLARE current_value boolean;
BEGIN
  IF NOT ranking_v1_private.gate_intact() THEN
    RAISE EXCEPTION 'incomplete write gate';
  END IF;
  SELECT paused INTO STRICT current_value FROM ranking_v1_private.write_gate WHERE singleton FOR UPDATE NOWAIT;
  IF current_value IS DISTINCT FROM target THEN
    UPDATE ranking_v1_private.write_gate SET paused=target WHERE singleton;
  END IF;
  RETURN target;
END $f$;
REVOKE ALL ON FUNCTION ranking_v1_private.set_hold(boolean) FROM PUBLIC,anon,authenticated;

-- Alternative fixture only. The client gets the last committed state, never
-- table access. The guard above also rejects writes during the transition.
CREATE FUNCTION public.ranking_v1_api_write_status(p_league_id uuid,p_actor_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $f$
DECLARE stopped boolean;
BEGIN
  IF auth.uid() IS NULL OR auth.uid() IS DISTINCT FROM p_actor_id
    OR public.is_league_member(p_league_id) IS NOT TRUE THEN
    RAISE EXCEPTION 'ranking scope denied' USING ERRCODE='42501';
  END IF;
  SELECT paused INTO stopped FROM ranking_v1_private.write_gate WHERE singleton;
  RETURN jsonb_build_object('actorId',auth.uid(),'leagueId',p_league_id,'paused',
    stopped IS DISTINCT FROM false OR NOT ranking_v1_private.gate_intact());
END $f$;
REVOKE ALL ON FUNCTION public.ranking_v1_api_write_status(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.ranking_v1_api_write_status(uuid,uuid) TO authenticated;
COMMIT;
