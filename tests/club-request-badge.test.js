const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const app = fs.readFileSync(path.resolve(__dirname, "..", "app.js"), "utf8");
const start = app.indexOf("function activeClubRecord()");
const end = app.indexOf("\nasync function handleClubPathwayAction(", start);
const clubRendering = app.slice(start, end);

function renderForRole(role, pendingRequests) {
  const badge = { hidden: true, textContent: "" };
  const attributes = new Map();
  const nav = { setAttribute: (name, value) => attributes.set(name, value) };
  const host = { dataset: { clubPathwayContext: "home" }, innerHTML: "" };
  const context = {
    URL,
    URLSearchParams,
    onlineLeagueId: "club-1",
    clubPathwayState: {
      mode: "",
      busy: false,
      message: "",
      messageKind: "",
      searchQuery: "",
      inviteCode: "",
      inviteMatch: null,
      searchResults: [],
      renameLeagueId: "",
      renameName: null,
      myClubs: [{ league_id: "club-1", league_name: "予想クラブ", membership_role: role, invite_code: "ABCDEF" }],
      myRequests: [],
      myClubsViewerId: "owner-1",
      pendingRequests: pendingRequests.map((row) => ({ league_id: "club-1", ...row })),
    },
    els: { clubPathwayHosts: [host], clubRequestNav: nav, clubRequestBadge: badge },
    window: {
      location: { pathname: "/", origin: "https://example.test" },
      YosoSupabase: { config: () => ({ activeLeagueId: "club-1" }) },
    },
    localStorage: { getItem: () => null, removeItem: () => {} },
    currentAuthUser: () => ({ id: "owner-1", clubRole: role }),
    isSupabaseAuthEnabled: () => true,
    clubRoleLabel: (value) => value,
    escapeHtml: (value) => String(value),
    escapeAttr: (value) => String(value),
    formatDateTime: () => "12月11日 16:00",
  };
  vm.runInNewContext(`${clubRendering}\nrenderClubPathways();`, context);
  return { badge, attributes, host };
}

test("owner pending requests update the fixed navigation badge and accessible label", () => {
  const rendered = renderForRole("owner", [
    { request_id: "request-1", requester_display_name: "参加者A", requested_at: "2026-12-11T07:00:00Z" },
    { request_id: "request-2", requester_display_name: "参加者B", requested_at: "2026-12-11T07:01:00Z" },
  ]);

  assert.equal(rendered.badge.hidden, false);
  assert.equal(rendered.badge.textContent, "2");
  assert.equal(rendered.attributes.get("aria-label"), "設定、未処理の加入申請2件");
  assert.match(rendered.host.innerHTML, /加入申請 2件/);
});

test("members never receive an owner request badge", () => {
  const rendered = renderForRole("member", [
    { request_id: "request-1", requester_display_name: "参加者A", requested_at: "2026-12-11T07:00:00Z" },
  ]);

  assert.equal(rendered.badge.hidden, true);
  assert.equal(rendered.badge.textContent, "0");
  assert.equal(rendered.attributes.get("aria-label"), "設定");
  assert.doesNotMatch(rendered.host.innerHTML, /加入申請 1件/);
});
