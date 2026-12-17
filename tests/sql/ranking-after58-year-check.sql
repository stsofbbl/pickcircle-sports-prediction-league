-- Disposable restored DB only. For a 2027 event vary just one year at a time.
-- All three RPCs must stop at the year guard, before touching match data.
CREATE FUNCTION pg_temp.check_schedule_year(operation text, wrong_url boolean) RETURNS void
LANGUAGE plpgsql SECURITY INVOKER AS $check$
DECLARE
  body jsonb;
  url text := 'https://www.jhbf.or.jp/sensyuken/' || CASE WHEN wrong_url THEN '2026' ELSE '2027' END || '/schedule/';
  starts text := CASE WHEN wrong_url THEN '2027-08-10T08:00:00+09:00' ELSE '2026-08-10T08:00:00+09:00' END;
BEGIN
  SELECT jsonb_agg(jsonb_build_object(
    'round_key',CASE WHEN operation='late' THEN 'R3' WHEN n <= 17 THEN 'R1' ELSE 'R2' END,
    'match_no',CASE WHEN n <= 17 THEN n ELSE n-17 END,
    'tournament_day_no',1+(n-1)/4,'daily_match_no',1+(n-1)%4,
    'starts_at',starts)) INTO body
  FROM generate_series(1,CASE WHEN operation='late' THEN 1 ELSE 33 END) n;
  BEGIN
    CASE operation
      WHEN 'manual' THEN PERFORM public.sync_koshien_official_schedule('conflict-event',body,url,now());
      WHEN 'auto' THEN PERFORM public.auto_sync_koshien_official_schedule('conflict-event',body,url,now());
      WHEN 'late' THEN PERFORM public.auto_sync_koshien_late_schedule('conflict-event',body,url,now());
    END CASE;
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
