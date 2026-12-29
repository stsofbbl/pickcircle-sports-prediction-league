const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const app = fs.readFileSync(path.join(root, "app.js"), "utf8");
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");

function extractFunction(name, nextName) {
  const start = app.indexOf(`function ${name}`);
  const end = app.indexOf(`function ${nextName}`, start);
  assert.notEqual(start, -1, `${name} must exist`);
  assert.notEqual(end, -1, `${nextName} must follow ${name}`);
  return app.slice(start, end);
}

test("online tournament creation policy blocks local-only creation for signed-in clubs", () => {
  const context = { ONLINE_DRAFT_RELEASED: false };
  assert.match(app, /const ONLINE_DRAFT_RELEASED = false;/);
  vm.runInNewContext(
    `${extractFunction("tournamentCreationPolicy", "renderTournamentCreateOptions")}this.policy = tournamentCreationPolicy;`,
    context,
  );

  assert.deepEqual(
    JSON.parse(JSON.stringify(context.policy({ onlineConnected: true, hasUser: true, canManage: true }))),
    { canCreate: false, onlineBlocked: true },
  );
  assert.deepEqual(
    JSON.parse(JSON.stringify(context.policy({ onlineConnected: true, hasUser: false, canManage: true }))),
    { canCreate: true, onlineBlocked: false },
  );
  assert.deepEqual(
    JSON.parse(JSON.stringify(context.policy({ onlineConnected: false, hasUser: false, canManage: false }))),
    { canCreate: false, onlineBlocked: false },
  );
});

test("the tournament form explains the online safety gate and both create paths enforce it", () => {
  assert.match(html, /app\.js\?v=20261227-deadline-lifecycle/);
  assert.match(html, /id="onlineTournamentCreateNotice"[^>]*hidden/);
  assert.match(html, /オンライン大会の新規作成は安全な公開準備中です/);
  assert.match(app, /onlineTournamentCreateNotice:\s*document\.querySelector\("#onlineTournamentCreateNotice"\)/);
  assert.match(app, /els\.onlineTournamentCreateNotice\.hidden = !creationPolicy\.onlineBlocked/);
  assert.match(app, /function guardTournamentCreation\(\)/);
  assert.match(app, /els\.newEventButton\?\.addEventListener\("click", \(\) => \{\s*if \(!guardTournamentCreation\(\)\) return;/);
  assert.match(app, /els\.settingsNewEventButton\?\.addEventListener\("click", \(\) => \{\s*if \(!guardTournamentCreation\(\)\) return;/);
});
