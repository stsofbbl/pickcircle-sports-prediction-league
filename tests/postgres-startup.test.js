// Occupy a loopback port for real; never connect to a pre-existing database.
const assert = require("node:assert/strict");
const test = require("node:test");
const net = require("node:net");
const crypto = require("node:crypto");
const { available, disposableDatabase, startWithPortRetry } = require("./support/postgres.cjs");

test("disposable PostgreSQL changes ports only on a confirmed collision", async (t) => {
  if (!available && !process.env.GITHUB_ACTIONS) return t.skip("PostgreSQL server binaries unavailable");
  const server = net.createServer(socket => socket.destroy());
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  t.after(() => server.close());
  const occupied = server.address().port;
  const random = crypto.randomInt;
  let calls = 0;
  t.mock.method(crypto, "randomInt", (min, max) => ++calls === 1 ? occupied : random(min, max));
  const { sql } = disposableDatabase(t);
  assert.ok(calls >= 2 && calls <= 3);
  assert.notEqual(Number(sql("SHOW port;")), occupied);
});

test("startup diagnostics never echo log details or retry unrelated failures", () => {
  for (const [line, reason, expected] of [
    ["permission denied", "permission denied", 1],
    ["no space left on device", "storage or IPC limit", 1],
    ["could not create shared memory segment", "memory allocation", 1],
    ["unrelated address already in use", "unclassified", 1],
    ["could not bind IPv4 address: Address already in use", "address in use", 3],
  ]) {
    let calls = 0;
    assert.throws(() => startWithPortRetry(() => {
      calls++;
      return { status: 1, log: `/synthetic/path: ${line} -- private-marker` };
    }), e => e.message === `PostgreSQL startup failed (${reason}, attempt ${expected})`);
    assert.equal(calls, expected);
  }
});
