// Disposable databases only. Keep this rehearsal separate from the pinned 26 functions.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");

const read = (name) => fs.readFileSync(path.join(__dirname, "../sql/ranking-v1-pages-" + name + ".sql"), "utf8");
const more = "public.ranking_v1_api_more(uuid,uuid,text)";
const accepting = "public.ranking_v1_api_accepting(uuid,uuid,text,timestamptz,boolean)";
const absent = "accepting|t|f\nmore|t|f";
const installed = "accepting|f|t\nmore|f|t";

const invalidAccepting = "accepting|f|f\nmore|f|t";
const invalidMore = "accepting|f|t\nmore|f|f";

const noReads = "\nread|t|f\nwrite_status|t|f";
const bothReads = "\nread|f|t\nwrite_status|f|t";
const combined = "public.ranking_v1_api_read(uuid,uuid,text,text,timestamptz,boolean)";
const status = "public.ranking_v1_api_write_status(uuid,uuid)";

function checkPages(sql, expected, drift = "", reads = noReads) {
  const result = sql(`BEGIN ${drift ? "" : "READ ONLY"};
    SET LOCAL search_path=pg_catalog;
    ${drift}
    ${read("preflight")}
    ROLLBACK;`);
  assert.equal(result, expected + reads, drift || "unexpected catalog state");
}

function functionDrift(signature) {
  return [
    `ALTER FUNCTION ${signature} SECURITY DEFINER;`,
    `ALTER FUNCTION ${signature} RESET search_path;`,
    `ALTER FUNCTION ${signature} OWNER TO authenticated;`,
    `ALTER FUNCTION ${signature} VOLATILE;`,
    `GRANT EXECUTE ON FUNCTION ${signature} TO PUBLIC;`,
    `GRANT EXECUTE ON FUNCTION ${signature} TO anon;`,
    `GRANT EXECUTE ON FUNCTION ${signature} TO service_role;`,
    `GRANT EXECUTE ON FUNCTION ${signature} TO authenticated WITH GRANT OPTION;`,
    `REVOKE EXECUTE ON FUNCTION ${signature} FROM authenticated;`,
  ];
}

function checkReadDrift(copy, statusSql, readSql) {
  for (const [signature, invalid, body, change] of [
    [status, "\nread|f|t\nwrite_status|f|f", statusSql, "NOT public.is_league_member"],
    [combined, "\nread|f|f\nwrite_status|f|t", readSql, "p_view='list'"],
  ]) {
    const name = signature.split("(")[0];
    for (const drift of [
      `CREATE FUNCTION ${name}(uuid) RETURNS jsonb LANGUAGE sql AS 'SELECT NULL::jsonb';`,
      ...functionDrift(signature),
      `DROP FUNCTION ${signature};` + body.replace(change, "FALSE AND " + change),
    ]) checkPages(copy, installed, drift, invalid);
  }
}

function verifyPagesRestore(source, { restore, verifyGate, digest, verifyAccess, changePrediction }) {
  const candidate = read("candidate");
  assert.equal(createHash("sha256").update(candidate).digest("hex"),
    "fc201e925fcd72b2452c4224d3c57b988a0bded47113ec7e962e9d495c53ef22");
  const before = digest(source);
  checkPages(source, absent);
  const legacy = `CREATE FUNCTION public.ranking_v1_api_accepting(uuid,uuid,text,timestamptz)
    RETURNS jsonb LANGUAGE sql AS 'SELECT NULL::jsonb';`;
  checkPages(source, "accepting|f|f\nmore|t|f", legacy);
  source(`BEGIN;\n${candidate}\nCOMMIT;`);
  checkPages(source, installed);
  verifyGate(source, { withPages: true });
  const statusSql = fs.readFileSync(path.join(__dirname, "../sql/ranking-hold-status.sql"), "utf8");
  const readSql = read("read");
  const installReads = `BEGIN;\n${statusSql}\n${readSql}\nCOMMIT;`;
  const removeReads = `BEGIN; DROP FUNCTION ${combined} RESTRICT; DROP FUNCTION ${status} RESTRICT; COMMIT;`;
  source(installReads);
  checkPages(source, installed, "", bothReads);
  const copy = restore();
  assert.deepEqual(digest(copy), before);
  checkPages(copy, installed, "", bothReads);
  verifyAccess(copy);
  checkReadDrift(copy, statusSql, readSql);
  changePrediction(copy);
  const changed = digest(copy);
  assert.notDeepEqual(changed, before);
  for (const run of [copy, source]) {
    const expected = run === copy ? changed : before;
    verifyGate(run, { withPages: true, withReads: true });
    run(removeReads);
    checkPages(run, installed);
    assert.deepEqual(digest(run), expected);
  }
  copy(installReads);
  checkPages(copy, installed, "", bothReads);
  verifyAccess(copy);
  copy(removeReads);
  checkPages(copy, installed);
  const remove = `DROP FUNCTION ${accepting}; DROP FUNCTION ${more};`;
  for (const drift of [
    legacy,
    ...functionDrift(accepting),
    remove + candidate.replace("DEFAULT false", "DEFAULT true"),
  ]) checkPages(copy, invalidAccepting, drift);
  checkPages(copy, invalidMore, `GRANT EXECUTE ON FUNCTION ${more} TO anon;`);
  checkPages(copy, "accepting|f|t\nmore|t|f", `DROP FUNCTION ${more};`);
  checkPages(copy, invalidMore, remove +
    candidate.replace("LIMIT 101", "LIMIT 100"));
  for (const run of [copy, source]) {
    checkPages(run, installed);
    verifyGate(run, { withPages: true });
    assert.deepEqual(digest(run), run === copy ? changed : before);
    run(`BEGIN; ${remove} COMMIT;`);
    checkPages(run, absent);
    verifyGate(run);
    assert.deepEqual(digest(run), run === copy ? changed : before);
  }
}

module.exports = { verifyPagesRestore };
