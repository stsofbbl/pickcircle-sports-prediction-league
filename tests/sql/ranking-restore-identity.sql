-- Read-only supplement to restore-catalog-fingerprint.sql, PostgreSQL 16+.
-- Compare at matching versions under search_path=pg_catalog. Emit no role
-- names, claim values, login settings, function bodies or account data.
WITH RECURSIVE connected(id) AS (
  SELECT oid FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role','authenticator','postgres')
  UNION
  SELECT CASE WHEN m.member=c.id THEN m.roleid ELSE m.member END
  FROM connected c JOIN pg_auth_members m ON c.id IN (m.member,m.roleid)
), records(category,item) AS (
  SELECT 'roles',jsonb_build_array(rolname,rolsuper,rolinherit,rolcreaterole,rolcreatedb,
    rolcanlogin,rolreplication,rolbypassrls)
  FROM pg_roles JOIN connected ON oid=id
  UNION ALL
  SELECT 'memberships',jsonb_build_array(pg_get_userbyid(member),pg_get_userbyid(roleid),
    pg_get_userbyid(grantor),admin_option,inherit_option,set_option)
  FROM pg_auth_members JOIN connected ON member=id
  UNION ALL
  SELECT 'settings',jsonb_build_array(CASE WHEN setrole<>0 THEN pg_get_userbyid(setrole) END,
    setdatabase<>0,setting)
  FROM pg_db_role_setting CROSS JOIN LATERAL unnest(setconfig) AS config(setting)
  WHERE (setrole=0 OR setrole IN (SELECT id FROM connected))
    AND setdatabase IN (0,(SELECT oid FROM pg_database WHERE datname=current_database()))
    AND split_part(setting,'=',1) IN ('search_path','row_security')
  UNION ALL
  SELECT 'auth_schema',jsonb_build_array(pg_get_userbyid(nspowner),
    ARRAY(SELECT a::text FROM unnest(coalesce(nspacl,acldefault('n',nspowner))) a ORDER BY a::text))
  FROM pg_namespace WHERE nspname='auth'
  UNION ALL
  SELECT 'auth_helpers',jsonb_build_array(pg_get_functiondef(p.oid),pg_get_userbyid(p.proowner),
    ARRAY(SELECT a::text FROM unnest(coalesce(p.proacl,acldefault('f',p.proowner))) a ORDER BY a::text))
  FROM pg_proc p JOIN pg_namespace n ON p.pronamespace=n.oid
  WHERE n.nspname='auth' AND p.proname IN ('uid','jwt','role') AND p.prokind='f'
), categories(category) AS (VALUES ('auth_helpers'),('auth_schema'),('memberships'),('roles'),('settings'))
SELECT category,count(item),
  encode(sha256(convert_to(coalesce(jsonb_agg(item ORDER BY item::text COLLATE "C")
    FILTER (WHERE item IS NOT NULL),'[]')::text,'UTF8')),'hex')
FROM categories LEFT JOIN records USING (category) GROUP BY category ORDER BY category;
