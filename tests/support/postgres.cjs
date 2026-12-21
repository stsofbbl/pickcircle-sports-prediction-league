const assert = require("node:assert/strict");
const { execFile, spawnSync } = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const bin = spawnSync("pg_config", ["--bindir"], { encoding: "utf8" }).stdout?.trim();
const available = bin && ["initdb", "pg_ctl", "psql"].every((name) => fs.existsSync(path.join(bin, name)));

// Classify startup failures without exposing log contents, paths or connection details.
function startupFailure(log) {
  if (/recovery ended before configured recovery target was reached/i.test(log)) return "missing recovery target";
  if (/could not bind .*address.*address already in use/i.test(log)) return "address in use";
  if (/no space left on device|disk quota exceeded/i.test(log)) return "storage or IPC limit";
  if (/cannot allocate memory|shared memory/i.test(log)) return "memory allocation";
  if (/permission denied|operation not permitted/i.test(log)) return "permission denied";
  return "unclassified";
}

// A random port can already be occupied by another test or client.
function startWithPortRetry(launch) {
  const maxAttempts = 8;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const port = String(crypto.randomInt(49152, 65536));
    const { status, log, error } = launch(port, attempt);
    if (status === 0) return port;
    const reason = error ? "launch error" : log ? startupFailure(log) : "no log";
    if (status !== 1 || reason !== "address in use" || attempt === maxAttempts) {
      assert.fail(`PostgreSQL startup failed (${reason}, attempt ${attempt})`);
    }
  }
}

function disposableDatabase(t, { archiveWal = false } = {}) {
  assert.ok(available, "Install PostgreSQL server binaries for the integration test");
  // A normal server is necessary: postgres --single bypasses row security after SET ROLE.
  // Never inherit connection settings, service files or a password from the caller.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "yoso-test-"));
  const data = path.join(dir, "data");
  const password = crypto.randomBytes(32).toString("hex");
  const passwordFile = path.join(dir, "password");
  let active, connection;
  function stop(mode = "fast") {
    if (active) run("pg_ctl", ["-D", active, "-m", mode, "-w", "stop"]);
    active = connection = undefined;
  }
  t.after(() => {
    stop();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  function environment(name) {
    const env = { PATH: process.env.PATH, LC_ALL: "C", HOME: dir };
    if (["psql", "pg_dump", "pg_restore", "pg_basebackup"].includes(name)) env.PGPASSWORD = password;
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
  function start(target) {
    assert.ok(!active);
    const port = startWithPortRetry((candidate, attempt) => {
      const file = path.join(dir, `${path.basename(target)}-start-${attempt}.log`);
      const { status, error } = spawnSync(path.join(bin, "pg_ctl"), ["-D", target, "-l", file, "-o",
        `-h 127.0.0.1 -k '' -p ${candidate}`, "-w", "start"], { timeout: 30000, env: environment("pg_ctl") });
      // pg_ctl -w also returns for standby. Do not query until promotion
      // finishes, or mistake a failed recovery for a usable primary.
      if (status === 0 && target !== data) {
        const pid = path.join(target, "postmaster.pid");
        const delay = new Int32Array(new SharedArrayBuffer(4));
        for (let n = 0; n < 500; n++) {
          let state;
          try { state = fs.readFileSync(pid, "utf8").split("\n")[7]; }
          catch (failure) {
            if (failure.code !== "ENOENT") throw failure;
            return { status: 1, log: fs.readFileSync(file, "utf8") };
          }
          if (state?.trim() === "ready") return { status };
          Atomics.wait(delay, 0, 0, 20);
        }
        active = target;
        assert.fail("restored primary did not become ready");
      }
      let log;
      if (status !== 0) {
        try { log = fs.readFileSync(file, "utf8"); } catch { /* No readable log. */ }
      }
      return { status, error, log };
    });
    active = target;
    connection = ["-w", "-h", "127.0.0.1", "-p", port, "-U", "postgres"];
  }
  if (archiveWal) {
    fs.mkdirSync(path.join(dir, "archive"), { mode: 0o700 });
    // Both commands run relative to the disposable server's data directory.
    fs.appendFileSync(path.join(data, "postgresql.conf"),
      "\narchive_mode=on\narchive_command='test ! -f ../archive/%f && cp %p ../archive/%f'\n");
  }
  start(data);
  const sql = (input, database = "postgres") =>
    run("psql", ["-XqAt", "-v", "ON_ERROR_STOP=1", ...connection, "-d", database], input);
  function backup(database = "postgres") {
    const dump = path.join(dir, crypto.randomBytes(12).toString("hex") + ".dump");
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
  const cluster = { sql: (input) => sql(input), backup: () => backup(), createDatabase, restore: (dump) => restore(dump), restoreCopy, openSession };
  if (archiveWal) {
    const { walRehearsal } = require("./postgres-wal.cjs");
    cluster.wal = walRehearsal({ dir, run, start, stop, sql: cluster.sql, connection });
  }
  return cluster;
}

module.exports = { available, disposableDatabase, startWithPortRetry };
