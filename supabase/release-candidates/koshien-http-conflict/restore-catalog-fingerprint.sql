-- Read-only restore comparison, never a backup or migration.
-- Run before release on source and restored isolated DB, at matching versions.
-- Only object counts and MD5 digests are emitted, not bodies, ACLs or rows.
WITH app_ns AS (
 SELECT oid,nspname FROM pg_namespace WHERE nspname IN ('public','yoso_admin_finalize_private','ranking_v1_private')
), managed_ns AS (
 SELECT oid,nspname FROM pg_namespace WHERE nspname IN ('auth','storage')
), app_rel AS (
 SELECT c.*,n.nspname FROM pg_class c JOIN app_ns n ON n.oid=c.relnamespace
 WHERE c.relkind IN ('r','p','v','m','S','f')
), records(category,record) AS (
 SELECT 'app_schemas',jsonb_build_array(n.nspname,pg_get_userbyid(n.nspowner),
  ARRAY(SELECT v::text FROM unnest(n.nspacl) v ORDER BY v::text))
 FROM pg_namespace n JOIN app_ns a ON a.oid=n.oid
 UNION ALL
 SELECT 'app_relations',jsonb_build_array(c.nspname,c.relname,c.relkind,pg_get_userbyid(c.relowner),
  c.relrowsecurity,c.relforcerowsecurity,c.reloptions,c.relpersistence,
  ARRAY(SELECT v::text FROM unnest(c.relacl) v ORDER BY v::text),
  CASE WHEN c.relkind IN ('v','m') THEN pg_get_viewdef(c.oid,false) END,
  CASE WHEN c.relkind='p' THEN pg_get_partkeydef(c.oid) END,
  pg_get_expr(c.relpartbound,c.oid))
 FROM app_rel c
 UNION ALL
 SELECT 'app_columns',jsonb_build_array(c.nspname,c.relname,a.attnum,a.attname,format_type(a.atttypid,a.atttypmod),
  a.attnotnull,a.attidentity,a.attgenerated,co.collname,cn.nspname,pg_get_expr(d.adbin,d.adrelid),
  ARRAY(SELECT v::text FROM unnest(a.attacl) v ORDER BY v::text))
 FROM app_rel c JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped
 LEFT JOIN pg_attrdef d ON d.adrelid=c.oid AND d.adnum=a.attnum
 LEFT JOIN pg_collation co ON co.oid=a.attcollation LEFT JOIN pg_namespace cn ON cn.oid=co.collnamespace
 UNION ALL
 SELECT 'app_constraints',jsonb_build_array(n.nspname,co.conname,
  CASE WHEN co.conrelid<>0 THEN co.conrelid::regclass::text END,
  CASE WHEN co.contypid<>0 THEN co.contypid::regtype::text END,
  pg_get_constraintdef(co.oid,false),co.convalidated,co.condeferrable,co.condeferred)
 FROM pg_constraint co JOIN app_ns n ON n.oid=co.connamespace
 UNION ALL
 SELECT 'app_indexes',jsonb_build_array(c.nspname,c.relname,pg_get_indexdef(i.indexrelid),i.indisvalid,i.indisready,i.indislive)
 FROM pg_index i JOIN app_rel c ON c.oid=i.indrelid
 UNION ALL
 SELECT 'app_functions',jsonb_build_array(n.nspname,p.proname,pg_get_function_identity_arguments(p.oid),
  pg_get_functiondef(p.oid),pg_get_userbyid(p.proowner),p.proconfig,
  ARRAY(SELECT v::text FROM unnest(p.proacl) v ORDER BY v::text))
 FROM pg_proc p JOIN app_ns n ON n.oid=p.pronamespace WHERE p.prokind IN ('f','p','w')
 UNION ALL
 SELECT 'app_policies',jsonb_build_array(c.nspname,c.relname,p.polname,p.polpermissive,p.polcmd,
  ARRAY(SELECT CASE WHEN rid=0 THEN 'PUBLIC' ELSE pg_get_userbyid(rid)::text END FROM unnest(p.polroles) rid ORDER BY 1),
  pg_get_expr(p.polqual,p.polrelid),pg_get_expr(p.polwithcheck,p.polrelid))
 FROM pg_policy p JOIN app_rel c ON c.oid=p.polrelid
 UNION ALL
 SELECT 'app_triggers',jsonb_build_array(c.nspname,c.relname,t.tgname,t.tgenabled,pg_get_triggerdef(t.oid,false))
 FROM pg_trigger t JOIN app_rel c ON c.oid=t.tgrelid WHERE NOT t.tgisinternal
 UNION ALL
 SELECT 'app_sequence_definitions',jsonb_build_array(c.nspname,c.relname,format_type(s.seqtypid,NULL),
  s.seqstart,s.seqincrement,s.seqmax,s.seqmin,s.seqcache,s.seqcycle,
  ARRAY(SELECT jsonb_build_array(d.refobjid::regclass::text,d.refobjsubid,d.deptype)::text
   FROM pg_depend d WHERE d.classid='pg_class'::regclass AND d.objid=c.oid AND d.refclassid='pg_class'::regclass
   ORDER BY 1))
 FROM pg_sequence s JOIN app_rel c ON c.oid=s.seqrelid
 UNION ALL
 SELECT 'app_default_acl',jsonb_build_array(coalesce(n.nspname,'global'),pg_get_userbyid(d.defaclrole),d.defaclobjtype,
  ARRAY(SELECT v::text FROM unnest(d.defaclacl) v ORDER BY v::text))
 FROM pg_default_acl d LEFT JOIN pg_namespace n ON n.oid=d.defaclnamespace
 WHERE d.defaclnamespace=0 OR d.defaclnamespace IN (SELECT oid FROM app_ns)
 UNION ALL
 SELECT 'app_enums',jsonb_build_array(n.nspname,t.typname,e.enumsortorder,e.enumlabel)
 FROM pg_enum e JOIN pg_type t ON t.oid=e.enumtypid JOIN app_ns n ON n.oid=t.typnamespace
 UNION ALL
 SELECT 'managed_auth_storage_triggers',jsonb_build_array(n.nspname,c.relname,t.tgname,t.tgenabled,pg_get_triggerdef(t.oid,false),
  md5(pg_get_functiondef(t.tgfoid)))
 FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN managed_ns n ON n.oid=c.relnamespace
 WHERE NOT t.tgisinternal
 UNION ALL
 SELECT 'managed_auth_storage_policies',jsonb_build_array(n.nspname,c.relname,p.polname,p.polpermissive,p.polcmd,
  ARRAY(SELECT CASE WHEN rid=0 THEN 'PUBLIC' ELSE pg_get_userbyid(rid)::text END FROM unnest(p.polroles) rid ORDER BY 1),
  pg_get_expr(p.polqual,p.polrelid),pg_get_expr(p.polwithcheck,p.polrelid))
 FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid JOIN managed_ns n ON n.oid=c.relnamespace
 UNION ALL
 SELECT 'managed_auth_storage_relations',jsonb_build_array(n.nspname,c.relname,c.relkind,pg_get_userbyid(c.relowner),
  c.relrowsecurity,c.relforcerowsecurity,ARRAY(SELECT v::text FROM unnest(c.relacl) v ORDER BY v::text))
 FROM pg_class c JOIN managed_ns n ON n.oid=c.relnamespace WHERE c.relkind IN ('r','p','v','m','S','f')
 UNION ALL
 SELECT 'roles',jsonb_build_array(rolname,rolsuper,rolinherit,rolcreaterole,rolcreatedb,rolcanlogin,rolreplication,rolbypassrls)
 FROM pg_roles WHERE rolname IN ('postgres','anon','authenticated','service_role','authenticator')
 UNION ALL
 SELECT 'role_memberships',jsonb_build_array(pg_get_userbyid(roleid),pg_get_userbyid(member),pg_get_userbyid(grantor),admin_option,inherit_option,set_option)
 FROM pg_auth_members WHERE pg_get_userbyid(roleid) IN ('postgres','anon','authenticated','service_role','authenticator')
  OR pg_get_userbyid(member) IN ('postgres','anon','authenticated','service_role','authenticator')
 UNION ALL
 SELECT 'extensions',jsonb_build_array(e.extname,e.extversion,n.nspname) FROM pg_extension e JOIN pg_namespace n ON n.oid=e.extnamespace
 UNION ALL
 SELECT 'publications',jsonb_build_array(p.pubname,pg_get_userbyid(p.pubowner),p.puballtables,p.pubinsert,p.pubupdate,p.pubdelete,p.pubtruncate,p.pubviaroot,
  (SELECT jsonb_agg(jsonb_build_array(s.schemaname,s.tablename,s.attnames,s.rowfilter) ORDER BY s.schemaname,s.tablename)
   FROM pg_publication_tables s WHERE s.pubname=p.pubname))
 FROM pg_publication p
), categories(category) AS (VALUES
 ('app_schemas'),('app_relations'),('app_columns'),('app_constraints'),('app_indexes'),('app_functions'),
 ('app_policies'),('app_triggers'),('app_sequence_definitions'),('app_default_acl'),('app_enums'),
 ('managed_auth_storage_triggers'),('managed_auth_storage_policies'),('managed_auth_storage_relations'),
 ('roles'),('role_memberships'),('extensions'),('publications')
)
SELECT c.category,count(r.record) AS object_count,
 md5(coalesce(jsonb_agg(r.record ORDER BY r.record::text COLLATE "C") FILTER (WHERE r.record IS NOT NULL),'[]'::jsonb)::text) AS fingerprint
FROM categories c LEFT JOIN records r ON r.category=c.category GROUP BY c.category ORDER BY c.category;
