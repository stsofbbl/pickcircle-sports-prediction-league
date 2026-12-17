-- Disposable restored DB only. For a 2027 event vary just one year at a time.
-- All three RPCs must stop at the year guard, before touching match data.
SAVEPOINT schedule_check;
CREATE FUNCTION pg_temp.sync_fixture(operation text, url_year text, starts text) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER AS $check$
DECLARE
  body jsonb;
  url text := 'https://www.jhbf.or.jp/sensyuken/' || url_year || '/schedule/';
BEGIN
  SELECT jsonb_agg(jsonb_build_object(
    'round_key',CASE WHEN operation='late' THEN 'R3' WHEN n <= 17 THEN 'R1' ELSE 'R2' END,
    'match_no',CASE WHEN n <= 17 THEN n ELSE n-17 END,
    'tournament_day_no',1+(n-1)/4,'daily_match_no',1+(n-1)%4,
    'starts_at',starts) ORDER BY n) INTO body
  FROM generate_series(1,CASE WHEN operation='late' THEN 1 ELSE 33 END) n;
  CASE operation
    WHEN 'manual' THEN RETURN public.sync_koshien_official_schedule('conflict-event',body,url,now());
    WHEN 'auto' THEN RETURN public.auto_sync_koshien_official_schedule('conflict-event',body,url,now());
    WHEN 'late' THEN RETURN public.auto_sync_koshien_late_schedule('conflict-event',body,url,now());
  END CASE;
END $check$;

CREATE FUNCTION pg_temp.check_schedule_year(operation text, wrong_url boolean) RETURNS void
LANGUAGE plpgsql SECURITY INVOKER AS $check$
BEGIN
  BEGIN
    PERFORM pg_temp.sync_fixture(operation,CASE WHEN wrong_url THEN '2026' ELSE '2027' END,
      CASE WHEN wrong_url THEN '2027-08-10T08:00:00+09:00' ELSE '2026-08-10T08:00:00+09:00' END);
    RAISE EXCEPTION 'cross-year schedule accepted: %, wrong_url=%',operation,wrong_url;
  EXCEPTION WHEN invalid_parameter_value THEN
    IF SQLERRM <> 'official schedule year must match saved Koshien season' THEN RAISE; END IF;
  END;
END $check$;
SET LOCAL ROLE authenticated;
SELECT pg_temp.check_schedule_year('manual',wrong_url) FROM (VALUES(true),(false)) cases(wrong_url);
RESET ROLE;
SET LOCAL ROLE service_role;
SELECT pg_temp.check_schedule_year('auto',wrong_url) FROM (VALUES(true),(false)) cases(wrong_url);
SELECT pg_temp.check_schedule_year('late',wrong_url) FROM (VALUES(true),(false)) cases(wrong_url);
RESET ROLE;

-- Only after checking the rejection path, add the columns and grants needed
-- for synthetic writes. This is not a model of production match permissions.
ALTER TABLE public.matches ADD COLUMN starts_at timestamptz, ADD COLUMN metadata jsonb,
  ADD COLUMN updated_at timestamptz, ADD COLUMN status text DEFAULT 'scheduled';
GRANT SELECT,UPDATE ON public.matches TO authenticated;
INSERT INTO public.matches(id,event_id,round_key,match_no)
SELECT gen_random_uuid(),'conflict-event',CASE WHEN n<=17 THEN 'R1' WHEN n<=33 THEN 'R2' ELSE 'R3' END,
  CASE WHEN n<=17 THEN n WHEN n<=33 THEN n-17 ELSE 1 END FROM generate_series(1,34) n;
INSERT INTO public.results(event_id,payload,updated_by)
SELECT 'conflict-event',jsonb_build_object('matches',jsonb_agg(
  jsonb_build_object('round',round_key,'match_no',match_no) ORDER BY round_key,match_no)),
  '00000000-0000-0000-0000-000000000001'
FROM public.matches WHERE event_id='conflict-event';

CREATE TEMP VIEW schedule_state AS SELECT
  (SELECT jsonb_agg(to_jsonb(m) ORDER BY id) FROM public.matches m) AS matches,
  (SELECT jsonb_agg(to_jsonb(r) ORDER BY event_id) FROM public.results r) AS results,
  (SELECT jsonb_agg(to_jsonb(s) ORDER BY event_id,player_id) FROM public.scores s) AS scores;
CREATE TEMP TABLE before_sync AS TABLE schedule_state;

-- Missing the last early-round result slot must undo the first 32 writes too.
SAVEPOINT missing_slot;
UPDATE public.results SET payload=jsonb_set(payload,'{matches}',(payload->'matches')-32)
WHERE event_id='conflict-event';
CREATE TEMP TABLE incomplete AS TABLE schedule_state;
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  PERFORM pg_temp.sync_fixture('manual','2027','2027-08-10T08:00:00+09:00');
  RAISE EXCEPTION 'missing slot accepted';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM <> 'results payload schedule slot mismatch' THEN RAISE; END IF;
END $$;
RESET ROLE;
DO $$ BEGIN
  IF EXISTS(TABLE schedule_state EXCEPT TABLE incomplete) THEN RAISE EXCEPTION 'partial schedule write'; END IF;
END $$;
ROLLBACK TO SAVEPOINT missing_slot;

CREATE FUNCTION pg_temp.check_retry(operation text, expected integer) RETURNS void
LANGUAGE plpgsql SECURITY INVOKER AS $check$
DECLARE
  response jsonb;
  first_state jsonb;
BEGIN
  FOR attempt IN 1..2 LOOP
    IF operation='manual' THEN SET LOCAL ROLE authenticated;
    ELSE SET LOCAL ROLE service_role; END IF;
    response := pg_temp.sync_fixture(operation,'2027','2027-08-10T08:00:00+09:00');
    RESET ROLE;
    IF (response->>'count')::int IS DISTINCT FROM expected THEN RAISE EXCEPTION 'wrong count for %',operation; END IF;
    IF attempt=1 THEN
      SELECT to_jsonb(s) INTO first_state FROM schedule_state s;
    ELSIF response->>'idempotent' IS DISTINCT FROM 'true'
      OR first_state IS DISTINCT FROM (SELECT to_jsonb(s) FROM schedule_state s)
    THEN RAISE EXCEPTION 'retry changed %',operation; END IF;
  END LOOP;
END $check$;
SELECT pg_temp.check_retry('manual',33);
SELECT pg_temp.check_retry('auto',33);
SELECT pg_temp.check_retry('late',1);
DO $$ BEGIN
  IF (SELECT count(*) FROM public.matches WHERE event_id='conflict-event'
      AND starts_at='2027-08-10T08:00:00+09:00')<>34 THEN RAISE EXCEPTION 'schedule incomplete'; END IF;
END $$;

-- Preserve actual start times on finished matches and mirror them in results.
UPDATE public.matches SET status='completed',starts_at='2027-08-09T09:00:00+09:00'
WHERE event_id='conflict-event' AND round_key IN ('R1','R3') AND match_no=1;
SELECT pg_temp.check_retry('auto',33);
SELECT pg_temp.check_retry('late',1);
DO $$ BEGIN
  IF (SELECT count(*) FROM public.matches WHERE event_id='conflict-event' AND status='completed'
      AND starts_at='2027-08-09T09:00:00+09:00')<>2 THEN RAISE EXCEPTION 'completed start changed'; END IF;
  IF (SELECT jsonb_array_length(payload->'matches') FROM public.results WHERE event_id='conflict-event')
      IS DISTINCT FROM 34 OR EXISTS(
    SELECT round_key,match_no,starts_at FROM public.matches WHERE event_id='conflict-event'
    EXCEPT
    SELECT slot->>'round',(slot->>'match_no')::int,(slot->>'starts_at')::timestamptz
    FROM public.results r, jsonb_array_elements(r.payload->'matches') slot WHERE r.event_id='conflict-event'
  ) THEN RAISE EXCEPTION 'result schedule mismatch'; END IF;
  IF (SELECT scores FROM before_sync) IS DISTINCT FROM (SELECT scores FROM schedule_state)
    THEN RAISE EXCEPTION 'schedule changed scores'; END IF;
END $$;
ROLLBACK TO SAVEPOINT schedule_check;
RELEASE SAVEPOINT schedule_check;
