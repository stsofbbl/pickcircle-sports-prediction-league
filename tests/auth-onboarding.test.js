const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const app = fs.readFileSync(path.join(root, "app.js"), "utf8");
const authClient = fs.readFileSync(path.join(root, "js", "supabase-client.js"), "utf8");

test("authentication entry explains YOSO without implying real-money betting", () => {
  assert.match(html, /スポーツの勝敗や順位を仲間と予想/);
  assert.match(html, /現金を賭けないポイントゲーム/);
});

test("authentication heading follows login, registration, and recovery modes", () => {
  assert.match(html, /<h1 id="authTitle">ログイン<\/h1>/);
  assert.match(app, /authTitle: document\.querySelector\("#authTitle"\)/);
  assert.match(app, /recovering \? "パスワード再設定" : authMode === "register" \? "新規登録" : "ログイン"/);
  assert.match(app, /authScreen\.setAttribute\("aria-label", authTitle\)/);
});

test("startup keeps the boot guard while removing the former 850ms artificial wait", () => {
  assert.match(authClient, /const minimumSplashMs = 250/);
  assert.match(authClient, /minimumSplashMs - \(performance\.now\(\) - splashStartedAt\)/);
  assert.doesNotMatch(authClient, /Math\.max\(0, 850 -/);
  assert.match(authClient, /if \(!force && !imageSettled\) return/);
});
