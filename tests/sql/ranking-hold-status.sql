-- Disposable fixtures only. Advisory for the UI; the write triggers remain authoritative.
CREATE FUNCTION public.ranking_v1_api_write_status(p_league_id uuid,p_actor_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path='' AS $f$
BEGIN
  IF auth.uid() IS NULL OR auth.uid() IS DISTINCT FROM p_actor_id
    OR NOT public.is_league_member(p_league_id) THEN
    RAISE EXCEPTION 'ranking scope denied' USING ERRCODE='42501';
  END IF;
  -- Treat even a partial hold or disabled trigger as read-only.
  RETURN jsonb_build_object('actorId',auth.uid(),'leagueId',p_league_id,'paused',EXISTS (
    SELECT FROM pg_catalog.pg_trigger
    WHERE tgname='hold_ranking' AND tgrelid IN ('public.events'::regclass,
      'public.predictions'::regclass,'public.results'::regclass,'public.scores'::regclass)
  ));
END $f$;
REVOKE ALL ON FUNCTION public.ranking_v1_api_write_status(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.ranking_v1_api_write_status(uuid,uuid) TO authenticated;
