// Synthetic loopback cluster only. No connection string, external backups or role exports.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

function walRehearsal({ dir, run, start, stop, sql, connection }) {
  const base = path.join(dir, "base");
  const archive = segment => {
    assert.match(segment, /^[0-9A-F]{24}$/);
    return path.join(dir, "archive", segment);
  };
  function backup() {
    run("pg_basebackup", [...connection, "-D", base, "-X", "stream", "--checkpoint=fast"]);
    const verify = () => run("pg_verifybackup", [base]);
    verify();
    // A successful copy alone does not prove integrity.
    const file = path.join(base, "postgresql.conf");
    const original = fs.readFileSync(file);
    const damaged = Buffer.from(original);
    damaged[1] ^= 1;
    fs.writeFileSync(file, damaged);
    assert.throws(verify, /checksum mismatch/);
    fs.writeFileSync(file, original);
    verify();
  }

  function mark(name) {
    assert.match(name, /^[a-z]+$/);
    const segment = sql(`SELECT pg_walfile_name(pg_create_restore_point('${name}'));`);
    const file = archive(segment);
    sql("SELECT pg_switch_wal();");
    for (let n = 0; n < 100; n++) {
      if (sql("SELECT last_archived_wal FROM pg_stat_archiver;") === segment && fs.existsSync(file)) return segment;
      sql("SELECT pg_sleep(0.05);");
    }
    assert.fail("restore point did not reach the local archive");
  }

  function interruptBeforeArchive() {
    const tail = archive(sql("SELECT pg_walfile_name(pg_current_wal_flush_lsn());"));
    stop("immediate");
    assert.equal(fs.existsSync(tail), false);
  }

  function restore({ useArchive = true, until }, check) {
    const target = fs.mkdtempSync(path.join(dir, "restore-"));
    fs.cpSync(base, target, { recursive: true });
    fs.chmodSync(target, 0o700);
    const config = path.join(target, "postgresql.conf");
    // Never archive a restored timeline into the original spool. Wait for
    // recovery to finish before the server can accept connections.
    fs.appendFileSync(config, "\narchive_mode=off\nhot_standby=off\n");
    if (useArchive) {
      fs.writeFileSync(path.join(target, "recovery.signal"), "");
      fs.appendFileSync(config, "restore_command='cp ../archive/%f %p'\n");
      if (until) {
        assert.match(until, /^[a-z]+$/);
        fs.appendFileSync(config, `recovery_target_name='${until}'\nrecovery_target_action='promote'\n`);
      }
    }
    start(target);
    try {
      assert.equal(sql("SHOW data_directory;"), fs.realpathSync(target));
      assert.equal(sql("SELECT pg_is_in_recovery();"), "f");
      check(sql);
    } finally {
      stop();
    }
  }

  function verifyGap(segment, name) {
    fs.renameSync(archive(segment), path.join(dir, "withheld"));
    assert.throws(() => restore({ until: name }, () => assert.fail("promoted across a WAL gap")),
      /PostgreSQL startup failed \(missing recovery target,/);
  }
  return { backup, mark, interruptBeforeArchive, restore, verifyGap };
}

module.exports = { walRehearsal };
