const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const app = fs.readFileSync(path.join(root, "app.js"), "utf8");
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const css = fs.readFileSync(path.join(root, "styles.css"), "utf8");
const service = fs.readFileSync(path.join(root, "js", "data-service.js"), "utf8");
const homeDashboard = fs.readFileSync(path.join(root, "js", "home-dashboard.js"), "utf8");

test("my page labels replace the former home display without changing the route", () => {
  assert.match(html, /href="#home" data-nav-page="home"[\s\S]*マイページ/);
  assert.match(html, /id="home" data-page="home" aria-label="マイページ"/);
  assert.match(html, /<h2>マイページ<\/h2>/);
});

test("the dashboard no longer renders independent storage, URL, score, or rule-guide blocks", () => {
  const start = app.indexOf("function renderHomeReadinessPanel");
  const end = app.indexOf("const koshienRuleGuideSheets", start);
  const dashboard = app.slice(start, end);
  assert.doesNotMatch(dashboard, /保存先|公開URL|自分のpt|koshienRuleGuideMarkup/);
  assert.doesNotMatch(html, /id="eventRuleGuide"/);
});

test("Koshien tournament cards provide the existing rule guide from a compact mobile-safe panel", () => {
  const start = app.indexOf("function tournamentCardMarkup");
  const end = app.indexOf("function statusPreviewCardMarkup", start);
  assert.match(app.slice(start, end), /summaryLabel: "ルールを見る"/);
  const resultStart = app.indexOf("function resultWaitCardMarkup");
  const resultEnd = app.indexOf("function eventActionHandler", resultStart);
  assert.match(app.slice(resultStart, resultEnd), /summaryLabel: "ルールを見る"/);
  assert.match(app, /function koshienRuleGuideMarkup\(\{ event = state\.event, compact = false, summaryLabel = "ルールガイド" \} = \{\}\)/);
  assert.match(css, /\.tournament-card \.rule-guide-panel/);
});

test("club entry paths are visible on both the my page and settings with functional hosts", () => {
  assert.equal((html.match(/data-club-pathway-host/g) || []).length, 2);
  assert.match(app, /data-club-action="show-create"/);
  assert.match(app, /data-club-action="show-join"/);
  assert.match(app, /data-club-action="search"/);
  assert.match(app, /data-club-action="lookup-invite"/);
  assert.match(app, /data-club-action="review"/);
  assert.match(app, /data-club-action="rename"/);
  assert.match(app, /data-club-action="delete"/);
  assert.match(app, /data-league-member-remove/);
  assert.match(app, /function isClubAdmin\(\)/);
  assert.match(app, /CLUB Owner/);
  assert.match(app, /Co-Owner/);
  assert.match(css, /@media \(max-width: 560px\)[\s\S]*\.club-pathway-panel/);
});

test("club invitation links require a valid generated code and wait for explicit join approval", () => {
  assert.match(app, /function readClubInvitation\(search\)/);
  assert.match(app, /\^\[A-Z0-9\]\{6,32\}\$/);
  assert.match(app, /url\.searchParams\.set\("joinCode", code\)/);
  assert.match(app, /data-club-action="copy-invite"/);
  assert.match(app, /value="\$\{escapeAttr\(clubPathwayState\.inviteCode\)\}"/);
  assert.match(app, /data-club-action="request"/);
  assert.doesNotMatch(app, /clubInvitation[\s\S]{0,240}requestJoin/);
});

test("a pending invitation survives email confirmation and expires after one day", () => {
  assert.match(app, /const CLUB_INVITATION_KEY = "yoso-club-invitation-v1"/);
  assert.match(app, /const CLUB_INVITATION_TTL_MS = 24 \* 60 \* 60 \* 1000/);
  assert.match(app, /expiresAt: Date\.now\(\) \+ CLUB_INVITATION_TTL_MS/);
  assert.match(app, /Number\(stored\.expiresAt\) > Date\.now\(\)/);
  assert.match(app, /function clearClubInvitation\(\)/);
  assert.match(app, /if \(fromInvitation\)[\s\S]*clearClubInvitation\(\)/);
});

test("a pending join request can refresh into the first approved club", () => {
  assert.match(app, /data-club-action="refresh-membership"/);
  assert.match(app, /Ownerの承認待ち/);
  assert.match(app, /const requestedClub = (?:activeClubRecord\(\)|selected) \|\| clubs\[0\];[\s\S]{0,160}if \(requestedClub\?\.league_id && \((?:!selected \|\| )?!scope\.configLeagueId \|\| !scope\.leagueId\)\)/);
  assert.match(app, /const joinedFirstClub = !hadActiveClub && Boolean\(activeClub\)/);
  assert.match(app, /if \(!refreshed\) throw new Error\(clubPathwayState\.message/);
  assert.match(app, /if \(joinedFirstClub\) await loadKoshienOnlineState\(\{ force: true \}\)/);
  assert.match(app, /参加申請はOwnerの承認待ちです。承認後にもう一度更新してください。/);
  assert.match(app, /受付中の大会を確認できます。/);
});

test("a pending member checks approval once when the app becomes visible", () => {
  assert.match(app, /const CLUB_MEMBERSHIP_RESUME_MIN_INTERVAL_MS = 60 \* 1000/);
  assert.match(app, /function hasPendingClubMembershipRequest\(\)/);
  assert.match(app, /async function refreshPendingClubMembershipOnResume\(\)/);
  assert.match(app, /document\.addEventListener\("visibilitychange"/);
  assert.match(app, /document\.visibilityState === "visible"/);
  assert.match(app, /clubPathwayState === pathway/);
  assert.match(app, /String\(currentAuthUser\(\)\?\.id \|\| ""\) === userId/);
  assert.doesNotMatch(app, /setInterval\(refreshPendingClubMembershipOnResume/);
});

test("the rewritten my page keeps club entry while owner rename and delete stay in settings", () => {
  assert.match(html, /data-club-pathway-host data-club-pathway-context="home"/);
  assert.match(app, /clubPathwayMarkup\(\{ compact = false \} = \{\}\)/);
  assert.match(app, /\$\{compact \? "" : ownerActionsMarkup\}/);
  assert.match(app, /host\.dataset\.clubPathwayContext === "home"/);
  assert.match(homeDashboard, /const clubPanel = panel\.querySelector\("\[data-club-pathway-host\]"\)/);
  assert.match(homeDashboard, /home-active-heading"\)\.before\(clubPanel\)/);
});

test("club search and rename inputs survive the busy rerender", () => {
  assert.match(app, /searchQuery:\s*""/);
  assert.match(app, /renameName:\s*null/);
  assert.match(app, /data-club-search-query[^>]*value="\$\{escapeAttr\(clubPathwayState\.searchQuery\)\}"/);
  assert.match(app, /data-club-rename-name[^>]*value="\$\{escapeAttr\(renameValue\)\}"/);
  assert.ok(app.indexOf("const submittedValues =") < app.indexOf("clubPathwayState.busy = true"));
  assert.match(app, /クラブ名は2文字以上で入力してください。/);
});

test("club member actions match Owner, Co-Owner, and Member permissions", () => {
  const start = app.indexOf("function renderLeagueAdminManager");
  const end = app.indexOf("\nasync function changeLeagueAdminRole", start);
  const body = app.slice(start, end);

  assert.match(body, /!isOwner && canManage[\s\S]*data-league-admin-toggle/);
  assert.match(body, /member\.role === "member" && isClubAdmin\(\)/);
  assert.doesNotMatch(body, /!isOwner && \(isClubOwner\(\)/);
});

test("club owners see a mobile navigation badge for pending join requests", () => {
  assert.match(html, /data-club-request-nav aria-label="設定"/);
  assert.match(html, /data-club-request-badge hidden aria-hidden="true"/);
  assert.match(app, /function renderClubRequestBadge\(\)/);
  assert.match(app, /設定、未処理の加入申請\$\{count\}件/);
  assert.match(app, /加入申請 \$\{clubPathwayState\.pendingRequests\.length\}件/);
  assert.match(css, /\.nav-badge\s*\{/);
  assert.match(css, /\.nav-badge\[hidden\]/);
});

test("the exact four-player database error is presented in Japanese", () => {
  assert.match(service, /exactly four submitted players are required/i);
  assert.match(service, /予想を提出済みの参加者が4人必要です/);
});
