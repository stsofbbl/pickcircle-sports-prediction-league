-- Independent connection in the disposable #62 fixture only. Every ordinary
-- table must reject the lock required by INSERT, UPDATE and DELETE.
BEGIN;
DO $probe$
DECLARE
  target regclass;
  blocked integer := 0;
BEGIN
  FOR target IN SELECT oid::regclass FROM pg_class
    WHERE relnamespace = 'public'::regnamespace AND relkind = 'r'
  LOOP
    BEGIN
      EXECUTE format('LOCK TABLE %s IN ROW EXCLUSIVE MODE NOWAIT', target);
      RAISE EXCEPTION 'fixture table still writable';
    EXCEPTION WHEN lock_not_available THEN
      blocked := blocked + 1;
    END;
  END LOOP;
  IF blocked <> 10 THEN RAISE EXCEPTION 'unexpected fixture table count'; END IF;
END
$probe$;
ROLLBACK;
