// Offline only. Use the three -qAt outputs of restore-catalog-fingerprint.sql:
// node scripts/check-restore-catalog.cjs before.catalog after.catalog restored.catalog
// Keep inputs outside the repository. This does not verify rows, roles beyond
// the SQL's scope, or that writers were actually paused.
const fs = require("node:fs");
const categories = new Set([
  "app_schemas", "app_relations", "app_columns", "app_constraints", "app_indexes",
  "app_functions", "app_policies", "app_triggers", "app_sequence_definitions",
  "app_default_acl", "app_enums", "managed_auth_storage_triggers",
  "managed_auth_storage_policies", "managed_auth_storage_relations", "roles",
  "role_memberships", "extensions", "publications",
]);

function readCatalog(file, seen) {
  const stat = fs.statSync(file, { bigint: true });
  const key = stat.dev + "/" + stat.ino;
  if (!stat.isFile() || stat.size > 8192n || seen.has(key)) throw Error();
  seen.add(key);
  const rows = new Map();
  for (const line of fs.readFileSync(file, "utf8").replace(/\r?\n$/, "").split(/\r?\n/)) {
    const match = /^([a-z_]+)\|(0|[1-9][0-9]*)\|[a-f0-9]{32}$/.exec(line);
    if (!match || !categories.has(match[1]) || rows.has(match[1])) throw Error();
    rows.set(match[1], line);
  }
  if (rows.size !== categories.size) throw Error();
  return rows;
}

function check(files) {
  if (files.length !== 3) throw Error();
  const seen = new Set();
  const [before, after, restored] = files.map(file => readCatalog(file, seen));
  let ok = true;
  for (const [label, rows] of [["source changed", after], ["restore differs", restored]]) {
    const changed = [...categories].filter(name => before.get(name) !== rows.get(name));
    if (changed.length) {
      console.error(label, changed.join(", "));
      ok = false;
    }
  }
  if (ok) console.log("PASS: 18 catalog categories match across three snapshots; data not checked");
  return ok ? 0 : 1;
}

try {
  process.exitCode = check(process.argv.slice(2));
} catch {
  console.error("STOP: expected three distinct, readable, complete catalog files");
  process.exitCode = 2;
}
