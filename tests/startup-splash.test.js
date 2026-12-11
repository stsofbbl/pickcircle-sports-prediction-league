const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const html = fs.readFileSync(path.resolve(__dirname, "..", "index.html"), "utf8");

test("startup uses the generic lightweight YOSO identity", () => {
  const start = html.indexOf('<div class="startup-splash"');
  const end = html.indexOf("</div>", start);
  const splash = html.slice(start, end);

  assert.match(splash, /aria-label="YOSO"/);
  assert.match(splash, /yoso-header-logo\.png\?v=20261211-startup/);
  assert.match(splash, /alt="YOSO"/);
  assert.doesNotMatch(splash, /koshien|champion|優勝記念/i);
});

test("startup centers a bounded logo instead of stretching it to the viewport", () => {
  const styleStart = html.indexOf(".startup-splash {");
  const styleEnd = html.indexOf("</style>", styleStart);
  const styles = html.slice(styleStart, styleEnd);

  assert.match(styles, /display: grid/);
  assert.match(styles, /place-items: center/);
  assert.match(styles, /width: min\(42vw, 180px\)/);
  assert.doesNotMatch(styles, /\.startup-splash img[\s\S]*width: 100%/);
});
