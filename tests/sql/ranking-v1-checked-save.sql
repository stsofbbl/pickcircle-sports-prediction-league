-- Disposable fixtures only. The release manifest and four-argument RPC stay pinned.
DO $$ BEGIN
 IF current_database() NOT IN ('ranking_hold_test','yoso_ranking_v1_test') THEN
   RAISE EXCEPTION 'wrong test database';
 END IF;
END $$;
LOCK TABLE public.predictions IN SHARE ROW EXCLUSIVE MODE NOWAIT;

-- One installation-specific starting revision, then a private revision per
-- member/event. Keep the revision after withdrawal, never the previous order.
CREATE TABLE ranking_v1_private.pick_revisions (
 event_id text REFERENCES public.events(id) ON DELETE CASCADE,
 user_id uuid REFERENCES public.profiles(id) ON DELETE CASCADE,
 revision uuid NOT NULL DEFAULT gen_random_uuid(),
 CHECK ((event_id IS NULL) = (user_id IS NULL)),
 UNIQUE NULLS NOT DISTINCT (event_id,user_id)
);
ALTER TABLE ranking_v1_private.pick_revisions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ranking_v1_private.pick_revisions FROM PUBLIC,anon,authenticated;
INSERT INTO ranking_v1_private.pick_revisions DEFAULT VALUES;
INSERT INTO ranking_v1_private.pick_revisions(event_id,user_id)
 SELECT p.event_id,p.user_id FROM public.predictions p JOIN public.events e ON e.id=p.event_id
 WHERE e.preset_type='ranking_v1';

-- Called inside the same STABLE statement as the viewer snapshot.
CREATE FUNCTION public.ranking_v1_api_pick_revision(p_league_id uuid,p_event_id text,p_actor_id uuid)
RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $f$
BEGIN
 IF auth.uid() IS NULL OR auth.uid() IS DISTINCT FROM p_actor_id
    OR public.is_league_member(p_league_id) IS NOT TRUE OR NOT EXISTS(
      SELECT FROM public.events WHERE id=p_event_id AND league_id=p_league_id AND preset_type='ranking_v1') THEN
   RAISE EXCEPTION 'ranking scope denied' USING ERRCODE='42501';
 END IF;
 -- Equality marker only. Bind even a first submission to the membership
 -- visible at read time. Re-approval advances joined_at.
 RETURN (SELECT md5(jsonb_build_array(p_league_id,p_event_id,p_actor_id,extract(epoch FROM lm.joined_at),
     coalesce(r.revision,seed.revision))::text)::uuid
   FROM public.league_members lm
   CROSS JOIN ranking_v1_private.pick_revisions seed
   LEFT JOIN ranking_v1_private.pick_revisions r ON r.event_id=p_event_id AND r.user_id=p_actor_id
   WHERE seed.event_id IS NULL AND lm.league_id=p_league_id AND lm.user_id=p_actor_id
     AND lm.membership_status='active');
END $f$;
REVOKE ALL ON FUNCTION public.ranking_v1_api_pick_revision(uuid,text,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.ranking_v1_api_pick_revision(uuid,text,uuid) TO authenticated;

-- The setting is untrusted input, never authority. Match the actual before/after
-- images after the existing owner, deadline and payload checks, including upserts.
CREATE FUNCTION ranking_v1_private.compare_prediction(p_actual jsonb) RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $f$
DECLARE expected jsonb:=nullif(current_setting('yoso.prediction_comparison',true),'')::jsonb;
 prior uuid; target text:=p_actual->>1; member_id uuid:=(p_actual->>2)::uuid;
BEGIN
 IF jsonb_typeof(expected) IS DISTINCT FROM 'array' OR (expected - 5) IS DISTINCT FROM p_actual
    OR jsonb_array_length(expected)<>6 THEN
   RAISE EXCEPTION 'ranking prediction comparison required' USING ERRCODE='PT409';
 END IF;
 -- The existing prediction guard already holds the active membership row.
 SELECT revision INTO prior FROM ranking_v1_private.pick_revisions
   WHERE event_id=target AND user_id=member_id;
 IF expected->>5 IS NULL OR (expected->>5)::uuid IS DISTINCT FROM public.ranking_v1_api_pick_revision(
   (SELECT league_id FROM public.events WHERE id=target),target,member_id) THEN
   RAISE EXCEPTION 'ranking prediction changed' USING ERRCODE='PT409';
 END IF;
 -- Change the revision under the same transaction as the guarded row. A
 -- losing insert, failed validation or disconnected writer rolls back both.
 IF p_actual->>0='INSERT' AND prior IS NULL THEN
   INSERT INTO ranking_v1_private.pick_revisions(event_id,user_id) VALUES(target,member_id)
     ON CONFLICT(event_id,user_id) DO NOTHING;
 ELSE
   UPDATE ranking_v1_private.pick_revisions SET revision=gen_random_uuid()
    WHERE event_id=target AND user_id=member_id AND revision=prior;
 END IF;
 IF NOT FOUND THEN RAISE EXCEPTION 'ranking prediction changed' USING ERRCODE='PT409'; END IF;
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
 p_league_id uuid, p_event_id text, p_actor_id uuid, p_prediction jsonb, p_expected jsonb, p_pick_revision uuid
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
   p_event_id,p_actor_id,p_expected,p_prediction,p_pick_revision)::text,true);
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
REVOKE ALL ON FUNCTION public.ranking_v1_api_checked_save(uuid,text,uuid,jsonb,jsonb,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.ranking_v1_api_checked_save(uuid,text,uuid,jsonb,jsonb,uuid) TO authenticated;

-- Preserve the ability to withdraw one's own current pick without deleting a newer edit.
CREATE FUNCTION public.ranking_v1_api_checked_withdraw(
 p_league_id uuid, p_event_id text, p_actor_id uuid, p_expected jsonb, p_pick_revision uuid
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
 PERFORM set_config('yoso.prediction_comparison',jsonb_build_array('DELETE',p_event_id,p_actor_id,p_expected,NULL,p_pick_revision)::text,true);
 DELETE FROM public.predictions WHERE event_id=p_event_id AND user_id=p_actor_id AND payload=p_expected;
 IF NOT FOUND THEN RAISE EXCEPTION 'ranking prediction changed' USING ERRCODE='PT409'; END IF;
 RETURN true;
END $f$;
REVOKE ALL ON FUNCTION public.ranking_v1_api_checked_withdraw(uuid,text,uuid,jsonb,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.ranking_v1_api_checked_withdraw(uuid,text,uuid,jsonb,uuid) TO authenticated;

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
