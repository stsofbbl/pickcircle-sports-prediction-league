-- Disposable fixtures only. The release manifest and four-argument RPC stay pinned.
DO $$ BEGIN
 IF current_database() NOT IN ('ranking_hold_test','yoso_ranking_v1_test') THEN
   RAISE EXCEPTION 'wrong test database';
 END IF;
END $$;
LOCK TABLE public.predictions IN SHARE ROW EXCLUSIVE MODE NOWAIT;

-- The setting is untrusted input, never authority. Match the actual before/after
-- images after the existing owner, deadline and payload checks, including upserts.
CREATE FUNCTION ranking_v1_private.compare_prediction(p_actual jsonb) RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $f$
BEGIN
 IF nullif(current_setting('yoso.prediction_comparison',true),'')::jsonb IS DISTINCT FROM p_actual THEN
   RAISE EXCEPTION 'ranking prediction comparison required' USING ERRCODE='PT409';
 END IF;
END $f$;
REVOKE ALL ON FUNCTION ranking_v1_private.compare_prediction(jsonb) FROM PUBLIC,anon,authenticated;

-- Only resolve the comparison routine for a ranking row. Never consult the
-- submitted payload to decide which event type a row belongs to.
CREATE FUNCTION ranking_v1_private.route_prediction() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $f$
DECLARE target public.predictions%ROWTYPE;
BEGIN
 IF TG_OP='DELETE' THEN target:=OLD; ELSE target:=NEW; END IF;
 IF EXISTS(SELECT FROM public.events WHERE id=target.event_id AND preset_type='ranking_v1') THEN
   PERFORM ranking_v1_private.compare_prediction(
     jsonb_build_array(TG_OP,target.event_id,target.user_id,OLD.payload,NEW.payload));
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $f$;
REVOKE ALL ON FUNCTION ranking_v1_private.route_prediction() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER ranking_v1_require_comparison BEFORE INSERT OR UPDATE OR DELETE ON public.predictions
 FOR EACH ROW EXECUTE FUNCTION ranking_v1_private.route_prediction();

-- Function-local SET restores the caller's value on exit, even in a batch.
CREATE FUNCTION public.ranking_v1_api_checked_save(
 p_league_id uuid, p_event_id text, p_actor_id uuid, p_prediction jsonb, p_expected jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' SET yoso.prediction_comparison='' AS $f$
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
 PERFORM set_config('yoso.prediction_comparison',jsonb_build_array(
   CASE WHEN p_expected IS NULL THEN 'INSERT' ELSE 'UPDATE' END,
   p_event_id,p_actor_id,p_expected,p_prediction)::text,true);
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

-- Preserve the ability to withdraw one's own current pick without deleting a newer edit.
CREATE FUNCTION public.ranking_v1_api_checked_withdraw(
 p_league_id uuid, p_event_id text, p_actor_id uuid, p_expected jsonb
) RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path='' SET yoso.prediction_comparison='' AS $f$
DECLARE accepting boolean;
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
 PERFORM set_config('yoso.prediction_comparison',jsonb_build_array('DELETE',p_event_id,p_actor_id,p_expected,NULL)::text,true);
 DELETE FROM public.predictions WHERE event_id=p_event_id AND user_id=p_actor_id AND payload=p_expected;
 IF NOT FOUND THEN RAISE EXCEPTION 'ranking prediction changed' USING ERRCODE='PT409'; END IF;
 RETURN true;
END $f$;
REVOKE ALL ON FUNCTION public.ranking_v1_api_checked_withdraw(uuid,text,uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.ranking_v1_api_checked_withdraw(uuid,text,uuid,jsonb) TO authenticated;

-- The restore fixture already has the switch. The HTTP fixture installs it later.
DO $$ BEGIN
 IF current_database()='ranking_hold_test' THEN
   PERFORM FROM ranking_v1_private.write_gate WHERE singleton FOR UPDATE NOWAIT;
   IF NOT FOUND OR ranking_v1_private.comparison_intact() IS NOT TRUE THEN
     RAISE EXCEPTION 'incomplete comparison gate';
   END IF;
   UPDATE ranking_v1_private.write_gate SET comparison_required=true WHERE singleton;
 END IF;
END $$;
