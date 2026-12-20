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

function checkPages(sql, expected, drift = "") {
  const result = sql(`BEGIN ${drift ? "" : "READ ONLY"};
    SET LOCAL search_path=pg_catalog;
    ${drift}
    ${read("preflight")}
    ROLLBACK;`);
  assert.equal(result, expected, drift || "unexpected catalog state");
}

function verifyPagesRestore(source, { restore, verifyGate, digest, verifyAccess }) {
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
  const copy = restore();
  checkPages(copy, installed);
  verifyAccess(copy);
  const remove = `DROP FUNCTION ${accepting}; DROP FUNCTION ${more};`;
  for (const drift of [
    legacy,
    `ALTER FUNCTION ${accepting} SECURITY DEFINER;`,
    `ALTER FUNCTION ${accepting} RESET search_path;`,
    `ALTER FUNCTION ${accepting} VOLATILE;`,
    `ALTER FUNCTION ${accepting} OWNER TO authenticated;`,
    `GRANT EXECUTE ON FUNCTION ${accepting} TO anon;`,
    `GRANT EXECUTE ON FUNCTION ${accepting} TO PUBLIC;`,
    `GRANT EXECUTE ON FUNCTION ${accepting} TO service_role;`,
    `GRANT EXECUTE ON FUNCTION ${accepting} TO authenticated WITH GRANT OPTION;`,
    `REVOKE EXECUTE ON FUNCTION ${accepting} FROM authenticated;`,
    remove + candidate.replace("DEFAULT false", "DEFAULT true"),
  ]) checkPages(copy, invalidAccepting, drift);
  checkPages(copy, invalidMore, `GRANT EXECUTE ON FUNCTION ${more} TO anon;`);
  checkPages(copy, "accepting|f|t\nmore|t|f", `DROP FUNCTION ${more};`);
  checkPages(copy, invalidMore, remove +
    candidate.replace("LIMIT 101", "LIMIT 100"));
  for (const run of [copy, source]) {
    checkPages(run, installed);
    verifyGate(run, { withPages: true });
    assert.deepEqual(digest(run), before);
    run(`BEGIN; ${remove} COMMIT;`);
    checkPages(run, absent);
    verifyGate(run);
    assert.deepEqual(digest(run), before);
  }
}

module.exports = { verifyPagesRestore };
