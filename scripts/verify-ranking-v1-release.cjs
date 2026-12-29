// REVIEW ONLY: check immutable SQL and emit a read-only catalog query.
// No database connection, credentials, writes, migration or deployment.
"use strict";
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto"),assert=require("node:assert/strict");
const {execFileSync}=require("node:child_process");
const root=path.resolve(__dirname,"..");
const dir="prototypes/ranking-v1/";
const manifest=JSON.parse(fs.readFileSync(path.join(root,dir,"release-manifest.json"),"utf8"));
const order=["save-visibility.sql","finalize.sql","membership-integrity.sql","api.sql","management.sql"].map(x=>dir+x);
assert.equal(manifest.format,1);assert.equal(manifest.pr,60);assert.equal(manifest.review_only,true);
assert.deepEqual(manifest.depends_on,[62,58]);assert.equal(manifest.release_enabled,false);
assert.match(manifest.source_commit,/^[0-9a-f]{40}$/);
assert.deepEqual(manifest.db_apply_order.map(x=>x.path),order);assert.equal(manifest.preflight.path,dir+"preflight.sql");
const read=x=>{
 assert.match(x.blob,/^[0-9a-f]{40}$/);
 const data=fs.readFileSync(path.join(root,x.path));
 const blob=crypto.createHash("sha1").update("blob "+data.length+"\0").update(data).digest("hex");
 assert.equal(blob,x.blob,"candidate file drift: "+x.path);
 const pinned=execFileSync("git",["rev-parse",manifest.source_commit+":"+x.path],{cwd:root,encoding:"utf8"}).trim();
 assert.equal(pinned,blob,"reviewed source drift: "+x.path);
 return data.toString("utf8");
};
read(manifest.preflight);
const expected=new Map();
for(const x of manifest.db_apply_order){
 const s=read(x);
 const matches=[...s.matchAll(/^CREATE(?: OR REPLACE)? FUNCTION\s+((?:public|ranking_v1_private)\.[a-z0-9_]+)\(([^)]*)\)\s+RETURNS\s+([\s\S]*?)\s+AS \$f\$([\s\S]*?)\$f\$;/gm)];
 assert.equal(matches.length,[...s.matchAll(/^CREATE(?: OR REPLACE)? FUNCTION\s+/gm)].length,"unrecognized function declaration");
 for(const [,name,args,attrs,body] of matches){
  const types=args.trim()?args.split(",").map(a=>{
   const m=a.trim().match(/^[a-z0-9_]+\s+([a-z0-9_.]+)$/);assert.ok(m,"unrecognized argument: "+a);return m[1];
  }):[];
  const signature=name+"("+types.join(",")+")";
  assert.match(attrs,/SET search_path=''/);
  expected.set(signature,{signature,definer:/SECURITY DEFINER/.test(attrs),volatility:/\bIMMUTABLE\b/.test(attrs)?"i":/\bSTABLE\b/.test(attrs)?"s":"v",hash:crypto.createHash("md5").update(body,"utf8").digest("hex"),exposed:name.startsWith("public.")});
 }
}
assert.equal(expected.size,26);
assert.equal([...expected.values()].filter(x=>x.exposed).length,12);
if(!process.argv.includes("--sql")){
 console.log("PASS: 6 pinned ranking release inputs, 26 function bodies, no production access");
 process.exit(0);
}
const rows=[...expected.values()].map(x=>" ('"+x.signature+"','"+x.hash+"',"+x.definer+",'"+x.volatility+"',"+x.exposed+")").join(",\n");
console.log(`-- Read-only post-install gate, generated from pinned prototype SQL.
-- Run only against a restored/test DB, or after an explicitly approved release.
-- Every row must be true. A mismatch is a stop, not an instruction to repair.
WITH expected(signature,body_hash,definer,volatility,exposed) AS (VALUES
${rows}
), inspected AS (
 SELECT e.*, p.oid, coalesce(md5(p.prosrc)=e.body_hash AND p.prosecdef=e.definer
   AND p.provolatile::text=e.volatility AND p.proconfig=ARRAY['search_path=""']::text[]
   AND pg_get_userbyid(p.proowner)='postgres',false) AS definition_ok,
   coalesce(NOT has_function_privilege('anon',p.oid,'EXECUTE')
    AND has_function_privilege('authenticated',p.oid,'EXECUTE')=e.exposed,false) AS acl_ok
 FROM expected e LEFT JOIN pg_proc p ON p.oid=to_regprocedure(e.signature)
), private_schema AS (
 SELECT coalesce((SELECT pg_get_userbyid(nspowner)='postgres'
  AND NOT has_schema_privilege('anon',oid,'USAGE')
  AND NOT has_schema_privilege('anon',oid,'CREATE')
  AND NOT has_schema_privilege('authenticated',oid,'USAGE')
  AND NOT has_schema_privilege('authenticated',oid,'CREATE')
  FROM pg_namespace WHERE nspname='ranking_v1_private'),false) AS ok
), private_tables AS (
 SELECT count(*) AS n, count(*) FILTER (WHERE c.relname IN
  ('finalize_permits','finalize_receipts','prediction_players','management_permits')
  AND c.relrowsecurity AND pg_get_userbyid(c.relowner)='postgres'
  AND NOT has_table_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
  AND NOT has_table_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')) AS safe
 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname='ranking_v1_private' AND c.relkind IN('r','p')
), trigger_expected(tab,name,fn,typ) AS (VALUES
 ('events','ranking_v1_event_guard','guard_event',31),
 ('predictions','ranking_v1_prediction_guard','guard_prediction',31),
 ('results','ranking_v1_result_guard','block_unimplemented_result',31),
 ('scores','ranking_v1_score_guard','block_unimplemented_result',31),
 ('predictions','ranking_v1_bind_prediction','bind_prediction_player',21),
 ('events','ranking_v1_management_guard','guard_management',23)
), trigger_check AS (
 SELECT count(*) FILTER(WHERE t.oid IS NOT NULL AND t.tgenabled='O' AND t.tgtype=x.typ
  AND t.tgfoid=to_regprocedure('ranking_v1_private.'||x.fn||'()')) AS safe
 FROM trigger_expected x LEFT JOIN pg_trigger t ON t.tgrelid=to_regclass('public.'||x.tab)
  AND t.tgname=x.name AND NOT t.tgisinternal
), policy_check AS (
 SELECT count(*) FILTER(WHERE NOT polpermissive AND polcmd='r'
  AND polroles=ARRAY[(SELECT oid FROM pg_roles WHERE rolname='authenticated')]
  AND polqual IS NOT NULL AND polwithcheck IS NULL
  AND EXISTS(SELECT 1 FROM pg_class c WHERE c.oid=polrelid AND c.relrowsecurity)) AS safe
 FROM pg_policy WHERE polrelid=to_regclass('public.predictions') AND polname='ranking_v1_prediction_visibility'
), constraint_check AS (
 SELECT count(*) FILTER(WHERE contype='u' AND convalidated AND NOT condeferrable
  AND pg_get_constraintdef(oid)='UNIQUE (id, league_id, profile_id)') AS safe
 FROM pg_constraint WHERE conrelid=to_regclass('public.players') AND conname='ranking_v1_player_identity_unique'
), slot_check AS (
 SELECT count(*) FILTER (WHERE convalidated AND NOT condeferrable AND (
  (conname='ranking_v1_event_slot' AND contype='u' AND pg_get_constraintdef(oid)='UNIQUE (event_id, submission_slot)')
  OR (conname='ranking_v1_slot_range' AND contype='c'
   AND pg_get_constraintdef(oid)='CHECK (((submission_slot >= 1) AND (submission_slot <= 200)))')
 )) AS safe
 FROM pg_constraint WHERE conrelid=to_regclass('ranking_v1_private.prediction_players')
), fn_inventory AS (
 SELECT count(*) AS n FROM pg_proc p JOIN pg_namespace s ON s.oid=p.pronamespace
 WHERE s.nspname='ranking_v1_private' OR (s.nspname='public' AND left(p.proname,11)='ranking_v1_')
), checks AS (
 SELECT 'function_bodies_and_metadata' AS category,count(*)=26 AND bool_and(definition_ok) AS ok,count(*) FILTER(WHERE definition_ok)::text AS observed FROM inspected
 UNION ALL SELECT 'function_execute_permissions',count(*)=26 AND bool_and(acl_ok),count(*) FILTER(WHERE acl_ok)::text FROM inspected
 UNION ALL SELECT 'function_inventory',n=26,n::text FROM fn_inventory
 UNION ALL SELECT 'private_schema_permissions',ok,ok::text FROM private_schema
 UNION ALL SELECT 'private_tables_permissions_and_rls',n=4 AND safe=4,safe::text FROM private_tables
 UNION ALL SELECT 'trigger_identity_and_enablement',safe=6 AND (SELECT count(*) FROM pg_trigger WHERE NOT tgisinternal AND left(tgname,11)='ranking_v1_')=6,safe::text FROM trigger_check
 UNION ALL SELECT 'restrictive_prediction_policy',safe=1,safe::text FROM policy_check
 UNION ALL SELECT 'player_identity_and_submission_slots',c.safe=1 AND s.safe=2 AND EXISTS(
  SELECT 1 FROM pg_attribute WHERE attrelid=to_regclass('ranking_v1_private.prediction_players')
   AND attname='submission_slot' AND attnotnull AND NOT attisdropped
 ),(c.safe+s.safe)::text FROM constraint_check c CROSS JOIN slot_check s
)
SELECT category,coalesce(ok,false) AS ok,observed FROM checks ORDER BY category;`);
