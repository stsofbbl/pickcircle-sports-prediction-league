-- Read-only #62 release gate. No function definitions or production rows are returned.
-- Before apply require every pre_apply_ok; after apply require every post_apply_ok.
-- A mixed or drifted state is a stop condition, not a repair instruction.
WITH expected(signature,before_hash,after_hash) AS (VALUES
  ('public.finalize_koshien_admin_results(text,text)','a667b0ac82723ee8caa8df701efc10cf','cf158f20261603a3f50792cf24a00615'),
  ('public.save_koshien_phase2_draft_pick(uuid,uuid,integer,uuid)','0fe43fa3fbaf333e2f93e44ef519c8c6','8474c165ac9625e486bb99d6ae6323db'),
  ('public.save_koshien_phase3_prediction(text,integer,integer,integer,integer,bigint,uuid)','a898a5883e2e486ab026635cfdbfaeeb','a4ceac4472ef4a53566a2d39db7c39f9'),
  ('public.save_koshien_revenge_pick(text,uuid,bigint,uuid)','ad82996fbb68741deb9cacea1b1aecf6','188d1dcad731be2c3854a6fafa021e88'),
  ('public.save_koshien_zombie_prediction(text,uuid,bigint,uuid)','6af9f2dee7a5c9a8ea4281a0e09979c3','1bbd9b8cb1a9212fc380f88d50cdf933')
 
), inspected AS (
 SELECT e.signature,e.before_hash,e.after_hash,md5(p.prosrc) AS observed_hash,
 coalesce(p.prosecdef AND pg_get_userbyid(p.proowner)='postgres'
  AND p.proconfig=ARRAY['search_path=""']::text[]
  AND p.proacl::text='{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}'
  AND NOT has_function_privilege('anon',p.oid,'EXECUTE'),false) AS metadata_ok,
 coalesce((length(p.prosrc)-length(replace(p.prosrc,'''40001''',''))) = 7
  AND md5(replace(p.prosrc,'''40001''','''PT409'''))=e.after_hash,false) AS forward_ok,
 coalesce((length(p.prosrc)-length(replace(p.prosrc,'''PT409''',''))) = 7
  AND md5(replace(p.prosrc,'''PT409''','''40001'''))=e.before_hash,false) AS reverse_ok
 FROM expected e LEFT JOIN pg_proc p ON p.oid=to_regprocedure(e.signature)
)
SELECT signature,
 CASE WHEN observed_hash=before_hash THEN 'before'
      WHEN observed_hash=after_hash THEN 'after'
      ELSE 'drift' END AS body_state,
 metadata_ok,
 coalesce(metadata_ok AND observed_hash=before_hash AND forward_ok,false) AS pre_apply_ok,
 coalesce(metadata_ok AND observed_hash=after_hash AND reverse_ok,false) AS post_apply_ok
FROM inspected ORDER BY signature;
