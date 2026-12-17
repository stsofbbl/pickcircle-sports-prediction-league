-- Disposable database only. Never ship as a migration or expose this schema.
\set ON_ERROR_STOP on
-- One atomic DO block, even if pasted outside the test transaction.
DO $fixture$ BEGIN
  IF current_database() <> 'club_reinvite_test' OR to_regclass('pg_temp.club_reinvite_fixture') IS NULL THEN
    RAISE EXCEPTION 'fixture database required';
  END IF;

CREATE SCHEMA reinvite;
REVOKE ALL ON SCHEMA reinvite FROM PUBLIC, anon, authenticated;
-- Keep ordinary requests unique for life. Only the consent function can
-- append a successor to a reviewed application. Never rewrite a decision.
ALTER TABLE public.league_join_requests
  DROP CONSTRAINT league_join_requests_league_id_requester_id_key,
  ADD COLUMN previous_id uuid UNIQUE REFERENCES public.league_join_requests(id) ON DELETE CASCADE;
CREATE UNIQUE INDEX one_initial_request ON public.league_join_requests(league_id,requester_id)
  WHERE previous_id IS NULL;
CREATE UNIQUE INDEX one_pending_request ON public.league_join_requests(league_id,requester_id)
  WHERE status='pending';

CREATE TABLE reinvite.offers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  prior_id uuid NOT NULL REFERENCES public.league_join_requests(id) ON DELETE CASCADE,
  issuer uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL DEFAULT clock_timestamp()+interval '7 days',
  closed_at timestamptz
);
CREATE UNIQUE INDEX one_live_offer ON reinvite.offers(prior_id) WHERE closed_at IS NULL;
ALTER TABLE reinvite.offers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON reinvite.offers FROM PUBLIC, anon, authenticated;

-- Trial assumptions only: current club owner (not co-owner) issues an
-- invitation valid for seven days. Existing admin rules govern review.
-- Bind to a particular decision, never to a transferable club invite code.
CREATE FUNCTION reinvite.offer(prior uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  r public.league_join_requests;
  key uuid;
BEGIN
  SELECT * INTO r FROM public.league_join_requests
    WHERE id=prior AND status IN ('approved','rejected') AND public.is_league_owner(league_id)
    FOR UPDATE;
  IF NOT FOUND OR EXISTS (SELECT FROM public.league_join_requests WHERE previous_id=prior)
    OR EXISTS (SELECT FROM public.league_members WHERE league_id=r.league_id AND user_id=r.requester_id
               AND membership_status='active') THEN
    RAISE EXCEPTION 'not eligible' USING ERRCODE='42501';
  END IF;
  UPDATE reinvite.offers SET closed_at=clock_timestamp() WHERE prior_id=prior AND closed_at IS NULL
    AND (expires_at<=clock_timestamp() OR issuer<>auth.uid());
  SELECT id INTO key FROM reinvite.offers WHERE prior_id=prior AND closed_at IS NULL;
  IF NOT FOUND THEN
    INSERT INTO reinvite.offers(prior_id,issuer) VALUES(prior,auth.uid()) RETURNING id INTO key;
  END IF;
  RETURN key;
END $$;

CREATE FUNCTION reinvite.inbox() RETURNS TABLE(invitation uuid, club_name text, expires_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT o.id,l.name,o.expires_at FROM reinvite.offers o
  JOIN public.league_join_requests r ON r.id=o.prior_id
  JOIN public.leagues l ON l.id=r.league_id
  JOIN public.league_members m ON m.league_id=l.id AND m.user_id=o.issuer
  WHERE r.requester_id=auth.uid() AND m.role='owner' AND m.membership_status='active'
    AND o.closed_at IS NULL AND o.expires_at>statement_timestamp()
$$;

CREATE FUNCTION reinvite.cancel(invitation uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  UPDATE reinvite.offers o SET closed_at=clock_timestamp()
  FROM public.league_join_requests r WHERE o.id=invitation AND o.closed_at IS NULL AND r.id=o.prior_id
    AND (r.requester_id=auth.uid() OR public.is_league_owner(r.league_id));
  IF NOT FOUND THEN RAISE EXCEPTION 'unavailable' USING ERRCODE='42501'; END IF;
END $$;

CREATE FUNCTION reinvite.accept(invitation uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  r public.league_join_requests;
  key uuid;
BEGIN
  -- Lock in the same order as offer. Recheck validity after waiting.
  SELECT q.* INTO r FROM public.league_join_requests q JOIN reinvite.offers o ON o.prior_id=q.id
    WHERE o.id=invitation AND q.requester_id=auth.uid() FOR UPDATE OF q;
  IF NOT FOUND OR EXISTS (SELECT FROM public.league_members WHERE league_id=r.league_id
     AND user_id=r.requester_id AND membership_status='active') THEN
    RAISE EXCEPTION 'unavailable' USING ERRCODE='42501';
  END IF;
  UPDATE reinvite.offers o SET closed_at=clock_timestamp()
    WHERE o.id=invitation AND o.closed_at IS NULL AND o.expires_at>clock_timestamp()
      AND EXISTS (SELECT FROM public.league_members m WHERE m.league_id=r.league_id
        AND m.user_id=o.issuer AND m.role='owner' AND m.membership_status='active');
  IF NOT FOUND THEN RAISE EXCEPTION 'unavailable' USING ERRCODE='42501'; END IF;
  INSERT INTO public.league_join_requests(league_id,requester_id,previous_id,requested_at)
    VALUES(r.league_id,r.requester_id,r.id,greatest(clock_timestamp(),r.requested_at+interval '1 microsecond'))
    RETURNING id INTO key;
  RETURN key;
END $$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA reinvite FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA reinvite TO authenticated;
GRANT EXECUTE ON FUNCTION reinvite.offer(uuid), reinvite.accept(uuid), reinvite.cancel(uuid),
  reinvite.inbox() TO authenticated;
END $fixture$;
