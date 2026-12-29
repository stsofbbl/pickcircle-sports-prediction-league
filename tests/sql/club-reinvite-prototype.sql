-- Disposable database only. Never ship as a migration or expose this schema.
\set ON_ERROR_STOP on
-- One atomic DO block, even if pasted outside the test transaction.
DO $fixture$ BEGIN
  IF to_regclass('pg_temp.club_reinvite_fixture') IS NULL OR NOT (
    current_database()='club_reinvite_test' OR (
      current_database()='yoso_ranking_v1_test'
      AND current_setting('yoso.http_fixture',true) IS NOT DISTINCT FROM 'on'
      AND to_regrole('yoso_ranking_authenticator') IS NOT NULL
    )
  ) THEN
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
  blocked_until timestamptz,
  decision text CHECK (decision IN ('withdraw','cancel','accept')),
  closed_at timestamptz
);
CREATE UNIQUE INDEX one_live_offer ON reinvite.offers(prior_id) WHERE closed_at IS NULL;
ALTER TABLE reinvite.offers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON reinvite.offers FROM PUBLIC, anon, authenticated;

-- A retained profile is not proof of a live account. Serialize admission
-- with profile archival, including a review queued before Auth deletion.
CREATE VIEW reinvite.recipients AS
  SELECT id,display_name FROM public.profiles WHERE deleted_at IS NULL AND auth_user_id=id;
REVOKE ALL ON reinvite.recipients FROM PUBLIC, anon, authenticated;

CREATE FUNCTION reinvite.require_recipient()
RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  PERFORM 1 FROM reinvite.recipients WHERE id=NEW.requester_id FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'unavailable' USING ERRCODE='42501'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER require_recipient BEFORE INSERT OR UPDATE OF status ON public.league_join_requests
  FOR EACH ROW WHEN (NEW.status IN ('pending','approved')) EXECUTE FUNCTION reinvite.require_recipient();

-- Correlate only a pending application. The key is not an authorization
-- credential. Closing a request through either review path removes it.
CREATE TABLE reinvite.review_keys (
  request_id uuid PRIMARY KEY REFERENCES public.league_join_requests(id) ON DELETE CASCADE,
  league_id uuid NOT NULL,
  requester_id uuid NOT NULL,
  review_key uuid NOT NULL UNIQUE DEFAULT gen_random_uuid()
);
ALTER TABLE reinvite.review_keys ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON reinvite.review_keys FROM PUBLIC,anon,authenticated;
INSERT INTO reinvite.review_keys(request_id,league_id,requester_id)
  SELECT id,league_id,requester_id FROM public.league_join_requests WHERE status='pending';

CREATE FUNCTION reinvite.sync_review_key() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  IF TG_OP='UPDATE' THEN
    DELETE FROM reinvite.review_keys WHERE request_id=OLD.id;
  END IF;
  IF NEW.status='pending' THEN
    INSERT INTO reinvite.review_keys(request_id,league_id,requester_id)
      VALUES(NEW.id,NEW.league_id,NEW.requester_id);
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER sync_review_key AFTER INSERT OR UPDATE OF league_id,requester_id,status
  ON public.league_join_requests FOR EACH ROW EXECUTE FUNCTION reinvite.sync_review_key();

CREATE FUNCTION public.club_review_queue(p_league_id uuid)
RETURNS TABLE(request_id uuid,league_id uuid,requester_display_name text,requested_at timestamptz,
  review_key uuid,reviewable boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF public.is_league_admin(p_league_id) IS NOT TRUE THEN
    RAISE EXCEPTION 'unavailable' USING ERRCODE='42501';
  END IF;
  RETURN QUERY SELECT r.id,r.league_id,CASE WHEN p.id IS NULL THEN '退会済み' ELSE p.display_name END,
    r.requested_at,k.review_key,p.id IS NOT NULL
    FROM public.league_join_requests r JOIN reinvite.review_keys k
      ON k.request_id=r.id AND k.league_id=r.league_id AND k.requester_id=r.requester_id
    LEFT JOIN reinvite.recipients p ON p.id=r.requester_id
    WHERE r.league_id=p_league_id AND r.status='pending' ORDER BY r.requested_at,r.id;
END $$;

CREATE FUNCTION public.decide_club_request(p_league_id uuid,p_request_id uuid,p_review_key uuid,p_approve boolean)
RETURNS TABLE(request_id uuid,league_id uuid,review_key uuid,request_status text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF p_approve IS NULL OR public.is_league_admin(p_league_id) IS NOT TRUE THEN
    RAISE EXCEPTION 'unavailable' USING ERRCODE='42501';
  END IF;
  PERFORM 1 FROM public.league_join_requests r JOIN reinvite.review_keys k
    ON k.request_id=r.id AND k.league_id=r.league_id AND k.requester_id=r.requester_id
    WHERE r.id=p_request_id AND r.league_id=p_league_id AND r.status='pending'
      AND k.review_key=p_review_key FOR UPDATE OF r;
  IF NOT FOUND THEN RAISE EXCEPTION 'unavailable' USING ERRCODE='42501'; END IF;
  RETURN QUERY SELECT d.request_id,d.league_id,p_review_key,d.request_status
    FROM public.review_club_join_request(p_request_id,p_approve) d;
END $$;
-- A record describes the current decision, not which tab sent it.
CREATE FUNCTION public.my_club_review(p_league_id uuid,p_request_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT jsonb_build_object('request_id',r.id,'league_id',r.league_id,'status',r.status)
    FROM public.league_join_requests r
    WHERE r.league_id=p_league_id AND r.id=p_request_id AND public.is_league_admin(p_league_id)
      AND r.reviewed_by=auth.uid() AND r.reviewed_at IS NOT NULL AND r.status IN ('approved','rejected')
$$;
REVOKE ALL ON FUNCTION public.my_club_review(uuid,uuid),public.club_review_queue(uuid),public.decide_club_request(uuid,uuid,uuid,boolean)
  FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.my_club_review(uuid,uuid),public.club_review_queue(uuid),public.decide_club_request(uuid,uuid,uuid,boolean)
  TO authenticated;

-- Only selectable decisions, scoped to one owned club. Do not return
-- account IDs, contact details or a reason for an omitted candidate.
CREATE FUNCTION reinvite.candidates(club uuid)
RETURNS TABLE(prior uuid, display_name text, reviewed_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT r.id,p.display_name,r.reviewed_at
  FROM public.league_join_requests r JOIN reinvite.recipients p ON p.id=r.requester_id
  WHERE r.league_id=club AND public.is_league_owner(club)
    AND r.status IN ('approved','rejected') AND r.reviewed_at IS NOT NULL
    AND NOT EXISTS (SELECT FROM public.league_join_requests q WHERE q.previous_id=r.id)
    AND NOT EXISTS (SELECT FROM public.league_members m WHERE m.league_id=club
      AND m.user_id=r.requester_id AND m.membership_status='active')
    AND NOT EXISTS (SELECT FROM reinvite.offers o WHERE o.prior_id=r.id AND
      (o.blocked_until>statement_timestamp() OR (o.closed_at IS NULL AND o.expires_at>statement_timestamp())))
  ORDER BY r.reviewed_at DESC, r.id
$$;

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
    WHERE id=prior AND reviewed_at IS NOT NULL AND status IN ('approved','rejected') AND public.is_league_owner(league_id)
    FOR UPDATE;
  IF NOT FOUND OR EXISTS (SELECT FROM reinvite.offers WHERE prior_id=prior AND blocked_until>clock_timestamp())
    OR EXISTS (SELECT FROM public.league_join_requests WHERE previous_id=prior)
    OR EXISTS (SELECT FROM public.league_members WHERE league_id=r.league_id AND user_id=r.requester_id
               AND membership_status='active') THEN
    RAISE EXCEPTION 'not eligible' USING ERRCODE='42501';
  END IF;
  PERFORM 1 FROM reinvite.recipients WHERE id=r.requester_id FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'unavailable' USING ERRCODE='42501'; END IF;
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
  JOIN reinvite.recipients p ON p.id=r.requester_id
  JOIN public.leagues l ON l.id=r.league_id
  JOIN public.league_members m ON m.league_id=l.id AND m.user_id=o.issuer
  WHERE r.requester_id=auth.uid() AND m.role='owner' AND m.membership_status='active'
    AND o.closed_at IS NULL AND o.expires_at>statement_timestamp()
$$;

-- Recipient account-wide snapshot for a fresh browser. A later offer
-- supersedes the previous decision even after it expires or is withdrawn.
-- Only actionable invitations carry an identifier.
CREATE FUNCTION reinvite.recipient_panel()
RETURNS TABLE(invitation uuid, club_name text, state text, state_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT i.invitation,i.club_name,'invited'::text AS state,i.expires_at AS state_at
  FROM reinvite.inbox() i
  UNION ALL
  SELECT NULL::uuid,l.name,r.status,
    CASE WHEN r.status='pending' THEN r.requested_at ELSE r.reviewed_at END
  FROM public.league_join_requests r JOIN public.leagues l ON l.id=r.league_id
  JOIN reinvite.recipients p ON p.id=r.requester_id
  WHERE r.requester_id=auth.uid() AND r.previous_id IS NOT NULL
    AND NOT EXISTS (SELECT FROM public.league_join_requests q WHERE q.previous_id=r.id)
    AND NOT EXISTS (SELECT FROM reinvite.offers o WHERE o.prior_id=r.id)
    AND (r.status<>'approved' OR EXISTS (
      SELECT FROM public.league_members m WHERE m.league_id=r.league_id
        AND m.user_id=r.requester_id AND m.membership_status='active'))
  ORDER BY state_at DESC,club_name
$$;

-- One snapshot prevents showing the same decision as both selectable and sent.
CREATE FUNCTION reinvite.owner_panel(club uuid)
RETURNS TABLE(prior uuid, display_name text, reviewed_at timestamptz, invitation uuid, expires_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT c.*,NULL::uuid AS invitation,NULL::timestamptz AS expires_at FROM reinvite.candidates(club) c
  UNION ALL
  SELECT r.id,p.display_name,r.reviewed_at,o.id,o.expires_at
  FROM reinvite.offers o JOIN public.league_join_requests r ON r.id=o.prior_id
  JOIN reinvite.recipients p ON p.id=r.requester_id
  WHERE r.league_id=club AND public.is_league_owner(club) AND o.issuer=auth.uid()
    AND o.closed_at IS NULL AND o.expires_at>statement_timestamp()
  ORDER BY expires_at NULLS LAST, reviewed_at DESC, prior
$$;

-- Reconcile only the caller's own action. Absence is never proof of success.
CREATE FUNCTION reinvite.receipt(invitation uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT o.decision FROM reinvite.offers o JOIN public.league_join_requests r ON r.id=o.prior_id
  JOIN reinvite.recipients p ON p.id=r.requester_id
  WHERE o.id=invitation AND (
    (o.decision='withdraw' AND o.issuer=auth.uid() AND public.is_league_owner(r.league_id))
    OR (o.decision IN ('cancel','accept') AND r.requester_id=auth.uid()))
$$;

CREATE FUNCTION reinvite.cancel(invitation uuid, withdraw boolean DEFAULT false) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE decision_time timestamptz;
BEGIN
  -- Serialize declines with offer and accept on the same decision first.
  PERFORM 1 FROM public.league_join_requests r JOIN reinvite.offers o ON o.prior_id=r.id
    JOIN reinvite.recipients p ON p.id=r.requester_id
    WHERE o.id=invitation AND ((NOT withdraw AND r.requester_id=auth.uid())
      OR (withdraw AND o.issuer=auth.uid() AND public.is_league_owner(r.league_id)))
    FOR UPDATE OF r FOR SHARE OF p;
  IF NOT FOUND THEN RAISE EXCEPTION 'unavailable' USING ERRCODE='42501'; END IF;
  -- A decline or withdrawal must also stop a stale retry from reissuing.
  decision_time := clock_timestamp();
  UPDATE reinvite.offers o SET closed_at=decision_time,blocked_until=decision_time+interval '168 hours',
    decision=CASE WHEN withdraw THEN 'withdraw' ELSE 'cancel' END
  FROM public.league_join_requests r JOIN public.league_members m ON m.league_id=r.league_id
  WHERE o.id=invitation AND o.closed_at IS NULL AND r.id=o.prior_id AND o.expires_at>decision_time
    AND m.user_id=o.issuer AND m.role='owner' AND m.membership_status='active'
    AND ((NOT withdraw AND r.requester_id=auth.uid()) OR (withdraw AND o.issuer=auth.uid()));
  IF NOT FOUND THEN RAISE EXCEPTION 'unavailable' USING ERRCODE='42501'; END IF;
  RETURN invitation;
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
  UPDATE reinvite.offers o SET closed_at=clock_timestamp(),decision='accept'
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
GRANT EXECUTE ON FUNCTION reinvite.offer(uuid), reinvite.accept(uuid), reinvite.cancel(uuid,boolean),
  reinvite.receipt(uuid), reinvite.owner_panel(uuid),
  reinvite.inbox(), reinvite.recipient_panel(), reinvite.candidates(uuid) TO authenticated;
END $fixture$;
