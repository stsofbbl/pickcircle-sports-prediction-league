-- Disposable test transaction only. No migration or change to the pinned release.
-- Preserve the first page's PostgreSQL text ordering and member-only projection.
CREATE FUNCTION public.ranking_v1_api_more(p_league_id uuid,p_actor_id uuid,p_after text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path='' AS $f$
DECLARE items jsonb;
BEGIN
 IF auth.uid() IS NULL OR auth.uid() IS DISTINCT FROM p_actor_id
   OR NOT public.is_league_member(p_league_id) THEN
   RAISE EXCEPTION 'ranking scope denied' USING ERRCODE='42501';
 END IF;
 IF p_after IS NULL OR char_length(p_after) NOT BETWEEN 1 AND 128 THEN
   RAISE EXCEPTION 'invalid catalog cursor' USING ERRCODE='22023';
 END IF;
 WITH limited AS (
   SELECT id,name,status,sport_type,prediction_deadline FROM public.events
   WHERE league_id=p_league_id AND preset_type='ranking_v1' AND id>p_after
   ORDER BY id LIMIT 101
 )
 SELECT coalesce(jsonb_agg(to_jsonb(limited) ORDER BY id),'[]'::jsonb) INTO items FROM limited;
 RETURN jsonb_build_object('actorId',auth.uid(),'leagueId',p_league_id,
   'events',items-100,'truncated',jsonb_array_length(items)>100);
END $f$;
REVOKE ALL ON FUNCTION public.ranking_v1_api_more(uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.ranking_v1_api_more(uuid,uuid,text) TO authenticated;

-- Trial only. Match snapshot.canSubmit at statement start, before pagination.
CREATE FUNCTION public.ranking_v1_api_accepting(
 p_league_id uuid,p_actor_id uuid,p_after_id text,p_after_deadline timestamptz,
 p_unsubmitted_only boolean DEFAULT false
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path='' AS $f$
DECLARE items jsonb;
BEGIN
 IF auth.uid() IS NULL OR auth.uid() IS DISTINCT FROM p_actor_id
   OR NOT public.is_league_member(p_league_id) THEN
   RAISE EXCEPTION 'ranking scope denied' USING ERRCODE='42501';
 END IF;
 IF p_unsubmitted_only IS NULL OR (p_after_id IS NULL)<>(p_after_deadline IS NULL)
   OR char_length(p_after_id) NOT BETWEEN 1 AND 128 OR NOT isfinite(p_after_deadline) THEN
   RAISE EXCEPTION 'invalid accepting cursor' USING ERRCODE='22023';
 END IF;
 WITH limited AS (
   -- UNIQUE(event_id,user_id) gives at most one match. Return no payload or user ID.
   SELECT e.id,e.name,e.status,e.sport_type,e.prediction_deadline,
     p.event_id IS NOT NULL AS submitted
   FROM public.events e LEFT JOIN public.predictions p
     ON p.event_id=e.id AND p.user_id=auth.uid()
   WHERE e.league_id=p_league_id AND e.preset_type='ranking_v1' AND e.status='open'
     AND e.prediction_deadline>statement_timestamp()
     AND (NOT p_unsubmitted_only OR p.event_id IS NULL)
     AND (p_after_id IS NULL OR (e.prediction_deadline,e.id)>(p_after_deadline,p_after_id))
   ORDER BY e.prediction_deadline,e.id LIMIT 101
 )
 SELECT coalesce(jsonb_agg(to_jsonb(limited) ORDER BY prediction_deadline,id),'[]'::jsonb)
 INTO items FROM limited;
 RETURN jsonb_build_object('actorId',auth.uid(),'leagueId',p_league_id,
   'events',items-100,'truncated',jsonb_array_length(items)>100);
END $f$;
REVOKE ALL ON FUNCTION public.ranking_v1_api_accepting(uuid,uuid,text,timestamptz,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.ranking_v1_api_accepting(uuid,uuid,text,timestamptz,boolean) TO authenticated;
