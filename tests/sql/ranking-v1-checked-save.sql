-- Disposable fixtures only. The release manifest and four-argument RPC stay pinned.
CREATE FUNCTION public.ranking_v1_api_checked_save(
 p_league_id uuid, p_event_id text, p_actor_id uuid, p_prediction jsonb, p_expected jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $f$
DECLARE saved jsonb; accepting boolean;
BEGIN
 IF auth.uid() IS NULL OR auth.uid() IS DISTINCT FROM p_actor_id
    OR NOT public.is_league_member(p_league_id) THEN
   RAISE EXCEPTION 'ranking scope denied' USING ERRCODE='42501';
 END IF;
 SELECT status='open' AND prediction_deadline>clock_timestamp() INTO accepting
 FROM public.events WHERE id=p_event_id AND league_id=p_league_id AND preset_type='ranking_v1';
 IF NOT FOUND THEN RAISE EXCEPTION 'ranking scope denied' USING ERRCODE='42501'; END IF;
 -- RLS may hide an expired UPDATE. Give the same guidance as the write trigger,
 -- which still validates deadlines, membership and the new order at write time.
 IF accepting IS NOT TRUE THEN
   RAISE EXCEPTION 'ranking prediction closed or unauthorized' USING ERRCODE='42501';
 END IF;
 IF p_expected IS NULL THEN
   INSERT INTO public.predictions(event_id,user_id,payload) VALUES(p_event_id,auth.uid(),p_prediction)
   ON CONFLICT(event_id,user_id) DO NOTHING RETURNING payload INTO saved;
 ELSE
   -- Never recreate a deleted pick. PostgreSQL rechecks this predicate after a row wait.
   UPDATE public.predictions SET payload=p_prediction
   WHERE event_id=p_event_id AND user_id=auth.uid() AND payload=p_expected
   RETURNING payload INTO saved;
 END IF;
 IF NOT FOUND THEN RAISE EXCEPTION 'ranking prediction changed' USING ERRCODE='PT409'; END IF;
 IF saved IS DISTINCT FROM p_prediction THEN RAISE EXCEPTION 'ranking save not confirmed' USING ERRCODE='55000'; END IF;
 RETURN jsonb_build_object('actorId',auth.uid(),'leagueId',p_league_id,'eventId',p_event_id,'prediction',saved);
END $f$;
REVOKE ALL ON FUNCTION public.ranking_v1_api_checked_save(uuid,text,uuid,jsonb,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.ranking_v1_api_checked_save(uuid,text,uuid,jsonb,jsonb) TO authenticated;
