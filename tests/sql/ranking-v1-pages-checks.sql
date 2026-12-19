-- Disposable cluster only. Run inside a transaction with the ranking fixture.
SET LOCAL request.jwt.claim.sub='00000000-0000-0000-0000-000000000001';
SET LOCAL ROLE authenticated;
DO $test$
DECLARE
 club uuid:='00000000-0000-0000-0000-000000000010';
 owner_id uuid:=auth.uid();
 member_id uuid:='00000000-0000-0000-0000-000000000002';
 expected text[]; seen text[]; page jsonb; cursor_id text;
 n integer; target integer; actor uuid;
BEGIN
 SELECT count(*) INTO n FROM public.events WHERE league_id=club AND preset_type='ranking_v1';
 FOREACH target IN ARRAY ARRAY[99,100,101,200,201,213] LOOP
   PERFORM set_config('request.jwt.claim.sub',owner_id::text,true);
   WHILE n<target LOOP
     n:=n+1;
     PERFORM public.ranking_v1_api_create_draft(club,'00001234-0000-4000-8000-'||lpad(n::text,12,'0'),
       owner_id,'Same name','soccer',now()+interval '2 days',(SELECT config FROM inputs));
   END LOOP;
   SELECT array_agg(id ORDER BY id) INTO expected FROM public.events
     WHERE league_id=club AND preset_type='ranking_v1';
   FOREACH actor IN ARRAY ARRAY[owner_id,member_id] LOOP
     PERFORM set_config('request.jwt.claim.sub',actor::text,true);
     seen:='{}';
     page:=public.ranking_v1_api_list(club,actor);
     LOOP
       IF page->>'actorId' IS DISTINCT FROM actor::text OR page->>'leagueId' IS DISTINCT FROM club::text
         OR jsonb_array_length(page->'events') IS DISTINCT FROM least(100,target-cardinality(seen))
         OR (page->>'truncated')::boolean IS DISTINCT FROM (target-cardinality(seen)>100)
         THEN RAISE EXCEPTION 'unexpected page at % of %',cardinality(seen),target; END IF;
       seen:=seen||ARRAY(SELECT e->>'id' FROM jsonb_array_elements(page->'events') e);
       cursor_id:=seen[cardinality(seen)];
       EXIT WHEN NOT (page->>'truncated')::boolean;
       page:=public.ranking_v1_api_more(club,actor,cursor_id);
     END LOOP;
     IF seen IS DISTINCT FROM expected OR public.ranking_v1_api_more(club,actor,cursor_id)->'events' IS DISTINCT FROM '[]'::jsonb
       THEN RAISE EXCEPTION 'page gap or duplicate'; END IF;
   END LOOP;
 END LOOP;
 BEGIN PERFORM public.ranking_v1_api_more(club,owner_id,cursor_id);
   RAISE EXCEPTION 'actor mismatch accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000003',true);
 BEGIN PERFORM public.ranking_v1_api_more(club,auth.uid(),cursor_id);
   RAISE EXCEPTION 'nonmember accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 IF has_function_privilege('anon','public.ranking_v1_api_more(uuid,uuid,text)','EXECUTE')
   THEN RAISE EXCEPTION 'anonymous access'; END IF;
END $test$;

-- Eligible rows start beyond page one of the unfiltered list. Exercise ties
-- and adjacent microseconds without depending on the machine's timezone.
SET LOCAL request.jwt.claim.sub='00000000-0000-0000-0000-000000000001';
DO $test$
DECLARE
 club uuid:='00000000-0000-0000-0000-000000000010';
 member_id uuid:='00000000-0000-0000-0000-000000000002';
 draft jsonb; page jsonb; boundary jsonb; expected text[]; seen text[];
BEGIN
 FOR i IN 1..101 LOOP
   draft:=public.ranking_v1_api_create_draft(club,'99991234-0000-4000-8000-'||lpad(i::text,12,'0'),
     auth.uid(),'Accepting','soccer',date_trunc('second',now())+interval '1 day'+(i%2)*interval '1 microsecond',
     (SELECT config FROM inputs));
   PERFORM public.ranking_v1_api_open(club,draft->>'eventId',auth.uid(),draft->>'revision');
 END LOOP;
 PERFORM set_config('request.jwt.claim.sub',member_id::text,true);
 SELECT array_agg(id ORDER BY prediction_deadline,id) INTO expected FROM public.events
   WHERE league_id=club AND preset_type='ranking_v1' AND status='open' AND prediction_deadline>statement_timestamp();
 page:=public.ranking_v1_api_accepting(club,member_id,NULL,NULL);
 IF jsonb_array_length(page->'events') IS DISTINCT FROM 100 OR page->'truncated' IS DISTINCT FROM 'true'::jsonb
   THEN RAISE EXCEPTION 'accepting first page invalid'; END IF;
 seen:=ARRAY(SELECT e->>'id' FROM jsonb_array_elements(page->'events') e);
 boundary:=page->'events'->99;
 page:=public.ranking_v1_api_accepting(club,member_id,boundary->>'id',(boundary->>'prediction_deadline')::timestamptz);
 seen:=seen||ARRAY(SELECT e->>'id' FROM jsonb_array_elements(page->'events') e);
 IF seen IS DISTINCT FROM expected OR page->'truncated' IS DISTINCT FROM 'false'::jsonb THEN RAISE EXCEPTION 'accepting gap or duplicate'; END IF;
 -- The first member submits to the earliest event. The 101st item must
 -- move onto page one when filtering, without revealing another user's pick.
 PERFORM public.ranking_v1_api_save(club,expected[1],member_id,(SELECT pick FROM inputs));
 page:=public.ranking_v1_api_accepting(club,member_id,NULL,NULL);
 IF page#>'{events,0,submitted}' IS DISTINCT FROM 'true'::jsonb
    OR page#>'{events,1,submitted}' IS DISTINCT FROM 'false'::jsonb
    OR EXISTS(SELECT 1 FROM jsonb_array_elements(page->'events') e
      WHERE (e - ARRAY['id','name','sport_type','status','prediction_deadline','submitted']) <> '{}'::jsonb)
   THEN RAISE EXCEPTION 'unexpected submission projection'; END IF;
 page:=public.ranking_v1_api_accepting(club,member_id,NULL,NULL,true);
 seen:=ARRAY(SELECT e->>'id' FROM jsonb_array_elements(page->'events') e);
 IF seen IS DISTINCT FROM expected[2:101] OR page->'truncated' IS DISTINCT FROM 'false'::jsonb
   THEN RAISE EXCEPTION 'unsubmitted filter applied after pagination'; END IF;
 PERFORM set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
 page:=public.ranking_v1_api_accepting(club,auth.uid(),NULL,NULL,true);
 IF page#>>'{events,0,id}' IS DISTINCT FROM expected[1] OR page->'truncated' IS DISTINCT FROM 'true'::jsonb
    OR EXISTS(SELECT 1 FROM jsonb_array_elements(page->'events') e WHERE e->'submitted' IS DISTINCT FROM 'false'::jsonb)
   THEN RAISE EXCEPTION 'member submission leaked across actors'; END IF;
 boundary:=page->'events'->99;
 page:=public.ranking_v1_api_accepting(club,auth.uid(),boundary->>'id',(boundary->>'prediction_deadline')::timestamptz,true);
 IF jsonb_array_length(page->'events') IS DISTINCT FROM 1 OR page->'truncated' IS DISTINCT FROM 'false'::jsonb
    OR page#>>'{events,0,id}' IS DISTINCT FROM expected[101]
    OR page#>'{events,0,submitted}' IS DISTINCT FROM 'false'::jsonb
   THEN RAISE EXCEPTION 'wrong unsubmitted continuation'; END IF;
 PERFORM set_config('request.jwt.claim.sub',member_id::text,true);
 BEGIN PERFORM public.ranking_v1_api_accepting(club,member_id,'partial',NULL);
   RAISE EXCEPTION 'partial cursor accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN PERFORM public.ranking_v1_api_accepting(club,'00000000-0000-0000-0000-000000000001',NULL,NULL);
   RAISE EXCEPTION 'wrong actor accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000003',true);
 BEGIN PERFORM public.ranking_v1_api_accepting(club,auth.uid(),NULL,NULL);
   RAISE EXCEPTION 'nonmember accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 IF has_function_privilege('anon','public.ranking_v1_api_accepting(uuid,uuid,text,timestamptz,boolean)','EXECUTE')
   THEN RAISE EXCEPTION 'anonymous accepting access'; END IF;
END $test$;
