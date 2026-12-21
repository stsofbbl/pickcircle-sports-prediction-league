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
  paused boolean NOT NULL,
  comparison_required boolean NOT NULL DEFAULT false
);
ALTER TABLE ranking_v1_private.write_gate ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ranking_v1_private.write_gate FROM PUBLIC,anon,authenticated;
INSERT INTO ranking_v1_private.write_gate(singleton,paused) VALUES (true,false);

-- Pin the optional comparison layer separately from the immutable release checks.
-- Missing functions, extra overloads or changed ownership/ACLs must not allow resume.
CREATE FUNCTION ranking_v1_private.comparison_intact() RETURNS boolean
LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $f$
  WITH expected(signature, names, result, private_fn, digest) AS (VALUES
    ('public.ranking_v1_api_pick_revision(uuid,text,uuid)', ARRAY['p_league_id','p_event_id','p_actor_id'], 'uuid', false,
     'fc78a7c1621601a98286266681d9f9b6796afe3e483125b2891a63537356061d'),
    ('ranking_v1_private.compare_prediction(jsonb)', ARRAY['p_actual'], 'void', true,
     'cb01c6e5bcdb7b26c98152f42a5f20e13aea21d40f6ae233ca32e6a238382c4f'),
    ('ranking_v1_private.route_prediction()', NULL::text[], 'trigger', true,
     '77c9a9af32467e506a7509584a7899eb4754d09b9cd9b8fe8541c61c42cc3819'),
    ('public.ranking_v1_api_checked_save(uuid,text,uuid,jsonb,jsonb,uuid)',
     ARRAY['p_league_id','p_event_id','p_actor_id','p_prediction','p_expected','p_pick_revision'], 'jsonb', false,
     'd4b17d217d86be82f9187f58a02466530b2cb423d0feb6f52eeac003f376ddc4'),
    ('public.ranking_v1_api_checked_withdraw(uuid,text,uuid,jsonb,uuid)',
     ARRAY['p_league_id','p_event_id','p_actor_id','p_expected','p_pick_revision'], 'boolean', false,
     '47b2fb902ba7059c24ccc15c5b1c08b8e8ec38f43c07483f98e80593bdcb0355')
  )
  SELECT count(*)=5 AND
    EXISTS (SELECT FROM pg_class WHERE oid=to_regclass('ranking_v1_private.pick_revisions')
      AND relowner='postgres'::regrole AND relrowsecurity AND relkind='r'
      AND NOT has_table_privilege('authenticated',oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
      AND NOT has_table_privilege('anon',oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'))
    AND (SELECT count(*) FROM pg_proc f WHERE
      (f.pronamespace='public'::regnamespace AND f.proname IN ('ranking_v1_api_checked_save','ranking_v1_api_checked_withdraw','ranking_v1_api_pick_revision'))
      OR (f.pronamespace='ranking_v1_private'::regnamespace AND f.proname IN ('route_prediction','compare_prediction')))=5
    AND (SELECT count(*)=1 AND bool_and(t.tgrelid='public.predictions'::regclass
      AND NOT t.tgisinternal AND t.tgname='ranking_v1_require_comparison'
      AND t.tgenabled='O' AND t.tgtype=31 AND t.tgqual IS NULL AND t.tgnargs=0 AND t.tgattr=''::int2vector)
      FROM pg_trigger t WHERE t.tgfoid=to_regprocedure('ranking_v1_private.route_prediction()'))
    AND (SELECT count(*) FROM pg_class WHERE oid IN ('public.events'::regclass,'public.predictions'::regclass)
      AND relrowsecurity)=2
  FROM expected e JOIN pg_proc p ON p.oid=to_regprocedure(e.signature)
  WHERE p.proowner='postgres'::regrole AND p.prosecdef=(e.result IN ('trigger','uuid')) AND p.prokind='f'
    AND p.prolang=(SELECT oid FROM pg_language WHERE lanname='plpgsql')
    AND NOT p.proisstrict AND NOT p.proretset AND p.provolatile=CASE WHEN e.result='uuid' THEN 's'::"char" ELSE 'v'::"char" END AND p.pronargdefaults=0
    AND p.proargnames IS NOT DISTINCT FROM e.names AND p.prorettype=e.result::regtype
    AND p.proconfig=CASE WHEN e.private_fn OR e.result='uuid' THEN ARRAY['search_path=""']
      ELSE ARRAY['search_path=""','yoso.prediction_comparison='] END
    AND encode(sha256(convert_to(p.prosrc,'UTF8')),'hex')=e.digest
    AND NOT has_function_privilege('anon',p.oid,'EXECUTE')
    AND has_function_privilege('authenticated',p.oid,'EXECUTE') = (NOT e.private_fn)
    AND NOT EXISTS (SELECT FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
      WHERE a.grantee<>p.proowner AND (e.private_fn OR a.grantee<>'authenticated'::regrole OR a.is_grantable))
$f$;
REVOKE ALL ON FUNCTION ranking_v1_private.comparison_intact() FROM PUBLIC,anon,authenticated;

-- Keep the name filter below in sync with the overload count in comparison_intact().
-- In HTTP tests the comparison layer is installed first. In restore tests
-- installation can happen later and makes the requirement sticky until teardown.
DO $$ BEGIN
  IF current_database()='yoso_ranking_v1_test' OR EXISTS (
    SELECT FROM pg_proc WHERE (pronamespace='public'::regnamespace
      AND proname IN ('ranking_v1_api_checked_save','ranking_v1_api_checked_withdraw','ranking_v1_api_pick_revision'))
      OR (pronamespace='ranking_v1_private'::regnamespace AND proname IN ('route_prediction','compare_prediction'))
  ) THEN
    IF ranking_v1_private.comparison_intact() IS NOT TRUE THEN
      RAISE EXCEPTION 'incomplete comparison gate';
    END IF;
    UPDATE ranking_v1_private.write_gate SET comparison_required=true WHERE singleton;
  END IF;
END $$;

-- Take the shared row lock only on ranking writes. No waiting behind a
-- transition, and no permission to proceed if the control row is missing.
CREATE FUNCTION ranking_v1_private.guard_write_gate() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $f$
DECLARE is_ranking boolean; stopped boolean; needs_comparison boolean;
BEGIN
  IF TG_TABLE_NAME='events' THEN
    is_ranking := OLD.preset_type='ranking_v1' OR NEW.preset_type='ranking_v1';
  ELSE
    SELECT EXISTS (SELECT FROM public.events
      WHERE id IN (OLD.event_id,NEW.event_id) AND preset_type='ranking_v1') INTO is_ranking;
  END IF;
  IF is_ranking THEN
    BEGIN
      SELECT paused,comparison_required INTO stopped,needs_comparison
        FROM ranking_v1_private.write_gate WHERE singleton FOR SHARE NOWAIT;
    EXCEPTION WHEN lock_not_available THEN
      stopped := true;
    END;
    IF stopped IS DISTINCT FROM false OR (needs_comparison AND ranking_v1_private.comparison_intact() IS NOT TRUE) THEN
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
DECLARE current_value boolean; needs_comparison boolean;
BEGIN
  IF NOT ranking_v1_private.gate_intact() THEN
    RAISE EXCEPTION 'incomplete write gate';
  END IF;
  SELECT paused,comparison_required INTO STRICT current_value,needs_comparison
    FROM ranking_v1_private.write_gate WHERE singleton FOR UPDATE NOWAIT;
  IF NOT target AND needs_comparison AND ranking_v1_private.comparison_intact() IS NOT TRUE THEN
    RAISE EXCEPTION 'incomplete comparison gate';
  END IF;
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
  SELECT paused OR (comparison_required AND ranking_v1_private.comparison_intact() IS NOT TRUE)
    INTO stopped FROM ranking_v1_private.write_gate WHERE singleton;
  RETURN jsonb_build_object('actorId',auth.uid(),'leagueId',p_league_id,'paused',
    stopped IS DISTINCT FROM false OR NOT ranking_v1_private.gate_intact());
END $f$;
REVOKE ALL ON FUNCTION public.ranking_v1_api_write_status(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.ranking_v1_api_write_status(uuid,uuid) TO authenticated;
COMMIT;
