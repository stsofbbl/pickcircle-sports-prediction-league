-- Exercise only the synthetic authenticated identities in club-history-setup.sql.
SET ROLE authenticated;
DO $$
DECLARE
  owner_id uuid := '00000000-0000-0000-0000-000000000001';
  club uuid := '00000000-0000-0000-0000-000000000010';
  actor uuid;
  req uuid;
  decision boolean;
  expected text;
BEGIN
  FOREACH decision IN ARRAY ARRAY[false,true] LOOP
    actor := CASE WHEN decision THEN '00000000-0000-0000-0000-000000000002'
                  ELSE '00000000-0000-0000-0000-000000000003' END;
    expected := CASE WHEN decision THEN 'approved' ELSE 'rejected' END;
    PERFORM set_config('request.jwt.claim.sub',actor::text,true);
    SELECT request_id INTO STRICT req FROM public.request_club_join(club) WHERE request_status = 'pending';
    BEGIN
      PERFORM public.review_club_join_request(req,true);
      RAISE EXCEPTION 'applicant approved their own request';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    PERFORM set_config('request.jwt.claim.sub',owner_id::text,true);
    PERFORM public.review_club_join_request(req,decision);
    IF decision THEN PERFORM public.remove_club_member(club,actor); END IF;
    PERFORM set_config('request.jwt.claim.sub',actor::text,true);
    -- The current unique constraint covers reviewed requests too. Revisit
    -- this expectation if a future migration permits a new application.
    BEGIN
      PERFORM public.request_club_join(club);
      RAISE EXCEPTION 'unexpected reapplication';
    EXCEPTION WHEN unique_violation THEN NULL;
    END;
    IF EXISTS (SELECT FROM public.list_my_clubs())
       OR (SELECT count(*) FROM public.list_my_club_join_requests()) <> 1
       OR NOT EXISTS (SELECT FROM public.list_my_club_join_requests()
                      WHERE request_id = req AND league_id = club AND request_status = expected)
    THEN RAISE EXCEPTION 'incorrect history or membership after %', expected;
    END IF;
  END LOOP;
END $$;

SELECT 'club-history-checked';
