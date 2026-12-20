const assert = require("node:assert/strict");
const { execFile, spawnSync } = require("node:child_process");
const { randomBytes, randomInt } = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const bin = spawnSync("pg_config", ["--bindir"], { encoding: "utf8" }).stdout?.trim();
const available = bin && ["initdb", "pg_ctl", "psql"].every((name) => fs.existsSync(path.join(bin, name)));

function disposableDatabase(t) {
  assert.ok(available, "Install PostgreSQL server binaries for the integration test");
  // A normal server is necessary: postgres --single bypasses row security after SET ROLE.
  // Never inherit connection settings, service files or a password from the caller.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "yoso-test-"));
  const data = path.join(dir, "data");
  const password = randomBytes(32).toString("hex");
  const passwordFile = path.join(dir, "password");
  const port = String(randomInt(49152, 65536));
  let started = false;
  t.after(() => {
    if (started) run("pg_ctl", ["-D", data, "-m", "fast", "-w", "stop"]);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  function environment(name) {
    const env = { PATH: process.env.PATH, LC_ALL: "C", HOME: dir };
    if (["psql", "pg_dump", "pg_restore"].includes(name)) env.PGPASSWORD = password;
    return env;
  }

  function run(name, args, input) {
    const result = spawnSync(path.join(bin, name), args,
      { encoding: "utf8", input, timeout: 30000, env: environment(name) });
    assert.equal(result.status, 0, result.stderr || result.error?.message);
    return result.stdout.trim();
  }

  fs.writeFileSync(passwordFile, password, { mode: 0o600 });
  run("initdb", ["-D", data, "--no-locale", "-E", "UTF8", "-U", "postgres",
    "-A", "scram-sha-256", "--pwfile", passwordFile]);
  fs.unlinkSync(passwordFile);
  run("pg_ctl", ["-D", data, "-l", path.join(dir, "db.log"), "-o", `-h 127.0.0.1 -k '' -p ${port}`, "-w", "start"]);
  started = true;
  const connection = ["-w", "-h", "127.0.0.1", "-p", port, "-U", "postgres"];
  const sql = (input, database = "postgres") =>
    run("psql", ["-XqAt", "-v", "ON_ERROR_STOP=1", ...connection, "-d", database], input);
  function backup(database = "postgres") {
    const dump = path.join(dir, randomBytes(12).toString("hex") + ".dump");
    run("pg_dump", [...connection, "-Fc", "-f", dump, database]);
    return dump;
  }
  function restore(dump, database = "postgres") {
    run("pg_restore", [...connection, "--exit-on-error", "--single-transaction", "-d", database, dump]);
  }
  function createDatabase(name) {
    assert.match(name, /^[a-z_]+$/);
    sql(`CREATE DATABASE ${name};`);
    return {
      name,
      open: () => openSession(name),
      sql: (input) => sql(input, name),
      backup: () => backup(name),
      restore: (dump) => restore(dump, name),
    };
  }
  function restoreCopy(name) {
    const dump = backup();
    const copy = createDatabase(name);
    copy.restore(dump);
    return copy.sql;
  }
  // Keep a transaction open while another real client waits for its row lock.
  function openSession(database) {
    assert.match(database, /^[a-z_]+$/);
    let input;
    const done = new Promise((resolve, reject) => {
      const client = execFile(path.join(bin, "psql"), ["-XqAt", "-v", "ON_ERROR_STOP=1", ...connection, "-d", database],
        { timeout: 20000, env: environment("psql") },
        (error, stdout, stderr) => error ? reject(new Error(stderr || error.message)) : resolve(stdout.trim()));
      input = client.stdin;
      input.on("error", reject);
    });
    return { input, done };
  }
  return { sql: (input) => sql(input), backup: () => backup(), createDatabase, restore: (dump) => restore(dump), restoreCopy, openSession };
}

module.exports = { available, disposableDatabase };
