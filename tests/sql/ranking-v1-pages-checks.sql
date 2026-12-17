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
