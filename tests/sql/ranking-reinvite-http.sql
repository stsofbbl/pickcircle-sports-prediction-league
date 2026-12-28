-- Local PostgREST exposes only public. Keep reinvite and its tables private.
-- These adapters deliberately run as the caller and grant no new privileges
-- over the underlying operations. Install with the prototype in one transaction.
DO $fixture$ BEGIN
  IF current_database() <> 'yoso_ranking_v1_test'
    OR current_setting('yoso.http_fixture',true) IS DISTINCT FROM 'on'
    OR to_regrole('yoso_ranking_authenticator') IS NULL
    OR to_regclass('pg_temp.club_reinvite_fixture') IS NULL THEN
    RAISE EXCEPTION 'HTTP fixture required';
  END IF;

  CREATE FUNCTION public.fixture_owner_panel(club uuid) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
      SELECT coalesce(jsonb_agg(p),'[]') FROM reinvite.owner_panel(club) p
    $$;
  CREATE FUNCTION public.fixture_recipient_panel() RETURNS jsonb
    LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
      SELECT coalesce(jsonb_agg(p),'[]') FROM reinvite.recipient_panel() p
    $$;
  CREATE FUNCTION public.fixture_offer(prior uuid) RETURNS uuid
    LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT reinvite.offer(prior) $$;
  CREATE FUNCTION public.fixture_accept(invitation uuid) RETURNS uuid
    LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT reinvite.accept(invitation) $$;
  CREATE FUNCTION public.fixture_receipt(invitation uuid) RETURNS text
    LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$ SELECT reinvite.receipt(invitation) $$;
  CREATE FUNCTION public.fixture_cancel(invitation uuid,withdraw boolean) RETURNS uuid
    LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT reinvite.cancel(invitation,withdraw) $$;

  REVOKE ALL ON FUNCTION public.fixture_owner_panel(uuid), public.fixture_recipient_panel(),
    public.fixture_offer(uuid), public.fixture_accept(uuid), public.fixture_receipt(uuid),
    public.fixture_cancel(uuid,boolean) FROM PUBLIC,anon;
  GRANT EXECUTE ON FUNCTION public.fixture_owner_panel(uuid), public.fixture_recipient_panel(),
    public.fixture_offer(uuid), public.fixture_accept(uuid), public.fixture_receipt(uuid),
    public.fixture_cancel(uuid,boolean) TO authenticated;
  IF (SELECT count(*) = 6 AND bool_and(
        NOT prosecdef AND NOT has_function_privilege('anon',oid,'EXECUTE')
        AND has_function_privilege('authenticated',oid,'EXECUTE'))
      FROM pg_proc WHERE pronamespace='public'::regnamespace
        AND proname IN ('fixture_owner_panel','fixture_recipient_panel','fixture_offer',
                        'fixture_accept','fixture_receipt','fixture_cancel')) IS NOT TRUE THEN
    RAISE EXCEPTION 'unexpected reinvite fixture permissions';
  END IF;
END $fixture$;
