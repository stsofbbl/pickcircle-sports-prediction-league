-- Isolated restore only. Require each expected pair fully present or absent
-- for the current step. A false/false row always stops the rehearsal.
-- Check names as well as OIDs so an older overload cannot hide beside the new API.
WITH expected(api, args, names, defaults, body_sha256) AS (VALUES
  ('accepting', 'uuid,uuid,text,timestamptz,boolean',
    ARRAY['p_league_id','p_actor_id','p_after_id','p_after_deadline','p_unsubmitted_only'], 'false',
    '5a281ac1f9d3004cdc03af67d8bbf7e2ecccdfe3db3be911a1f390670ce18336'),
  ('more', 'uuid,uuid,text', ARRAY['p_league_id','p_actor_id','p_after'], NULL,
    '04513f0e0c0077d6b23f413693d3876bdbddc59652aebd6cb321d245c8a807b7'),
  ('read', 'uuid,uuid,text,text,timestamptz,boolean',
    ARRAY['p_league_id','p_actor_id','p_view','p_id','p_deadline','p_unsubmitted_only'], NULL,
    '6220845d48b3d00bda3cd60f7ead94824172df97fc970f427f6d8c8a1b28b3af'),
  ('write_status', 'uuid,uuid', ARRAY['p_league_id','p_actor_id'], NULL,
    '205e1bef9847ac42011608c5fa7da105e9fb2ad8f2ce07c9a530e7517e731bbe')
), inspected AS (
  SELECT e.api, p.oid,
    p.oid = to_regprocedure('public.ranking_v1_api_' || e.api || '(' || e.args || ')')
    AND p.proargnames = e.names AND p.proargmodes IS NULL
    AND pg_get_expr(p.proargdefaults, 0) IS NOT DISTINCT FROM e.defaults
    AND p.prokind = 'f' AND p.prorettype = 'jsonb'::regtype AND NOT p.proretset
    AND p.prolang = (SELECT oid FROM pg_language WHERE lanname = 'plpgsql')
    AND NOT p.prosecdef AND NOT p.proisstrict AND NOT p.proleakproof
    AND p.provolatile = 's' AND p.proconfig = ARRAY['search_path=""']
    AND encode(sha256(convert_to(p.prosrc, 'UTF8')), 'hex') = e.body_sha256
    AND p.proowner = 'postgres'::regrole
    AND NOT has_function_privilege('anon', p.oid, 'EXECUTE')
    AND has_function_privilege('authenticated', p.oid, 'EXECUTE')
    AND EXISTS (SELECT FROM aclexplode(p.proacl) a WHERE a.grantee = 'authenticated'::regrole)
    AND NOT EXISTS (SELECT FROM aclexplode(p.proacl) a
      WHERE a.grantee NOT IN (p.proowner, 'authenticated'::regrole)
        OR a.grantor <> p.proowner OR a.is_grantable) AS matches
  FROM expected e LEFT JOIN pg_proc p
    ON p.pronamespace = 'public'::regnamespace AND p.proname = 'ranking_v1_api_' || e.api
)
SELECT api, count(oid) = 0 AS absent,
  count(oid) = 1 AND count(*) FILTER (WHERE matches) = 1 AS installed
FROM inspected GROUP BY api ORDER BY api;
