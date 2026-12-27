// Review-only SQL for an isolated ranking_hold_test. No connection or production mode.
"use strict";
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { createHash } = require("node:crypto");
const { readFileSync } = require("node:fs");
const path = require("node:path");

// Reuse only these reviewed versions. No free-form SQL or paths from callers.
const pins = {
  "hold-apply": "35d0e5383d4e395fec9f48b765f16d2e603a7048bfbf3d43fb632d3eec30f443",
  "hold-resume": "cd55dd7ee2b83dfdc513ace2cbf174e655744d46bc495965d65e55493e341dc0",
  "hold-switch": "e20b94874c2a40e9f9cff9d59afe4ded71549d272ce0eb175a28ec5eb595378d",
  "v1-checked-save": "e83c96af1c4c7dbf5161ede3f99fa480cbf5065723d839d403681dbe0ba83077",
  "v1-pages-candidate": "fc201e925fcd72b2452c4224d3c57b988a0bded47113ec7e962e9d495c53ef22",
  "v1-pages-read": "0d2834cb837e1b2f2def17a86bc1a73bfb19edcce40b9624bee5fb4422426bad",
};
const digest = text => createHash("sha256").update(text).digest("hex");
function part(name) {
  const source = readFileSync(path.join(__dirname, "../../tests/sql/ranking-" + name + ".sql"), "utf8");
  assert.equal(digest(source), pins[name], "review changed input: " + name);
  // Keep the database guards. Only the outer transaction belongs to this plan.
  const sql = source.replace(/^BEGIN;$/m, "").replace(/COMMIT;\s*$/, "");
  assert.doesNotMatch(sql, /^(BEGIN|COMMIT|ROLLBACK);/m);
  return sql;
}

const baseQuery = execFileSync(process.execPath, [
  path.join(__dirname, "../../scripts/verify-ranking-v1-release.cjs"), "--sql",
], { encoding: "utf8" });
// The original #60 gate must still detect all additions. Accept only the
// exact extra inventory here and verify the extension independently below.
const extendedCounts = `CASE category
  WHEN 'function_inventory' THEN NOT ok AND observed='39'
  WHEN 'private_tables_permissions_and_rls' THEN NOT ok AND observed='4'
  WHEN 'trigger_identity_and_enablement' THEN NOT ok AND observed='6'
  ELSE ok END`;
function baseline(extended = false) {
  return `
CREATE TEMP VIEW ranking_base_check AS
${baseQuery}
DO $$ BEGIN
  IF NOT (SELECT count(*)=8 AND bool_and(${extended ? extendedCounts : "ok"}) FROM pg_temp.ranking_base_check) THEN
    RAISE EXCEPTION 'unexpected #60 baseline';
  END IF;
END $$;
DROP VIEW pg_temp.ranking_base_check;`;
}

const shared = ["public.events", "public.predictions", "public.results", "public.scores"];
function transaction(mode, ...steps) {
  return [`BEGIN;
SET TRANSACTION ISOLATION LEVEL READ COMMITTED;
SET LOCAL search_path=pg_catalog;
SET LOCAL lock_timeout='1s';
SET LOCAL statement_timeout='2s';
SET LOCAL idle_in_transaction_session_timeout='2s';
DO $$ BEGIN
  IF current_setting('server_version_num')::int >= 170000 THEN
    PERFORM set_config('transaction_timeout','2s',true);
  END IF;
  IF current_database()<>'ranking_hold_test' OR current_user<>'postgres'
     OR NOT EXISTS (SELECT FROM public.events WHERE id='legacy' AND preset_type='koshien')
  THEN RAISE EXCEPTION 'disposable fixture required'; END IF;
END $$;
LOCK TABLE ${shared.join(", ")}
  IN ${mode} MODE NOWAIT;`, ...steps, "COMMIT;"].join("\n");
}

const park = part("hold-apply");
const gate = part("hold-switch");
const pages = part("v1-pages-candidate") + "\n" + part("v1-pages-read");
const compare = part("v1-checked-save");
const removeExtension = `
-- Loaded only inside the locked rehearsal transaction. Never unpause before
-- exchanging the revision-aware gate for the unconditional ranking hold.
DROP FUNCTION public.ranking_v1_api_read(uuid,uuid,text,text,timestamptz,boolean);
DROP FUNCTION public.ranking_v1_api_accepting(uuid,uuid,text,timestamptz,boolean);
DROP FUNCTION public.ranking_v1_api_more(uuid,uuid,text);
DROP FUNCTION public.ranking_v1_api_write_status(uuid,uuid);
DROP TRIGGER hold_ranking ON public.events;
DROP TRIGGER hold_ranking ON public.predictions;
DROP TRIGGER hold_ranking ON public.results;
DROP TRIGGER hold_ranking ON public.scores;
DROP FUNCTION ranking_v1_private.guard_write_gate();
DROP FUNCTION ranking_v1_private.set_hold(boolean);
DROP FUNCTION ranking_v1_private.gate_intact();
DROP FUNCTION ranking_v1_private.comparison_intact();
DROP TABLE ranking_v1_private.write_gate;
DROP TRIGGER ranking_v1_require_comparison ON public.predictions;
DROP FUNCTION ranking_v1_private.route_prediction();
DROP FUNCTION ranking_v1_private.compare_prediction(jsonb);
DROP FUNCTION public.ranking_v1_api_checked_save(uuid,text,uuid,jsonb,jsonb,uuid);
DROP FUNCTION public.ranking_v1_api_checked_withdraw(uuid,text,uuid,jsonb,uuid);
DROP FUNCTION public.ranking_v1_api_pick_revision(uuid,text,uuid);
-- Only the concurrency tokens expire. Never touch submissions or scores.
DROP TABLE ranking_v1_private.pick_revisions;
`;

// Only parse the pinned declarations above. Verify the server's actual
// routine bodies, named arguments, visibility and privileges before use.
function verifyFunctions(sql, count, only) {
  const pattern = /^CREATE FUNCTION (\w+\.\w+)\(([^)]*)\) RETURNS (\w+)\s+LANGUAGE (\w+)([^$]+)AS \$f\$([\s\S]*?)\$f\$;/gm;
  const expected = [];
  for (const [,name,args,result,language,attrs,body] of sql.matchAll(pattern)) {
    if (only && !only.includes(name)) continue;
    const params = args.trim() ? args.split(",").map(arg => arg.trim().split(/\s+/)) : [];
    const names = params.length ? "'{" + params.map(p => p[0]).join(",") + "}'::text[]" : "NULL::text[]";
    const types = params.map(p => p[1]).join(",");
    const signature = name + "(" + types + ")";
    expected.push(`('${name}', '${signature}', ${names}, '${result}', '${language}',
      ${attrs.includes("DEFINER")}, '${attrs.includes("STABLE") ? "s" : "v"}',
      ${args.includes("DEFAULT false") ? "'false'" : "NULL"}, '${digest(body)}')`);
  }
  assert.equal(expected.length, count);
  return `DO $check$ BEGIN
    IF NOT (WITH expected(name,signature,args,result,lang,definer,volatility,defaults,body) AS
      (VALUES ${expected.join(",\n")})
      SELECT count(*)=${count} AND count(*) FILTER (WHERE
        p.oid=to_regprocedure(e.signature) AND p.proowner='postgres'::regrole
        AND p.prokind='f' AND NOT p.proretset AND NOT p.proisstrict AND NOT p.proleakproof
        AND p.proargnames IS NOT DISTINCT FROM e.args AND p.proargmodes IS NULL
        AND pg_get_expr(p.proargdefaults,0) IS NOT DISTINCT FROM e.defaults
        AND p.prorettype=e.result::regtype AND p.prosecdef=e.definer
        AND p.prolang=(SELECT oid FROM pg_language WHERE lanname=e.lang)
        AND p.provolatile=e.volatility::"char" AND p.proconfig=ARRAY['search_path=""']
        AND encode(sha256(convert_to(p.prosrc,'UTF8')),'hex')=e.body
        AND NOT has_function_privilege('anon',p.oid,'EXECUTE')
        AND has_function_privilege('authenticated',p.oid,'EXECUTE')=(n.nspname='public')
        AND NOT EXISTS (SELECT FROM aclexplode(p.proacl) a WHERE a.grantee<>p.proowner
          AND (n.nspname<>'public' OR a.grantee<>'authenticated'::regrole OR a.is_grantable))
      )=${count}
      FROM expected e LEFT JOIN (pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace)
        ON n.nspname||'.'||p.proname=e.name)
    THEN RAISE EXCEPTION 'ranking interface drift'; END IF;
  END $check$;`;
}

const checkPark = verifyFunctions(park, 1) + `
DO $$ BEGIN
  IF (SELECT count(*) FROM pg_trigger WHERE tgname='hold_ranking' AND tgenabled='O'
      AND tgtype=31 AND tgqual IS NULL AND tgattr=''::int2vector AND tgnargs=0
      AND tgfoid='ranking_v1_private.hold_writes()'::regprocedure
      AND tgrelid IN ('public.events'::regclass,'public.predictions'::regclass,
                      'public.results'::regclass,'public.scores'::regclass))<>4
  THEN RAISE EXCEPTION 'incomplete parking hold'; END IF;
END $$;`;
const checkInstalled = baseline(true) + verifyFunctions(gate + "\n" + pages, 8) + `
DO $$ BEGIN
  IF (SELECT count(*) FROM pg_class WHERE relnamespace='ranking_v1_private'::regnamespace
      AND relkind IN ('r','p'))<>6
    OR (SELECT count(*) FROM pg_trigger WHERE NOT tgisinternal AND left(tgname,11)='ranking_v1_')<>7
    OR NOT EXISTS (SELECT FROM pg_class WHERE oid='ranking_v1_private.write_gate'::regclass
      AND relkind='r' AND relrowsecurity AND relowner='postgres'::regrole
      AND NOT EXISTS (SELECT FROM aclexplode(coalesce(relacl,acldefault('r',relowner))) a
        WHERE a.grantee<>relowner))
    OR ranking_v1_private.gate_intact() IS NOT TRUE
    OR ranking_v1_private.comparison_intact() IS NOT TRUE
    OR (SELECT comparison_required FROM ranking_v1_private.write_gate
        WHERE singleton FOR UPDATE NOWAIT) IS DISTINCT FROM true
  THEN RAISE EXCEPTION 'incomplete ranking gate'; END IF;
END $$;`;
// A broken catalog reader must not prevent an emergency stop.
const checkStop = verifyFunctions(gate, 3, [
  "ranking_v1_private.guard_write_gate",
  "ranking_v1_private.gate_intact",
  "ranking_v1_private.set_hold",
]);
function changeHold(paused) {
  return `DO $$ BEGIN
    IF ranking_v1_private.set_hold(${paused}) IS DISTINCT FROM ${paused} THEN
      RAISE EXCEPTION 'gate transition failed';
    END IF;
    IF ranking_v1_private.gate_intact() IS NOT TRUE OR
       (SELECT paused FROM ranking_v1_private.write_gate WHERE singleton FOR UPDATE NOWAIT)
         IS DISTINCT FROM ${paused}
    THEN RAISE EXCEPTION 'gate state mismatch'; END IF;
  END $$;`;
}

// These are all persistent data tables of the isolated fixture, including
// Koshien history, membership, private receipts and the replaceable gate.
const related = [
  "auth.users", "public.profiles", "public.leagues", "public.league_members", "public.players",
  "public.koshien_result_reopens", "yoso_admin_finalize_private.permits",
  "ranking_v1_private.prediction_players", "ranking_v1_private.finalize_receipts",
  "ranking_v1_private.finalize_permits", "ranking_v1_private.management_permits",
  "ranking_v1_private.pick_revisions", "ranking_v1_private.write_gate",
];
const protectedTables = [...shared, ...related];
const hash = expr => `encode(sha256(convert_to((${expr})::text,'UTF8')),'hex')`;

// Logical rows survive pg_dump. Physical versions also catch an update back
// to the original value on the same cluster. Only digests of row data leave PostgreSQL.
function fingerprint(physical) {
  const row = physical ? "jsonb_build_array(r.xmin::text,r.ctid::text,to_jsonb(r))" : "to_jsonb(r)";
  const sums = protectedTables.map(table =>
    `(SELECT ${hash(`coalesce(jsonb_agg(${row} ORDER BY (${row})::text COLLATE "C"),'[]')`)} FROM ${table} r)`);
  if (physical) sums.push("(SELECT system_identifier FROM pg_control_system())");
  return hash(`jsonb_build_array(${sums.join(",\n")})`);
}

const paused = `DO $$ BEGIN
  IF (SELECT paused AND comparison_required FROM ranking_v1_private.write_gate
      WHERE singleton FOR UPDATE NOWAIT) IS DISTINCT FROM true
  THEN RAISE EXCEPTION 'pause required'; END IF;
END $$;`;
const lockRelated = `LOCK TABLE ${related.join(", ")} IN SHARE MODE NOWAIT;
SET LOCAL TIME ZONE 'UTC';`;

function capture(run) {
  const result = run(transaction("SHARE ROW EXCLUSIVE", lockRelated, checkInstalled, paused,
    `SELECT system_identifier,${fingerprint(false)},${fingerprint(true)} FROM pg_control_system();`));
  assert.ok(/^\d+\|[a-f0-9]{64}\|[a-f0-9]{64}$/.test(result), "invalid backup evidence");
  const [cluster, content, version] = result.split("|");
  return { cluster, content, version };
}

function checkedRetirement(version) {
  const fresh = `DO $$ BEGIN
    IF ${fingerprint(true)} IS DISTINCT FROM '${version}' THEN
      RAISE EXCEPTION 'stale backup';
    END IF;
  END $$;`;
  return transaction("ACCESS EXCLUSIVE", lockRelated, checkInstalled, paused, fresh, removeExtension, baseline(), park, checkPark);
}

// Require a separate restored cluster and a successful teardown on it
// before returning a script bound to the original, pre-dump row versions.
function prepareRetirement(db, restore) {
  const source = capture(db.sql);
  const copy = restore(db.backup());
  const restored = capture(copy);
  assert.notEqual(source.cluster, restored.cluster, "independent restore required");
  assert.equal(source.content, restored.content, "restored data mismatch");
  return {
    copy,
    rehearse() {
      copy(checkedRetirement(restored.version));
      // Verify durable state over a new connection. A clean client exit
      // alone cannot distinguish a committed transaction from EOF.
      // The unextended #60 inventory is checked before parking. Once
      // committed, the permanent stop adds its own function to that inventory.
      const parked = copy(transaction("SHARE ROW EXCLUSIVE", `
        DO $$ BEGIN
          IF to_regclass('ranking_v1_private.write_gate') IS NOT NULL
            OR to_regclass('ranking_v1_private.pick_revisions') IS NOT NULL
            OR EXISTS (SELECT FROM pg_proc WHERE pronamespace='public'::regnamespace
              AND proname IN ('ranking_v1_api_read','ranking_v1_api_write_status','ranking_v1_api_checked_save'))
          THEN RAISE EXCEPTION 'retirement not committed'; END IF;
        END $$;`, checkPark, "SELECT true;"));
      assert.equal(parked, "t", "missing retirement confirmation");
      return checkedRetirement(source.version);
    },
  };
}

module.exports = {
  stage: transaction("ACCESS EXCLUSIVE", baseline(), park, checkPark),
  install: transaction("ACCESS EXCLUSIVE", checkPark, part("hold-resume"), baseline(), gate, compare, pages, changeHold(true), checkInstalled),
  resume: transaction("SHARE ROW EXCLUSIVE", checkInstalled, changeHold(false)),
  pause: transaction("SHARE ROW EXCLUSIVE", checkStop, changeHold(true)),
  prepareRetirement,
};
