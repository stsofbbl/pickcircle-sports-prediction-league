// Emit one read-only query for the restored #58 -> #60 rehearsal. Do not
// update the pre-#58 production fingerprints to fit a synthetic database.
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const baseline = fs.readFileSync(path.join(__dirname, "../prototypes/ranking-v1/preflight.sql"), "utf8");
const blob = crypto.createHash("sha1").update("blob " + Buffer.byteLength(baseline) + "\0").update(baseline).digest("hex");
assert.equal(blob, "9f6c8b07fc52f7ca298f17efc6f677aa125779ed", "review the pre-#58 baseline before regenerating");

// Each reviewed trigger is BEFORE ROW UPDATE (1 + 2 + 16) of exactly one
// column. The body hashes come from the three pinned #58 trigger functions.
const additions = `WITH expected_guards(name, fn, col, definer, body) AS (VALUES
 ('yoso_guard_koshien_draft_open','guard_koshien_draft_open','status',false,'4ea2010566d2a0f9b16b0392e4c17acc'),
 ('yoso_keep_open_koshien_rounds_confirmed','keep_open_koshien_rounds_confirmed','rules',false,'5e7867313370861561b1560bab4aaf05'),
 ('yoso_require_koshien_draft_open_permit','require_koshien_draft_open_permit','status',true,'58f0a4a16b7b95c0a80369e529a3bd7b')
), draft_guards AS (
 SELECT x.name AS category, g.oid AS trigger_id,
  coalesce(g.tgenabled='O' AND g.tgtype=19 AND NOT g.tgisinternal AND g.tgnargs=0
    AND g.tgqual IS NULL AND g.tgattr::text=a.attnum::text
    AND p.oid=to_regprocedure('yoso_admin_finalize_private.'||x.fn||'()')
    AND p.prorettype='trigger'::regtype AND p.prolang=(SELECT oid FROM pg_language WHERE lanname='plpgsql')
    AND md5(p.prosrc)=x.body AND p.prosecdef=x.definer AND p.proowner=c.relowner
    AND p.proconfig=ARRAY['search_path=""'] AND p.provolatile='v' AND NOT p.proleakproof
    AND NOT has_function_privilege('anon',p.oid,'EXECUTE')
    AND NOT has_function_privilege('authenticated',p.oid,'EXECUTE')
    AND NOT EXISTS (SELECT FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) acl
                    WHERE acl.grantee<>p.proowner), false) AS ok
 FROM expected_guards x
 JOIN pg_class c ON c.oid='public.events'::regclass
 LEFT JOIN pg_attribute a ON a.attrelid=c.oid AND a.attname=x.col AND NOT a.attisdropped
 LEFT JOIN pg_trigger g ON g.tgrelid=c.oid AND g.tgname=x.name
 LEFT JOIN pg_proc p ON p.oid=g.tgfoid
), import_identity AS (
 SELECT k.oid AS constraint_id FROM pg_constraint k JOIN pg_index i ON i.indexrelid=k.conindid
 WHERE k.conrelid='public.events'::regclass AND k.conname='yoso_import_event_identity_unique'
   AND k.contype='u' AND NOT k.condeferrable AND k.convalidated AND i.indisvalid AND i.indisready
   AND pg_get_constraintdef(k.oid)='UNIQUE (id, season, preset_type)'
), t AS (`;

// Only exclude individually verified object OIDs from the original six-table
// inventory. Same-name objects elsewhere and every other change remain visible.
const query = baseline.slice(baseline.indexOf("WITH t AS ("))
  .replace("WITH t AS (", additions)
  .replace("ON c.conrelid=t.oid", "ON c.conrelid=t.oid WHERE NOT EXISTS (SELECT FROM import_identity WHERE constraint_id=c.oid)")
  .replace("WHERE NOT g.tgisinternal", "WHERE NOT g.tgisinternal AND NOT EXISTS (SELECT FROM draft_guards WHERE ok AND trigger_id=g.oid)")
  .replace("FROM checks ORDER BY category;", `FROM checks
 UNION ALL SELECT category,ok,CASE WHEN ok THEN 'verified' ELSE 'missing or changed' END FROM draft_guards
 UNION ALL SELECT 'yoso_import_event_identity_unique',count(*)=1,count(*)::text FROM import_identity
 UNION ALL SELECT 'inspection_visibility',count(*)=0,count(*)::text
 FROM (VALUES ('public.events'),('public.players'),('public.league_members'),('public.profiles')) AS inspected(rel)
 WHERE row_security_active(rel::regclass)
 ORDER BY category;`);
process.stdout.write("-- Review only. After #58, before #60. Require all 21 checks in a restored copy.\n" + query);
