const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const test = require("node:test");

const helper = path.resolve(__dirname, "../scripts/docker-pull-with-retry.sh");

function run({ failUntil, attempts }) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "yoso-docker-pull-"));
  const state = path.join(directory, "state");
  const log = path.join(directory, "log");
  const docker = path.join(directory, "docker");
  fs.writeFileSync(docker, `#!/usr/bin/env bash
set -euo pipefail
count=0
[[ ! -f "$FAKE_DOCKER_STATE" ]] || count="$(cat "$FAKE_DOCKER_STATE")"
count=$((count + 1))
echo "$count" > "$FAKE_DOCKER_STATE"
printf '%s\\n' "$*" >> "$FAKE_DOCKER_LOG"
(( count > FAKE_DOCKER_FAIL_UNTIL ))
`);
  fs.chmodSync(docker, 0o755);
  const result = spawnSync("bash", [helper, "example/image@sha256:reviewed"], {
    encoding: "utf8",
    env: {
      ...process.env,
      PATH: `${directory}:${process.env.PATH}`,
      FAKE_DOCKER_STATE: state,
      FAKE_DOCKER_LOG: log,
      FAKE_DOCKER_FAIL_UNTIL: String(failUntil),
      YOSO_DOCKER_PULL_ATTEMPTS: String(attempts),
      YOSO_DOCKER_PULL_INITIAL_DELAY_SECONDS: "0",
    },
  });
  const calls = fs.existsSync(log) ? fs.readFileSync(log, "utf8").trim().split("\n") : [];
  fs.rmSync(directory, { recursive: true, force: true });
  return { result, calls };
}

test("retries a reviewed image and succeeds without changing its reference", () => {
  const { result, calls } = run({ failUntil: 2, attempts: 4 });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(calls.length, 3);
  assert.deepEqual(new Set(calls), new Set(["pull example/image@sha256:reviewed"]));
});

test("stops after the configured attempt limit", () => {
  const { result, calls } = run({ failUntil: 9, attempts: 3 });
  assert.equal(result.status, 1);
  assert.equal(calls.length, 3);
  assert.match(result.stderr, /failed after 3 attempts/);
});
