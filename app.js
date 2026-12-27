const STORAGE_KEY = "yoso-league-state-v1";
const AUTH_USERS_KEY = "yoso-auth-users-v1";
const AUTH_SESSION_KEY = "yoso-auth-session-v1";
const CLUB_INVITATION_KEY = "yoso-club-invitation-v1";
const CLUB_INVITATION_TTL_MS = 24 * 60 * 60 * 1000;
const AUTH_PBKDF2_ITERATIONS = 120000;
const AUTH_DEFAULT_IDLE_TIMEOUT_MINUTES = 10080;
const AUTH_ACTIVITY_THROTTLE_MS = 30000;
const AUTH_MIN_PASSWORD_LENGTH = 6;
const SHEETS_SYNC_TIMEOUT_MS = 12000;
const PUBLIC_CONFIG = window.YOSO_PUBLIC_CONFIG || {};
const DEFAULT_SAVE_MODE = PUBLIC_CONFIG.DEFAULT_SAVE_MODE || "supabase";
const DEFAULT_LEAGUE_ID = PUBLIC_CONFIG.DEFAULT_LEAGUE_ID || "g-unit-koshien-2026";

const UI_TEXT = Object.freeze({
  connection: Object.freeze({
    onlineReady: "オンライン接続可能",
    error: "接続エラー",
    syncReady: "同期準備完了",
    setup: "設定が必要",
    local: "ローカル保存",
  }),
  save: Object.freeze({
    syncing: "保存中…",
    local: "ローカル保存",
    partial: "一部保存",
    saved: "保存済み",
    confirm: "確定",
    confirmed: "確定済み",
  }),
});

const templates = {
  rankingOdds: {
    id: "rankingOdds",
    sport: "baseball",
    name: "順位予想",
    subtitle: "WBC型: 順位予想にオッズを掛ける",
    eventName: "WBC順位予想",
    teams: ["日本", "アメリカ", "ドミニカ共和国", "プエルトリコ", "ベネズエラ", "イタリア"],
    resultLabels: ["1位", "2位", "3位", "4位"],
    basePoints: [10, 7, 5, 3],
  },
  playoff: {
    id: "playoff",
    sourceTemplate: "rankingOdds",
    sport: "baseball",
    name: "プレーオフ予想",
    subtitle: "CS・プレーオフ型: 勝ち抜け、シリーズ勝者、注目枠を予想",
    eventName: "プレーオフ予想",
    teams: ["1位チーム", "2位チーム", "3位チーム", "ワイルドカード"],
    resultLabels: ["勝者", "準優勝", "ベスト4", "注目枠"],
    basePoints: [10, 7, 5, 3],
  },
  draft: {
    id: "draft",
    sport: "baseball",
    name: "ドラフト",
    subtitle: "選択型: 指名したチームの到達結果で加点",
    eventName: "選抜ドラフト",
    teams: ["大阪桐蔭", "山梨学院", "八戸学院光星", "中京大中京", "花巻東", "英明", "智弁学園", "専大松戸"],
    finishPoints: { champion: 100, runnerUp: 70, semifinal: 40, quarterfinal: 10 },
  },
  koshien: {
    id: "koshien",
    sport: "baseball",
    name: "夏の甲子園8校ピック",
    subtitle: "49代表から8校を選び、キャプテン校は1.2倍で加点",
    eventName: "夏の甲子園2026 YOSO",
    teams: [
      "北北海道代表", "南北海道代表", "青森代表", "岩手代表", "宮城代表", "秋田代表", "山形代表",
      "福島代表", "茨城代表", "栃木代表", "群馬代表", "埼玉代表", "千葉代表", "東東京代表",
      "西東京代表", "神奈川代表", "山梨代表", "新潟代表", "長野代表", "富山代表", "石川代表",
      "福井代表", "静岡代表", "愛知代表", "岐阜代表", "三重代表", "滋賀代表", "京都代表",
      "大阪代表", "兵庫代表", "奈良代表", "和歌山代表", "鳥取代表", "島根代表", "岡山代表",
      "広島代表", "山口代表", "香川代表", "徳島代表", "愛媛代表", "高知代表", "福岡代表",
      "佐賀代表", "長崎代表", "熊本代表", "大分代表", "宮崎代表", "鹿児島代表", "沖縄代表",
    ],
    pickCount: 8,
    stagePoints: { ...window.YosoKoshienResults.OFFICIAL_PHASE1_POINTS },
    phase2Points: { best16: 0, best8: 20, best4: 40, runner_up: 60, champion: 100 },
    captainMultiplier: 1.2,
    sqrtOddsCap: 50,
    revengeMode: "full",
    zombieEnabled: true,
  },
  fightCard: {
    id: "fightCard",
    sport: "boxing",
    name: "ファイトカード",
    subtitle: "ボクシング型: 勝者、決着方法、ラウンド帯を予想",
    eventName: "5.2ボクシング予想",
    markets: [
      { id: "fight1", label: "井上尚弥 vs 中谷潤人", options: ["井上尚弥 勝利", "中谷潤人 勝利", "井上尚弥 KO", "中谷潤人 KO", "判定"] },
      { id: "fight2", label: "井上拓真 vs 田中恒成", options: ["井上拓真 勝利", "田中恒成 勝利", "井上拓真 KO", "田中恒成 KO", "判定"] },
      { id: "bonus", label: "KOラウンド帯", options: ["なし", "1-3R", "4-6R", "7-9R", "10-12R"] },
    ],
  },
  scoreBonus: {
    id: "scoreBonus",
    sourceTemplate: "fightCard",
    sport: "other",
    name: "スコアボーナス型",
    subtitle: "決勝スコア、総得点、KOラウンドなどの単独ボーナス",
    eventName: "スコアボーナス予想",
    markets: [
      { id: "score", label: "スコア/得点ボーナス", options: ["完全一致", "近似", "高得点", "低得点"] },
      { id: "method", label: "決着/結果ボーナス", options: ["通常決着", "延長", "KO", "判定"] },
    ],
  },
  worldCup: {
    id: "worldCup",
    sport: "soccer",
    name: "W杯3フェーズ",
    subtitle: "GL、決勝T、決勝スコアを段階ごとに予想",
    eventName: "W杯2026予想王",
    groups: ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J", "K", "L"],
    countries: [
      "日本", "ブラジル", "フランス", "アルゼンチン",
      "イングランド", "スペイン", "ドイツ", "ポルトガル",
      "イタリア", "オランダ", "ベルギー", "クロアチア",
      "アメリカ", "カナダ", "メキシコ", "ウルグアイ",
      "コロンビア", "チリ", "エクアドル", "パラグアイ",
      "韓国", "オーストラリア", "イラン", "サウジアラビア",
      "カタール", "UAE", "イラク", "ウズベキスタン",
      "モロッコ", "ナイジェリア", "セネガル", "エジプト",
      "カメルーン", "ガーナ", "南アフリカ", "コートジボワール",
      "スイス", "デンマーク", "スウェーデン", "ノルウェー",
      "ポーランド", "セルビア", "トルコ", "ギリシャ",
      "ウェールズ", "スコットランド", "アイルランド", "ニュージーランド",
    ],
  },
  groupStage: {
    id: "groupStage",
    sourceTemplate: "worldCup",
    sport: "soccer",
    name: "グループ突破型",
    subtitle: "W杯型: グループ突破、順位、到達結果を中心に予想",
    eventName: "グループ突破予想",
    groups: ["A", "B", "C", "D"],
    countries: ["日本", "ブラジル", "フランス", "アルゼンチン", "スペイン", "ドイツ", "アメリカ", "メキシコ"],
  },
  composite: {
    id: "composite",
    sourceTemplate: "worldCup",
    sport: "soccer",
    name: "複合型",
    subtitle: "大型大会向け: 複数の予想形式を組み合わせる",
    eventName: "複合ルール大会",
    groups: ["A", "B", "C", "D"],
    countries: ["日本", "ブラジル", "フランス", "アルゼンチン", "スペイン", "ドイツ", "アメリカ", "メキシコ"],
  },
};

const presetRuleDescriptions = {
  rankingOdds: "優勝、準優勝、ベスト4などの順位を予想する型です。WBC、甲子園、W杯の上位予想に向いています。",
  playoff: "クライマックスシリーズやプレーオフの勝ち抜け、シリーズ勝者、注目枠を予想する型です。",
  draft: "参加者がチームや選手を指名し、到達成績に応じてポイントを得る型です。",
  koshien: "夏の甲子園向けの8校ピック型です。49代表から8校を選び、キャプテン校は1.2倍、正式到達ポイントと保存済みゲーム内倍率で加点します。",
  fightCard: "格闘技やボクシングの対戦カードごとに、勝者、KO、判定などを予想する型です。",
  scoreBonus: "決勝スコア、総得点、KOラウンドなど、単独のボーナス項目を予想する型です。",
  worldCup: "W杯2026専用の3フェーズ型です。第1回GL、第2回決勝T、第3回決勝スコアを段階ごとに扱います。",
  groupStage: "W杯などでグループ突破、順位、到達結果を中心に予想する型です。",
  composite: "複数の予想形式を組み合わせる大型大会向けの型です。W杯2026予想王のような大会に向いています。",
};

const defaultState = {
  leagueName: "G-UNIT 予想リーグ",
  participants: ["和田", "担当A", "担当B", "ゲスト"],
  activeTemplate: "worldCup",
  approvalPolicy: "half",
  connection: {
    mode: DEFAULT_SAVE_MODE,
    scriptUrl: "",
    spreadsheetId: "",
    leagueId: DEFAULT_LEAGUE_ID,
    clientId: "",
    lastSyncAt: "",
  },
  activeEventId: null,
  events: null,
  event: null,
};
// Local startup normalizes every saved event before the first render.
const koshienMatchRounds = [
  { id: "R1", label: "R1", count: 17 },
  { id: "R2", label: "R2", count: 16 },
  { id: "R3", label: "R3", count: 8 },
  { id: "QF", label: "QF", count: 4 },
  { id: "SF", label: "SF", count: 2 },
  { id: "F", label: "FINAL", count: 1 },
];

const koshienMatchRoundIds = new Set(koshienMatchRounds.map((round) => round.id));

// Once this page enters online mode, never write its workspace to the legacy shared key.
let onlineWorkspaceMode = isSupabaseAuthEnabled() || window.location.hostname === "yoso-murex.vercel.app";
let scopedLocalWorkspace = null;
let state = loadState();

const els = {
  pages: [...document.querySelectorAll("[data-page]")],
  navLinks: [...document.querySelectorAll("[data-nav-page]")],
  themeToggle: document.querySelector("#themeToggle"),
  themeOptions: [...document.querySelectorAll("[data-theme-label]")],
  authScreen: document.querySelector("#authScreen"),
  authTitle: document.querySelector("#authTitle"),
  authForm: document.querySelector("#authForm"),
  authRecoveryForm: document.querySelector("#authRecoveryForm"),
  authModeButtons: [...document.querySelectorAll("[data-auth-mode]")],
  authModeSwitch: document.querySelector("#authModeSwitch"),
  authIdentityLabel: document.querySelector("#authIdentityLabel"),
  authUsername: document.querySelector("#authUsername"),
  authDisplayName: document.querySelector("#authDisplayName"),
  authPassword: document.querySelector("#authPassword"),
  authPasswordConfirm: document.querySelector("#authPasswordConfirm"),
  authRecoveryPassword: document.querySelector("#authRecoveryPassword"),
  authRecoveryPasswordConfirm: document.querySelector("#authRecoveryPasswordConfirm"),
  authRecoverySubmitButton: document.querySelector("#authRecoverySubmitButton"),
  authRecoveryCancelButton: document.querySelector("#authRecoveryCancelButton"),
  authRemember: document.querySelector("#authRemember"),
  authSubmitButton: document.querySelector("#authSubmitButton"),
  authHelp: document.querySelector("#authHelp"),
  authResetButton: document.querySelector("#authResetButton"),
  authMessage: document.querySelector("#authMessage"),
  authNote: document.querySelector("#authNote"),
  accountChip: document.querySelector("#accountChip"),
  accountName: document.querySelector("#accountName"),
  logoutButton: document.querySelector("#logoutButton"),
  accountUsername: document.querySelector("#accountUsername"),
  accountRole: document.querySelector("#accountRole"),
  accountDisplayNameInput: document.querySelector("#accountDisplayNameInput"),
  accountEmailInput: document.querySelector("#accountEmailInput"),
  accountIdleTimeout: document.querySelector("#accountIdleTimeout"),
  accountRememberDefault: document.querySelector("#accountRememberDefault"),
  accountCurrentPassword: document.querySelector("#accountCurrentPassword"),
  accountNewPassword: document.querySelector("#accountNewPassword"),
  accountSaveButton: document.querySelector("#accountSaveButton"),
  accountPasswordButton: document.querySelector("#accountPasswordButton"),
  accountDeletePassword: document.querySelector("#accountDeletePassword"),
  accountDeleteButton: document.querySelector("#accountDeleteButton"),
  settingsLogoutButton: document.querySelector("#settingsLogoutButton"),
  accountMessage: document.querySelector("#accountMessage"),
  dataConnectionMode: document.querySelector("#dataConnectionMode"),
  dataConnectionScriptUrlLabel: document.querySelector("#dataConnectionScriptUrlLabel"),
  dataConnectionScriptUrl: document.querySelector("#dataConnectionScriptUrl"),
  dataConnectionSpreadsheetIdLabel: document.querySelector("#dataConnectionSpreadsheetIdLabel"),
  dataConnectionSpreadsheetId: document.querySelector("#dataConnectionSpreadsheetId"),
  dataConnectionLeagueId: document.querySelector("#dataConnectionLeagueId"),
  dataConnectionLastSync: document.querySelector("#dataConnectionLastSync"),
  dataConnectionSaveButton: document.querySelector("#dataConnectionSaveButton"),
  dataConnectionTestButton: document.querySelector("#dataConnectionTestButton"),
  dataConnectionSyncToButton: document.querySelector("#dataConnectionSyncToButton"),
  dataConnectionSyncFromButton: document.querySelector("#dataConnectionSyncFromButton"),
  dataConnectionCopyStateButton: document.querySelector("#dataConnectionCopyStateButton"),
  dataConnectionStatus: document.querySelector("#dataConnectionStatus"),
  dataConnectionSummary: document.querySelector("#dataConnectionSummary"),
  dataConnectionBadge: document.querySelector("#dataConnectionBadge"),
  dataConnectionNote: document.querySelector("#dataConnectionNote"),
  dataConnectionMessage: document.querySelector("#dataConnectionMessage"),
  homeClubLine: document.querySelector("#homeClubLine"),
  homeParticipantName: document.querySelector("#homeParticipantName"),
  homeOpenCount: document.querySelector("#homeOpenCount"),
  homeMissingTournamentCount: document.querySelector("#homeMissingTournamentCount"),
  homeTotalScore: document.querySelector("#homeTotalScore"),
  homeReadinessPanel: document.querySelector("#homeReadinessPanel"),
  homeTournamentHeading: document.querySelector("#homeTournamentHeading"),
  clubPathwayHosts: [...document.querySelectorAll("[data-club-pathway-host]")],
  clubRequestNav: document.querySelector("[data-club-request-nav]"),
  clubRequestBadge: document.querySelector("[data-club-request-badge]"),
  homeTournamentCards: document.querySelector("#homeTournamentCards"),
  activeTournamentCards: document.querySelector("#activeTournamentCards"),
  activeEventManager: document.querySelector("#activeEventManager"),
  archiveList: document.querySelector("#archiveList"),
  tournamentManageList: document.querySelector("#tournamentManageList"),
  onlineKoshienCatalog: document.querySelector("#onlineKoshienCatalog"),
  approvalRuleText: document.querySelector("#approvalRuleText"),
  approvalPolicyGroup: document.querySelector("#approvalPolicyGroup"),
  leagueName: document.querySelector("#leagueName"),
  participantList: document.querySelector("#participantList"),
  leagueAdminManager: document.querySelector("#leagueAdminManager"),
  participantName: document.querySelector("#participantName"),
  addParticipantButton: document.querySelector("#addParticipantButton"),
  presetDetails: document.querySelector("#presetDetails"),
  presetSummary: document.querySelector("#presetSummary"),
  templateGrid: document.querySelector("#templateGrid"),
  presetDescription: document.querySelector("#presetDescription"),
  eventTitle: document.querySelector("#eventTitle"),
  eventSubtitle: document.querySelector("#eventSubtitle"),
  eventRuleGuide: document.querySelector("#eventRuleGuide"),
  eventForm: document.querySelector("#eventForm"),
  newEventButton: document.querySelector("#newEventButton"),
  settingsNewEventButton: document.querySelector("#settingsNewEventButton"),
  newTournamentName: document.querySelector("#newTournamentName"),
  newTournamentSport: document.querySelector("#newTournamentSport"),
  newTournamentTemplate: document.querySelector("#newTournamentTemplate"),
  newTournamentDeadline: document.querySelector("#newTournamentDeadline"),
  onlineTournamentCreateNotice: document.querySelector("#onlineTournamentCreateNotice"),
  tournamentCreateControls: document.querySelectorAll("[data-tournament-create-control]"),
  newTournamentSeason: document.querySelector("#newTournamentSeason"),
  saveButton: document.querySelector("#saveButton"),
  rankingEventNote: document.querySelector("#rankingEventNote"),
  rankingEventSelect: document.querySelector("#rankingEventSelect"),
  resetButton: document.querySelector("#resetButton"),
  scoreboard: document.querySelector("#scoreboard"),
  insightBand: document.querySelector("#insightBand"),
  exportButton: { addEventListener() {} },
  exportDialog: { showModal() {} },
  exportText: { value: "" },
  confirmDialog: document.querySelector("#confirmDialog"),
  confirmSaveButton: document.querySelector("#confirmSaveButton"),
  koshienLaterPreviewDialog: document.querySelector("#koshienLaterPreviewDialog"),
  koshienLaterPreviewRoot: document.querySelector("#koshienLaterPreviewRoot"),
  matchFeatureIcon: document.querySelector("#matchFeatureIcon"),
  matchFeatureTitle: document.querySelector("#matchFeatureTitle"),
  matchFeatureMeta: document.querySelector("#matchFeatureMeta"),
  historyEventName: document.querySelector("#historyEventName"),
  resultEventName: document.querySelector("#resultEventName"),
};

if (els.newEventButton) els.newEventButton.hidden = true;

function createOnlineWorkspaceState() {
  const base = structuredClone(defaultState);
  base.leagueName = "クラブ未選択";
  base.participants = [];
  base.connection = normalizeConnectionSettings({ mode: "supabase" });
  base.event = createEvent("worldCup", [], { name: "オンライン大会未選択", status: "draft" });
  base.event.id = "";
  base.activeEventId = null;
  base.events = [];
  return base;
}

function loadState() {
  // Untagged legacy cache cannot prove which account or club owns its data.
  // Preserve it unchanged for an explicit local-only recovery path, not as an online fallback.
  if (onlineWorkspaceMode) return createOnlineWorkspaceState();
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (!stored) return createDefaultState();
    const parsed = JSON.parse(stored);
    return normalizeState({ ...createDefaultState(), ...parsed });
  } catch {
    return createDefaultState();
  }
}

let authSession = loadAuthSession();
let authMode = "login";
let authRecoveryMode = false;
let lastAuthActivityWrite = 0;
let onlineAuthUser = null;
let onlineLeagueId = "";
let onlineKoshienEventId = "";
let onlineLeagueMembers = [];
let onlineLeagueAdminMessage = "";
let onlineLeagueAdminSaving = null;
let loadedKoshienOnlineEventId = "";
let loadedKoshienResultRevision = "";
let onlineKoshienLoadState = { status: "idle", reason: "" };
let onlineKoshienCatalog = { scope: "", rows: [], busy: false, error: "", truncated: false };
let onlineKoshienCatalogSequence = 0;
let onlineKoshienSelectionBusy = "";
let onlineKoshienSelectionRequest = null;
let rankingLocalReturn = null;
const clubInvitation = isSupabaseAuthEnabled() ? readClubInvitation(window.location.search) : null;
const clubEntryFields = {
  mode: clubInvitation ? "join" : "",
  inviteCode: clubInvitation?.code || "",
};
let clubPathwayState = initialClubPathwayState(clubEntryFields);
const CLUB_MEMBERSHIP_RESUME_MIN_INTERVAL_MS = 60 * 1000;
let clubMembershipResumeRefresh = null;
let lastClubMembershipResumeRefreshAt = 0;
let lastClubMembershipResumeRefreshUserId = "";
let pendingKoshienLoadPromise = null;
let pendingKoshienLoadScope = null;
let onlineKoshienScopeVersion = 0;
let koshienPhase2LoadRequest = null;
let koshienLaterLoadRequest = null;
let lastKoshienOnlineLoadUserId = "";
let koshienPhase2DraftView = { available: false, eventId: "", formalDraftExists: false, loadedFromDb: false, status: "not_ready" };
let koshienPhase2DraftLoading = false;
let koshienPhase2DraftSaving = false;
let koshienPhase2DraftMessage = "";
let koshienPhase2DraftMessageKind = "";
let koshienLaterPhaseView = { eventId: "", loadedFromDb: false, rounds: {}, teams: [] };
let koshienOnlineRankingView = { eventId: "", loadedFromDb: false, members: [], players: [], scores: [] };
let koshienLaterPhaseLoading = false;
let koshienLaterPhaseSaving = false;
let koshienLaterAdminSaving = "";
let koshienLaterPhaseMessage = "";
let koshienLaterPhaseMessageKind = "";
let koshienLaterPreviewState = null;
let koshienStartRoundDraft = { eventId: "", rounds: {} };
let koshienGameMultiplierDraft = { eventId: "", values: {} };
let koshienStartRoundsSaving = false;
let koshienGameMultipliersSaving = false;
let koshienStartRoundsMessage = "";
let koshienStartRoundsMessageKind = "";
let koshienMatchEditorState = {
  matchId: "",
  listScrollTop: 0,
  openRounds: new Set(["R1"]),
};

function loadAuthUsers() {
  try {
    const stored = localStorage.getItem(AUTH_USERS_KEY);
    const users = stored ? JSON.parse(stored) : [];
    return Array.isArray(users) ? users : [];
  } catch {
    return [];
  }
}

function saveAuthUsers(users) {
  localStorage.setItem(AUTH_USERS_KEY, JSON.stringify(users));
}

function loadAuthSession() {
  try {
    const sessionStored = sessionStorage.getItem(AUTH_SESSION_KEY);
    const localStored = localStorage.getItem(AUTH_SESSION_KEY);
    const session = sessionStored ? { ...JSON.parse(sessionStored), remember: false } : localStored ? { ...JSON.parse(localStored), remember: true } : null;
    if (!session || isAuthSessionExpired(session)) {
      clearAuthSessionStorage();
      return null;
    }
    return session;
  } catch {
    clearAuthSessionStorage();
    return null;
  }
}

function saveAuthSession(session, remember = session?.remember) {
  authSession = session;
  clearAuthSessionStorage();
  if (!session) return;
  const nextSession = {
    ...session,
    remember: Boolean(remember),
    lastActiveAt: session.lastActiveAt || new Date().toISOString(),
  };
  authSession = nextSession;
  const target = nextSession.remember ? localStorage : sessionStorage;
  target.setItem(AUTH_SESSION_KEY, JSON.stringify(nextSession));
}

function currentAuthUser() {
  if (authRecoveryMode) return null;
  if (isSupabaseAuthEnabled()) {
    const user = onlineAuthUser;
    if (!user || clubPathwayState.myClubsViewerId !== user.id || user.role !== "admin") return user;
    // A fresh membership list can restrict stale session rights, never grant new ones.
    const leagueId = onlineLeagueId || window.YosoSupabase?.config?.().activeLeagueId;
    const club = clubPathwayState.myClubs.find(row => row.league_id === leagueId);
    if (!canReviewClubRequests(club)) return { ...user, role: "member", clubRole: "member" };
    if (user.clubRole === "owner" && club.membership_role !== "owner") return { ...user, clubRole: "co_owner" };
    return user;
  }
  if (!authSession?.userId) return null;
  if (isAuthSessionExpired(authSession)) {
    saveAuthSession(null);
    return null;
  }
  return loadAuthUsers().find((user) => user.id === authSession.userId) || null;
}

function clearAuthSessionStorage() {
  localStorage.removeItem(AUTH_SESSION_KEY);
  sessionStorage.removeItem(AUTH_SESSION_KEY);
}

function isAuthSessionExpired(session) {
  if (!session?.userId) return true;
  const user = loadAuthUsers().find((candidate) => candidate.id === session.userId);
  const timeout = Number(user?.idleTimeoutMinutes ?? AUTH_DEFAULT_IDLE_TIMEOUT_MINUTES);
  if (!timeout) return false;
  const lastActive = Date.parse(session.lastActiveAt || session.signedInAt || 0);
  if (!lastActive) return true;
  return Date.now() - lastActive > timeout * 60 * 1000;
}

function touchAuthSession(force = false) {
  if (!authSession?.userId) return;
  if (!force && Date.now() - lastAuthActivityWrite < AUTH_ACTIVITY_THROTTLE_MS) return;
  lastAuthActivityWrite = Date.now();
  saveAuthSession({ ...authSession, lastActiveAt: new Date().toISOString() }, authSession.remember);
}

function enforceAuthTimeout() {
  if (!authSession?.userId || !isAuthSessionExpired(authSession)) return;
  saveAuthSession(null);
  renderAuthState();
}

function renderAuthState() {
  const user = currentAuthUser();
  renderAuthFormMode();
  document.body.classList.toggle("auth-locked", !user);
  if (els.authScreen) els.authScreen.hidden = Boolean(user);
  if (els.accountChip) els.accountChip.hidden = !user;
  renderAccountRole(user);
  if (!user) {
    if (!authRecoveryMode && !isSupabaseAuthEnabled()) setAuthMode(loadAuthUsers().length ? "login" : "register");
    return;
  }
  if (!isSupabaseAuthEnabled()) ensureParticipantForAuth(user);
  renderAccountSettings(user);
}

function renderAccountRole(user) {
  if (els.accountName) els.accountName.textContent = user ? `${user.displayName}${user.role === "admin" ? " / 管理者" : ""}` : "";
  if (user && els.accountRole) els.accountRole.value = clubRoleLabel(user.clubRole || (user.role === "admin" ? "co_owner" : "member"));
}

function isSupabaseAuthEnabled() {
  return Boolean(window.YosoDataService?.isAuthEnabled?.());
}

let pendingAuthRead = null;

async function readOnlineAuthUser({ read = () => window.YosoDataService.auth.currentUser(), userId } = {}) {
  const request = {};
  pendingAuthRead = request;
  try {
    const user = await read();
    if (request !== pendingAuthRead) return false;
    applyOnlineAuthUser(userId && user?.id !== userId ? null : user);
    return true;
  } catch (error) {
    if (request !== pendingAuthRead) return false;
    throw error;
  }
}

function applyOnlineAuthUser(user) {
  pendingAuthRead = null;
  const previousUserId = String(onlineAuthUser?.id || "");
  const nextUserId = String(user?.id || "");
  if (previousUserId !== nextUserId) globalThis.YosoRankingV1?.invalidate();
  onlineAuthUser = user || null;
  if (previousUserId !== nextUserId) {
    if (previousUserId) {
      for (const input of [els.accountCurrentPassword, els.accountNewPassword, els.accountDeletePassword,
        els.accountUsername, els.accountDisplayNameInput, els.accountEmailInput]) {
        if (input) input.value = "";
      }
      if (els.accountMessage) els.accountMessage.textContent = "";
    }
    clubPathwayState.myClubsViewerId = "";
    onlineKoshienCatalogSequence++;
    onlineKoshienCatalog = { scope: "", rows: [], busy: false, error: "", truncated: false };
    onlineKoshienSelectionBusy = "";
    const resumeInvitation = !previousUserId && nextUserId && clubEntryFields.inviteCode
      && clubPathwayState.inviteCode === clubEntryFields.inviteCode;
    invalidateOnlineKoshienScope({ clearWorkspace: true, clearIdentity: true });
    if (resumeInvitation) Object.assign(clubPathwayState, clubEntryFields);
    renderAuthState();
    render();
  }
}

function initialClubPathwayState({ mode = "", inviteCode = "" } = {}) {
  return {
    mode,
    inviteCode,
    busy: false,
    message: "",
    messageKind: "",
    searchQuery: "",
    renameName: null,
    renameLeagueId: "",
    searchResults: [],
    inviteMatch: null,
    myClubs: [],
    myClubsViewerId: "",
    myRequests: [],
    pendingRequests: [],
  };
}

async function bootstrapSupabaseAuth() {
  if (!isSupabaseAuthEnabled()) return;
  try {
    await window.YosoDataService.auth.onAuthStateChange?.(handleSupabaseAuthEvent);
    if (!await readOnlineAuthUser()) return;
    if (onlineAuthUser) await loadKoshienOnlineState();
    if (onlineAuthUser) await refreshClubPathwayData({ renderAfter: false });
  } catch (error) {
    console.warn("Supabase auth bootstrap failed", error);
    applyOnlineAuthUser(null);
  }
  renderAuthState();
  render();
}

async function handleSupabaseAuthEvent(event, session) {
  if (event === "PASSWORD_RECOVERY") {
    globalThis.YosoRankingV1?.invalidate();
    authRecoveryMode = true;
    applyOnlineAuthUser(null);
    renderAuthState();
    setAuthMessage("新しいパスワードを入力してください。");
    return;
  }
  if (authRecoveryMode) return;
  if (event === "SIGNED_OUT") {
    applyOnlineAuthUser(null);
    onlineLeagueId = "";
    onlineKoshienEventId = "";
    onlineLeagueMembers = [];
    onlineLeagueAdminMessage = "";
    loadedKoshienOnlineEventId = "";
    onlineKoshienCatalogSequence++;
    onlineKoshienCatalog = { scope: "", rows: [], busy: false, error: "", truncated: false };
    onlineKoshienSelectionBusy = "";
    clubPathwayState = initialClubPathwayState(clubEntryFields);
    lastKoshienOnlineLoadUserId = "";
    koshienPhase2DraftView = { available: false, eventId: "", formalDraftExists: false, loadedFromDb: false, status: "not_ready" };
    koshienPhase2DraftMessage = "";
    koshienLaterPhaseView = { eventId: "", loadedFromDb: false, rounds: {}, teams: [] };
    koshienLaterPhaseMessage = "";
    renderAuthState();
    render();
    return;
  }
  if (event === "SIGNED_IN" || event === "USER_UPDATED") {
    // Do not retain the previous view while resolving another account's profile.
    const userId = session?.user?.id;
    if (userId && onlineAuthUser && userId !== onlineAuthUser.id) applyOnlineAuthUser(null);
    try {
      if (!await readOnlineAuthUser({ userId })) return;
      if (onlineAuthUser) await loadKoshienOnlineState();
      if (onlineAuthUser) await refreshClubPathwayData({ renderAfter: false });
      renderAuthState();
      render();
    } catch (error) {
      console.warn("Supabase auth state sync failed", error);
    }
  }
}

function setAuthMode(mode) {
  authMode = mode === "register" ? "register" : "login";
  els.authModeButtons?.forEach((button) => button.classList.toggle("is-active", button.dataset.authMode === authMode));
  if (els.authScreen) els.authScreen.dataset.mode = authMode;
  renderAuthFormMode();
  if (els.authRemember && authMode === "register") els.authRemember.checked = true;
  setAuthMessage("");
}

function renderAuthFormMode() {
  const online = isSupabaseAuthEnabled();
  const hasSupabaseConfig = Boolean(window.YosoSupabase?.hasConfig?.());
  const recovering = online && authRecoveryMode;
  const authTitle = recovering ? "パスワード再設定" : authMode === "register" ? "新規登録" : "ログイン";
  if (els.authTitle) els.authTitle.textContent = authTitle;
  if (els.authScreen) els.authScreen.setAttribute("aria-label", authTitle);
  if (els.authForm) els.authForm.hidden = recovering;
  if (els.authRecoveryForm) els.authRecoveryForm.hidden = !recovering;
  if (els.authModeSwitch) els.authModeSwitch.hidden = recovering;
  if (els.authHelp) els.authHelp.hidden = recovering;
  if (els.authIdentityLabel) els.authIdentityLabel.textContent = online ? "メールアドレス" : "ユーザーID";
  if (els.authUsername) {
    els.authUsername.type = online ? "email" : "text";
    els.authUsername.autocomplete = online ? "email" : "username";
    els.authUsername.placeholder = online ? "you@example.com" : "";
  }
  if (els.authDisplayName) els.authDisplayName.required = online && authMode === "register";
  if (els.authPassword) els.authPassword.autocomplete = authMode === "register" ? "new-password" : "current-password";
  if (els.authPasswordConfirm) {
    els.authPasswordConfirm.required = online && authMode === "register";
    els.authPasswordConfirm.autocomplete = "new-password";
  }
  if (els.authRecoveryPassword) els.authRecoveryPassword.required = recovering;
  if (els.authRecoveryPasswordConfirm) els.authRecoveryPasswordConfirm.required = recovering;
  if (els.authSubmitButton) els.authSubmitButton.textContent = authMode === "register" ? (online ? "確認メールを送信" : "登録して入る") : "ログイン";
  if (els.authResetButton) els.authResetButton.textContent = online ? "パスワード再設定メールを送る" : "パスワードを忘れた";
  if (els.authNote) {
    els.authNote.textContent = online
      ? "実在するメールアドレスで登録します。確認メールのリンクを開いた後にログインできます。"
      : hasSupabaseConfig
        ? "Supabase設定はありますが認証が無効です。設定画面でオンライン設定を確認してください。"
        : "オンライン未設定のため、この端末だけの簡易ログインです。複数端末で使うには設定画面でSupabaseオンラインを有効にしてください。";
    if (online && clubEntryFields.inviteCode && !recovering) {
      els.authNote.textContent = authMode === "register"
        ? "確認メールのリンクを開いた後、もう一度この招待リンクを開いて参加を申請してください。"
        : "クラブへの招待が届いています。ログイン後に招待先を確認して参加を申請できます。";
    }
    if (recovering) els.authNote.textContent = "メール内のリンク確認が完了しました。新しいパスワードを設定してください。";
  }
}

function renderAccountSettings(user = currentAuthUser()) {
  if (!user) return;
  if (els.accountUsername) els.accountUsername.value = user.username || "";
  if (els.accountDisplayNameInput) els.accountDisplayNameInput.value = user.displayName || "";
  if (els.accountEmailInput) els.accountEmailInput.value = user.email || "";
  if (els.accountIdleTimeout) els.accountIdleTimeout.value = String(user.idleTimeoutMinutes ?? AUTH_DEFAULT_IDLE_TIMEOUT_MINUTES);
  if (els.accountRememberDefault) els.accountRememberDefault.checked = user.rememberDefault !== false;
  if (els.authRemember) els.authRemember.checked = user.rememberDefault !== false;
}

function renderConnectionSettings() {
  state.connection = normalizeConnectionSettings(state.connection);
  const connection = state.connection;
  const connectionLocked = connection.mode === "supabase" && !window.YosoSupabase?.allowsConnectionOverrides?.();
  const trustedConnection = window.YosoSupabase?.config?.() || {};
  const isDeveloperMode = new URLSearchParams(window.location.search).get("dev") === "1";
  const isSheetsReady = connection.mode === "sheets" && connection.scriptUrl && connection.spreadsheetId && connection.leagueId;
  const isSupabaseReady = connection.mode === "supabase" && window.YosoSupabase?.hasConfig?.();
  if (els.dataConnectionMode) els.dataConnectionMode.value = connection.mode;
  if (els.dataConnectionScriptUrlLabel) els.dataConnectionScriptUrlLabel.textContent = connection.mode === "supabase" ? "SupabaseプロジェクトのURL" : "Apps ScriptのURL";
  if (els.dataConnectionSpreadsheetIdLabel) els.dataConnectionSpreadsheetIdLabel.textContent = connection.mode === "supabase" ? "匿名公開キー" : "スプレッドシートID";
  [els.dataConnectionMode, els.dataConnectionScriptUrl, els.dataConnectionSpreadsheetId, els.dataConnectionLeagueId].forEach((input) => {
    const field = input?.closest?.(".field");
    if (field) field.hidden = !isDeveloperMode;
  });
  [els.dataConnectionSaveButton, els.dataConnectionTestButton, els.dataConnectionSyncToButton, els.dataConnectionSyncFromButton, els.dataConnectionCopyStateButton].forEach((button) => {
    if (button) button.hidden = !isDeveloperMode;
  });
  if (els.dataConnectionScriptUrl) {
    els.dataConnectionScriptUrl.value = connection.mode === "supabase" ? connection.supabaseUrl : connection.scriptUrl;
    els.dataConnectionScriptUrl.disabled = connectionLocked;
    if (connectionLocked) els.dataConnectionScriptUrl.value = trustedConnection.url || "";
    els.dataConnectionScriptUrl.placeholder = connection.mode === "supabase" ? "https://YOUR_PROJECT_REF.supabase.co" : "https://script.google.com/...";
  }
  if (els.dataConnectionSpreadsheetId) {
    els.dataConnectionSpreadsheetId.value = connection.mode === "supabase" ? connection.supabaseAnonKey : connection.spreadsheetId;
    els.dataConnectionSpreadsheetId.disabled = connectionLocked;
    if (connectionLocked) els.dataConnectionSpreadsheetId.value = trustedConnection.anonKey || "";
    els.dataConnectionSpreadsheetId.placeholder = connection.mode === "supabase" ? "Supabaseの匿名公開キー" : "スプレッドシートID";
  }
  if (els.dataConnectionLeagueId) els.dataConnectionLeagueId.value = connection.leagueId;
  if (els.dataConnectionLastSync) els.dataConnectionLastSync.value = connection.lastSyncAt ? formatDateTime(connection.lastSyncAt) : "未同期";
  if (els.dataConnectionStatus) {
    els.dataConnectionStatus.textContent = connection.mode === "supabase" ? "データ接続：Supabaseオンライン" : connection.mode === "sheets" ? "データ接続：Google Sheets同期" : "データ接続：この端末のみ";
  }
  if (els.dataConnectionSummary) {
    els.dataConnectionSummary.textContent = isSupabaseReady
      ? "オンライン保存を利用できます。招待はクラブの管理画面から行ってください。"
      : connection.mode === "supabase"
        ? "Supabaseに接続できません。通信環境またはログイン状態を確認してください。"
        : isSheetsReady
      ? `リーグID: ${connection.leagueId || "未設定"} / Google Sheetsへ保存・読込できます。`
      : connection.mode === "sheets"
        ? "Apps ScriptのURL、スプレッドシートID、リーグIDを入れると同期できます。"
        : "友達と共有する前に、次のステップでGoogle Sheets同期を追加します。";
  }
  if (els.dataConnectionBadge) {
    const ready = isSupabaseReady || isSheetsReady;
    els.dataConnectionBadge.textContent = isSupabaseReady
      ? UI_TEXT.connection.onlineReady
      : connection.mode === "supabase"
        ? UI_TEXT.connection.error
        : isSheetsReady
          ? UI_TEXT.connection.syncReady
          : connection.mode === "sheets"
            ? UI_TEXT.connection.setup
            : UI_TEXT.connection.local;
    els.dataConnectionBadge.className = `status-label ${ready ? "open" : "pending"}`;
  }
  if (els.dataConnectionNote) {
    els.dataConnectionNote.hidden = !isDeveloperMode;
    els.dataConnectionNote.textContent = connection.mode === "supabase"
      ? connectionLocked
        ? "公開環境の接続先は固定されています。招待URLから同じクラブに参加できます。接続できない場合は通信環境またはログイン状態を確認してください。"
        : "ローカル検証用の接続先を設定できます。実ユーザーの認証情報は使わないでください。"
      : "Google Apps ScriptをWebアプリとして公開し、そのURLとスプレッドシートIDを入れると同期できます。Google側の作成と公開操作だけは、あなたのGoogleアカウントで行う必要があります。";
  }
  if (els.dataConnectionTestButton) els.dataConnectionTestButton.textContent = connection.mode === "supabase" ? "Supabase接続テスト" : "接続テスト";
  if (els.dataConnectionSyncToButton) {
    els.dataConnectionSyncToButton.textContent = connection.mode === "supabase" ? "Supabaseへ保存" : "Google Sheetsへ保存";
  }
  if (els.dataConnectionSyncFromButton) {
    els.dataConnectionSyncFromButton.textContent = connection.mode === "supabase" ? "Supabaseから読込" : "Google Sheetsから読込";
  }
  if (els.dataConnectionCopyStateButton) {
    els.dataConnectionCopyStateButton.textContent = connection.mode === "supabase" ? connectionLocked ? "招待URLをコピー" : "設定URLをコピー" : "現在のデータをコピー";
  }
}

function setConnectionMessage(message) {
  if (els.dataConnectionMessage) els.dataConnectionMessage.textContent = message;
}

function handleConnectionModeChange() {
  state.connection = normalizeConnectionSettings({
    ...state.connection,
    mode: els.dataConnectionMode?.value,
  });
  renderConnectionSettings();
}

function handleConnectionSave() {
  const mode = els.dataConnectionMode?.value;
  const primaryValue = els.dataConnectionScriptUrl?.value.trim();
  const secondaryValue = els.dataConnectionSpreadsheetId?.value.trim();
  const leagueId = els.dataConnectionLeagueId?.value.trim() || "g-unit-koshien-2026";
  if (mode === "supabase") {
    const problem = getSupabaseConfigProblem(primaryValue, secondaryValue);
    if (problem) {
      setConnectionMessage(problem);
      return;
    }
    const savedConfig = window.YosoSupabase?.saveConfig?.({
      url: primaryValue,
      anonKey: secondaryValue,
      inviteCode: leagueId,
      leagueName: state.leagueName || "G-UNIT YOSO League",
      emailRedirectTo: window.location.href.split("#")[0].split("?")[0],
      passwordResetRedirectTo: window.location.href.split("#")[0].split("?")[0],
      auth: { enabled: true },
      sync: { autoSaveKoshien: true },
    });
    if (isSupabaseAuthEnabled()) {
      onlineWorkspaceMode = true;
      invalidateOnlineKoshienScope({ clearWorkspace: true, clearIdentity: true });
    }
    state.connection = normalizeConnectionSettings({
      ...state.connection,
      mode: "supabase",
      supabaseUrl: savedConfig?.url || primaryValue,
      supabaseAnonKey: savedConfig?.anonKey || secondaryValue,
      leagueId,
      lastSyncAt: state.connection?.lastSyncAt || "",
    });
    persist();
    renderAuthState();
    render();
    setConnectionMessage("Supabase接続設定を保存しました。オンラインログインに切り替わります。ログイン後に甲子園データを保存・読込できます。");
    return;
  }
  state.connection = normalizeConnectionSettings({
    mode,
    scriptUrl: normalizeSheetsScriptUrl(primaryValue),
    spreadsheetId: secondaryValue,
    leagueId,
    clientId: state.connection?.clientId,
    lastSyncAt: state.connection?.lastSyncAt || "",
  });
  persist();
  renderConnectionSettings();
  setConnectionMessage("接続設定を保存しました。Google側のWebアプリ公開が済んでいれば同期できます。");
  renderDashboard();
}

async function handleConnectionTest() {
  if (state.connection?.mode === "supabase" || els.dataConnectionMode?.value === "supabase") {
    await testSupabaseConnection();
    return;
  }
  await testSheetsConnection();
}

async function testSupabaseConnection() {
  if (!window.YosoSupabase?.hasConfig?.()) {
    setConnectionMessage("Supabase接続設定が未保存です。プロジェクトURLと匿名公開キーを入力して保存してください。");
    return;
  }
  setConnectionMessage("Supabase接続を確認しています...");
  try {
    const client = await window.YosoSupabase.client();
    if (!client) {
      setConnectionMessage("Supabaseクライアントを作成できませんでした。プロジェクトURLと匿名公開キーを確認してください。");
      return;
    }
    const user = await window.YosoDataService?.auth?.currentUser?.();
    setConnectionMessage(user
      ? `Supabase接続OKです。ログイン中: ${user.displayName || user.email || "ユーザー"}`
      : "Supabase接続OKです。オンライン同期にはメールアドレスでログインしてください。");
  } catch (error) {
    setConnectionMessage("Supabase接続に失敗しました。プロジェクトURLと匿名公開キーを確認してください。");
  }
}

async function testSheetsConnection() {
  const connection = ensureSheetsConnectionReady();
  if (!connection) return;
  const problem = getSheetsScriptUrlProblem(connection.scriptUrl);
  if (problem) {
    setConnectionMessage(problem);
    return;
  }
  setConnectionMessage("Google Sheets接続を確認しています...");
  try {
    const response = await requestSheetsJsonp(connection, "ping");
    if (!response?.ok) {
      if (isSheetsUnknownAction(response)) {
        setConnectionMessage("Apps Scriptには届いていますが、デプロイ中のコードが古いです。最新版を貼り直し、「デプロイを管理」から新しいバージョンで再デプロイしてください。");
        return;
      }
      setConnectionMessage(response?.error || "Apps Scriptには届きましたが、スプレッドシートを開けませんでした。");
      return;
    }
    const savedState = response.hasState ? "保存済みデータあり" : "保存済みデータなし";
    setConnectionMessage(`接続OKです。${response.spreadsheetName || "スプレッドシート"} / ${savedState}`);
  } catch (error) {
    setConnectionMessage(formatSheetsRequestError(error, "接続テスト"));
  }
}

async function handleConnectionSyncTo() {
  if (state.connection?.mode === "supabase" || els.dataConnectionMode?.value === "supabase") {
    await syncKoshienToSupabaseNow();
    return;
  }
  await syncStateToSheets();
}

async function syncKoshienToSupabaseNow() {
  if (!window.YosoDataService?.shouldAutoSaveKoshien?.() || !window.YosoDataService?.koshien?.saveSnapshot) {
    setConnectionMessage("Supabase接続が有効ではありません。接続設定を保存してからログインしてください。");
    return;
  }
  if (!currentAuthUser()) {
    setConnectionMessage("Supabaseへ保存するには、メールアドレスでログインしてください。");
    return;
  }
  if (baseTemplateId(state.event?.templateId) !== "koshien") {
    setConnectionMessage("現在選択中の大会は甲子園プリセットではありません。甲子園大会を選んでから保存してください。");
    return;
  }
  setConnectionMessage("Supabaseへ甲子園データを保存しています...");
  try {
    const result = await saveKoshienOnlineNow();
    if (result?.skipped) {
      setConnectionMessage(koshienSaveSkipMessage(result.reason));
      return;
    }
    state.connection = normalizeConnectionSettings({ ...state.connection, mode: "supabase", lastSyncAt: new Date().toISOString() });
    saveLocalStateOnly();
    renderConnectionSettings();
    setConnectionMessage(koshienSaveOutcomeMessage(result, `Supabaseへ保存しました。更新: ${formatDateTime(state.connection.lastSyncAt)}`));
  } catch (error) {
    setConnectionMessage("Supabaseへの保存に失敗しました。通信環境とログイン状態を確認してください。");
  }
}

function koshienSaveSkipMessage(reason) {
  if (reason === "autoSaveKoshien is disabled") return "Supabase甲子園同期が無効です。接続設定を保存してください。";
  if (reason === "event is not koshien") return "甲子園大会を選択してから保存してください。";
  if (reason === "Supabase session is not ready") return "Supabaseログインが確認できません。メールアドレスでログインしてください。";
  if (reason === "league is not ready") return "参加リーグを確認できませんでした。リーグIDを確認してください。";
  if (reason === "online Koshien state is not loaded") return "オンラインの正式な甲子園大会を読み込んでから保存してください。";
  if (reason === "online Koshien save scope changed") return "保存中に対象が切り替わりました。元の大会を再読込して確認してください。";
  return "Supabaseへ保存できませんでした。設定とログイン状態を確認してください。";
}

function koshienSaveOutcomeMessage(result, successMessage) {
  if (result?.skipped) return koshienSaveSkipMessage(result.reason);
  if (result?.partial) return "元データは保存しましたが、構造化テーブルは未保存です。スキーマとマイグレーションの適用後に再保存してください。";
  return successMessage;
}

async function syncStateToSheets() {
  const connection = ensureSheetsConnectionReady();
  if (!connection) return;
  const problem = getSheetsScriptUrlProblem(connection.scriptUrl);
  if (problem) {
    setConnectionMessage(problem);
    return;
  }
  setConnectionMessage("Google Sheetsへ保存しています...");
  persist();
  const now = new Date().toISOString();
  const body = new URLSearchParams({
    action: "saveState",
    spreadsheetId: connection.spreadsheetId,
    leagueId: connection.leagueId,
    clientId: connection.clientId,
    payload: JSON.stringify({
      app: "YOSO",
      version: 1,
      savedAt: now,
      state,
    }),
  });
  try {
    await fetch(connection.scriptUrl, {
      method: "POST",
      mode: "no-cors",
      body,
    });
    await delay(900);
    const verification = await requestSheetsJsonp(connection, "getState");
    if (!verification?.ok || !verification.state) {
      setConnectionMessage(verification?.error || "保存リクエスト後にGoogle Sheetsのデータを確認できませんでした。Apps Scriptの公開範囲を確認してください。");
      return;
    }
    state.connection.lastSyncAt = verification.updatedAt || now;
    persist();
    renderConnectionSettings();
    renderDashboard();
    setConnectionMessage(`Google Sheetsへ保存し、読み戻し確認まで完了しました。更新: ${formatDateTime(state.connection.lastSyncAt)}`);
  } catch (error) {
    setConnectionMessage(formatSheetsRequestError(error, "Google Sheetsへの保存"));
  }
}

async function handleConnectionSyncFrom() {
  if (state.connection?.mode === "supabase" || els.dataConnectionMode?.value === "supabase") {
    await loadKoshienOnlineState({ force: true });
    return;
  }
  await syncStateFromSheets();
}

async function syncStateFromSheets() {
  const connection = ensureSheetsConnectionReady();
  if (!connection) return;
  const problem = getSheetsScriptUrlProblem(connection.scriptUrl);
  if (problem) {
    setConnectionMessage(problem);
    return;
  }
  setConnectionMessage("Google Sheetsから読み込んでいます...");
  try {
    const response = await requestSheetsJsonp(connection, "getState");
    if (!response?.ok || !response.state) {
      setConnectionMessage(response?.error || "Google Sheetsに保存済みデータが見つかりませんでした。");
      return;
    }
    const localConnection = normalizeConnectionSettings(state.connection);
    state = normalizeState({
      ...response.state,
      connection: {
        ...normalizeConnectionSettings(response.state.connection),
        ...localConnection,
        lastSyncAt: response.updatedAt || new Date().toISOString(),
      },
    });
    renderAuthState();
    render();
    setConnectionMessage(`Google Sheetsから読み込みました。更新: ${formatDateTime(response.updatedAt || state.connection.lastSyncAt)}`);
  } catch (error) {
    setConnectionMessage(formatSheetsRequestError(error, "Google Sheetsからの読込"));
  }
}

function ensureSheetsConnectionReady() {
  state.connection = normalizeConnectionSettings({
    ...state.connection,
    mode: els.dataConnectionMode?.value || state.connection?.mode,
    scriptUrl: normalizeSheetsScriptUrl(els.dataConnectionScriptUrl?.value || state.connection?.scriptUrl),
    spreadsheetId: els.dataConnectionSpreadsheetId?.value.trim() || state.connection?.spreadsheetId,
    leagueId: els.dataConnectionLeagueId?.value.trim() || state.connection?.leagueId,
  });
  if (state.connection.mode !== "sheets") {
    setConnectionMessage("保存モードを「Google Sheets準備」に切り替えてください。");
    return null;
  }
  if (!state.connection.scriptUrl || !state.connection.spreadsheetId || !state.connection.leagueId) {
    setConnectionMessage("Apps ScriptのURL、スプレッドシートID、リーグIDを入力してください。");
    return null;
  }
  persist();
  renderConnectionSettings();
  return state.connection;
}

function normalizeSheetsScriptUrl(value = "") {
  const raw = String(value || "").trim();
  if (!raw) return "";
  if (/^AKfycb[\w-]+$/i.test(raw)) return `https://script.google.com/macros/s/${raw}/exec`;
  const withProtocol = raw.startsWith("//") ? `https:${raw}` : raw;
  try {
    const url = new URL(withProtocol);
    const deployment = url.pathname.match(/\/macros\/s\/([^/]+)(?:\/exec)?/);
    if (url.hostname === "script.google.com" && deployment) {
      return `https://script.google.com/macros/s/${deployment[1]}/exec`;
    }
  } catch {
    return withProtocol;
  }
  return withProtocol;
}

function getSheetsScriptUrlProblem(scriptUrl = "") {
  const raw = String(scriptUrl || "").trim();
  if (!raw) return "Apps ScriptのURLを入力してください。";
  let url;
  try {
    url = new URL(raw);
  } catch {
    return "Apps ScriptのURLは https://script.google.com/macros/s/.../exec の形式で入力してください。";
  }
  if (url.hostname !== "script.google.com") {
    return "Apps ScriptのURLは script.google.com のWebアプリURLを入力してください。";
  }
  if (url.pathname.includes("/home/projects/") || url.pathname.endsWith("/edit")) {
    return "Apps Scriptの編集URLではなく、デプロイ後に表示されるWebアプリURL（/macros/s/.../exec）を貼ってください。";
  }
  if (!/\/macros\/s\/[^/]+\/exec$/.test(url.pathname)) {
    return "Apps ScriptのURLは /macros/s/.../exec で終わるWebアプリURLを貼ってください。";
  }
  return "";
}

function getSupabaseConfigProblem(projectUrl = "", anonKey = "") {
  const url = String(projectUrl || "").trim();
  const key = String(anonKey || "").trim();
  if (!url) return "SupabaseのプロジェクトURLを入力してください。";
  if (!key) return "Supabaseの匿名公開キーを入力してください。";
  try {
    const parsed = new URL(url);
    if (!/\.supabase\.co$/i.test(parsed.hostname)) {
      return "SupabaseのプロジェクトURLは https://xxxx.supabase.co の形式で入力してください。";
    }
  } catch {
    return "SupabaseのプロジェクトURLは https://xxxx.supabase.co の形式で入力してください。";
  }
  if (/service_role|secret/i.test(key) || /^sb_secret_/i.test(key) || /^sbp_/i.test(key)) {
    return "シークレットキーやservice_roleキーは入れないでください。ブラウザには匿名公開キーだけを使います。";
  }
  if (!/^eyJ/i.test(key)) {
    return "匿名公開キーの形式を確認してください。Supabaseのプロジェクト設定 > APIにある匿名公開キーを使います。";
  }
  return "";
}

function formatSheetsRequestError(error, actionLabel) {
  return `${actionLabel}に失敗しました。Apps Scriptのデプロイで「実行ユーザー: 自分」「アクセスできるユーザー: 全員」になっているか確認してください。`;
}

function isSheetsUnknownAction(response) {
  return /unknown action/i.test(String(response?.error || ""));
}

function requestSheetsJsonp(connection, action) {
  return new Promise((resolve, reject) => {
    const callbackName = `__yosoSheetsCallback_${Date.now()}_${Math.random().toString(36).slice(2)}`;
    const script = document.createElement("script");
    let timeout;
    const cleanup = () => {
      if (timeout) clearTimeout(timeout);
      delete window[callbackName];
      script.remove();
    };
    timeout = setTimeout(() => {
      cleanup();
      reject(new Error("Google Sheetsへのリクエストがタイムアウトしました"));
    }, SHEETS_SYNC_TIMEOUT_MS);
    window[callbackName] = (payload) => {
      cleanup();
      resolve(payload);
    };
    script.onerror = () => {
      cleanup();
      reject(new Error("Apps Scriptにアクセスできません。URL、公開範囲、またはGoogle側の403拒否を確認してください"));
    };
    script.src = buildSheetsUrl(connection, {
      action,
      callback: callbackName,
      spreadsheetId: connection.spreadsheetId,
      leagueId: connection.leagueId,
      clientId: connection.clientId,
      t: Date.now(),
    });
    document.head.append(script);
  });
}

function buildSheetsUrl(connection, params) {
  const normalizedScriptUrl = normalizeSheetsScriptUrl(connection.scriptUrl);
  const problem = getSheetsScriptUrlProblem(normalizedScriptUrl);
  if (problem) throw new Error(problem);
  const url = new URL(normalizedScriptUrl);
  Object.entries(params).forEach(([key, value]) => url.searchParams.set(key, value));
  return url.toString();
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function copyCurrentStateForSheets() {
  if (state.connection?.mode === "supabase") {
    await copySupabaseSetupUrl();
    return;
  }
  const payload = JSON.stringify({ exportedAt: new Date().toISOString(), state }, null, 2);
  try {
    await navigator.clipboard.writeText(payload);
    setConnectionMessage("現在の大会データをクリップボードにコピーしました。");
  } catch {
    setConnectionMessage("コピーできませんでした。ブラウザの権限設定を確認してください。");
  }
}

async function copySupabaseSetupUrl() {
  const current = window.YosoSupabase?.config?.() || {};
  const allowOverrides = window.YosoSupabase?.allowsConnectionOverrides?.() === true;
  if (!allowOverrides) {
    await transferClubInvitation("copy-invite", activeClubRecord()?.league_id);
    return;
  }
  const url = current.url || state.connection?.supabaseUrl || "";
  const anonKey = current.anonKey || state.connection?.supabaseAnonKey || "";
  if (!url || !anonKey) {
    setConnectionMessage("Supabase設定URLを作るには、プロジェクトURLと匿名公開キーを保存してください。");
    return;
  }
  const setupUrl = new URL(window.location.href.split("#")[0].split("?")[0]);
  if (allowOverrides) {
    setupUrl.searchParams.set("supabaseUrl", url);
    setupUrl.searchParams.set("supabaseAnonKey", anonKey);
  }
  setupUrl.searchParams.set("inviteCode", state.connection?.leagueId || current.inviteCode || "g-unit-koshien-2026");
  try {
    await navigator.clipboard.writeText(setupUrl.toString());
    setConnectionMessage("ローカル検証用のSupabase設定URLをコピーしました。");
  } catch {
    setConnectionMessage(`コピーできませんでした。次のURLをスマホで開いてください: ${setupUrl.toString()}`);
  }
}

function setAuthMessage(message) {
  if (els.authMessage) els.authMessage.textContent = message;
}

async function handleAuthSubmit(event) {
  event.preventDefault();
  if (!isSupabaseAuthEnabled() && !crypto?.subtle) {
    setAuthMessage("このブラウザではWeb Crypto APIが使えないため登録できません。");
    return;
  }
  const username = normalizeUsername(els.authUsername?.value || "");
  const displayName = (els.authDisplayName?.value || "").trim();
  const password = els.authPassword?.value || "";
  const passwordConfirm = els.authPasswordConfirm?.value || "";
  const remember = Boolean(els.authRemember?.checked);
  if (authMode === "register") await registerAuthUser(username, displayName, password, remember, passwordConfirm);
  else await loginAuthUser(username, password, remember);
}

async function registerAuthUser(username, displayName, password, remember = true, passwordConfirm = "") {
  if (isSupabaseAuthEnabled()) {
    await registerSupabaseAuthUser(username, displayName, password, passwordConfirm);
    return;
  }
  const users = loadAuthUsers();
  if (username.length < 3) {
    setAuthMessage("ユーザーIDは3文字以上で入力してください。");
    return;
  }
  if (!displayName) {
    setAuthMessage("表示名を入力してください。");
    return;
  }
  if (password.length < 6) {
    setAuthMessage("パスワードは6文字以上で入力してください。");
    return;
  }
  if (users.some((user) => user.username === username)) {
    setAuthMessage("このユーザーIDは登録済みです。");
    return;
  }
  const salt = randomBase64(16);
  const passwordHash = await derivePasswordHash(password, salt);
  const user = {
    id: crypto.randomUUID ? crypto.randomUUID() : `user-${Date.now()}`,
    username,
    displayName,
    email: "",
    role: users.length ? "member" : "admin",
    idleTimeoutMinutes: AUTH_DEFAULT_IDLE_TIMEOUT_MINUTES,
    rememberDefault: remember,
    salt,
    passwordHash,
    createdAt: new Date().toISOString(),
  };
  users.push(user);
  saveAuthUsers(users);
  saveAuthSession({ userId: user.id, signedInAt: new Date().toISOString(), lastActiveAt: new Date().toISOString() }, remember);
  if (els.authPassword) els.authPassword.value = "";
  ensureParticipantForAuth(user);
  renderAuthState();
  render();
}

async function loginAuthUser(username, password, remember = true) {
  if (isSupabaseAuthEnabled()) {
    await loginSupabaseAuthUser(username, password);
    return;
  }
  const user = loadAuthUsers().find((candidate) => candidate.username === username);
  if (!user) {
    setAuthMessage("ユーザーIDまたはパスワードが違います。");
    return;
  }
  const passwordHash = await derivePasswordHash(password, user.salt);
  if (passwordHash !== user.passwordHash) {
    setAuthMessage("ユーザーIDまたはパスワードが違います。");
    return;
  }
  user.rememberDefault = remember;
  saveUpdatedAuthUser(user);
  saveAuthSession({ userId: user.id, signedInAt: new Date().toISOString(), lastActiveAt: new Date().toISOString() }, remember);
  if (els.authPassword) els.authPassword.value = "";
  ensureParticipantForAuth(user);
  renderAuthState();
  render();
}

async function registerSupabaseAuthUser(email, displayName, password, passwordConfirm) {
  if (!isValidEmail(email)) {
    setAuthMessage("実在するメールアドレスを入力してください。");
    return;
  }
  if (!displayName) {
    setAuthMessage("表示名を入力してください。");
    return;
  }
  if (password.length < 6) {
    setAuthMessage("パスワードは6文字以上で入力してください。");
    return;
  }
  if (password !== passwordConfirm) {
    setAuthMessage("パスワード確認が一致しません。");
    return;
  }
  try {
    setAuthMessage("確認メールを送信しています...");
    const result = await window.YosoDataService.auth.signUp({ email, password, displayName });
    applyOnlineAuthUser(null);
    if (els.authPassword) els.authPassword.value = "";
    if (els.authPasswordConfirm) els.authPasswordConfirm.value = "";
    setAuthMode("login");
    if (els.authUsername) els.authUsername.value = email;
    renderAuthState();
    setAuthMessage(result?.message || "確認メールを送信しました。メール内のリンクを開いた後、この画面からログインしてください。");
  } catch (error) {
    setAuthMessage(formatSupabaseAuthError(error, "新規登録に失敗しました。"));
  }
}

async function loginSupabaseAuthUser(email, password) {
  if (!isValidEmail(email)) {
    setAuthMessage("メールアドレスを入力してください。");
    return;
  }
  try {
    setAuthMessage("ログインしています...");
    const applied = await readOnlineAuthUser({ read: () => window.YosoDataService.auth.signIn({ email, password }) });
    if (els.authPassword) els.authPassword.value = "";
    if (!applied) return;
    await loadKoshienOnlineState();
    if (onlineAuthUser) await refreshClubPathwayData({ renderAfter: false });
    renderAuthState();
    render();
    setAuthMessage("");
  } catch (error) {
    setAuthMessage(formatSupabaseAuthError(error, "ログインに失敗しました。"));
  }
}

async function sendSupabasePasswordReset() {
  const email = normalizeUsername(els.authUsername?.value || "");
  if (!isValidEmail(email)) {
    setAuthMessage("パスワード再設定メールを送るメールアドレスを入力してください。");
    return;
  }
  try {
    setAuthMessage("パスワード再設定メールを送信しています...");
    await window.YosoDataService.auth.sendPasswordResetEmail(email);
    setAuthMessage("パスワード再設定メールを送信しました。メール内のリンクから再設定してください。");
  } catch (error) {
    setAuthMessage(formatSupabaseAuthError(error, "パスワード再設定メールを送信できませんでした。"));
  }
}

async function handlePasswordRecoverySubmit(event) {
  event.preventDefault();
  if (!isSupabaseAuthEnabled()) {
    setAuthMessage("Supabase接続が有効ではありません。設定を確認してください。");
    return;
  }
  const newPassword = els.authRecoveryPassword?.value || "";
  const passwordConfirm = els.authRecoveryPasswordConfirm?.value || "";
  if (!newPassword || !passwordConfirm) {
    setAuthMessage("新しいパスワードと確認欄を入力してください。");
    return;
  }
  if (newPassword.length < AUTH_MIN_PASSWORD_LENGTH) {
    setAuthMessage(`新しいパスワードは${AUTH_MIN_PASSWORD_LENGTH}文字以上で入力してください。`);
    return;
  }
  if (newPassword !== passwordConfirm) {
    setAuthMessage("新しいパスワードと確認欄が一致しません。");
    return;
  }
  try {
    setAuthMessage("パスワードを更新しています...");
    await window.YosoDataService.auth.updatePassword(newPassword);
    if (els.authRecoveryPassword) els.authRecoveryPassword.value = "";
    if (els.authRecoveryPasswordConfirm) els.authRecoveryPasswordConfirm.value = "";
    await finishPasswordRecovery("パスワードを更新しました。新しいパスワードでログインしてください。");
  } catch (error) {
    setAuthMessage(formatSupabaseAuthError(error, "パスワードを更新できませんでした。再設定メールのリンクを開き直してください。"));
  }
}

async function cancelPasswordRecovery() {
  await finishPasswordRecovery("ログイン画面へ戻りました。必要ならもう一度パスワード再設定メールを送信してください。");
}

async function finishPasswordRecovery(message) {
  try {
    await window.YosoDataService.auth.signOut();
  } catch (error) {
    console.warn("Supabase recovery signout failed", error);
  }
  authRecoveryMode = false;
  applyOnlineAuthUser(null);
  setAuthMode("login");
  renderAuthState();
  setAuthMessage(message);
}

function isValidEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || "").trim());
}

function formatSupabaseAuthError(error, fallback) {
  const message = String(error?.message || "");
  if (/email not confirmed|not confirmed|confirm/i.test(message)) {
    return "メール確認がまだ完了していません。確認メールのリンクを開いてからログインしてください。";
  }
  if (/invalid login credentials|invalid credentials/i.test(message)) {
    return "メールアドレスまたはパスワードが違います。";
  }
  if (/already registered|already been registered|user already/i.test(message)) {
    return "このメールアドレスは登録済みです。ログインするか、パスワード再設定を使ってください。";
  }
  if (/rate limit|too many/i.test(message)) {
    return "短時間に試行回数が多すぎます。少し待ってから再度お試しください。";
  }
  if (/session|token|expired|invalid/i.test(message)) {
    return "再設定リンクの有効期限が切れているか、セッションを確認できません。もう一度パスワード再設定メールを送信してください。";
  }
  if (/password/i.test(message)) {
    return "パスワードを更新できませんでした。文字数や入力内容を確認してください。";
  }
  return message || fallback;
}

async function handleAuthReset() {
  if (isSupabaseAuthEnabled()) {
    await sendSupabasePasswordReset();
    return;
  }
  resetLocalAuth();
}

async function logoutAuthUser() {
  globalThis.YosoRankingV1?.invalidate();
  if (isSupabaseAuthEnabled()) {
    try {
      await window.YosoDataService.auth.signOut();
    } catch (error) {
      console.warn("Supabase signout failed", error);
    }
    applyOnlineAuthUser(null);
  }
  saveAuthSession(null);
  lastKoshienOnlineLoadUserId = "";
  renderAuthState();
}

function resetLocalAuth() {
  const ok = confirm("ローカルのログイン情報だけをリセットします。大会データやYOSOは残ります。もう一度新規登録しますか？");
  if (!ok) return;
  localStorage.removeItem(AUTH_USERS_KEY);
  clearAuthSessionStorage();
  authSession = null;
  renderAuthState();
  setAuthMessage("ログイン情報をリセットしました。新規登録してください。");
}

function saveUpdatedAuthUser(nextUser) {
  const users = loadAuthUsers();
  const index = users.findIndex((user) => user.id === nextUser.id);
  if (index === -1) return false;
  users[index] = { ...users[index], ...nextUser, updatedAt: new Date().toISOString() };
  saveAuthUsers(users);
  return true;
}

async function handleAccountSave() {
  const user = currentAuthUser();
  if (!user) return;
  const nextDisplayName = (els.accountDisplayNameInput?.value || "").trim();
  const nextEmail = (els.accountEmailInput?.value || "").trim();
  const nextTimeout = Number(els.accountIdleTimeout?.value ?? AUTH_DEFAULT_IDLE_TIMEOUT_MINUTES);
  const rememberDefault = Boolean(els.accountRememberDefault?.checked);
  if (!nextDisplayName) {
    setAccountMessage("表示名を入力してください。");
    return;
  }
  if (isSupabaseAuthEnabled()) {
    if (!window.YosoDataService?.auth?.updateProfile) {
      setAccountMessage("プロフィール更新機能を利用できません。");
      return;
    }
    const workspace = state;
    if (els.accountSaveButton) els.accountSaveButton.disabled = true;
    setAccountMessage("アカウント情報を保存しています…");
    try {
      await window.YosoDataService.auth.updateProfile({ displayName: nextDisplayName });
      if (workspace !== state) return;
      if (!await readOnlineAuthUser({ userId: user.id }) || workspace !== state) return;
      await loadKoshienOnlineState({ force: true });
      if (workspace !== state) return;
      await refreshClubPathwayData({ renderAfter: false });
      if (workspace !== state) return;
      renderAuthState();
      render();
      setAccountMessage("アカウント情報を保存しました。");
    } catch (error) {
      if (workspace !== state) return;
      console.warn("Supabase profile update failed", error);
      setAccountMessage(error?.message || "アカウント情報を保存できませんでした。");
    } finally {
      if (workspace === state && els.accountSaveButton) els.accountSaveButton.disabled = false;
    }
    return;
  }
  const users = loadAuthUsers();
  if (users.some((candidate) => candidate.id !== user.id && candidate.displayName === nextDisplayName)) {
    setAccountMessage("その表示名は別ユーザーが使っています。");
    return;
  }
  const previousDisplayName = user.displayName;
  const nextUser = {
    ...user,
    displayName: nextDisplayName,
    email: nextEmail,
    idleTimeoutMinutes: Number.isFinite(nextTimeout) ? nextTimeout : AUTH_DEFAULT_IDLE_TIMEOUT_MINUTES,
    rememberDefault,
  };
  saveUpdatedAuthUser(nextUser);
  if (previousDisplayName !== nextDisplayName) renameParticipant(previousDisplayName, nextDisplayName);
  saveAuthSession({ ...authSession, lastActiveAt: new Date().toISOString() }, authSession?.remember);
  renderAuthState();
  render();
  setAccountMessage("アカウント情報を保存しました。");
}

async function handlePasswordChange() {
  const user = currentAuthUser();
  if (!user) return;
  const currentPassword = els.accountCurrentPassword?.value || "";
  const newPassword = els.accountNewPassword?.value || "";
  if (newPassword.length < 6) {
    setAccountMessage("新しいパスワードは6文字以上で入力してください。");
    return;
  }
  const currentHash = await derivePasswordHash(currentPassword, user.salt);
  if (currentHash !== user.passwordHash) {
    setAccountMessage("現在のパスワードが違います。");
    return;
  }
  const salt = randomBase64(16);
  const passwordHash = await derivePasswordHash(newPassword, salt);
  saveUpdatedAuthUser({ ...user, salt, passwordHash });
  if (els.accountCurrentPassword) els.accountCurrentPassword.value = "";
  if (els.accountNewPassword) els.accountNewPassword.value = "";
  setAccountMessage("パスワードを変更しました。");
}

async function handleAccountDelete() {
  if (!isSupabaseAuthEnabled() || !currentAuthUser() || !window.YosoDataService?.auth?.deleteAccount) {
    setAccountMessage("アカウント削除にはオンラインログインが必要です。");
    return;
  }
  const password = els.accountDeletePassword?.value || "";
  if (password.length < AUTH_MIN_PASSWORD_LENGTH) {
    setAccountMessage("現在のパスワードを入力してください。");
    return;
  }
  const confirmed = window.confirm("アカウントを削除します。認証とクラブ所属は削除され、過去のYOSO・得点・ランキングは匿名で残ります。元に戻せません。続けますか？");
  if (!confirmed) return;

  if (els.accountDeleteButton) els.accountDeleteButton.disabled = true;
  setAccountMessage("アカウントを削除しています…");
  try {
    globalThis.YosoRankingV1?.invalidate();
    await window.YosoDataService.auth.deleteAccount({ password });
    try {
      await window.YosoDataService.auth.signOut();
    } catch {
      // Auth user deletion can make the remote sign-out request fail. The local
      // auth state is cleared below regardless.
    }
    if (els.accountDeletePassword) els.accountDeletePassword.value = "";
    applyOnlineAuthUser(null);
    saveAuthSession(null);
    lastKoshienOnlineLoadUserId = "";
    renderAuthState();
    render();
    setAuthMessage("アカウントを削除しました。過去の成績は匿名で保存されています。");
  } catch (error) {
    setAccountMessage(error?.code === "owned_club_exists"
      ? "Ownerのクラブを先に削除してください。"
      : (error?.message || "アカウントを削除できませんでした。"));
  } finally {
    if (els.accountDeleteButton) els.accountDeleteButton.disabled = false;
  }
}

function setAccountMessage(message) {
  if (els.accountMessage) els.accountMessage.textContent = message;
}

function renameParticipant(previousName, nextName) {
  if (!previousName || !nextName || previousName === nextName) return;
  state.participants = state.participants.map((name) => (name === previousName ? nextName : name));
  if (!state.participants.includes(nextName)) state.participants.push(nextName);
  (state.events || []).forEach((event) => {
    event.predictions ||= {};
    if (event.predictions[previousName] && !event.predictions[nextName]) {
      event.predictions[nextName] = event.predictions[previousName];
    }
    delete event.predictions[previousName];
    if (event.resultFlow?.submittedBy === previousName) event.resultFlow.submittedBy = nextName;
    if (event.resultFlow?.approvals?.[previousName] !== undefined) {
      event.resultFlow.approvals[nextName] = event.resultFlow.approvals[previousName];
      delete event.resultFlow.approvals[previousName];
    }
    if (baseTemplateId(event.templateId) === "koshien") normalizeKoshienPrediction(event, nextName);
    if (baseTemplateId(event.templateId) === "worldCup") normalizeWorldCupPrediction(event, nextName);
  });
  persist();
}

function ensureParticipantForAuth(user) {
  if (!user?.displayName || state.participants.includes(user.displayName)) return;
  state.participants.push(user.displayName);
  (state.events || []).forEach((event) => {
    event.predictions ||= {};
    event.predictions[user.displayName] = createPrediction(event.templateId);
    if (baseTemplateId(event.templateId) === "koshien") normalizeKoshienPrediction(event, user.displayName);
    if (baseTemplateId(event.templateId) === "worldCup") normalizeWorldCupPrediction(event, user.displayName);
  });
  persist();
}

function normalizeUsername(value) {
  return value.trim().toLowerCase();
}

async function derivePasswordHash(password, saltBase64) {
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt: base64ToBytes(saltBase64),
      iterations: AUTH_PBKDF2_ITERATIONS,
      hash: "SHA-256",
    },
    keyMaterial,
    256,
  );
  return bytesToBase64(new Uint8Array(bits));
}

function randomBase64(length) {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return bytesToBase64(bytes);
}

function bytesToBase64(bytes) {
  let value = "";
  bytes.forEach((byte) => {
    value += String.fromCharCode(byte);
  });
  return btoa(value);
}

function base64ToBytes(value) {
  return Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
}

function createDefaultState() {
  const base = structuredClone(defaultState);
  const event = createEvent(base.activeTemplate, base.participants, { name: templates.worldCup.eventName });
  base.events = [event];
  base.activeEventId = event.id;
  base.event = event;
  return base;
}

function normalizeState(nextState) {
  let events = Array.isArray(nextState.events) && nextState.events.length
    ? nextState.events
    : [nextState.event || createEvent(nextState.activeTemplate || "worldCup", nextState.participants || [])];
  events = events.map((event) => normalizeEvent(event, nextState));
  const activeEventId = events.some((event) => event.id === nextState.activeEventId)
    ? nextState.activeEventId
    : events[0].id;
  const event = events.find((item) => item.id === activeEventId) || events[0];
  return {
    ...nextState,
    connection: normalizeConnectionSettings(nextState.connection),
    events,
    activeEventId,
    event,
    activeTemplate: event.templateId,
  };
}

function requestedLeagueIdFromUrl() {
  const params = new URLSearchParams(window.location.search);
  return String(params.get("league") || params.get("inviteCode") || params.get("leagueId") || "").trim();
}

function normalizeConnectionSettings(connection = {}) {
  const storedSupabaseConfig = window.YosoSupabase?.config?.() || {};
  const hasSupabaseConfig = Boolean(storedSupabaseConfig.url && storedSupabaseConfig.anonKey);
  const fallbackMode = hasSupabaseConfig ? DEFAULT_SAVE_MODE : "local";
  const requestedMode = connection.mode === "sheets" || connection.mode === "supabase" || connection.mode === "local" ? connection.mode : fallbackMode;
  const mode = hasSupabaseConfig && requestedMode !== "sheets" ? "supabase" : requestedMode;
  const requestedLeagueId = requestedLeagueIdFromUrl();
  const randomClientId = globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `client-${Date.now()}`;
  const clientId = connection.clientId || randomClientId;
  return {
    mode,
    scriptUrl: String(connection.scriptUrl || "").trim(),
    spreadsheetId: String(connection.spreadsheetId || "").trim(),
    supabaseUrl: String(connection.supabaseUrl || storedSupabaseConfig.url || "").trim(),
    supabaseAnonKey: String(connection.supabaseAnonKey || storedSupabaseConfig.anonKey || "").trim(),
    // The last connection may belong to another member. Use the verified invitation panel online.
    leagueId: onlineWorkspaceMode && mode === "supabase" ? ""
      : String(requestedLeagueId || connection.leagueId || storedSupabaseConfig.inviteCode || DEFAULT_LEAGUE_ID).trim(),
    clientId,
    lastSyncAt: String(connection.lastSyncAt || ""),
  };
}

function normalizeEvent(event, sourceState = state) {
  const templateId = templates[event?.templateId] ? event.templateId : sourceState.activeTemplate || "worldCup";
  const normalized = {
    ...createEvent(templateId, sourceState.participants || defaultState.participants),
    ...event,
    templateId,
  };
  normalized.status ||= "open";
  normalized.deadline ||= "";
  normalized.sport ||= templates[templateId]?.sport || "other";
  normalized.approvalPolicy ||= sourceState.approvalPolicy || "half";
  normalized.config ||= createConfig(templateId);
  normalized.results ||= createResults(templateId);
  normalized.resultFlow = normalizeResultFlow(normalized.resultFlow, sourceState.participants || defaultState.participants);
  normalized.predictions ||= {};
  (sourceState.participants || defaultState.participants).forEach((name) => {
    normalized.predictions[name] ||= createPrediction(templateId);
  });
  normalizeKoshienEvent(normalized);
  normalizeWorldCupEvent(normalized);
  return normalized;
}

function createResultFlow() {
  return { status: "none", submittedBy: "", submittedAt: "", approvals: {}, finalizedAt: "" };
}

function normalizeResultFlow(flow, participants = state.participants || defaultState.participants) {
  const next = { ...createResultFlow(), ...(flow || {}) };
  next.status = ["none", "submitted", "finalized"].includes(next.status) ? next.status : "none";
  next.approvals = typeof next.approvals === "object" && next.approvals ? next.approvals : {};
  Object.keys(next.approvals).forEach((name) => {
    if (!participants.includes(name)) delete next.approvals[name];
  });
  participants.forEach((name) => {
    if (next.approvals[name] === undefined) return;
    if (!next.approvals[name]) delete next.approvals[name];
  });
  return next;
}

function localWorkspaceIdentity() {
  if (!onlineWorkspaceMode) return null;
  const actorId = String(currentAuthUser()?.id || "");
  const leagueId = String(onlineLeagueId || "");
  const config = window.YosoSupabase?.config?.() || {};
  const project = String(config.url || "");
  if (!actorId || !leagueId || !project || String(config.activeLeagueId || "") !== leagueId) return null;
  return JSON.stringify([project, actorId, leagueId]);
}

function scopedLocalWorkspaceReady() {
  return Boolean(scopedLocalWorkspace && scopedLocalWorkspace.identity === localWorkspaceIdentity());
}

function activateScopedLocalWorkspace(club) {
  const identity = localWorkspaceIdentity();
  if (!identity || String(club?.league_id || "") !== String(onlineLeagueId)) return false;
  if (scopedLocalWorkspaceReady()) return true;
  const key = STORAGE_KEY + ":local-formats:v1:" + encodeURIComponent(identity);
  try {
    const raw = localStorage.getItem(key);
    const data = raw === null ? { version: 1, identity, events: [] } : JSON.parse(raw);
    if (data?.version !== 1 || data.identity !== identity || !Array.isArray(data.events)
      || data.events.some(event => !event?.id || !Object.hasOwn(templates, event.templateId)
        || baseTemplateId(event.templateId) === "koshien")
      || new Set(data.events.map(event => event.id)).size !== data.events.length) return false;
    const existing = new Set((state.events || []).map(event => event.id));
    if (data.events.some(event => existing.has(event.id))) return false;
    // A local event owns its saved prediction roster, not the last online roster.
    const restored = data.events.map(event => normalizeEvent(event, {
      ...state, participants: Object.keys(event.predictions || {}),
    }));
    scopedLocalWorkspace = { identity, key, raw, conflict: false, ids: new Set(restored.map(event => event.id)) };
    state.events = [...(state.events || []), ...restored];
    if (!state.event?.id && restored.length) {
      state.participants = Object.keys(restored[0].predictions || {});
      setActiveEvent(restored[0].id);
    }
    return true;
  } catch (error) {
    console.warn("Scoped local storage unavailable", error);
    return false;
  }
}

function persist() {
  syncActiveEvent();
  return saveLocalStateOnly();
}

function saveLocalStateOnly() {
  if (onlineWorkspaceMode || isSupabaseAuthEnabled()) {
    if (!scopedLocalWorkspaceReady()) return false;
    const workspace = scopedLocalWorkspace;
    const { key, identity, ids } = workspace;
    // Only explicit local-format creations/restores, never server snapshots.
    const events = (state.events || []).filter(event => ids.has(event.id) && baseTemplateId(event.templateId) !== "koshien");
    try {
      if (workspace.conflict || localStorage.getItem(key) !== workspace.raw) {
        workspace.conflict = true;
        return false;
      }
      // Do not rewrite unchanged data on render; an empty new workspace needs no key.
      const next = JSON.stringify({ version: 1, identity, events });
      if (next === workspace.raw || (workspace.raw === null && events.length === 0)) return true;
      localStorage.setItem(key, next);
      if (localStorage.getItem(key) !== next) {
        workspace.conflict = true;
        return false;
      }
      workspace.raw = next;
      return true;
    } catch (error) {
      console.warn("Scoped local save failed", error);
      return false;
    }
  }
  if (window.YosoDataService?.local?.saveState) window.YosoDataService.local.saveState(STORAGE_KEY, state);
  else localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  return true;
}

function invalidateOnlineKoshienScope({ clearWorkspace = false, clearIdentity = false } = {}) {
  onlineKoshienScopeVersion++;
  if (clearWorkspace) onlineKoshienLoadState = { status: "unavailable", reason: "" };
  onlineKoshienSelectionRequest = null;
  onlineKoshienSelectionBusy = "";
  rankingLocalReturn = null;
  pendingKoshienLoadPromise = null;
  pendingKoshienLoadScope = null;
  loadedKoshienOnlineEventId = "";
  loadedKoshienResultRevision = "";
  lastKoshienOnlineLoadUserId = "";
  koshienPhase2LoadRequest = null;
  koshienLaterLoadRequest = null;
  koshienPhase2DraftLoading = false;
  koshienLaterPhaseLoading = false;
  koshienPhase2DraftSaving = false;
  koshienLaterPhaseSaving = false;
  koshienLaterAdminSaving = "";
  koshienStartRoundsSaving = false;
  koshienGameMultipliersSaving = false;
  koshienStartRoundsMessage = "";
  koshienStartRoundsMessageKind = "";
  koshienPhase2DraftView = { available: false, eventId: "", formalDraftExists: false, loadedFromDb: false, status: "not_ready" };
  koshienLaterPhaseView = { eventId: "", loadedFromDb: false, rounds: {}, teams: [] };
  koshienOnlineRankingView = { eventId: "", loadedFromDb: false, members: [], players: [], scores: [] };
  koshienPhase2DraftMessage = "";
  koshienPhase2DraftMessageKind = "";
  koshienLaterPhaseMessage = "";
  koshienLaterPhaseMessageKind = "";
  if (clearWorkspace) {
    scopedLocalWorkspace = null;
    state = createOnlineWorkspaceState();
    if (els.accountSaveButton) els.accountSaveButton.disabled = false;
    if (els.dataConnectionMessage) els.dataConnectionMessage.textContent = "";
    koshienMatchEditorState = { matchId: "", listScrollTop: 0, openRounds: new Set(["R1"]) };
    onlineLeagueMembers = [];
    onlineLeagueAdminMessage = "";
    onlineKoshienEventId = "";
    koshienLaterPreviewState = null;
    // Dialog content may outlive render(); do not retain the former user's preview.
    for (const dialog of [els.confirmDialog, els.koshienLaterPreviewDialog]) {
      if (dialog?.open) dialog.close();
    }
    if (els.koshienLaterPreviewRoot) els.koshienLaterPreviewRoot.textContent = "";
    if (clearIdentity) {
      onlineLeagueId = "";
      clubPathwayState = { mode: "", busy: false, message: "", messageKind: "",
        searchQuery: "", renameName: null, renameLeagueId: "", searchResults: [],
        inviteMatch: null, myClubs: [], myClubsViewerId: "", myRequests: [], pendingRequests: [] };
    }
  }
}

function captureOnlineKoshienScope() {
  const config = window.YosoSupabase?.config?.() || {};
  return {
    version: onlineKoshienScopeVersion,
    userId: String(currentAuthUser()?.id || ""),
    leagueId: String(onlineLeagueId || ""),
    configLeagueId: String(config.activeLeagueId || ""),
    inviteCode: String(config.inviteCode || ""),
    eventId: String(state.activeEventId || state.event?.id || ""),
  };
}

function isOnlineKoshienScopeCurrent(scope) {
  const current = captureOnlineKoshienScope();
  return Object.keys(scope).every(key => scope[key] === current[key]);
}

async function saveKoshienOnlineNow({ participantName = currentKoshienParticipantName(), updateConnection = true } = {}) {
  if (!window.YosoDataService?.shouldAutoSaveKoshien?.() || !window.YosoDataService?.koshien?.saveSnapshot) {
    return { skipped: true, reason: "autoSaveKoshien is disabled" };
  }
  if (baseTemplateId(state.event?.templateId) !== "koshien") {
    return { skipped: true, reason: "event is not koshien" };
  }
  if (state.event?.status === "draft") {
    return { skipped: true, reason: "use dedicated draft preparation controls" };
  }
  const displayedEventId = String(onlineKoshienEventId || "").trim();
  const loadedEventId = String(loadedKoshienOnlineEventId || "").trim();
  const activeEventId = String(state.activeEventId || "").trim();
  const currentEventId = String(state.event?.id || "").trim();
  if (!loadedEventId
    || !displayedEventId
    || loadedEventId !== displayedEventId
    || currentEventId !== displayedEventId
    || activeEventId !== displayedEventId) {
    return { skipped: true, reason: "online Koshien state is not loaded" };
  }
  const userId = String(currentAuthUser()?.id || "");
  const leagueId = String(onlineLeagueId || "");
  if (!userId || !leagueId) return { skipped: true, reason: "league is not ready" };
  const saveScope = captureOnlineKoshienScope();
  const selectedEvent = state.event;
  const isCurrent = () => isOnlineKoshienScopeCurrent(saveScope)
    && state.event === selectedEvent && state.event.id === displayedEventId
    && state.activeEventId === displayedEventId && loadedKoshienOnlineEventId === displayedEventId
    && onlineKoshienEventId === displayedEventId;
  const result = await window.YosoDataService.koshien.saveSnapshot({
    isCurrent,
    event: state.event,
    eventId: displayedEventId,
    leagueId,
    userId,
    participantName,
    scoreRows: koshienHasScorableResults(state.event) ? koshienScoreRows() : [],
  });
  if (!isCurrent()) {
    return { skipped: true, reason: "online Koshien save scope changed" };
  }
  if (!result?.skipped && updateConnection) {
    state.connection = normalizeConnectionSettings({ ...state.connection, mode: "supabase", lastSyncAt: new Date().toISOString() });
    saveLocalStateOnly();
    renderConnectionSettings();
  }
  return result;
}

async function loadKoshienOnlineState({ force = false, exactEventId = "", expectedLeagueId = "" } = {}) {
  if (!window.YosoDataService?.shouldAutoSaveKoshien?.() || !window.YosoDataService?.koshien?.loadSnapshot) return null;
  let scope = captureOnlineKoshienScope();
  if (!scope.userId) return null;
  const requestedLeagueId = String(expectedLeagueId || scope.configLeagueId || scope.leagueId || "");
  if ((scope.leagueId && requestedLeagueId !== scope.leagueId)
    || (scope.configLeagueId && requestedLeagueId !== scope.configLeagueId)
    || (exactEventId && !requestedLeagueId)) return null;
  const selectedEventId = String(exactEventId || "") || (baseTemplateId(state.event?.templateId) === "koshien" ? scope.eventId : "");
  if (!force && lastKoshienOnlineLoadUserId === scope.userId && selectedEventId
    && loadedKoshienOnlineEventId === selectedEventId) return null;
  if (pendingKoshienLoadPromise && pendingKoshienLoadScope
    && isOnlineKoshienScopeCurrent(pendingKoshienLoadScope.scope)) {
    return exactEventId ? null : pendingKoshienLoadPromise;
  }
  onlineKoshienScopeVersion++;
  scope = captureOnlineKoshienScope();
  loadedKoshienOnlineEventId = "";
  loadedKoshienResultRevision = "";
  const request = { scope };
  pendingKoshienLoadScope = request;
  const requestIsCurrent = () => pendingKoshienLoadScope === request;
  onlineKoshienLoadState = { status: "loading", reason: "" };
  renderOnlineTournamentLoadSurfaces();
  setConnectionMessage("Supabaseから甲子園データを読み込んでいます...");
  pendingKoshienLoadPromise = (async () => {
    let appliedScope = scope;
    try {
      const snapshot = await window.YosoDataService.koshien.loadSnapshot({
        eventId: selectedEventId, ...(exactEventId ? { strictEventId: true } : {}),
      });
      if (!requestIsCurrent() || !isOnlineKoshienScopeCurrent(scope)) return null;
      if (snapshot?.ok) {
        const leagueId = String(snapshot.league?.id || "");
        const eventId = String(snapshot.event?.id || "");
        if (!leagueId || !eventId || String(snapshot.currentUser?.id || "") !== scope.userId
          || String(snapshot.event?.league_id || "") !== leagueId
          || snapshot.event?.preset_type !== "koshien"
          || (requestedLeagueId && leagueId !== requestedLeagueId)
          || (!scope.configLeagueId && scope.inviteCode && String(snapshot.league?.invite_code || "") !== scope.inviteCode)
          || (exactEventId && eventId !== String(exactEventId))) {
          throw new Error("甲子園大会の所属先とログイン状態を確認できませんでした。");
        }
        applyKoshienOnlineSnapshot(snapshot);
        appliedScope = captureOnlineKoshienScope();
        request.scope = appliedScope;
        // Applying a legitimate snapshot can select the initial club or a different event.
        // Subsequent phase responses must stay in that new scope.
        await Promise.all([
          refreshKoshienPhase2DraftState({ renderAfter: false }),
          refreshKoshienLaterPhaseState({ renderAfter: false }),
          refreshOnlineKoshienCatalog({ renderAfter: false }),
        ]);
        if (!requestIsCurrent() || !isOnlineKoshienScopeCurrent(appliedScope)
          || appliedScope.userId !== scope.userId || appliedScope.leagueId !== leagueId
          || appliedScope.eventId !== eventId) return null;
        onlineKoshienLoadState = { status: "ready", reason: "" };
        lastKoshienOnlineLoadUserId = scope.userId;
        loadedKoshienOnlineEventId = eventId;
        render();
        setConnectionMessage(`Supabaseから甲子園データを読み込みました。${snapshot.predictionsPublic ? "締切後のため他メンバーの予想も取得しています。" : "締切前のため自分の予想だけ取得しています。"}`);
      } else if (snapshot?.skipped) {
        if (snapshot.league?.id) {
          if (requestedLeagueId && snapshot.league.id !== requestedLeagueId) throw new Error("クラブが一致しません。");
          onlineLeagueId = snapshot.league.id;
          appliedScope = captureOnlineKoshienScope();
          request.scope = appliedScope;
        }
        onlineKoshienLoadState = {
          status: snapshot.reason === "koshien event is not found" && !exactEventId ? "empty" : "unavailable",
          reason: snapshot.reason || "",
        };
        await refreshOnlineKoshienCatalog({ renderAfter: false });
        if (!requestIsCurrent() || !isOnlineKoshienScopeCurrent(appliedScope)) return null;
        renderOnlineTournamentLoadSurfaces();
        setConnectionMessage(koshienLoadSkipMessage(snapshot.reason));
      } else {
        onlineKoshienLoadState = { status: "unavailable", reason: "unexpected response" };
        renderOnlineTournamentLoadSurfaces();
        setConnectionMessage("大会情報を確認できませんでした。再試行してください。");
      }
      return snapshot;
    } catch (error) {
      if (!requestIsCurrent() || !isOnlineKoshienScopeCurrent(appliedScope)) return null;
      loadedKoshienOnlineEventId = "";
      loadedKoshienResultRevision = "";
      onlineKoshienLoadState = { status: "error", reason: "" };
      renderOnlineTournamentLoadSurfaces();
      console.warn("Koshien Supabase load failed", error);
      setConnectionMessage("Supabaseから大会データを読み込めませんでした。オンライン保存は未確認です。再試行してください。");
      return null;
    } finally {
      if (requestIsCurrent()) {
        pendingKoshienLoadPromise = null;
        pendingKoshienLoadScope = null;
      }
    }
  })();
  return pendingKoshienLoadPromise;
}

function applyKoshienPhase2DraftResponse(response, eventId = state.event?.id) {
  if (!window.YosoKoshienPhase2Draft?.buildDraftViewState) {
    throw new Error("フェーズ2ドラフトのドメインモジュールを読み込めませんでした。");
  }
  koshienPhase2DraftView = {
    ...window.YosoKoshienPhase2Draft.buildDraftViewState(response),
    eventId: String(eventId || ""),
    loadedFromDb: true,
  };
  return koshienPhase2DraftView;
}

async function refreshKoshienPhase2DraftState({ renderAfter = true } = {}) {
  const service = window.YosoDataService?.koshien;
  const requestedEventId = String(state.event?.id || "");
  if (baseTemplateId(state.event?.templateId) !== "koshien" || !state.event?.id || !service?.loadPhase2DraftState) {
    koshienPhase2DraftView = { available: false, eventId: requestedEventId, formalDraftExists: false, loadedFromDb: false, status: "not_ready" };
    if (renderAfter) render();
    return koshienPhase2DraftView;
  }
  if (!currentAuthUser()) {
    koshienPhase2DraftView = { available: false, eventId: requestedEventId, formalDraftExists: false, loadedFromDb: false, status: "not_ready" };
    koshienPhase2DraftMessage = "フェーズ2ドラフトの確認にはオンラインログインが必要です。";
    koshienPhase2DraftMessageKind = "error";
    if (renderAfter) render();
    return koshienPhase2DraftView;
  }

  const scope = captureOnlineKoshienScope();
  const request = {};
  koshienPhase2LoadRequest = request;
  const isCurrent = () => koshienPhase2LoadRequest === request && isOnlineKoshienScopeCurrent(scope);
  koshienPhase2DraftLoading = true;
  if (renderAfter) render();
  try {
    const response = await service.loadPhase2DraftState(requestedEventId);
    if (!isCurrent() || String(state.event?.id || "") !== requestedEventId) return koshienPhase2DraftView;
    applyKoshienPhase2DraftResponse(response, requestedEventId);
    koshienPhase2DraftMessage = "";
    koshienPhase2DraftMessageKind = "";
    return koshienPhase2DraftView;
  } catch (error) {
    if (!isCurrent()) return koshienPhase2DraftView;
    console.warn("Koshien phase 2 draft load failed", error);
    koshienPhase2DraftView = {
      available: false,
      eventId: requestedEventId,
      formalDraftExists: Boolean(koshienPhase2DraftView.formalDraftExists),
      loadedFromDb: false,
      status: "error",
    };
    koshienPhase2DraftMessage = "フェーズ2ドラフトを読み込めませんでした。時間をおいて再試行してください。";
    koshienPhase2DraftMessageKind = "error";
    return koshienPhase2DraftView;
  } finally {
    if (koshienPhase2LoadRequest === request) {
      koshienPhase2LoadRequest = null;
      koshienPhase2DraftLoading = false;
      if (renderAfter && isOnlineKoshienScopeCurrent(scope)) render();
    }
  }
}

function applyKoshienLaterPhaseResponse(response, eventId = state.event?.id) {
  if (!response || String(response.event_id || "") !== String(eventId || "")) throw new Error("後半フェーズ状態のevent_idが一致しません。");
  koshienLaterPhaseView = {
    ...response,
    admin_progress: response.admin_progress || koshienLaterPhaseView.admin_progress,
    eventId: String(eventId || ""),
    loadedFromDb: true,
  };
  if (koshienOnlineRankingView.eventId === String(eventId || "") && Array.isArray(response.official_scores)) {
    koshienOnlineRankingView.scores = response.official_scores;
  }
  return koshienLaterPhaseView;
}

async function refreshKoshienLaterPhaseState({ renderAfter = true } = {}) {
  const service = window.YosoDataService?.koshien;
  const eventId = String(state.event?.id || "");
  if (!eventId || !currentAuthUser() || !service?.loadLaterPhaseState) {
    koshienLaterPhaseView = { eventId, loadedFromDb: false, rounds: {}, teams: [] };
    if (renderAfter) render();
    return koshienLaterPhaseView;
  }
  const scope = captureOnlineKoshienScope();
  const request = {};
  koshienLaterLoadRequest = request;
  const isCurrent = () => koshienLaterLoadRequest === request && isOnlineKoshienScopeCurrent(scope);
  koshienLaterPhaseLoading = true;
  if (renderAfter) render();
  try {
    const response = await service.loadLaterPhaseState(eventId);
    if (!isCurrent() || String(state.event?.id || "") !== eventId) return koshienLaterPhaseView;
    applyKoshienLaterPhaseResponse(response, eventId);
    koshienLaterPhaseMessage = "";
    koshienLaterPhaseMessageKind = "";
  } catch (error) {
    if (!isCurrent()) return koshienLaterPhaseView;
    console.warn("Koshien later phase load failed", error);
    koshienLaterPhaseView = { eventId, loadedFromDb: false, rounds: {}, teams: [], error: true };
    koshienLaterPhaseMessage = "後半フェーズを読み込めませんでした。最新状態を再取得してください。";
    koshienLaterPhaseMessageKind = "error";
  } finally {
    if (koshienLaterLoadRequest === request) {
      koshienLaterLoadRequest = null;
      koshienLaterPhaseLoading = false;
      if (renderAfter && isOnlineKoshienScopeCurrent(scope)) render();
    }
  }
  return koshienLaterPhaseView;
}

function createKoshienPhase2RequestId() {
  if (window.crypto?.randomUUID) return window.crypto.randomUUID();
  const bytes = new Uint8Array(16);
  window.crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((value) => value.toString(16).padStart(2, "0"));
  return `${hex.slice(0, 4).join("")}-${hex.slice(4, 6).join("")}-${hex.slice(6, 8).join("")}-${hex.slice(8, 10).join("")}-${hex.slice(10).join("")}`;
}

async function confirmKoshienPhase2DraftPick() {
  if (koshienPhase2DraftSaving || !koshienPhase2DraftView?.canViewerPick) return;
  const select = els.eventForm.querySelector("[data-koshien-phase2-team]");
  const teamId = select?.value || "";
  if (!teamId) {
    koshienPhase2DraftMessage = "指名する高校を選択してください。";
    koshienPhase2DraftMessageKind = "error";
    render();
    return;
  }

  const scope = captureOnlineKoshienScope();
  const requestEventId = String(state.event?.id || "");
  if (!scope.userId || !scope.leagueId || !requestEventId || koshienPhase2DraftView.eventId !== requestEventId) return;
  const request = { scope };
  const current = () => koshienPhase2DraftSaving === request && isOnlineKoshienScopeCurrent(scope);
  const draftId = koshienPhase2DraftView.draftId;
  const pickNo = koshienPhase2DraftView.currentTurn.pickNo;
  koshienPhase2DraftSaving = request;
  koshienPhase2DraftMessage = "指名を保存しています…";
  koshienPhase2DraftMessageKind = "pending";
  render();
  try {
    const response = await window.YosoDataService.koshien.savePhase2DraftPick({
      eventId: requestEventId,
      draftId,
      teamId,
      pickNo,
      requestId: createKoshienPhase2RequestId(),
    });
    if (!current()) return;
    applyKoshienPhase2DraftResponse(response, requestEventId);
    koshienPhase2DraftMessage = "指名を確定しました。";
    koshienPhase2DraftMessageKind = "success";
  } catch (error) {
    if (!current()) return;
    console.warn("Koshien phase 2 draft pick failed", error);
    let appliedLatest = false;
    if (error?.latestState) {
      try {
        applyKoshienPhase2DraftResponse(error.latestState, requestEventId);
        appliedLatest = true;
      } catch (stateError) {
        console.warn("Koshien phase 2 conflict state was invalid", stateError);
        const refreshed = await refreshKoshienPhase2DraftState({ renderAfter: false });
        appliedLatest = refreshed.loadedFromDb === true;
      }
    } else {
      const refreshed = await refreshKoshienPhase2DraftState({ renderAfter: false });
      appliedLatest = refreshed.loadedFromDb === true;
    }
    if (!current()) return;
    const restored = koshienPhase2DraftView.status !== "error" && appliedLatest;
    koshienPhase2DraftMessage = restored
      ? "指名を確定できませんでした。最新状態へ戻しました。"
      : "指名を確定できませんでした。最新状態を取得できず、手番は未確認です。再読込してください。";
    koshienPhase2DraftMessageKind = "error";
  } finally {
    if (koshienPhase2DraftSaving === request) {
      koshienPhase2DraftSaving = false;
      render();
    }
  }
}

async function saveKoshienLaterChoice(kind) {
  if (koshienLaterPhaseSaving) return;
  const service = window.YosoDataService?.koshien;
  const eventId = String(state.event?.id || "");
  const roundKey = kind === "revenge" ? "revenge" : kind === "zombie" ? "zombie" : "phase3";
  const round = koshienLaterPhaseView.rounds?.[roundKey];
  if (!service || !round || !koshienLaterPhaseView.loadedFromDb) {
    koshienLaterPhaseMessage = "最新状態を取得してから保存してください。";
    koshienLaterPhaseMessageKind = "error";
    render();
    return;
  }
  const scope = captureOnlineKoshienScope();
  if (!scope.userId || !scope.leagueId || !eventId || koshienLaterPhaseView.eventId !== eventId) return;
  const request = { scope };
  const current = () => koshienLaterPhaseSaving === request && isOnlineKoshienScopeCurrent(scope);
  // render() rebuilds the prediction form, so capture the user's input first.
  const choice = {
    revenge: els.eventForm.querySelector("[data-koshien-revenge-team]")?.value || "",
    zombie: els.eventForm.querySelector("[data-koshien-zombie-team]")?.value || "",
    scoreA: els.eventForm.querySelector("[data-koshien-phase3-score='a']")?.value,
    scoreB: els.eventForm.querySelector("[data-koshien-phase3-score='b']")?.value,
    tiebreakScoreA: els.eventForm.querySelector("[data-koshien-phase3-tiebreak-score='a']")?.value,
    tiebreakScoreB: els.eventForm.querySelector("[data-koshien-phase3-tiebreak-score='b']")?.value,
  };
  koshienLaterPhaseSaving = request;
  koshienLaterPhaseMessage = "保存しています…";
  koshienLaterPhaseMessageKind = "pending";
  render();
  try {
    let response;
    const requestId = createKoshienPhase2RequestId();
    if (kind === "revenge") {
      const teamId = choice.revenge;
      if (!teamId) throw new Error("リベンジ校を選択してください。");
      response = await service.saveRevengePick({ eventId, teamId, version: Number(round.version), requestId });
    } else if (kind === "zombie") {
      const teamId = choice.zombie;
      if (!teamId) throw new Error("ゾンビ対象校を選択してください。");
      response = await service.saveZombiePrediction({ eventId, teamId, version: Number(round.version), requestId });
    } else {
      const { scoreA, scoreB, tiebreakScoreA, tiebreakScoreB } = choice;
      const validation = window.YosoKoshienLaterPhases?.validateFinalScore(scoreA, scoreB);
      const tiebreakValidation = window.YosoKoshienLaterPhases?.validateFinalScore(tiebreakScoreA, tiebreakScoreB);
      if (!validation?.ok) throw new Error(`通常決着用: ${validation?.message || "決勝スコアを確認してください。"}`);
      if (!tiebreakValidation?.ok) throw new Error(`タイブレーク用: ${tiebreakValidation?.message || "決勝スコアを確認してください。"}`);
      response = await service.savePhase3Prediction({
        eventId,
        scoreA: validation.scoreA,
        scoreB: validation.scoreB,
        tiebreakScoreA: tiebreakValidation.scoreA,
        tiebreakScoreB: tiebreakValidation.scoreB,
        version: Number(round.version),
        requestId,
      });
    }
    if (!current()) return;
    applyKoshienLaterPhaseResponse(response, eventId);
    koshienLaterPhaseMessage = "保存しました。";
    koshienLaterPhaseMessageKind = "success";
  } catch (error) {
    if (!current()) return;
    console.warn("Koshien later phase save failed", error);
    await refreshKoshienLaterPhaseState({ renderAfter: false });
    if (!current()) return;
    koshienLaterPhaseMessage = error?.message || "保存できませんでした。最新状態へ戻しました。";
    koshienLaterPhaseMessageKind = "error";
  } finally {
    if (koshienLaterPhaseSaving === request) {
      koshienLaterPhaseSaving = false;
      render();
    }
  }
}

async function prepareKoshienLaterPhase(phase, root) {
  if (koshienLaterAdminSaving) return;
  const opensAt = root?.querySelector(`[data-koshien-later-opens="${phase}"]`)?.value;
  const deadlineAt = root?.querySelector(`[data-koshien-later-deadline="${phase}"]`)?.value;
  const startMode = root?.querySelector(`[data-koshien-later-start-mode="${phase}"]`)?.value || "manual";
  const endMode = root?.querySelector(`[data-koshien-later-end-mode="${phase}"]`)?.value || "automatic";
  if (!opensAt || !deadlineAt) {
    setKoshienMatchMessage("開始時刻と締切を入力してください。", "error");
    renderActiveEventManager();
    return;
  }
  if (!window.confirm("対象データを生成して準備します。準備しても参加者にはまだ公開されません。続けますか？")) return;
  const scope = captureOnlineKoshienScope();
  if (!scope.userId || !scope.leagueId || !scope.eventId) return;
  const request = { scope, phase };
  const current = () => koshienLaterAdminSaving === request && isOnlineKoshienScopeCurrent(scope);
  koshienLaterAdminSaving = request;
  setKoshienMatchMessage("後半フェーズを準備しています…", "success");
  renderActiveEventManager();
  try {
    const response = await window.YosoDataService.koshien.prepareLaterPhase({
      eventId: scope.eventId,
      phase,
      opensAt: koshienJapanInputToIso(opensAt),
      deadlineAt: koshienJapanInputToIso(deadlineAt),
      startMode,
      endMode,
    });
    if (!current()) return;
    applyKoshienLaterPhaseResponse(response, scope.eventId);
    await refreshKoshienPhase2DraftState({ renderAfter: false });
    if (!current()) return;
    await refreshKoshienLaterPhaseState({ renderAfter: false });
    if (!current()) return;
    setKoshienMatchMessage(`${phase === "best16" ? "ベスト16・リベンジ・フェーズ2" : phase === "zombie" ? "ゾンビ" : "フェーズ3"}を準備しました。`, "success");
  } catch (error) {
    if (!current()) return;
    console.warn("Koshien later phase preparation failed", error);
    setKoshienMatchMessage(error?.message || "後半フェーズを準備できませんでした。", "error");
  } finally {
    if (koshienLaterAdminSaving === request) {
      koshienLaterAdminSaving = "";
      renderActiveEventManager();
      render();
    }
  }
}

async function setKoshienLaterPhaseStatus(phase, action) {
  if (koshienLaterAdminSaving) return;
  const scope = captureOnlineKoshienScope();
  if (!scope.userId || !scope.leagueId || !scope.eventId) return;
  const request = { scope, phase };
  const current = () => koshienLaterAdminSaving === request && isOnlineKoshienScopeCurrent(scope);
  koshienLaterAdminSaving = request;
  setKoshienMatchMessage(action === "open" ? "後半フェーズを公開しています…" : "後半フェーズを締め切っています…", "success");
  renderActiveEventManager();
  try {
    const response = await window.YosoDataService.koshien.setLaterPhaseStatus({
      eventId: scope.eventId, phase, action,
    });
    if (!current()) return;
    applyKoshienLaterPhaseResponse(response, scope.eventId);
    await refreshKoshienPhase2DraftState({ renderAfter: false });
    if (!current()) return;
    await refreshKoshienLaterPhaseState({ renderAfter: false });
    if (!current()) return;
    setKoshienMatchMessage(action === "open" ? "入力を公開しました。" : "入力を締め切りました。", "success");
  } catch (error) {
    if (!current()) return;
    console.warn("Koshien later phase status change failed", error);
    setKoshienMatchMessage(error?.message || "後半フェーズの状態を変更できませんでした。", "error");
  } finally {
    if (koshienLaterAdminSaving === request) {
      koshienLaterAdminSaving = "";
      renderActiveEventManager();
      render();
    }
  }
}

async function updateKoshienLaterPhaseSchedule(phase, root) {
  if (koshienLaterAdminSaving) return;
  const roundKey = phase === "best16" ? "revenge" : phase;
  const round = koshienLaterPhaseView.rounds?.[roundKey];
  if (!round) return;
  const opensInput = root?.querySelector(`[data-koshien-later-opens="${phase}"]`)?.value;
  const deadlineInput = root?.querySelector(`[data-koshien-later-deadline="${phase}"]`)?.value;
  const startMode = root?.querySelector(`[data-koshien-later-start-mode="${phase}"]`)?.value || round.start_mode || "automatic";
  const endMode = root?.querySelector(`[data-koshien-later-end-mode="${phase}"]`)?.value || round.end_mode || "automatic";
  if (!deadlineInput || (round.status !== "open" && !opensInput)) {
    setKoshienMatchMessage("受付日時を入力してください。", "error");
    renderActiveEventManager();
    return;
  }
  const scope = captureOnlineKoshienScope();
  if (!scope.userId || !scope.leagueId || !scope.eventId) return;
  const request = { scope, phase };
  const current = () => koshienLaterAdminSaving === request && isOnlineKoshienScopeCurrent(scope);
  koshienLaterAdminSaving = request;
  setKoshienMatchMessage("受付日時を変更しています…", "success");
  renderActiveEventManager();
  try {
    const response = await window.YosoDataService.koshien.updateLaterPhaseSchedule({
      eventId: scope.eventId,
      phase,
      opensAt: round.status === "open" ? round.opens_at : koshienJapanInputToIso(opensInput),
      deadlineAt: koshienJapanInputToIso(deadlineInput),
      startMode: round.status === "open" ? round.start_mode : startMode,
      endMode,
    });
    if (!current()) return;
    applyKoshienLaterPhaseResponse(response, scope.eventId);
    await refreshKoshienPhase2DraftState({ renderAfter: false });
    if (!current()) return;
    await refreshKoshienLaterPhaseState({ renderAfter: false });
    if (!current()) return;
    setKoshienMatchMessage("受付日時を変更しました。", "success");
  } catch (error) {
    if (!current()) return;
    console.warn("Koshien later phase schedule change failed", error);
    setKoshienMatchMessage(error?.message || "受付日時を変更できませんでした。", "error");
  } finally {
    if (koshienLaterAdminSaving === request) {
      koshienLaterAdminSaving = "";
      renderActiveEventManager();
      render();
    }
  }
}

function koshienLoadSkipMessage(reason) {
  if (reason === "autoSaveKoshien is disabled") return "Supabase甲子園同期は無効です。オンライン保存は未確認です。再読込してください。";
  if (reason === "Supabase session is not ready") return "Supabaseログインが確認できないため、オンライン保存は未確認です。再読込してください。";
  if (reason === "league is not ready") return "参加リーグを確認できませんでした。オンライン保存は未確認です。再読込してください。";
  if (reason === "koshien event is not found") return "Supabaseに甲子園大会がまだありません。管理者が大会を保存すると別端末で読み込めます。";
  return "Supabaseから読み込むデータがないため、オンライン保存は未確認です。再読込してください。";
}

function resolveKoshienOnlineGameMultiplier(metadata, current) {
  return Object.hasOwn(metadata, "gameMultiplier")
    ? metadata.gameMultiplier
    : (current.gameMultiplier ?? null);
}

function applyKoshienOnlineSnapshot(snapshot) {
  const eventRow = snapshot.event;
  const currentName = snapshot.currentUser?.displayName || currentParticipantName();
  if (String(onlineLeagueId) !== String(snapshot.league?.id || "")) globalThis.YosoRankingV1?.invalidate();
  onlineLeagueId = String(snapshot.league?.id || "");
  onlineKoshienEventId = String(eventRow?.id || "");
  loadedKoshienResultRevision = String(snapshot.resultRevision || "");
  onlineLeagueMembers = (snapshot.members || []).map((row) => ({
    userId: String(row.user_id || ""),
    displayName: row.profiles?.display_name
      || (row.user_id === snapshot.currentUser?.id ? currentName : `メンバー-${String(row.user_id || "").slice(0, 8)}`),
    role: row.role === "admin" ? "co_owner" : (row.role || "member"),
  })).filter((row) => row.userId);
  const memberRows = (snapshot.members || []).map((row) => ({
    userId: row.user_id,
    displayName: row.profiles?.display_name || (row.user_id === snapshot.currentUser?.id ? currentName : `メンバー-${String(row.user_id || "").slice(0, 8)}`),
  })).filter((entry) => entry.displayName);
  const memberNameByUserId = new Map(memberRows.map((entry) => [entry.userId, entry.displayName]));
  const predictionRows = (snapshot.predictions || []).map((row) => ({
    row,
    displayName: memberNameByUserId.get(row.user_id) || row.profiles?.display_name || (row.user_id === snapshot.currentUser?.id ? currentName : `メンバー-${String(row.user_id || "").slice(0, 8)}`),
  })).filter((entry) => entry.displayName);
  const participantRows = memberRows.length ? memberRows : predictionRows.map((entry) => ({
    userId: entry.row.user_id,
    displayName: entry.displayName,
  }));
  const displayNameCounts = participantRows.reduce((counts, entry) => {
    counts[entry.displayName] = (counts[entry.displayName] || 0) + 1;
    return counts;
  }, {});
  const participantEntries = participantRows.map((entry) => ({
    ...entry,
    participantKey: displayNameCounts[entry.displayName] > 1
      ? `${entry.displayName} (${String(entry.userId || "").slice(0, 8)})`
      : entry.displayName,
  }));
  const participantKeyByUserId = new Map(participantEntries.map((entry) => [entry.userId, entry.participantKey]));
  const predictionEntries = predictionRows.map((entry) => ({
    ...entry,
    participantKey: participantKeyByUserId.get(entry.row.user_id) || (displayNameCounts[entry.displayName] > 1
      ? `${entry.displayName} (${String(entry.row.user_id || "").slice(0, 8)})`
      : entry.displayName),
  }));
  const currentParticipantKey = participantKeyByUserId.get(snapshot.currentUser?.id)
    || predictionEntries.find((entry) => entry.row.user_id === snapshot.currentUser?.id)?.participantKey
    || currentName;
  const participants = uniqueStrings([
    ...participantEntries.map((entry) => entry.participantKey),
    currentParticipantKey,
    ...predictionEntries.map((entry) => entry.participantKey),
  ]);
  koshienOnlineRankingView = {
    eventId: String(eventRow?.id || ""),
    loadedFromDb: true,
    members: participantEntries.map((entry) => ({
      user_id: entry.userId,
      display_name: entry.participantKey,
    })),
    players: snapshot.players || [],
    scores: snapshot.scores || [],
  };
  const teams = (snapshot.teams || []).map((team) => team.name).filter(Boolean);
  const rules = eventRow.rules || {};
  const displayedResultFlow = window.YosoKoshienResults.displayOnlineResultApprovals(
    rules.resultFlow,
    participantKeyByUserId,
  );
  const storedTeamMeta = rules.config?.teamMeta || {};
  const loadedTeamMeta = Object.fromEntries((snapshot.teams || []).map((team, index) => {
    const name = String(team.name || "");
    const current = storedTeamMeta[name] || {};
    const metadata = team.metadata || {};
    const startRound = normalizeKoshienStartRound(current.startRound ?? metadata.startRound, index);
    const gameMultiplier = resolveKoshienOnlineGameMultiplier(metadata, current);
    return [name, {
      ...current,
      startRound,
      gameMultiplier,
      ...(metadata.district && !current.district ? { district: metadata.district } : {}),
      ...(metadata.source && !current.source ? { source: metadata.source } : {}),
      ...(metadata.representative_key && !current.representativeKey
        ? { representativeKey: metadata.representative_key }
        : {}),
    }];
  }));
  const onlineEvent = normalizeEvent({
    ...createEvent("koshien", participants, { id: eventRow.id, name: eventRow.name }),
    id: eventRow.id,
    name: eventRow.name || templates.koshien.eventName,
    templateId: "koshien",
    sport: "baseball",
    status: eventRow.status || "open",
    season: eventRow.season || "",
    deadline: eventRow.prediction_deadline || "",
    approvalPolicy: rules.approvalPolicy || state.approvalPolicy,
    config: {
      ...createConfig("koshien"),
      ...(rules.config || {}),
      teams: teams.length ? teams : (rules.config?.teams || createConfig("koshien").teams),
      teamMeta: teams.length ? loadedTeamMeta : (rules.config?.teamMeta || createConfig("koshien").teamMeta),
    },
    predictions: Object.fromEntries(participants.map((name) => [name, createPrediction("koshien")])),
    results: snapshot.results?.payload || createResults("koshien"),
    resultFlow: displayedResultFlow && Object.keys(displayedResultFlow).length
      ? displayedResultFlow
      : statusToResultFlow(eventRow.status),
  }, { ...state, participants });

  participantEntries.forEach(({ userId, displayName, participantKey }) => {
    onlineEvent.predictions[participantKey].profileId = userId || "";
    onlineEvent.predictions[participantKey].displayName = displayName;
  });
  predictionEntries.forEach(({ row, displayName, participantKey }) => {
    onlineEvent.predictions[participantKey] = row.payload || createPrediction("koshien");
    onlineEvent.predictions[participantKey].profileId = row.user_id || "";
    onlineEvent.predictions[participantKey].displayName = displayName;
    normalizeKoshienPrediction(onlineEvent, participantKey);
  });

  state.participants = participants;
  state.events = mergeEventList(state.events || [], onlineEvent);
  state.event = onlineEvent;
  state.activeEventId = onlineEvent.id;
  state.activeTemplate = "koshien";
  resetKoshienStartRoundDraft();
  state.connection = normalizeConnectionSettings({
    ...state.connection,
    leagueId: snapshot.league?.invite_code || state.connection?.leagueId,
    lastSyncAt: new Date().toISOString(),
  });
  saveLocalStateOnly();
}

function mergeEventList(events, nextEvent) {
  const normalized = (events || []).filter((event) => event.id !== nextEvent.id);
  normalized.unshift(nextEvent);
  return normalized;
}

function uniqueStrings(values) {
  return [...new Set(values.map((value) => String(value || "").trim()).filter(Boolean))];
}

function statusToResultFlow(status) {
  if (status === "finalized") return { ...createResultFlow(), status: "finalized", finalizedAt: new Date().toISOString() };
  if (status === "resultWait") return { ...createResultFlow(), status: "submitted" };
  return createResultFlow();
}

function syncActiveEvent() {
  if (!state.event?.id) return;
  state.events ||= [];
  const index = state.events.findIndex((event) => event.id === state.event.id);
  if (index >= 0) state.events[index] = state.event;
  else state.events.push(state.event);
  state.activeEventId = state.event.id;
  state.activeTemplate = state.event.templateId;
}

const PAGE_IDS = new Set(["home", "active", "prediction", "ranking", "settings"]);
const THEME_KEY = "yoso-theme";
let lastRenderedPageId = "";

function currentPageId() {
  const id = window.location.hash.replace("#", "") || "home";
  if (id === "matches" || id === "archive" || id === "results" || id === "history") return "active";
  return PAGE_IDS.has(id) ? id : "home";
}

// Ranking v1 is disabled by its generated release flag. No online reads
// are started by the existing auth callback or render path.
function rankingV1HostContext() {
  const user = currentAuthUser();
  const selected = String(window.YosoSupabase?.config?.().activeLeagueId || "");
  const leagueId = onlineLeagueId && selected && onlineLeagueId !== selected ? "" : (selected || onlineLeagueId);
  return { actorId: user?.id, provider: user?.provider, leagueId, page: currentPageId(), authRecoveryMode };
}
function renderPage() {
  const pageId = currentPageId();
  if (globalThis.YosoRankingV1?.enabled === true) {
    globalThis.YosoRankingHostContext = rankingV1HostContext;
    globalThis.YosoRankingV1.sync(rankingV1HostContext());
  }
  els.pages.forEach((page) => page.classList.toggle("is-active", page.dataset.page === pageId));
  els.navLinks.forEach((link) => {
    const isActive = link.dataset.navPage === pageId;
    link.classList.toggle("is-active", isActive);
    if (isActive) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });
  if (pageId !== lastRenderedPageId) {
    lastRenderedPageId = pageId;
    requestAnimationFrame(() => window.scrollTo({ top: 0, left: 0, behavior: "auto" }));
  }
}

function applyTheme(theme) {
  const nextTheme = theme === "day" ? "day" : "dark";
  document.body.dataset.theme = nextTheme;
  localStorage.setItem(THEME_KEY, nextTheme);
  els.themeOptions.forEach((option) => {
    option.classList.toggle("is-active", option.dataset.themeLabel === nextTheme);
  });
}

function sportMeta(templateId) {
  const sport = templates[templateId]?.sport || inferSport(state.event?.name || "");
  const map = {
    soccer: { label: "サッカー", icon: "⚽" },
    baseball: { label: "野球", icon: "⚾" },
    boxing: { label: "ボクシング", icon: "🥊" },
    basketball: { label: "バスケ", icon: "🏀" },
    combat: { label: "格闘技", icon: "🥊" },
    other: { label: "スポーツ", icon: "◌" },
  };
  return map[sport] || map.other;
}

function inferSport(text) {
  if (/W杯|サッカー|soccer|football/i.test(text)) return "soccer";
  if (/WBC|野球|甲子園|baseball/i.test(text)) return "baseball";
  if (/ボクシング|井上|KO|ラウンド|boxing|fight/i.test(text)) return "boxing";
  if (/バスケ|NBA|basket/i.test(text)) return "basketball";
  return "other";
}

function createEvent(templateId, participants, overrides = {}) {
  const template = templates[templateId];
  const predictions = Object.fromEntries(participants.map((name) => [name, createPrediction(templateId)]));
  return {
    id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now()),
    templateId,
    name: overrides.name || template.eventName,
    sport: overrides.sport || template.sport || "other",
    status: overrides.status || "open",
    deadline: overrides.deadline || "",
    approvalPolicy: overrides.approvalPolicy || defaultState.approvalPolicy,
    config: createConfig(templateId),
    predictions,
    results: createResults(templateId),
    resultFlow: createResultFlow(),
  };
}

function baseTemplateId(templateId = state.event?.templateId) {
  return templates[templateId]?.sourceTemplate || templateId;
}

function createConfig(templateId) {
  const template = templates[templateId];
  const base = baseTemplateId(templateId);
  if (base === "rankingOdds") return { teams: [...(template.teams || templates.rankingOdds.teams)], oddsBook: {} };
  if (base === "draft") return { teams: [...(template.teams || templates.draft.teams)], oddsBook: {} };
  if (base === "koshien") return {
    teams: [...(template.teams || templates.koshien.teams)],
    pickCount: template.pickCount || templates.koshien.pickCount,
    phase2DraftCount: template.phase2DraftCount || 4,
    activePhase: "phase1",
    teamMeta: defaultKoshienTeamMeta(template.teams || templates.koshien.teams),
    stagePoints: { ...templates.koshien.stagePoints, ...(template.stagePoints || {}) },
    phase2Points: { ...templates.koshien.phase2Points, ...(template.phase2Points || {}) },
    captainMultiplier: template.captainMultiplier || templates.koshien.captainMultiplier,
    sqrtOddsCap: template.sqrtOddsCap || templates.koshien.sqrtOddsCap,
    revengeMode: template.revengeMode || templates.koshien.revengeMode,
    zombieEnabled: template.zombieEnabled ?? templates.koshien.zombieEnabled,
    startRoundsConfirmed: false,
    oddsBook: {},
  };
  if (base === "fightCard") return { markets: structuredClone(template.markets || templates.fightCard.markets), oddsBook: {} };
  if (base === "worldCup") {
    const countries = [...(template.countries || templates.worldCup.countries)];
    return { countries, groups: createWorldCupGroups(template.groups || templates.worldCup.groups, countries), oddsBook: {} };
  }
  return {};
}

function createPrediction(templateId) {
  const base = baseTemplateId(templateId);
  if (base === "rankingOdds") return { picks: ["", "", "", ""], odds: [1, 1, 1, 1] };
  if (base === "draft") return { teams: ["", ""], bonusScore: "" };
  if (base === "koshien") return {
    profileId: "",
    teams: Array(8).fill(""),
    captain: "",
    revengePick: "",
    phase2DraftPicks: Array(4).fill(""),
    zombiePick: "",
    finalScorePrediction: { champion: "", runnerUp: "", championScore: "", runnerUpScore: "" },
  };
  if (base === "fightCard") return { picks: {}, odds: {} };
  if (base === "worldCup") return {
    glPicks: {},
    thirdAdvancers: Array(8).fill(""),
    top4: ["", "", "", ""],
    futures: Array.from({ length: 10 }, () => ({ country: "", finish: "", odds: 1 })),
    awards: {},
    finalScore: { home: "", away: "" },
    gl: {},
    third: "",
  };
  return {};
}

function createResults(templateId) {
  const base = baseTemplateId(templateId);
  if (base === "rankingOdds") return { finalTop4: ["", "", "", ""] };
  if (base === "draft") return { finishes: {}, scoreBonusWinner: "" };
  if (base === "koshien") return { finishes: {}, directEliminators: {}, matches: [], matchMessage: null, finalScore: { champion: "", runnerUp: "", championScore: "", runnerUpScore: "" } };
  if (base === "fightCard") return { winners: {}, bonusWinner: "" };
  if (base === "worldCup") return {
    gl: {},
    thirdAdvancers: Array(8).fill(""),
    thirdQualified: "",
    top4: ["", "", "", ""],
    futures: {},
    awards: {},
    finalMatch: { home: "", away: "", homeScore: "", awayScore: "" },
    finalScoreWinner: "",
    exactScore: false,
  };
  return {};
}

function normalizeKoshienEvent(event) {
  if (baseTemplateId(event.templateId) !== "koshien") return;
  const template = templates[event.templateId] || templates.koshien;
  event.config ||= createConfig(event.templateId);
  event.config.teams = Array.isArray(event.config.teams) ? event.config.teams : [...templates.koshien.teams];
  event.config.pickCount = Number(event.config.pickCount) || template.pickCount || templates.koshien.pickCount;
  event.config.phase2DraftCount = Number(event.config.phase2DraftCount) || template.phase2DraftCount || 4;
  event.config.activePhase = ["phase1", "phase2", "phase3"].includes(event.config.activePhase) ? event.config.activePhase : "phase1";
  event.config.teamMeta = normalizeKoshienTeamMeta(event.config.teams, event.config.teamMeta);
  event.config.startRoundsConfirmed = event.config.startRoundsConfirmed === true;
  if (!event.config.startRoundsConfirmed) delete event.config.startRoundsConfirmedAt;
  event.config.stagePoints = { ...templates.koshien.stagePoints };
  event.config.phase2Points = { ...templates.koshien.phase2Points, ...(event.config.phase2Points || {}) };
  event.config.captainMultiplier = Number(event.config.captainMultiplier) || templates.koshien.captainMultiplier;
  event.config.sqrtOddsCap = Number(event.config.sqrtOddsCap) || templates.koshien.sqrtOddsCap;
  event.config.revengeMode = event.config.revengeMode || templates.koshien.revengeMode;
  event.config.zombieEnabled = event.config.zombieEnabled ?? templates.koshien.zombieEnabled;
  event.config.oddsBook ||= {};
  event.results ||= createResults(event.templateId);
  event.results.finishes ||= {};
  event.results.directEliminators ||= {};
  event.results.matches = normalizeKoshienMatches(event.results.matches, event.config.teams);
  event.results.matchMessage ||= null;
  event.results.finalScore ||= { champion: "", runnerUp: "", championScore: "", runnerUpScore: "" };
  delete event.results.finalTotalScore;
  Object.keys(event.predictions || {}).forEach((name) => normalizeKoshienPrediction(event, name));
}

function normalizeKoshienPrediction(event, name) {
  event.predictions ||= {};
  event.predictions[name] ||= createPrediction(event.templateId);
  const prediction = event.predictions[name];
  prediction.profileId = prediction.profileId || "";
  const pickCount = Number(event.config?.pickCount) || templates.koshien.pickCount;
  prediction.teams = normalizeFixedArray(prediction.teams, pickCount);
  prediction.captain = prediction.captain || "";
  prediction.revengePick = prediction.revengePick || "";
  prediction.phase2DraftPicks = normalizeFixedArray(prediction.phase2DraftPicks, Number(event.config?.phase2DraftCount) || 4);
  prediction.zombiePick = prediction.zombiePick || "";
  prediction.finalScorePrediction ||= { champion: "", runnerUp: "", championScore: "", runnerUpScore: "" };
  delete prediction.finalTotalScore;
}

function defaultKoshienTeamMeta(teams) {
  return Object.fromEntries((teams || []).map((name, index) => {
    const odds = 1;
    const district = String(name || "").endsWith("代表")
      ? String(name).slice(0, -"代表".length)
      : "";
    return [name, {
      startRound: index < 15 ? 2 : 1,
      odds,
      sqrtOdds: Math.sqrt(odds),
      gameMultiplier: null,
      ...(district ? { district } : {}),
    }];
  }));
}

function normalizeKoshienStartRound(value, index) {
  const round = Number(value);
  return round === 1 || round === 2 ? round : (index < 15 ? 2 : 1);
}

function normalizeKoshienTeamMeta(teams, meta = {}) {
  return Object.fromEntries((teams || []).map((name, index) => {
    const current = meta?.[name] || {};
    const odds = Number(current.odds) > 0 ? Number(current.odds) : 1;
    const startRound = normalizeKoshienStartRound(current.startRound, index);
    const next = {
      startRound,
      odds,
      sqrtOdds: Math.round(Math.sqrt(odds) * 1000) / 1000,
      gameMultiplier: Number(current.gameMultiplier) > 0 && Number(current.gameMultiplier) <= 50
        ? Number(current.gameMultiplier)
        : null,
    };
    if (current.district) next.district = String(current.district);
    if (current.source) next.source = String(current.source);
    if (current.representativeKey) next.representativeKey = String(current.representativeKey);
    if (Number.isInteger(Number(current.sourceYear))) next.sourceYear = Number(current.sourceYear);
    return [name, next];
  }));
}

const koshienPhases = [
  { id: "phase1", label: "フェーズ1", caption: "8校ピック + キャプテン" },
  { id: "phase2", label: "フェーズ2", caption: "ドラフト指名" },
  { id: "phase3", label: "フェーズ3", caption: "決勝カード・スコア予想" },
];

function createWorldCupGroups(groupIds = templates.worldCup.groups, countries = []) {
  return groupIds.map((id, groupIndex) => ({
    id,
    teams: Array.from({ length: 4 }, (_, teamIndex) => countries[groupIndex * 4 + teamIndex] || ""),
  }));
}

function normalizeWorldCupEvent(event) {
  if (baseTemplateId(event.templateId) !== "worldCup") return;
  event.config ||= createConfig(event.templateId);
  event.config.activePhase ||= "phase1";
  event.config.phaseStatus = normalizeWorldCupPhaseStatus(event.config.phaseStatus);
  event.config.countries = Array.isArray(event.config.countries) ? event.config.countries : [...templates.worldCup.countries];
  if (!Array.isArray(event.config.groups) || !event.config.groups.length) {
    const template = templates[event.templateId] || templates.worldCup;
    event.config.groups = createWorldCupGroups(template.groups || templates.worldCup.groups, event.config.countries);
  }
  event.config.groups = event.config.groups.map((group, index) => ({
    id: group.id || String.fromCharCode(65 + index),
    teams: Array.from({ length: 4 }, (_, teamIndex) => group.teams?.[teamIndex] || ""),
  }));
  event.results ||= createResults(event.templateId);
  event.results.gl ||= {};
  event.results.thirdAdvancers = normalizeFixedArray(event.results.thirdAdvancers, 8);
  event.results.top4 = normalizeFixedArray(event.results.top4, 4);
  event.results.futures ||= {};
  event.results.awards ||= {};
  event.results.finalMatch ||= { home: "", away: "", homeScore: "", awayScore: "" };
  event.config.groups.forEach((group) => {
    event.results.gl[group.id] = {
      first: event.results.gl[group.id]?.first || "",
      second: event.results.gl[group.id]?.second || "",
    };
  });
  Object.keys(event.predictions || {}).forEach((name) => normalizeWorldCupPrediction(event, name));
}

function normalizeWorldCupPrediction(event, name) {
  event.predictions ||= {};
  event.predictions[name] ||= createPrediction(event.templateId);
  const prediction = event.predictions[name];
  prediction.glPicks ||= {};
  prediction.thirdAdvancers = normalizeFixedArray(prediction.thirdAdvancers, 8);
  prediction.top4 = normalizeFixedArray(prediction.top4, 4);
  prediction.futures = normalizeWorldCupFutures(prediction.futures);
  prediction.awards ||= {};
  prediction.finalScore ||= { home: "", away: "" };
  (event.config?.groups || []).forEach((group) => {
    prediction.glPicks[group.id] = {
      first: prediction.glPicks[group.id]?.first || "",
      second: prediction.glPicks[group.id]?.second || "",
    };
  });
}

function normalizeWorldCupFutures(value) {
  const source = Array.isArray(value) ? value : [];
  return Array.from({ length: 10 }, (_, index) => ({
    country: source[index]?.country || "",
    finish: source[index]?.finish || "",
    odds: Number(source[index]?.odds) || 1,
  }));
}

function normalizeWorldCupPhaseStatus(value) {
  const source = value && typeof value === "object" ? value : {};
  return {
    phase1: ["open", "resultWait", "finalized"].includes(source.phase1) ? source.phase1 : "open",
    phase2: ["locked", "open", "resultWait", "finalized"].includes(source.phase2) ? source.phase2 : "locked",
    phase3: ["locked", "open", "resultWait", "finalized"].includes(source.phase3) ? source.phase3 : "locked",
  };
}

function worldCupPhaseStatus(phaseId) {
  normalizeWorldCupEvent(state.event);
  return state.event.config.phaseStatus?.[phaseId] || "locked";
}

const worldCupPhases = [
  { id: "phase1", label: "第1回 GL予想", caption: "グループ上位2カ国 + 3位突破8カ国" },
  { id: "phase2", label: "第2回 決勝T予想", caption: "1〜4位、複勝10枠、個人賞" },
  { id: "phase3", label: "第3回 決勝スコア", caption: "第2回までの暫定ptの5%を使う最終勝負" },
];

const worldCupAwardMarkets = [
  { id: "mvp", label: "MVP", points: 50 },
  { id: "topScorer", label: "得点王", points: 30 },
  { id: "bestGk", label: "GK賞", points: 30 },
  { id: "youngPlayer", label: "若手賞", points: 30 },
  { id: "fairPlay", label: "フェアプレー", points: 30 },
];

const worldCupFinishOptions = ["champion", "runnerUp", "third", "fourth", "best8", "best16"];

function normalizeFixedArray(value, length) {
  const source = Array.isArray(value) ? value : [];
  return Array.from({ length }, (_, index) => source[index] || "");
}

function render() {
  updateEventStatuses();
  if (els.leagueName) {
    const onlineClubMode = isSupabaseAuthEnabled() && Boolean(currentAuthUser());
    els.leagueName.value = state.leagueName;
    els.leagueName.disabled = onlineClubMode;
    const legacyLeagueNameField = els.leagueName.closest?.(".field");
    if (legacyLeagueNameField) legacyLeagueNameField.hidden = onlineClubMode;
  }
  renderConnectionSettings();
  renderClubPathways();
  renderParticipants();
  renderLeagueAdminManager();
  renderTemplates();
  renderPresetDescription();
  updatePresetSummary();
  renderTournamentCreateOptions();
  renderEvent();
  renderScores();
  renderDashboard();
  renderActiveTournaments();
  renderActiveEventManager();
  renderArchive();
  renderTournamentManageList();
  renderRankingEventOptions();
  renderShellMeta();
  renderPage();
  persist();
}

function clubRoleLabel(role) {
  if (role === "owner") return "CLUB Owner";
  if (role === "co_owner" || role === "admin") return "Co-Owner";
  return "Member";
}

function isClubOwner() {
  return currentAuthUser()?.clubRole === "owner";
}

function isClubAdmin() {
  return ["owner", "co_owner"].includes(currentAuthUser()?.clubRole);
}

function activeClubRecord() {
  return clubPathwayState.myClubs.find((club) => String(club.league_id) === String(onlineLeagueId))
    || clubPathwayState.myClubs.find((club) => String(club.league_id) === String(window.YosoSupabase?.config?.().activeLeagueId || ""))
    || null;
}

function stageLocalWorkspaceForClubSwitch() {
  // Only the verified local-format workspace may be flushed. The legacy key
  // can belong to someone else and must never receive an online snapshot.
  if (scopedLocalWorkspace && (!scopedLocalWorkspaceReady() || !saveLocalStateOnly())) {
    throw new Error("端末内のクラブ別データを安全に切り替えられませんでした。ブラウザの保存領域を確認してください。");
  }
}

function readClubInvitation(search) {
  const params = new URLSearchParams(search);
  const code = (params.get("joinCode") || params.get("inviteCode") || "").trim();
  if (/^[A-Z0-9]{6,32}$/.test(code)) {
    try {
      localStorage.setItem(CLUB_INVITATION_KEY, JSON.stringify({
        code,
        expiresAt: Date.now() + CLUB_INVITATION_TTL_MS,
      }));
    } catch {
      // The current page still carries the invitation when storage is unavailable.
    }
    return { code };
  }
  try {
    const stored = JSON.parse(localStorage.getItem(CLUB_INVITATION_KEY) || "null");
    if (/^[A-Z0-9]{6,32}$/.test(stored?.code) && Number(stored.expiresAt) > Date.now()) {
      return { code: stored.code };
    }
    clearClubInvitation();
  } catch {
    clearClubInvitation();
  }
  return null;
}

function clearClubInvitation() {
  try {
    localStorage.removeItem(CLUB_INVITATION_KEY);
  } catch {
    // Storage can be unavailable in private or constrained browser contexts.
  }
}

function consumeClubInvitation(code) {
  if (clubEntryFields.inviteCode === code) {
    clubEntryFields.mode = "";
    clubEntryFields.inviteCode = "";
  }
  try {
    // A second tab may already have stored a different invitation.
    const stored = JSON.parse(localStorage.getItem(CLUB_INVITATION_KEY) || "null");
    if (stored?.code === code) clearClubInvitation();
  } catch {
    // The confirmed application is still valid without access to storage.
  }
  try {
    const url = new URL(window.location.href);
    for (const key of ["joinCode", "inviteCode"]) {
      if (url.searchParams.get(key)?.trim() === code) url.searchParams.delete(key);
    }
    if (url.href !== window.location.href) window.history.replaceState(window.history.state, "", url.href);
  } catch {
    // History changes may be unavailable in embedded browsers.
  }
}

function activeClubInviteUrl(club) {
  const role = club?.membership_role;
  const code = String(club?.invite_code || "");
  if (!club || !["owner", "co_owner", "admin"].includes(role) || !/^[A-Z0-9]{6,32}$/.test(code)) return "";
  const url = new URL(window.location.pathname, window.location.origin);
  url.searchParams.set("joinCode", code);
  return url.toString();
}

function authorizedClubInviteUrl(club) {
  const userId = String(currentAuthUser()?.id || "");
  if (!isSupabaseAuthEnabled() || !userId || clubPathwayState.myClubsViewerId !== userId) return "";
  return activeClubInviteUrl(club);
}

function canShareClubInvitation(url) {
  if (!url || typeof navigator === "undefined" || typeof navigator.share !== "function") return false;
  try {
    return typeof navigator.canShare !== "function" || navigator.canShare({ url, title: "YOSO クラブ招待" });
  } catch {
    return false;
  }
}

async function transferClubInvitation(action, targetLeagueId) {
  const userId = String(currentAuthUser()?.id || "");
  const club = activeClubRecord();
  const leagueId = String(club?.league_id || "");
  const url = authorizedClubInviteUrl(club);
  const pathway = clubPathwayState;
  if (!isSupabaseAuthEnabled() || !userId || !leagueId || leagueId !== String(targetLeagueId || "")
    || !url || pathway.busy) return;
  const isCurrent = () => isSupabaseAuthEnabled() && String(currentAuthUser()?.id || "") === userId
    && clubPathwayState === pathway && String(activeClubRecord()?.league_id || "") === leagueId
    && authorizedClubInviteUrl(activeClubRecord()) === url;
  if (action === "share-invite") {
    if (!canShareClubInvitation(url)) {
      setClubPathwayMessage("この端末では共有できません。「招待リンクをコピー」をお使いください。", "error");
      return;
    }
    try {
      await navigator.share({ url, title: "YOSO クラブ招待" });
      if (isCurrent()) setClubPathwayMessage("共有操作が終了しました。送信先で招待リンクをご確認ください。");
    } catch (error) {
      if (isCurrent() && error?.name !== "AbortError") {
        setClubPathwayMessage("共有できませんでした。「招待リンクをコピー」をお使いください。", "error");
      }
    }
    return;
  }
  try {
    await navigator.clipboard.writeText(url);
    if (isCurrent()) setClubPathwayMessage("招待リンクをコピーしました。参加する方に送ってください。");
  } catch {
    if (isCurrent()) window.prompt("次の招待リンクをコピーしてください。", url);
  }
}

function clubPathwayMessageMarkup() {
  if (!clubPathwayState.message) return "";
  return `<p class="auth-message ${clubPathwayState.messageKind === "error" ? "is-error" : ""}" role="status">${escapeHtml(clubPathwayState.message)}</p>`;
}

function activeReviewClub() {
  const club = activeClubRecord();
  const viewerId = currentAuthUser()?.id;
  if (!viewerId || clubPathwayState.myClubsViewerId !== viewerId || !club?.league_id
      || !canReviewClubRequests(club)) return null;
  return club;
}

function activeClubReviews() {
  const club = activeReviewClub();
  return club ? clubPathwayState.pendingRequests.filter(request => request.league_id === club.league_id) : [];
}

function renderClubRequestBadge() {
  if (!els.clubRequestNav || !els.clubRequestBadge) return;
  const count = activeClubReviews().length;
  els.clubRequestBadge.hidden = count === 0;
  els.clubRequestBadge.textContent = count > 99 ? "99+" : String(count);
  els.clubRequestNav.setAttribute("aria-label", count ? `設定、未処理の加入申請${count}件` : "設定");
}

function clubJoinInfo(leagueId) {
  if (clubPathwayState.myClubs.some((club) => club.league_id === leagueId)) return { status: "参加中" };
  // list_my_club_join_requests returns newest first. Approval history alone
  // never grants membership, and SQLSTATE 23505 alone never proves pending.
  const request = clubPathwayState.myRequests.find((row) => row.league_id === leagueId);
  if (request?.request_status === "pending") return { status: "承認待ち" };
  if (request?.request_status === "rejected") return { history: "前回の申請は承認されませんでした" };
  if (request?.request_status === "approved") return { history: "過去に承認された申請があります" };
  return {};
}

function clubJoinRow(club, buttonDisabled) {
  const { status, history } = clubJoinInfo(club.league_id);
  const attrs = `data-club-league-id="${escapeAttr(club.league_id)}" ${buttonDisabled}`;
  const action = status
    ? `<span>${status}</span>`
    : history
      ? `<button class="ghost-button small-button" type="button" data-club-action="refresh-membership" ${attrs}>状況を更新</button>`
      : `<button class="ghost-button small-button" type="button" data-club-action="request" ${attrs}>参加申請</button>`;
  const hint = history ? `<small>${history}。参加についてはクラブの管理者にご確認ください。</small>` : "";
  return `<div class="club-request-row"><div><strong>${escapeHtml(club.league_name)}</strong>${hint}</div>${action}</div>`;
}

async function reconcileClubJoin(leagueId, isCurrent) {
  const league = window.YosoDataService?.league;
  const hadActiveClub = Boolean(activeClubRecord());
  const canRead = typeof league?.listMyClubs === "function" && typeof league?.listMyJoinRequests === "function";
  const refreshed = canRead && await refreshClubPathwayData({ renderAfter: false });
  if (!isCurrent()) return;
  if (refreshed && !hadActiveClub && activeClubRecord()) {
    await loadKoshienOnlineState({ force: true });
    if (!isCurrent()) return;
  }
  const { status, history } = refreshed ? clubJoinInfo(leagueId) : {};
  clubPathwayState.message = status ? `現在の参加状況は「${status}」です。`
    : history ? `${history}。参加についてはクラブの管理者にご確認ください。`
    : "参加申請の受付を確認できませんでした。再読み込みして申請状況を確認してください。";
  clubPathwayState.messageKind = status || history ? "" : "error";
}

function clubPathwayMarkup({ compact = false } = {}) {
  const user = currentAuthUser();
  const activeClub = activeClubRecord();
  const canUseClub = isSupabaseAuthEnabled() && Boolean(user);
  const pendingRequests = clubPathwayState.myRequests.filter((request) => request.request_status === "pending");
  const reviews = activeClubReviews();
  const currentRole = activeClub?.membership_role || user?.clubRole || "member";
  const inviteUrl = authorizedClubInviteUrl(activeClub);
  const buttonDisabled = canUseClub && !clubPathwayState.busy ? "" : "disabled";
  const pendingMarkup = pendingRequests.length
    ? `<div class="club-request-list">
      <div class="club-request-row">
        <div><strong>Ownerの承認待ち</strong><small>承認されたら最新状態を確認してください。</small></div>
        <button class="ghost-button small-button" type="button" data-club-action="refresh-membership" ${buttonDisabled}>承認状況を更新</button>
      </div>
      ${pendingRequests.map((request) => `
      <div class="club-request-row">
        <span>申請中</span>
        <strong>${escapeHtml(request.league_name)}</strong>
      </div>`).join("")}</div>`
    : "";
  const adminRequestsMarkup = reviews.length
    ? `<div class="club-request-list club-admin-request-list">
      <strong>加入申請 ${reviews.length}件</strong>
      ${reviews.map((request) => `
        <div class="club-request-row">
          <div><strong>${escapeHtml(request.requester_display_name || "参加希望者")}</strong><small>${escapeHtml(formatDateTime(request.requested_at))}</small></div>
          <div class="club-request-actions">
            ${request.reviewable === false ? '<span>承認不可</span>' : `<button class="primary-button small-button" type="button" data-club-action="review" data-club-request-id="${escapeAttr(request.request_id)}" data-club-approve="true" ${buttonDisabled}>承認</button>`}
            <button class="ghost-button small-button" type="button" data-club-action="review" data-club-request-id="${escapeAttr(request.request_id)}" data-club-approve="false" ${buttonDisabled}>拒否</button>
          </div>
        </div>`).join("")}
    </div>`
    : "";
  const clubSummary = activeClub
    ? `<div><h3>${escapeHtml(activeClub.league_name)}</h3><p>${escapeHtml(clubRoleLabel(currentRole))}として参加中です。</p>${inviteUrl ? `<small class="club-invite-code">招待コード: ${escapeHtml(activeClub.invite_code || "")}</small>` : ""}</div>`
    : `<div><h3>クラブ</h3><p>現在はどのクラブにも所属していません。</p></div>`;
  const clubSwitcherMarkup = clubPathwayState.myClubs.length > 1
    ? `<div class="club-switcher" aria-label="所属クラブの切り替え">
        <strong>所属クラブを切り替える</strong>
        <div class="club-switcher-list">
          ${clubPathwayState.myClubs.map((club) => {
            const isActive = String(club.league_id) === String(activeClub?.league_id || "");
            return `<div class="club-switcher-row${isActive ? " is-active" : ""}">
              <div><strong>${escapeHtml(club.league_name)}</strong><small>${escapeHtml(clubRoleLabel(club.membership_role))}</small></div>
              <button class="ghost-button small-button" type="button" data-club-action="switch-club" data-club-league-id="${escapeAttr(club.league_id)}" ${isActive || !canUseClub || clubPathwayState.busy ? "disabled" : ""}>${isActive ? "使用中" : "切り替える"}</button>
            </div>`;
          }).join("")}
        </div>
      </div>`
    : "";
  const renameValue = activeClub
    && clubPathwayState.renameLeagueId === String(activeClub.league_id)
    && clubPathwayState.renameName !== null
    ? clubPathwayState.renameName
    : activeClub?.league_name || "";

  const ownerActionsMarkup = activeClub && currentRole === "owner"
    ? `<div class="club-pathway-form club-owner-actions">
        <label class="field compact-field"><span>クラブ名</span><input data-club-rename-name type="text" maxlength="80" value="${escapeAttr(renameValue)}" ${buttonDisabled} /></label>
        <button class="ghost-button small-button" type="button" data-club-action="rename" ${buttonDisabled}>名前を変更</button>
        <button class="ghost-button small-button danger-action" type="button" data-club-action="delete" ${buttonDisabled}>クラブを削除</button>
      </div>`
    : "";

  let modeMarkup = "";
  if (clubPathwayState.mode === "create") {
    modeMarkup = `
      <div class="club-pathway-form">
        <label class="field compact-field"><span>クラブ名</span><input data-club-create-name type="text" maxlength="80" autocomplete="off" placeholder="例: 夏の予想部" ${buttonDisabled} /></label>
        <button class="primary-button" type="button" data-club-action="create" ${buttonDisabled}>クラブを作成</button>
      </div>`;
  } else if (clubPathwayState.mode === "join") {
    const searchResults = clubPathwayState.searchResults.length
      ? `<div class="club-search-results">${clubPathwayState.searchResults.map((club) => clubJoinRow(club, buttonDisabled)).join("")}</div>`
      : "";
    const inviteMatch = clubPathwayState.inviteMatch ? clubJoinRow(clubPathwayState.inviteMatch, buttonDisabled) : "";
    modeMarkup = `
      <div class="club-pathway-form club-join-form">
        <label class="field compact-field"><span>クラブ名で探す</span><input data-club-search-query type="search" autocomplete="off" placeholder="2文字以上" value="${escapeAttr(clubPathwayState.searchQuery)}" ${buttonDisabled} /></label>
        <button class="ghost-button" type="button" data-club-action="search" ${buttonDisabled}>検索</button>
        ${searchResults}
        <label class="field compact-field"><span>招待コード</span><input data-club-invite-code type="text" autocomplete="off" placeholder="招待コードを入力" value="${escapeAttr(clubPathwayState.inviteCode)}" ${buttonDisabled} /></label>
        <button class="ghost-button" type="button" data-club-action="lookup-invite" ${buttonDisabled}>確認</button>
        ${inviteMatch}
      </div>`;
  }

  return `
    <div class="club-pathway-summary">
      ${clubSummary}
      <div class="club-pathway-actions">
        ${canShareClubInvitation(inviteUrl) ? `<button class="primary-button small-button" type="button" data-club-action="share-invite" data-club-league-id="${escapeAttr(activeClub.league_id)}" ${buttonDisabled}>招待リンクを共有</button>` : ""}
        ${inviteUrl ? `<button class="ghost-button small-button" type="button" data-club-action="copy-invite" data-club-league-id="${escapeAttr(activeClub.league_id)}" ${buttonDisabled}>招待リンクをコピー</button>` : ""}
        <button class="ghost-button small-button" type="button" data-club-action="show-create" ${buttonDisabled}>クラブを作る</button>
        <button class="ghost-button small-button" type="button" data-club-action="show-join" ${buttonDisabled}>クラブに参加する</button>
      </div>
    </div>
    ${clubSwitcherMarkup}
    ${modeMarkup}
    ${pendingMarkup}
    ${adminRequestsMarkup}
    ${compact ? "" : ownerActionsMarkup}
    ${clubPathwayMessageMarkup()}
  `;
}

function renderClubPathways() {
  els.clubPathwayHosts.forEach((host) => {
    host.innerHTML = clubPathwayMarkup({ compact: host.dataset.clubPathwayContext === "home" });
  });
  renderClubRequestBadge();
}

function setClubPathwayMessage(message = "", kind = "") {
  clubPathwayState.message = message;
  clubPathwayState.messageKind = kind;
  renderClubPathways();
}

function saveActiveClub(club) {
  const leagueId = String(club?.league_id || "");
  if (!leagueId) return;
  const leagueChanged = String(onlineLeagueId) !== leagueId;
  if (leagueChanged) {
    globalThis.YosoRankingV1?.invalidate();
    clubPathwayState.pendingRequests = [];
    invalidateOnlineKoshienScope({ clearWorkspace: true });
  }
  state.leagueName = club.league_name || state.leagueName;
  clubPathwayState.renameLeagueId = leagueId;
  clubPathwayState.renameName = club.league_name || null;
  const nextConfig = {
    activeLeagueId: leagueId,
    leagueName: state.leagueName,
    inviteCode: club.invite_code || "",
  };
  window.YosoSupabase?.saveConfig?.(nextConfig);
  state.connection = normalizeConnectionSettings({
    ...state.connection,
    leagueId: club.invite_code || "",
  });
  onlineLeagueId = leagueId;
  if (leagueChanged) {
    onlineKoshienCatalogSequence++;
    onlineKoshienCatalog = { scope: "", rows: [], busy: false, error: "", truncated: false };
    onlineKoshienEventId = "";
    render();
  }
  lastKoshienOnlineLoadUserId = "";
}

async function refreshClubPathwayData({ renderAfter = true } = {}) {
  globalThis.YosoRankingV1?.invalidate();
  const userId = String(currentAuthUser()?.id || "");
  if (!isSupabaseAuthEnabled() || !userId) {
    clubPathwayState.myClubs = [];
    clubPathwayState.myClubsViewerId = "";
    clubPathwayState.myRequests = [];
    clubPathwayState.pendingRequests = [];
    if (renderAfter) renderClubPathways();
    return false;
  }
  let scope = captureOnlineKoshienScope();
  const pathway = clubPathwayState;
  const request = {};
  const reviewVersion = pathway.reviewVersion;
  pathway.refreshRequest = request;
  const requestCurrent = () => clubPathwayState === pathway && pathway.refreshRequest === request
    && isOnlineKoshienScopeCurrent(scope);
  try {
    const league = window.YosoDataService?.league;
    if (typeof league?.listMyClubs !== "function") throw new Error("所属クラブを確認できませんでした。");
    const clubs = await league.listMyClubs();
    if (!requestCurrent()) return false;
    if (!validClubMemberships(clubs)) {
      throw new Error("所属クラブの取得結果を確認できませんでした。");
    }
    const previousReviews = pathway.busy ? activeClubReviews() : [];
    const accessChanged = updateClubMembershipList(pathway, clubs, userId);
    const selected = activeClubRecord();
    const requestedClub = selected || clubs[0];
    if (requestedClub?.league_id && (!selected || !scope.configLeagueId || !scope.leagueId)) {
      saveActiveClub(requestedClub);
      scope = captureOnlineKoshienScope();
    }
    const activeClub = activeClubRecord();
    applyVerifiedClubAccess(activeClub, scope.configLeagueId, accessChanged);
    scope = captureOnlineKoshienScope();
    // Keep verified membership changes even if this request predates a decision.
    if (pathway.reviewVersion !== reviewVersion) return false;
    pathway.pendingRequests = pathway.busy && activeReviewClub()
      ? previousReviews.filter(row => row.league_id === activeClub.league_id) : [];
    const [requests, pending] = await Promise.all([
      league?.listMyJoinRequests?.() || [],
      canReviewClubRequests(activeClub)
        ? league?.listPendingJoinRequests?.({ leagueId: activeClub.league_id }) || []
        : [],
    ]);
    if (!requestCurrent() || pathway.reviewVersion !== reviewVersion
        || activeClub?.league_id !== activeClubRecord()?.league_id) return false;
    if (!validClubRequestHistory(requests)
        || !validPendingClubReviews(pending, activeClub?.league_id, league?.scopedReviews)) {
      throw new Error("申請一覧を確認できませんでした。");
    }
    pathway.myRequests = requests;
    pathway.pendingRequests = pending.map((request) => ({ ...request, league_id: activeClub.league_id }));
    if (activeClub) {
      const restored = activateScopedLocalWorkspace(activeClub);
      if (restored) render();
    }
  } catch {
    if (!requestCurrent() || pathway.reviewVersion !== reviewVersion) return false;
    pathway.pendingRequests = [];
    clubPathwayState.message = "クラブ情報を取得できませんでした。再読み込みしてください。";
    clubPathwayState.messageKind = "error";
    if (renderAfter) renderClubPathways();
    return false;
  }
  if (renderAfter) renderClubPathways();
  await refreshOnlineKoshienCatalog();
  return true;
}

function hasPendingClubMembershipRequest() {
  return clubPathwayState.myRequests.some((request) => request.request_status === "pending");
}

function newClubDecisions(previous, requests, clubs) {
  const pending = new Map(previous.filter((row) => row.request_status === "pending")
    .map((row) => [row.request_id, row.league_id]));
  const memberships = new Map(clubs.map((club) => [club.league_id, club]));
  return requests.filter((row) => row.request_status !== "pending" && pending.get(row.request_id) === row.league_id)
    .map((row) => ({ row, club: memberships.get(row.league_id) }));
}

// A review may commit between the membership and history reads. Recheck once,
// only for a new approval that has not yet appeared in the membership list.
function needsClubConfirmation(previous, requests, clubs) {
  return newClubDecisions(previous, requests, clubs).some(({ row, club }) => !club && row.request_status === "approved");
}

function clubDecisionMessage(previous, firstClubMessage = "") {
  const { myClubs, myRequests } = clubPathwayState;
  const activeId = activeClubRecord()?.league_id;
  const messages = [];
  for (const { row, club } of newClubDecisions(previous, myRequests, myClubs)) {
    if (!club && row.request_status === "rejected") {
      messages.push(`「${row.league_name}」への参加申請は承認されませんでした。クラブの管理者にご確認ください。`);
    } else if (club && row.request_status === "approved") {
      const approved = `「${club.league_name}」への参加が承認されました。`;
      messages.push(club.league_id === activeId
        ? firstClubMessage || approved
        : approved + "「所属クラブを切り替える」から選べます。");
    }
  }
  return messages.join(" ");
}

function validClubMemberships(clubs) {
  return Array.isArray(clubs) && clubs.every((club) => Boolean(club?.league_id));
}

function updateClubMembershipList(pathway, clubs, userId) {
  const previous = activeClubRecord();
  pathway.myClubs = clubs;
  pathway.myClubsViewerId = userId;
  const club = activeClubRecord();
  return Boolean(previous && (previous.league_id !== club?.league_id
    || previous.membership_role !== club?.membership_role));
}

function applyVerifiedClubAccess(activeClub, configLeagueId, accessChanged) {
  // A verified loss of membership is authoritative even if secondary requests fail.
  // Do not keep the former club's event, pending requests or administrator controls.
  if (!activeClub && (onlineLeagueId || configLeagueId)) {
    globalThis.YosoRankingV1?.invalidate();
    invalidateOnlineKoshienScope({ clearWorkspace: true });
    onlineLeagueId = "";
    onlineKoshienCatalogSequence++;
    onlineKoshienCatalog = { scope: "", rows: [], busy: false, error: "", truncated: false };
    clubPathwayState.pendingRequests = [];
    clubPathwayState.renameName = null;
    clubPathwayState.renameLeagueId = "";
    onlineAuthUser = { ...onlineAuthUser, clubRole: "member", role: "member" };
    renderAccountRole(onlineAuthUser);
    render();
  } else if (activeClub && onlineAuthUser) {
    const clubRole = activeClub.membership_role === "admin" ? "co_owner" : activeClub.membership_role;
    const role = ["owner", "co_owner"].includes(clubRole) ? "admin" : "member";
    if (role !== "admin") clubPathwayState.pendingRequests = [];
    if (accessChanged || onlineAuthUser.clubRole !== (clubRole || "member") || onlineAuthUser.role !== role) {
      globalThis.YosoRankingV1?.invalidate();
      onlineAuthUser = { ...onlineAuthUser, clubRole: clubRole || "member", role };
      renderAccountRole(onlineAuthUser);
      render();
    }
  }
}

function canReviewClubRequests(club) {
  return ["owner", "co_owner", "admin"].includes(club?.membership_role);
}

function validPendingClubReviews(rows, leagueId, scoped) {
  const seen = new Set();
  return Array.isArray(rows) && rows.every(row => {
    const identity = scoped ? row?.review_key : row?.requester_id;
    if (typeof row?.request_id !== "string" || !row.request_id.trim() || seen.has(row.request_id)
        || typeof identity !== "string" || !identity.trim()
        || (row.league_id !== undefined && row.league_id !== leagueId)) return false;
    seen.add(row.request_id);
    return true;
  });
}

function validClubRequestHistory(requests) {
  return Array.isArray(requests) && requests.every((row) => row?.league_id
    && typeof row.request_id === "string" && row.request_id.trim()
    && ["approved", "rejected", "pending"].includes(row.request_status));
}

async function refreshPendingClubMembershipOnResume() {
  const user = currentAuthUser();
  const userId = String(user?.id || "");
  const now = Date.now();
  if (document.visibilityState !== "visible" || !isSupabaseAuthEnabled() || !userId
      || clubPathwayState.busy || !hasPendingClubMembershipRequest() || clubMembershipResumeRefresh
      || (lastClubMembershipResumeRefreshUserId === userId
        && now - lastClubMembershipResumeRefreshAt < CLUB_MEMBERSHIP_RESUME_MIN_INTERVAL_MS)) return false;

  const league = window.YosoDataService?.league;
  if (typeof league?.listMyClubs !== "function" || typeof league?.listMyJoinRequests !== "function") return false;

  const pathway = clubPathwayState;
  const previous = pathway.myRequests;
  const hadActiveClub = Boolean(activeClubRecord());
  const refreshRequest = {};
  pathway.refreshRequest = refreshRequest;
  let selectedClubId = activeClubRecord()?.league_id;
  const refreshCurrent = () => clubPathwayState === pathway && pathway.refreshRequest === refreshRequest
    && selectedClubId === activeClubRecord()?.league_id && String(currentAuthUser()?.id || "") === userId;
  lastClubMembershipResumeRefreshAt = now;
  lastClubMembershipResumeRefreshUserId = userId;

  const request = (async () => {
    try {
      const [membership, history] = await Promise.allSettled([
        league.listMyClubs(),
        league.listMyJoinRequests(),
      ]);
      let clubs = membership.value;
      const requests = history.value;
      if (!refreshCurrent() || pathway.busy || pathway.myRequests !== previous) return false;
      if (!validClubMemberships(clubs)) return false;
      let historyConfirmed = validClubRequestHistory(requests);
      if (historyConfirmed && needsClubConfirmation(previous, requests, clubs)) {
        let confirmed;
        try {
          confirmed = await league.listMyClubs();
        } catch {
          // Keep the first verified membership list, but defer the decision.
        }
        if (!refreshCurrent() || pathway.busy || pathway.myRequests !== previous) return false;
        historyConfirmed = validClubMemberships(confirmed);
        if (historyConfirmed) clubs = confirmed;
      }
      if (!historyConfirmed && !hadActiveClub) return false;
      const accessChanged = updateClubMembershipList(pathway, clubs, userId);
      if (!historyConfirmed) {
        // A secondary failure cannot preserve lost access or select another club.
        applyVerifiedClubAccess(clubs.find(club => club.league_id === selectedClubId), selectedClubId, accessChanged);
        return false;
      }
      pathway.myRequests = requests;
      const requestedClub = activeClubRecord() || clubs[0];
      if (!activeClubRecord() && requestedClub?.league_id) saveActiveClub(requestedClub);
      const activeClub = activeClubRecord();
      applyVerifiedClubAccess(activeClub, selectedClubId, accessChanged);
      selectedClubId = activeClub?.league_id;
      if (!refreshCurrent()) return false;

      const joinedFirstClub = !hadActiveClub && Boolean(activeClub);
      if (joinedFirstClub) {
        await loadKoshienOnlineState({ force: true });
        if (!refreshCurrent() || pathway.busy || pathway.myRequests !== requests) return false;
        pathway.message = clubDecisionMessage(previous) || `「${activeClub.league_name}」に参加中です。`;
        pathway.messageKind = "";
        render();
        return true;
      }

      const decision = clubDecisionMessage(previous);
      if (decision || !hasPendingClubMembershipRequest()) {
        pathway.message = decision || "参加申請の状況が更新されました。クラブの参加状況を確認してください。";
        pathway.messageKind = "";
      }
      renderClubPathways();
      return true;
    } catch {
      // A passive resume check must not replace the existing state with a false success or noisy offline error.
      return false;
    }
  })();

  clubMembershipResumeRefresh = request;
  try {
    return await request;
  } finally {
    if (clubMembershipResumeRefresh === request) clubMembershipResumeRefresh = null;
  }
}

async function handleClubPathwayAction(button) {
  if (clubPathwayState.busy) return;
  const action = button.dataset.clubAction;
  if (action === "show-create" || action === "show-join") {
    clubPathwayState.mode = action === "show-create" ? "create" : "join";
    clubPathwayState.message = "";
    clubPathwayState.searchResults = [];
    clubPathwayState.inviteMatch = null;
    renderClubPathways();
    return;
  }
  if (action === "copy-invite" || action === "share-invite") {
    await transferClubInvitation(action, button.dataset.clubLeagueId);
    return;
  }
  if (!isSupabaseAuthEnabled() || !currentAuthUser()) {
    setClubPathwayMessage("クラブ機能を使うにはオンラインログインが必要です。", "error");
    return;
  }

  const pathway = clubPathwayState;
  const userId = currentAuthUser()?.id;
  const isCurrent = () => pathway === clubPathwayState && userId === currentAuthUser()?.id;
  const leagueId = button.dataset.clubLeagueId;
  const fromInvitation = pathway.inviteCode && pathway.inviteMatch?.league_id === leagueId;
  if (action === "request") {
    const { status, history } = clubJoinInfo(leagueId);
    if (!userId || !leagueId || status || history
        || (!fromInvitation && !pathway.searchResults.some((club) => club.league_id === leagueId))) return;
  }

  const panel = button.closest(".club-pathway-panel");
  const submittedValues = {
    "[data-club-create-name]": panel?.querySelector("[data-club-create-name]")?.value.trim() || "",
    "[data-club-search-query]": panel?.querySelector("[data-club-search-query]")?.value.trim() || "",
    "[data-club-invite-code]": panel?.querySelector("[data-club-invite-code]")?.value.trim() || "",
    "[data-club-rename-name]": panel?.querySelector("[data-club-rename-name]")?.value.trim() || "",
  };
  const readValue = (selector) => submittedValues[selector] || "";
  const league = window.YosoDataService?.league;
  const hadActiveClub = Boolean(activeClubRecord());
  let reloadAfterClubSwitch = false;
  if (action === "lookup-invite" || action === "search") {
    pathway.inviteMatch = null;
    pathway.searchResults = [];
  }
  if (action === "lookup-invite") clubPathwayState.inviteCode = readValue("[data-club-invite-code]");
  if (action === "search") {
    clubPathwayState.searchQuery = readValue("[data-club-search-query]");
    if (clubPathwayState.searchQuery.length < 2) {
      clubPathwayState.message = "クラブ名は2文字以上で入力してください。";
      clubPathwayState.messageKind = "error";
      renderClubPathways();
      return;
    }
  }
  if (action === "rename") {
    clubPathwayState.renameLeagueId = String(activeClubRecord()?.league_id || "");
    clubPathwayState.renameName = readValue("[data-club-rename-name]");
  }
  let scope = captureOnlineKoshienScope();
  const actionCurrent = () => isCurrent() && isOnlineKoshienScopeCurrent(scope);
  clubPathwayState.busy = true;
  renderClubPathways();
  try {
    if (action === "switch-club") {
      const targetLeagueId = String(button.dataset.clubLeagueId || "");
      const targetClub = clubPathwayState.myClubs.find((club) => String(club.league_id) === targetLeagueId);
      if (!targetClub) throw new Error("切り替え先のクラブを確認できませんでした。最新状態を読み直してください。");
      if (String(activeClubRecord()?.league_id || "") === targetLeagueId) return;
      stageLocalWorkspaceForClubSwitch();
      saveActiveClub(targetClub);
      clubPathwayState.message = `「${targetClub.league_name}」へ切り替えています。`;
      reloadAfterClubSwitch = true;
    } else if (action === "refresh-membership" && leagueId) {
      await reconcileClubJoin(leagueId, isCurrent);
      return;
    } else if (action === "refresh-membership") {
      const previous = pathway.myRequests;
      const refreshed = await refreshClubPathwayData({ renderAfter: false });
      if (!isCurrent()) return;
      if (!refreshed) throw new Error(clubPathwayState.message || "クラブ情報を取得できませんでした。");
      if (needsClubConfirmation(previous, pathway.myRequests, pathway.myClubs)) {
        const confirmed = await refreshClubPathwayData({ renderAfter: false });
        if (!isCurrent()) return;
        if (!confirmed) throw new Error("所属を確認できませんでした。再読み込みして参加状況を確認してください。");
      }
      const activeClub = activeClubRecord();
      const joinedFirstClub = !hadActiveClub && Boolean(activeClub);
      if (joinedFirstClub) await loadKoshienOnlineState({ force: true });
      if (!isCurrent()) return;
      const welcome = joinedFirstClub ? `「${activeClub.league_name}」に参加しました。受付中の大会を確認できます。` : "";
      pathway.message = clubDecisionMessage(previous, welcome) || (hasPendingClubMembershipRequest()
        ? "参加申請はOwnerの承認待ちです。承認後にもう一度更新してください。"
        : "クラブの参加状態を更新しました。");
    } else if (action === "create") {
      const club = await league?.createClub?.({ name: readValue("[data-club-create-name]") });
      if (!actionCurrent()) return;
      if (!club?.league_id) throw new Error("クラブを作成できませんでした。");
      saveActiveClub(club);
      scope = captureOnlineKoshienScope();
      clubPathwayState.mode = "";
      clubPathwayState.message = `「${club.league_name}」を作成しました。`;
    } else if (action === "search") {
      const response = await league?.searchClubs?.({ query: readValue("[data-club-search-query]") }) || [];
      if (!actionCurrent()) return;
      pathway.searchResults = response;
      clubPathwayState.message = clubPathwayState.searchResults.length ? "" : "一致するクラブが見つかりませんでした。";
    } else if (action === "lookup-invite") {
      const response = await league?.lookupClubInvite?.({ inviteCode: readValue("[data-club-invite-code]") });
      if (!actionCurrent()) return;
      pathway.inviteMatch = response;
      clubPathwayState.message = clubPathwayState.inviteMatch ? "" : "有効な招待コードが見つかりませんでした。";
    } else if (action === "request") {
      let result;
      try {
        result = await league?.requestJoin?.({ leagueId });
      } catch {
        // A lost response can follow a successful insert. Never retry the write here.
        result = null;
      }
      if (!actionCurrent()) return;
      if (typeof result?.request_id !== "string" || !result.request_id.trim() || result.request_status !== "pending") {
        await reconcileClubJoin(leagueId, isCurrent);
        return;
      }
      if (fromInvitation) {
        consumeClubInvitation(pathway.inviteCode);
        pathway.inviteCode = "";
        pathway.inviteMatch = null;
      }
      pathway.mode = "";
      pathway.message = result.league_name ? `「${result.league_name}」へ参加申請しました。` : "参加申請しました。";
    } else if (action === "review") {
      const club = activeClubRecord();
      const requestId = button.dataset.clubRequestId;
      const pending = activeClubReviews().find((item) => item.request_id === requestId);
      const scoped = league?.scopedReviews === true;
      const approved = button.dataset.clubApprove === "true";
      const identity = scoped ? pending?.review_key : pending?.requester_id;
      if (!requestId || !identity || !["true", "false"].includes(button.dataset.clubApprove)
          || (scoped && (typeof pending.reviewable !== "boolean" || (approved && !pending.reviewable)))) {
        throw new Error("承認対象を確認できません。再読み込みしてください。");
      }
      const args = { requestId, approve: approved };
      if (scoped) Object.assign(args, { leagueId: club.league_id, reviewKey: identity });
      let result;
      try {
        result = await league?.reviewJoinRequest?.(args);
      } catch {
        // The decision may have committed before the response was lost.
        result = null;
      }
      const sameReview = item => item.league_id === club.league_id && item.request_id === requestId
        && (scoped ? item.review_key : item.requester_id) === identity;
      // The completed row may already be gone. A rotated key must never match.
      const reviewCurrent = () => actionCurrent() && activeReviewClub()?.league_id === club.league_id
        && !activeClubReviews().some(item => item.request_id === requestId && !sameReview(item));
      if (!reviewCurrent()) return;
      let record;
      if (scoped && result == null && typeof league.reviewJoinRequest === "function") {
        try {
          record = await league.reviewRecord?.({ leagueId: club.league_id, requestId });
        } catch {
          // The read itself may be unavailable. Keep the reload guidance.
        }
        if (!reviewCurrent()) return;
      }
      // Retire the exact row even when a concurrent refresh replaced its object.
      pathway.reviewVersion = (pathway.reviewVersion || 0) + 1;
      pathway.pendingRequests = pathway.pendingRequests.filter(item => !sameReview(item));
      if (!result || !sameReview(result) || result.request_status !== (approved ? "approved" : "rejected")) {
        if (record?.request_id === requestId && record.league_id === club.league_id
            && ["approved", "rejected"].includes(record.status)) {
          pathway.message = record.status === "approved" ? "現在の審査記録は承認です。" : "現在の審査記録は拒否です。";
          pathway.messageKind = "";
          return;
        }
        throw new Error("審査結果を確認できませんでした。再読み込みして申請状況を確認してください。");
      }
      clubPathwayState.message = approved ? "加入申請を承認しました。" : "加入申請を拒否しました。";
    } else if (action === "rename") {
      const activeClub = activeClubRecord();
      const club = await league?.renameClub?.({
        leagueId: activeClub?.league_id,
        name: readValue("[data-club-rename-name]"),
      });
      if (!actionCurrent()) return;
      if (!club?.league_id || String(club.league_id) !== scope.leagueId) throw new Error("クラブ名を変更できませんでした。");
      saveActiveClub(club);
      scope = captureOnlineKoshienScope();
      clubPathwayState.renameLeagueId = String(club.league_id);
      clubPathwayState.renameName = club.league_name;
      clubPathwayState.message = "「" + club.league_name + "」に変更しました。";
    } else if (action === "delete") {
      const activeClub = activeClubRecord();
      const confirmationName = window.prompt("削除するクラブ名を入力してください。大会・予想を含むクラブデータも削除されます。", activeClub?.league_name || "");
      if (confirmationName === null) return;
      globalThis.YosoRankingV1?.invalidate();
      await league?.deleteClub?.({ leagueId: activeClub?.league_id, confirmationName });
      if (!actionCurrent()) return;
      onlineLeagueId = "";
      onlineKoshienEventId = "";
      invalidateOnlineKoshienScope({ clearWorkspace: true });
      window.YosoSupabase?.saveConfig?.({ activeLeagueId: "", inviteCode: "", leagueName: state.leagueName });
      scope = captureOnlineKoshienScope();
      clubPathwayState.message = "クラブを削除しました。";
    }
    clubPathwayState.messageKind = "";
    if (!["refresh-membership", "switch-club"].includes(action)) await refreshClubPathwayData({ renderAfter: false });
    if (action === "create" && actionCurrent()) await loadKoshienOnlineState({ force: true });
  } catch (error) {
    if (!actionCurrent()) return;
    clubPathwayState.message = error?.message || "クラブ操作に失敗しました。";
    clubPathwayState.messageKind = "error";
  } finally {
    if (clubPathwayState === pathway) {
      clubPathwayState.busy = false;
      if (reloadAfterClubSwitch) window.location.reload();
      else render();
    }
  }
}

function onlineKoshienCatalogScope() {
  const userId = String(currentAuthUser()?.id || "");
  const leagueId = String(onlineLeagueId || "");
  if (!isSupabaseAuthEnabled() || !userId || !leagueId
    || !window.YosoDataService?.shouldAutoSaveKoshien?.()) return "";
  return JSON.stringify([userId, leagueId]);
}

async function refreshOnlineKoshienCatalog({ renderAfter = true } = {}) {
  const scope = onlineKoshienCatalogScope();
  const request = ++onlineKoshienCatalogSequence;
  if (!scope || typeof window.YosoDataService?.koshien?.listEvents !== "function") {
    onlineKoshienCatalog = { scope: "", rows: [], busy: false, error: "", truncated: false };
    if (renderAfter) { renderOnlineKoshienCatalog(); renderDashboard(); renderRankingEventOptions(); }
    return null;
  }
  const [userId, leagueId] = JSON.parse(scope);
  onlineKoshienCatalog = {
    scope,
    rows: onlineKoshienCatalog.scope === scope ? onlineKoshienCatalog.rows : [],
    busy: true,
    error: "",
    truncated: false,
  };
  if (renderAfter) { renderOnlineKoshienCatalog(); renderDashboard(); renderRankingEventOptions(); }
  try {
    const result = await window.YosoDataService.koshien.listEvents({ leagueId });
    if (request !== onlineKoshienCatalogSequence || onlineKoshienCatalogScope() !== scope) return null;
    if (result?.leagueId !== leagueId || result?.userId !== userId || !Array.isArray(result.events)
      || result.events.some((row) => String(row.league_id) !== leagueId || row.preset_type !== "koshien")) {
      throw new Error("大会一覧の所属先を確認できませんでした。");
    }
    onlineKoshienCatalog = {
      scope,
      rows: result.events,
      busy: false,
      error: "",
      truncated: Boolean(result.truncated),
    };
    if (renderAfter) { renderOnlineKoshienCatalog(); renderDashboard(); renderRankingEventOptions(); }
    return result;
  } catch (error) {
    if (request !== onlineKoshienCatalogSequence || onlineKoshienCatalogScope() !== scope) return null;
    onlineKoshienCatalog = {
      scope,
      rows: [],
      busy: false,
      error: error?.message || "大会一覧を取得できませんでした。",
      truncated: false,
    };
    if (renderAfter) { renderOnlineKoshienCatalog(); renderDashboard(); renderRankingEventOptions(); }
    return null;
  }
}

function onlineKoshienCatalogView() {
  const scope = onlineKoshienCatalogScope();
  if (!scope || onlineKoshienCatalog.scope !== scope) {
    return { rows: [], busy: true, error: "", truncated: false };
  }
  return onlineKoshienCatalog;
}

function onlineKoshienStatusLabel(status) {
  if (status === "draft") return "準備中";
  if (status === "open") return "予想受付中";
  if (status === "resultWait") return "結果待ち";
  if (status === "finalized") return "結果確定";
  return "アーカイブ";
}

function onlineKoshienCatalogCardMarkup(row) {
  const selected = String(row.id) === String(loadedKoshienOnlineEventId)
    && String(row.id) === String(state.activeEventId);
  const busy = onlineKoshienSelectionBusy === String(row.id);
  return `
    <article class="tournament-card" data-online-catalog-event="${escapeAttr(row.id)}">
      <div class="tournament-main">
        <span class="sport-icon" aria-hidden="true">⚾</span>
        <div>
          <span class="match-kicker">野球 / ${escapeHtml(onlineKoshienStatusLabel(row.status))}</span>
          <strong>${escapeHtml(row.name || "甲子園大会")}</strong>
          <small>${row.prediction_deadline ? `締切 ${escapeHtml(formatDeadline(row.prediction_deadline))}` : "締切未設定"}</small>
        </div>
      </div>
      <div class="tournament-actions">
        <button class="${selected ? "ghost-button" : "primary-button"} small-button" type="button" data-online-catalog-select="${escapeAttr(row.id)}" ${busy ? "disabled" : ""}>${busy ? "読込中…" : selected ? "再読込" : "この大会を開く"}</button>
      </div>
    </article>`;
}

function onlineKoshienCatalogMarkup() {
  const view = onlineKoshienCatalogView();
  const rows = view.rows.filter((row) => row.status !== "archive");
  const notices = [
    view.busy ? '<p class="field-note" role="status">クラブの大会一覧を更新しています…</p>' : "",
    view.error ? `<p class="auth-message is-error" role="status">${escapeHtml(view.error)}</p>` : "",
    view.truncated ? '<p class="field-note">最新100件を表示しています。</p>' : "",
  ].join("");
  if (!rows.length) {
    if (view.busy) return `${notices}${onlineTournamentLoadMarkup({
      status: "loading", reason: "", clubName: activeClubRecord()?.league_name || state.leagueName,
    })}`;
    if (view.error) {
      const active = String(state.event?.id || "") === String(loadedKoshienOnlineEventId || "")
        && baseTemplateId(state.event?.templateId) === "koshien"
        ? onlineKoshienCatalogCardMarkup({
          id: state.event.id,
          name: state.event.name,
          status: state.event.status,
          prediction_deadline: state.event.deadline,
        })
        : "";
      return `${notices}${active}<button class="ghost-button small-button" type="button" data-online-catalog-refresh>大会一覧を再確認</button>`;
    }
    return onlineTournamentLoadMarkup({
      status: "empty", reason: "koshien event is not found", clubName: activeClubRecord()?.league_name || state.leagueName,
    });
  }
  return `${notices}${rows.map(onlineKoshienCatalogCardMarkup).join("")}`;
}

async function selectOnlineKoshienCatalogEvent(eventId) {
  const id = String(eventId || "").trim();
  const scope = onlineKoshienCatalogScope();
  const row = scope && onlineKoshienCatalog.scope === scope
    ? onlineKoshienCatalog.rows.find((item) => String(item.id) === id)
    : null;
  if (!id || !row || pendingKoshienLoadPromise || onlineKoshienSelectionBusy) return false;
  const request = { id, scope };
  const requestIsCurrent = () => onlineKoshienSelectionRequest === request
    && onlineKoshienCatalogScope() === scope;
  onlineKoshienSelectionRequest = request;
  onlineKoshienSelectionBusy = id;
  renderDashboard();
  try {
    const snapshot = await loadKoshienOnlineState({
      force: true,
      exactEventId: id,
      expectedLeagueId: String(onlineLeagueId || ""),
    });
    if (!requestIsCurrent()) return false;
    if (!snapshot?.ok || String(snapshot.event?.id || "") !== id
      || String(state.activeEventId || "") !== id) {
      throw new Error("選択した大会を読み込めませんでした。大会一覧を更新してください。");
    }
    return true;
  } catch (error) {
    if (!requestIsCurrent()) return false;
    window.alert(error?.message || "大会を読み込めませんでした。");
    await refreshOnlineKoshienCatalog({ renderAfter: false });
    return false;
  } finally {
    if (onlineKoshienSelectionRequest === request) {
      onlineKoshienSelectionRequest = null;
      onlineKoshienSelectionBusy = "";
      if (onlineKoshienCatalogScope() === scope) renderDashboard();
    }
  }
}

function onlineTournamentLoadView() {
  if (!isSupabaseAuthEnabled() || !currentAuthUser()) return null;
  if (typeof scopedLocalWorkspaceReady === "function" && scopedLocalWorkspaceReady()
    && state.event?.id && baseTemplateId(state.event.templateId) !== "koshien") return null;
  const activeClub = activeClubRecord();
  const status = onlineKoshienLoadState.status === "idle" ? "loading" : onlineKoshienLoadState.status;
  return {
    status,
    reason: onlineKoshienLoadState.reason,
    clubName: activeClub?.league_name || state.leagueName || "参加中のクラブ",
  };
}

function onlineTournamentLoadMarkup(view, { compact = false } = {}) {
  const descriptions = {
    loading: {
      kicker: "大会を確認中",
      title: "オンライン大会を読み込んでいます",
      detail: "クラブに登録された大会を確認しています。",
    },
    empty: {
      kicker: "大会未登録",
      title: "受付中の大会はまだありません",
      detail: "クラブの大会が準備されると、ここに表示されます。",
    },
    unavailable: {
      kicker: "確認が必要",
      title: view.reason === "league is not ready" ? "参加クラブを確認できません" : "大会情報を取得できません",
      detail: view.reason === "Supabase session is not ready"
        ? "ログイン状態を確認して、もう一度お試しください。"
        : "クラブの選択状態を確認して、もう一度お試しください。",
    },
    error: {
      kicker: "通信エラー",
      title: "大会情報を取得できませんでした",
      detail: "通信環境を確認して再試行してください。端末内の別大会は表示していません。",
    },
  };
  const content = descriptions[view.status] || descriptions.loading;
  const retry = view.status === "loading" ? "" : `
    <button class="ghost-button small-button" type="button" data-online-tournament-retry>再確認</button>`;
  return `
    <article class="tournament-card online-tournament-state ${compact ? "is-compact" : ""}" data-online-tournament-state="${escapeAttr(view.status)}" aria-live="polite">
      <div class="tournament-main">
        <span class="sport-icon" aria-hidden="true">◎</span>
        <div>
          <span class="match-kicker">${escapeHtml(content.kicker)} / ${escapeHtml(view.clubName)}</span>
          <strong>${escapeHtml(content.title)}</strong>
          <small>${escapeHtml(content.detail)}</small>
        </div>
      </div>
      ${retry ? `<div class="tournament-actions">${retry}</div>` : ""}
    </article>`;
}

function renderOnlineTournamentLoadSurfaces() {
  renderRankingEventOptions();
  renderDashboard();
  renderActiveTournaments();
  renderActiveEventManager();
}

function renderDashboard() {
  const participant = currentParticipantName();
  const onlineLoadView = onlineTournamentLoadView();
  if (onlineLoadView && onlineLoadView.status !== "ready") {
    if (els.homeClubLine) els.homeClubLine.textContent = `${onlineLoadView.clubName} / オンライン`;
    if (els.homeParticipantName) els.homeParticipantName.textContent = participant;
    if (els.homeOpenCount) els.homeOpenCount.textContent = "—";
    if (els.homeMissingTournamentCount) els.homeMissingTournamentCount.textContent = "—";
    if (els.homeTotalScore) els.homeTotalScore.textContent = "—";
    if (els.homeReadinessPanel) {
      els.homeReadinessPanel.hidden = true;
      els.homeReadinessPanel.innerHTML = "";
    }
    if (els.homeTournamentCards) els.homeTournamentCards.innerHTML = onlineTournamentLoadMarkup(onlineLoadView);
    return;
  }
  const scores = calculateScores();
  const viewerId = onlineLoadView ? currentAuthUser()?.id : "";
  const myScore = scores.find(row => viewerId ? row.profileId === viewerId : row.name === participant)?.score;
  const onlineCatalogMode = Boolean(onlineLoadView?.status === "ready");
  const catalogView = onlineCatalogMode ? onlineKoshienCatalogView() : null;
  const catalogRows = catalogView?.rows.filter((row) => row.status !== "archive") || [];
  const activeOnlineEvent = onlineCatalogMode && String(state.event?.id || "") === String(loadedKoshienOnlineEventId)
    ? state.event
    : null;
  const openEvents = onlineCatalogMode
    ? (activeOnlineEvent?.status === "open" ? [activeOnlineEvent] : [])
    : eventsByStatus("open");
  const missingTournamentCount = openEvents.filter((event) => missingPredictionCountForEvent(event, participant) > 0).length;
  const approvalRequired = requiredApprovalCount();

  if (els.homeClubLine) els.homeClubLine.textContent = `${state.leagueName} / ${state.participants.length}人参加中`;
  if (els.homeParticipantName) els.homeParticipantName.textContent = participant;
  if (els.homeOpenCount) els.homeOpenCount.textContent = onlineCatalogMode
    ? catalogRows.filter((row) => row.status === "open").length
    : openEvents.length;
  if (els.homeMissingTournamentCount) els.homeMissingTournamentCount.textContent = missingTournamentCount;
  if (els.homeTotalScore) els.homeTotalScore.textContent = !rankingEventReady() || myScore == null ? "—" : formatScore(myScore);
  if (els.approvalRuleText) els.approvalRuleText.textContent = `結果確定には${approvalRequired}人の承認が必要`;
  if (els.homeReadinessPanel) els.homeReadinessPanel.hidden = false;
  if (els.homeTournamentHeading) els.homeTournamentHeading.textContent = onlineCatalogMode ? "クラブの大会" : "受付中の大会";
  renderHomeReadinessPanel({ participant, missingTournamentCount, openEvents });
  renderApprovalPolicy();

  if (!els.homeTournamentCards) return;
  if (onlineCatalogMode) {
    els.homeTournamentCards.innerHTML = onlineKoshienCatalogMarkup();
    return;
  }
  els.homeTournamentCards.innerHTML = openEvents.length
    ? openEvents.map((event) => {
      const missingCount = missingPredictionCountForEvent(event, participant);
      return tournamentCardMarkup(event, {
        status: "予想受付中",
        statusClass: "open",
        actionLabel: "YOSO",
        missingCount,
        showDeadline: true,
      });
    }).join("")
    : emptyTournamentMarkup("受付中の大会はありません");
}

function renderHomeReadinessPanel({ participant, missingTournamentCount, openEvents }) {
  if (!els.homeReadinessPanel) return;
  const activeEvent = openEvents[0] || state.event;
  if (!activeEvent?.id) {
    els.homeReadinessPanel.innerHTML = '<article class="readiness-card"><div><strong>オンライン大会未選択</strong><small>大会一覧から選択してください。</small></div><a class="primary-link" href="#settings">大会一覧へ</a></article>';
    return;
  }
  els.homeReadinessPanel.innerHTML = `
    <article class="readiness-card primary-readiness">
      <div>
        <span class="match-kicker">次の操作</span>
        <strong>${missingTournamentCount > 0 ? "未入力のYOSOがあります" : "入力はひとまず完了"}</strong>
        <small>${escapeHtml(participant)} / ${escapeHtml(activeEvent?.name || "大会未設定")}</small>
      </div>
      <a class="primary-link" href="${missingTournamentCount > 0 ? "#prediction" : "#ranking"}">${missingTournamentCount > 0 ? "YOSOへ" : "ランキングへ"}</a>
    </article>
  `;
}

const koshienRuleGuideSheets = [
  { id: "phase1", label: "フェーズ1", src: "./assets/koshien-rule-guides/phase1.jpg", alt: "フェーズ1ルールガイド" },
  { id: "phase2", label: "フェーズ2", src: "./assets/koshien-rule-guides/phase2.jpg", alt: "フェーズ2ルールガイド" },
  { id: "phase3", label: "フェーズ3", src: "./assets/koshien-rule-guides/phase3.jpg", alt: "フェーズ3ルールガイド" },
  { id: "special", label: "特別ルール", src: "./assets/koshien-rule-guides/special.jpg", alt: "特別ルールガイド" },
  { id: "summary", label: "サマリー", src: "./assets/koshien-rule-guides/summary.jpg", alt: "ルールシミュレーション結果サマリー" },
];

function koshienRuleGuideMarkup({ event = state.event, compact = false, summaryLabel = "ルールガイド" } = {}) {
  if (baseTemplateId(event?.templateId) !== "koshien") return "";
  return `
    <details class="rule-guide-panel ${compact ? "is-compact" : ""}">
      <summary>
        <span>${escapeHtml(summaryLabel)}</span>
        <strong>${escapeHtml(event?.name || "YOSO 夏の甲子園2026")}</strong>
      </summary>
      <div class="rule-guide-grid">
        ${koshienRuleGuideSheets.map((sheet) => `
          <figure class="rule-guide-sheet">
            <a href="${escapeAttr(sheet.src)}" target="_blank" rel="noopener">
              <img src="${escapeAttr(sheet.src)}" width="960" height="1280" loading="lazy" alt="${escapeAttr(sheet.alt)}" />
            </a>
            <figcaption>${escapeHtml(sheet.label)}</figcaption>
          </figure>
        `).join("")}
      </div>
    </details>
  `;
}

function renderActiveTournaments() {
  if (!els.activeTournamentCards) return;
  const onlineLoadView = onlineTournamentLoadView();
  if (onlineLoadView && onlineLoadView.status !== "ready") {
    els.activeTournamentCards.innerHTML = onlineTournamentLoadMarkup(onlineLoadView);
    return;
  }
  const activeEvents = eventsByStatus("open", "resultWait", "finalized");
  els.activeTournamentCards.innerHTML = activeEvents.length
    ? activeEvents.map((event) => ["resultWait", "finalized"].includes(event.status)
      ? resultWaitCardMarkup(event)
      : tournamentCardMarkup(event, {
        status: "予想受付中",
        statusClass: "open",
        actionLabel: "YOSO",
        missingCount: missingPredictionCountForEvent(event, currentParticipantName()),
        showDeadline: true,
        showManageActions: true,
      })).join("")
    : emptyTournamentMarkup("開催中の大会はありません");
}

function renderActiveEventManager() {
  if (!els.activeEventManager) return;
  const managerSection = els.activeEventManager.closest?.(".active-event-manager-section");
  const onlineLoadView = onlineTournamentLoadView();
  if (onlineLoadView && onlineLoadView.status !== "ready") {
    if (managerSection) managerSection.hidden = true;
    els.activeEventManager.innerHTML = "";
    return;
  }
  if (managerSection) managerSection.hidden = false;
  const event = state.event;
  if (!event?.id) {
    els.activeEventManager.innerHTML = emptyTournamentMarkup("管理する大会がありません");
    return;
  }
  ensureResultFlow();
  const template = templates[event.templateId] || {};
  const base = baseTemplateId(event.templateId);
  const isAdmin = isCurrentUserAdmin();
  const finalized = isResultFinalized(event);
  const canEditSettings = isAdmin && !finalized;
  const canEditResults = isAdmin && !finalized;
  const onlineKoshien = isSupabaseAuthEnabled() && base === "koshien";
  const availableStatuses = onlineKoshien
    ? (event.status === "finalized" && finalized ? ["archive"] : [])
    : ["open", "resultWait", "archive"];
  const statusActions = availableStatuses.map((status) => `
    <button type="button" class="${event.status === status ? "is-active" : ""}" data-event-status="${escapeAttr(status)}" data-event-id="${escapeAttr(event.id)}" ${isAdmin ? "" : "disabled"}>${escapeHtml(statusLabel(status))}</button>
  `).join("");

  els.activeEventManager.innerHTML = `
    <div class="active-manager-shell">
      <div class="active-manager-summary">
        <div>
          <span class="match-kicker">${escapeHtml(sportMeta(event.templateId).label)} / ${escapeHtml(template.name || "ルール")}</span>
          <h3>${escapeHtml(event.name)}</h3>
          <p>${base === "koshien" ? "出場校、勝ち上がり、決勝スコア結果はここで管理します。YOSOタブには予想入力だけを表示します。" : "大会の状態を管理します。詳細入力は各プリセットの管理UIに合わせて順次整えます。"}</p>
        </div>
        <span class="status-label ${finalized ? "open" : "pending"}">${escapeHtml(isResultFinalized(event) ? "結果確定" : statusLabel(event.status))}</span>
      </div>
      <div class="form-grid active-manager-fields">
        <label class="field"><span>大会名</span><input data-manage-event-name value="${escapeAttr(event.name)}" ${canEditSettings ? "" : "disabled"}></label>
        <label class="field"><span>締切（端末の時刻）</span><input data-manage-event-deadline type="datetime-local" value="${escapeAttr(deadlineInputValue(event.deadline))}" ${canEditSettings ? "" : "disabled"}></label>
      </div>
      <div class="approval-segment active-manager-status" aria-label="大会状態">
        ${statusActions}
        ${ONLINE_DRAFT_RELEASED && onlineKoshien && event.status === "draft" && isAdmin
          ? `<button type="button" class="primary-button" data-koshien-open-draft="${escapeAttr(event.id)}" ${event.config?.startRoundsConfirmed === true && event.config?.teams?.length === 49 ? "" : "disabled"}>受付開始</button>`
          : ""}
      </div>
      ${onlineKoshien && event.status === "draft" ? '<p class="helper-text">公式代表校49校と開始ラウンドを確定後に受付を開始してください。締切・年度は作成時の正式データを使用します。</p>' : ""}
      ${base === "koshien" ? renderKoshienManagerPanel({ canEditSettings, canEditResults }) : renderGenericManagerPanel(base)}
    </div>
  `;
  bindActiveEventManagerInputs();
}

function renderGenericManagerPanel(base) {
  return `
    <div class="entry-block">
      <h3>管理メモ</h3>
      <p class="helper-text">${escapeHtml(base === "worldCup" ? "W杯プリセットは専用フェーズUIで管理中です。" : "このプリセットの詳細管理UIは、必要になったタイミングで大会編集へ移します。")}</p>
    </div>
  `;
}

function koshienLaterPreviewLauncher() {
  if (!isPlatformAdmin()) return "";
  const previews = [
    ["phase2", "フェーズ2ドラフト"],
    ["revenge", "リベンジカード"],
    ["zombie", "ゾンビモード"],
    ["phase3", "フェーズ3"],
    ["results", "最終結果"],
  ];
  return `
    <div class="entry-block koshien-preview-launcher">
      <div class="block-head">
        <div>
          <h3>甲子園後半フェーズUIプレビュー</h3>
          <p class="helper-text">管理者専用。固定ダミーデータでスマートフォンUIを確認します。本番データや大会状態は変更しません。</p>
        </div>
      </div>
      <div class="koshien-preview-launch-actions">
        ${previews.map(([id, label]) => `<button class="ghost-button" type="button" data-koshien-preview-open="${id}">${label}</button>`).join("")}
      </div>
    </div>`;
}

function openKoshienLaterPreview(screenId = "phase2") {
  if (!isPlatformAdmin()) return;
  const preview = window.YosoKoshienLaterPhasePreview;
  if (!preview || !els.koshienLaterPreviewDialog || !els.koshienLaterPreviewRoot) return;
  koshienLaterPreviewState = preview.createState();
  preview.selectScreen(koshienLaterPreviewState, screenId);
  renderKoshienLaterPreview();
  if (els.koshienLaterPreviewDialog.showModal) els.koshienLaterPreviewDialog.showModal();
  else els.koshienLaterPreviewDialog.setAttribute("open", "");
}

function renderKoshienLaterPreview() {
  if (!isPlatformAdmin()) {
    closeKoshienLaterPreview();
    return;
  }
  const preview = window.YosoKoshienLaterPhasePreview;
  if (!preview || !koshienLaterPreviewState || !els.koshienLaterPreviewRoot) return;
  els.koshienLaterPreviewRoot.innerHTML = preview.renderMarkup(koshienLaterPreviewState);
  bindKoshienLaterPreview();
}

function setKoshienLaterPreviewValue(path, value) {
  if (!isPlatformAdmin()) return;
  const [group, key] = path.split(".");
  if (!koshienLaterPreviewState?.[group] || !key) return;
  koshienLaterPreviewState[group][key] = value;
  koshienLaterPreviewState.message = "";
  koshienLaterPreviewState.messageKind = "";
}

function bindKoshienLaterPreview() {
  if (!isPlatformAdmin()) {
    closeKoshienLaterPreview();
    return;
  }
  const root = els.koshienLaterPreviewRoot;
  const preview = window.YosoKoshienLaterPhasePreview;
  if (!root || !preview || !koshienLaterPreviewState) return;
  const guardPlatformAdmin = (handler) => (...args) => {
    if (!isPlatformAdmin()) {
      closeKoshienLaterPreview();
      return;
    }
    handler(...args);
  };
  root.querySelectorAll("[data-koshien-preview-screen]").forEach((button) => {
    button.addEventListener("click", guardPlatformAdmin(() => {
      preview.selectScreen(koshienLaterPreviewState, button.dataset.koshienPreviewScreen);
      renderKoshienLaterPreview();
    }));
  });
  root.querySelectorAll("[data-koshien-preview-value]").forEach((input) => {
    const update = guardPlatformAdmin(() => setKoshienLaterPreviewValue(input.dataset.koshienPreviewValue, input.value));
    input.addEventListener("input", update);
    input.addEventListener("change", update);
  });
  root.querySelectorAll("[data-koshien-preview-save]").forEach((button) => {
    button.addEventListener("click", guardPlatformAdmin(() => {
      try {
        const kind = button.dataset.koshienPreviewSave;
        if (kind === "phase3") {
          const { scoreA, scoreB } = koshienLaterPreviewState.phase3;
          const validation = window.YosoKoshienLaterPhases.validateFinalScore(scoreA, scoreB);
          if (!validation.ok) throw new Error(validation.message);
        }
        preview.requestSave(koshienLaterPreviewState, kind);
      } catch (error) {
        koshienLaterPreviewState.message = error?.message || "入力内容を確認してください。";
        koshienLaterPreviewState.messageKind = "error";
      }
      renderKoshienLaterPreview();
    }));
  });
  root.querySelector("[data-koshien-preview-confirm]")?.addEventListener("click", guardPlatformAdmin(() => {
    preview.confirmSave(koshienLaterPreviewState);
    renderKoshienLaterPreview();
  }));
  root.querySelector("[data-koshien-preview-cancel]")?.addEventListener("click", guardPlatformAdmin(() => {
    koshienLaterPreviewState.pendingAction = null;
    renderKoshienLaterPreview();
  }));
  root.querySelector("[data-koshien-preview-reset]")?.addEventListener("click", guardPlatformAdmin(() => {
    const screenId = koshienLaterPreviewState.activeScreen;
    koshienLaterPreviewState = preview.createState();
    preview.selectScreen(koshienLaterPreviewState, screenId);
    renderKoshienLaterPreview();
  }));
  root.querySelectorAll("[data-koshien-preview-detail]").forEach((button) => {
    button.addEventListener("click", guardPlatformAdmin(() => {
      koshienLaterPreviewState.detailPlayerId = button.dataset.koshienPreviewDetail;
      renderKoshienLaterPreview();
    }));
  });
  root.querySelector("[data-koshien-preview-detail-close]")?.addEventListener("click", guardPlatformAdmin(() => {
    koshienLaterPreviewState.detailPlayerId = "";
    renderKoshienLaterPreview();
  }));
}

function closeKoshienLaterPreview() {
  if (els.koshienLaterPreviewDialog?.open) els.koshienLaterPreviewDialog.close();
  koshienLaterPreviewState = null;
  if (els.koshienLaterPreviewRoot) els.koshienLaterPreviewRoot.innerHTML = "";
}

function renderKoshienManagerPanel({ canEditSettings, canEditResults }) {
  normalizeKoshienEvent(state.event);
  const teams = getTeams();
  const disabledResults = canEditResults ? "" : "disabled";
  return `
    <div class="active-manager-note ${canEditResults ? "" : "is-disabled"}">
      <strong>${canEditResults ? "管理者入力できます" : "結果入力はロック中"}</strong>
      <span>${canEditResults ? "勝ち上がりと決勝スコア結果を入力できます。入力後に結果を提出してください。" : "管理者権限、または確定状態を確認してください。"}</span>
    </div>
    ${resultFlowPanel()}
    ${koshienLaterPreviewLauncher()}
    ${koshienLaterAdminControls(canEditResults)}
    ${koshienMatchResultEditor(teams, disabledResults)}
    <div class="entry-block koshien-results">
      <div class="block-head">
        <div>
          <h3>勝ち上がり結果</h3>
          <p class="helper-text">各校の最終到達段階を入力します。優勝校は「優勝」、準優勝校は「決勝」です。</p>
        </div>
      </div>
      <div class="form-grid">
        <label class="field"><span>決勝 優勝校</span><select data-koshien-final-score-result="champion" ${disabledResults}>${optionList(teams, state.event.results.finalScore?.champion)}</select></label>
        <label class="field"><span>決勝 準優勝校</span><select data-koshien-final-score-result="runnerUp" ${disabledResults}>${optionList(teams, state.event.results.finalScore?.runnerUp)}</select></label>
        <label class="field"><span>優勝校得点</span><input data-koshien-final-score-result="championScore" type="number" min="0" step="1" value="${escapeAttr(state.event.results.finalScore?.championScore)}" ${disabledResults}></label>
        <label class="field"><span>準優勝校得点</span><input data-koshien-final-score-result="runnerUpScore" type="number" min="0" step="1" value="${escapeAttr(state.event.results.finalScore?.runnerUpScore)}" ${disabledResults}></label>
      </div>
      <div class="koshien-result-list">
        ${teams.map((team) => `
          <div class="draft-row koshien-result-row">
            <span class="pill">${escapeHtml(team)}</span>
            <select data-koshien-finish="${escapeAttr(team)}" ${disabledResults}>${optionList(["", ...koshienOfficialStageOptions.map((stage) => stage.value)], state.event.results.finishes[team])}</select>
            <span class="sub-label">${labelForOption(state.event.results.finishes[team])}</span>
          </div>
        `).join("")}
      </div>
    </div>
    <details class="manager-details">
      <summary>49代表校を編集</summary>
      ${editableTeamsBlock("49代表校", teams)}
      ${koshienTeamMetaEditor(teams, canEditSettings)}
    </details>
  `;
}

function koshienJapanDateTimeParts(value = Date.now()) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat("ja-JP", {
    timeZone: "Asia/Tokyo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  return Object.fromEntries(parts.map((part) => [part.type, part.value]));
}

function koshienLocalDateTime(offsetMs = 0, value = Date.now()) {
  const parts = koshienJapanDateTimeParts(new Date(value).getTime() + offsetMs);
  return parts ? `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}` : "";
}

function koshienJapanInputToIso(value) {
  const normalized = String(value || "").trim();
  const date = new Date(`${normalized.length === 16 ? `${normalized}:00` : normalized}+09:00`);
  if (Number.isNaN(date.getTime())) throw new Error("日本時間の受付日時を確認してください。");
  return date.toISOString();
}

function formatKoshienJapanDateTime(value) {
  const parts = koshienJapanDateTimeParts(value);
  return parts ? `${parts.year}/${parts.month}/${parts.day} ${parts.hour}:${parts.minute}` : "未設定";
}

function koshienLaterAdminState(phase, round) {
  if (!round) return koshienLaterPhaseView.admin_progress?.readiness?.[phase] ? "unprepared" : "waiting";
  if (round.status === "not_ready") return "unprepared";
  if (round.status === "ready") return "before";
  if (round.status === "open") return "open";
  return "ended";
}

function koshienLaterDeadlineExpired(round) {
  return Boolean(round?.status === "open"
    && round.end_mode === "automatic"
    && round.deadline_at
    && Date.now() >= Date.parse(round.deadline_at));
}

function koshienLaterSubmissionSummary(phase) {
  const progress = koshienLaterPhaseView.admin_progress?.[phase] || {};
  const details = Array.isArray(progress.details) ? progress.details : [];
  const missing = details.filter((item) => !item.submitted).map((item) => item.display_name).filter(Boolean);
  return {
    submitted: Number(progress.submitted_count) || 0,
    total: Number(progress.participant_count) || 0,
    missing,
    details,
    revengeDetails: Array.isArray(progress.revenge_details) ? progress.revenge_details : [],
  };
}

function koshienLaterSubmissionDetails(summary, phase) {
  const rows = summary.details.map((item) => `
    <div class="koshien-later-submission-row">
      <strong>${escapeHtml(item.display_name || "参加者")}</strong>
      <span>${item.submitted ? "提出済み" : "未提出"}</span>
      <small>${escapeHtml(Array.isArray(item.selections) ? item.selections.join(" / ") : item.selection || "—")}</small>
    </div>
  `).join("");
  const revengeRows = phase === "best16" && summary.revengeDetails.length
    ? `<div class="koshien-later-revenge-summary"><strong>リベンジ対象者</strong>${summary.revengeDetails.map((item) => `
      <div class="koshien-later-submission-row">
        <strong>${escapeHtml(item.display_name || "参加者")}</strong>
        <span>${item.submitted ? "提出済み" : "未提出"}</span>
        <small>${escapeHtml(item.selection || "—")}</small>
      </div>`).join("")}</div>`
    : "";
  return `<div class="koshien-later-submissions" data-koshien-later-submissions-panel="${phase}" hidden>${rows || '<p class="helper-text">提出対象者はまだいません。</p>'}${revengeRows}</div>`;
}

function koshienLaterScheduleFields(item, round, adminState, canEditResults) {
  const editable = canEditResults && !koshienLaterAdminSaving;
  const opensValue = round?.opens_at ? koshienLocalDateTime(0, round.opens_at) : koshienLocalDateTime();
  const deadlineValue = round?.deadline_at ? koshienLocalDateTime(0, round.deadline_at) : koshienLocalDateTime(86400000);
  if (adminState === "open") {
    return `
      <div class="koshien-later-schedule-grid">
        <label class="field"><span>締切日時（日本時間）</span><input type="datetime-local" data-koshien-later-deadline="${item.phase}" value="${escapeAttr(deadlineValue)}" ${editable ? "" : "disabled"}></label>
      </div>`;
  }
  if (!["unprepared", "before"].includes(adminState)) return "";
  return `
    <div class="koshien-later-schedule-grid">
      <label class="field"><span>受付開始方法</span><select data-koshien-later-start-mode="${item.phase}" ${editable ? "" : "disabled"}>
        <option value="manual" ${round?.start_mode === "manual" || !round ? "selected" : ""}>手動開始</option>
        <option value="automatic" ${round?.start_mode === "automatic" ? "selected" : ""}>日時で自動開始</option>
      </select></label>
      <label class="field"><span>開始日時（日本時間）</span><input type="datetime-local" data-koshien-later-opens="${item.phase}" value="${escapeAttr(opensValue)}" ${editable ? "" : "disabled"}></label>
      <label class="field"><span>受付終了方法</span><select data-koshien-later-end-mode="${item.phase}" ${editable ? "" : "disabled"}>
        <option value="manual" ${round?.end_mode === "manual" ? "selected" : ""}>手動終了</option>
        <option value="automatic" ${round?.end_mode !== "manual" ? "selected" : ""}>日時で自動終了</option>
      </select></label>
      <label class="field"><span>締切日時（日本時間）</span><input type="datetime-local" data-koshien-later-deadline="${item.phase}" value="${escapeAttr(deadlineValue)}" ${editable ? "" : "disabled"}></label>
    </div>`;
}

function koshienLaterAdminControls(canEditResults) {
  const definitions = [
    { phase: "best16", title: "フェーズ2・ベスト16ドラフト", description: "ドラフト対象とリベンジ対象を生成", wait: "ベスト16と4人のフェーズ1提出確定を待っています。" },
    { phase: "zombie", title: "ゾンビ予想", description: "ベスト4からゾンビ対象を生成", wait: "ベスト4確定とフェーズ2完了を待っています。" },
    { phase: "phase3", title: "フェーズ3・決勝スコア予想", description: "決勝進出2校を固定", wait: "決勝進出2校の確定を待っています。" },
  ].filter((item) => item.phase !== "zombie" || state.event.config?.zombieEnabled !== false);
  const stateLabels = { waiting: "待機中", unprepared: "未準備", before: "受付前", open: "受付中", ended: "終了" };
  return `
    <div class="entry-block koshien-results">
      <div class="block-head"><div><h3>後半フェーズ進行</h3><p class="helper-text">大会進行状況と、次に必要な操作を確認できます。日時はすべて日本時間です。</p></div></div>
      <div class="koshien-later-admin-grid">
        ${definitions.map((item) => {
          const key = item.phase === "best16" ? "revenge" : item.phase;
          const round = koshienLaterPhaseView.rounds?.[key];
          const adminState = koshienLaterAdminState(item.phase, round);
          const summary = koshienLaterSubmissionSummary(item.phase);
          const phase2NeedsExtension = item.phase === "best16" && koshienLaterDeadlineExpired(round);
          const period = round
            ? `${round.start_mode === "manual" && round.status === "ready" ? "手動開始" : `開始 ${formatKoshienJapanDateTime(round.opens_at)}`} / ${round.end_mode === "manual" && round.status !== "locked" ? "手動終了" : `締切 ${formatKoshienJapanDateTime(round.deadline_at)}`}`
            : "受付期間は準備時に設定";
          const nextAction = adminState === "waiting" ? item.wait
            : adminState === "unprepared" ? "対象データを生成して準備してください。"
              : adminState === "before" ? (round?.start_mode === "automatic" ? "指定日時を待つか、今すぐ受付を開始できます。" : "受付を開始してください。")
                : adminState === "open" ? (phase2NeedsExtension
                  ? "締切を超過しています。締切を延長し、ドラフト完了後に受付を終了してください。"
                  : "提出状況を確認し、必要なら締切を変更してください。")
                  : "提出内容を確認してください。";
          const actionDisabled = !canEditResults || Boolean(koshienLaterAdminSaving);
          return `<div class="koshien-later-admin-card is-${adminState}">
            <div class="koshien-later-card-head">
              <div><strong>${escapeHtml(item.title)}</strong><span>${escapeHtml(item.description)}</span></div>
              <span class="status-label ${adminState === "open" ? "open" : adminState === "ended" ? "locked" : "pending"}">${stateLabels[adminState]}</span>
            </div>
            <div class="koshien-later-card-facts">
              <div><span>現在の状態</span><strong>${stateLabels[adminState]}</strong></div>
              <div><span>受付期間</span><strong>${escapeHtml(period)}</strong></div>
              <div><span>提出状況</span><strong>${summary.submitted} / ${summary.total}人</strong><small>未提出: ${escapeHtml(summary.missing.join("、") || "なし")}</small></div>
              <div><span>次に行う操作</span><strong>${escapeHtml(nextAction)}</strong></div>
            </div>
            ${koshienLaterScheduleFields(item, round, adminState, canEditResults)}
            <div class="koshien-later-card-actions">
              ${adminState === "unprepared" ? `<button class="primary-button" type="button" data-koshien-later-prepare="${item.phase}" ${actionDisabled ? "disabled" : ""}>${koshienLaterAdminSaving?.phase === item.phase ? "準備中…" : "準備する"}</button>` : ""}
              ${adminState === "before" ? `<button class="primary-button" type="button" data-koshien-later-status="${item.phase}:open" ${actionDisabled ? "disabled" : ""}>受付を開始</button>
                <button class="ghost-button" type="button" data-koshien-later-schedule="${item.phase}" ${actionDisabled ? "disabled" : ""}>受付日時を変更</button>` : ""}
              ${adminState === "open" ? `<button class="ghost-button" type="button" data-koshien-later-schedule="${item.phase}" ${actionDisabled ? "disabled" : ""}>締切日時を変更</button>
                ${phase2NeedsExtension ? "" : `<button class="primary-button" type="button" data-koshien-later-status="${item.phase}:lock" ${actionDisabled ? "disabled" : ""}>受付を終了</button>`}` : ""}
              ${adminState === "ended" ? `<button class="ghost-button" type="button" data-koshien-later-submissions-toggle="${item.phase}">提出内容を確認</button>` : ""}
            </div>
            ${koshienLaterSubmissionDetails(summary, item.phase)}
          </div>`;
        }).join("")}
      </div>
    </div>`;
}

function koshienMatchResultEditor(teams, disabledResults) {
  normalizeKoshienEvent(state.event);
  const message = state.event.results.matchMessage;
  const matchGroups = koshienMatchRounds.map((round) => ({
    ...round,
    matches: state.event.results.matches.filter((match) => match.round === round.id),
  }));
  const editorMatch = koshienMatchById(koshienMatchEditorState.matchId);
  return `
    <div class="entry-block koshien-results">
      <div class="block-head">
        <div>
          <h3>試合結果入力</h3>
          <p class="helper-text">試合をタップしてスコアを入力します。勝者は得点から自動判定されます。</p>
        </div>
      </div>
      ${message?.text ? `<p class="helper-text koshien-match-message ${message.type === "error" ? "is-error" : "is-success"}" data-koshien-match-message>${escapeHtml(message.text)}</p>` : `<p class="helper-text" data-koshien-match-message></p>`}
      <div class="koshien-match-list" data-koshien-match-list>
        ${matchGroups.map((round) => {
          const completedCount = round.matches.filter((match) => match.status === "completed").length;
          return `
          <details class="koshien-match-round" data-koshien-match-round="${round.id}" ${koshienMatchEditorState.openRounds.has(round.id) ? "open" : ""}>
            <summary>${escapeHtml(round.label)} <span>${completedCount}/${round.matches.length}完了</span></summary>
            <div class="koshien-match-grid">
              ${round.matches.map((match) => koshienMatchListRow(match, disabledResults)).join("")}
            </div>
          </details>
        `;}).join("")}
      </div>
      ${editorMatch ? koshienMatchBottomSheet(editorMatch, teams, disabledResults, message) : ""}
    </div>
  `;
}

function koshienMatchListRow(match, disabledResults) {
  const completed = match.status === "completed";
  const matchLabel = `${koshienRoundLabel(match.round)}-${match.match_no}`;
  const matchup = `${match.team_a_id || "高校未定"} vs ${match.team_b_id || "高校未定"}`;
  const result = completed ? `${match.score_a}-${match.score_b}（保存済）` : "未入力";
  return `
    <button class="koshien-match-row" type="button" data-koshien-match-open="${escapeAttr(match.match_id)}" ${disabledResults}>
      <span class="koshien-match-row-main">
        <strong>${escapeHtml(matchLabel)}</strong>
        <span>${escapeHtml(matchup)}</span>
      </span>
      <span class="koshien-match-row-result ${completed ? "is-saved" : ""}">${escapeHtml(result)}</span>
    </button>
  `;
}

function koshienMatchBottomSheet(match, teams, disabledResults, message) {
  const teamAOptions = window.YosoKoshienResults.eligibleTeamsForMatch({
    teams,
    teamMeta: state.event.config.teamMeta,
    matches: state.event.results.matches,
    matchId: match.match_id,
    side: "a",
  });
  const teamBOptions = window.YosoKoshienResults.eligibleTeamsForMatch({
    teams,
    teamMeta: state.event.config.teamMeta,
    matches: state.event.results.matches,
    matchId: match.match_id,
    side: "b",
  });
  return `
    <dialog class="koshien-match-sheet" data-koshien-match-sheet data-match-id="${escapeAttr(match.match_id)}">
      <div class="koshien-match-sheet-handle" aria-hidden="true"></div>
      <div class="koshien-match-sheet-head">
        <div>
          <span class="match-kicker">${escapeHtml(koshienRoundLabel(match.round))}</span>
          <h3>${escapeHtml(koshienRoundLabel(match.round))}-${escapeHtml(match.match_no)} 結果編集</h3>
        </div>
        <button class="ghost-button small-button" type="button" data-koshien-match-close>閉じる</button>
      </div>
      <div class="koshien-match-sheet-fields">
        <label class="field"><span>高校A</span><select data-koshien-match-team="${escapeAttr(match.match_id)}:a" ${disabledResults}>${optionList(teamAOptions, match.team_a_id)}</select></label>
        <label class="field"><span>高校B</span><select data-koshien-match-team="${escapeAttr(match.match_id)}:b" ${disabledResults}>${optionList(teamBOptions, match.team_b_id)}</select></label>
        <label class="field score-field"><span>高校A得点</span><input data-koshien-match-score="${escapeAttr(match.match_id)}:a" type="number" min="0" step="1" inputmode="numeric" value="${escapeAttr(match.score_a)}" ${disabledResults}></label>
        <label class="field score-field"><span>高校B得点</span><input data-koshien-match-score="${escapeAttr(match.match_id)}:b" type="number" min="0" step="1" inputmode="numeric" value="${escapeAttr(match.score_b)}" ${disabledResults}></label>
      </div>
      ${match.round === "F" ? `<label class="koshien-final-tiebreak-toggle"><input type="checkbox" data-koshien-match-tiebreak="${escapeAttr(match.match_id)}" ${match.metadata?.used_tiebreak === true ? "checked" : ""} ${disabledResults}><span><strong>タイブレーク実施</strong><small>フェーズ3はタイブレーク用の予想で採点します。</small></span></label>` : ""}
      <p class="helper-text koshien-match-message ${message?.type === "error" ? "is-error" : "is-success"}" data-koshien-sheet-message>${escapeHtml(message?.text || "")}</p>
      <div class="koshien-match-sheet-actions">
        ${match.status === "completed" ? `<button class="ghost-button danger-action" type="button" data-koshien-match-cancel="${escapeAttr(match.match_id)}" ${disabledResults}>結果取消</button>` : ""}
        <button class="primary-button" type="button" data-koshien-match-save="${escapeAttr(match.match_id)}" ${disabledResults}>結果保存</button>
      </div>
    </dialog>
  `;
}

function ensureKoshienStartRoundDraft(teams) {
  const eventId = String(state.event?.id || "");
  const draftTeams = Object.keys(koshienStartRoundDraft.rounds || {});
  if (
    koshienStartRoundDraft.eventId !== eventId
    || draftTeams.length !== teams.length
    || teams.some((team) => !Object.hasOwn(koshienStartRoundDraft.rounds || {}, team))
  ) {
    koshienStartRoundDraft = {
      eventId,
      rounds: Object.fromEntries(teams.map((team, index) => [
        team,
        normalizeKoshienStartRound(state.event.config.teamMeta?.[team]?.startRound, index),
      ])),
    };
    koshienStartRoundsMessage = "";
    koshienStartRoundsMessageKind = "";
  }
  return koshienStartRoundDraft.rounds;
}

function resetKoshienStartRoundDraft() {
  koshienStartRoundDraft = { eventId: "", rounds: {} };
  koshienGameMultiplierDraft = { eventId: "", values: {} };
  koshienStartRoundsMessage = "";
  koshienStartRoundsMessageKind = "";
}

function ensureKoshienGameMultiplierDraft(teams) {
  const eventId = String(state.event?.id || "");
  const draftTeams = Object.keys(koshienGameMultiplierDraft.values || {});
  if (
    koshienGameMultiplierDraft.eventId !== eventId
    || draftTeams.length !== teams.length
    || teams.some((team) => !Object.hasOwn(koshienGameMultiplierDraft.values || {}, team))
  ) {
    koshienGameMultiplierDraft = {
      eventId,
      values: Object.fromEntries(teams.map((team) => [
        team,
        state.event.config.teamMeta?.[team]?.gameMultiplier ?? null,
      ])),
    };
  }
  return koshienGameMultiplierDraft.values;
}

function koshienStartRoundCounts(teams, rounds) {
  return teams.reduce((counts, team) => {
    const round = Number(rounds?.[team]) === 2 ? 2 : 1;
    counts[round] += 1;
    return counts;
  }, { 1: 0, 2: 0 });
}

function koshienRepresentativeKey(team) {
  const meta = state.event.config.teamMeta?.[team] || {};
  if (meta.representativeKey) return String(meta.representativeKey);
  const stable = (value) => String(value || "")
    .trim()
    .toLocaleLowerCase("ja-JP")
    .replace(/[\s　]+/gu, "");
  const district = stable(meta.district);
  const school = stable(team);
  return district && school ? `${district}:${school}` : "";
}

function isOnlineKoshienStartRoundLocked(event = state.event) {
  return isSupabaseAuthEnabled() && baseTemplateId(event?.templateId) === "koshien"
    && event?.status === "open" && event.config?.startRoundsConfirmed === true;
}

async function saveKoshienStartRounds() {
  if (koshienStartRoundsSaving) return;
  if (isOnlineKoshienStartRoundLocked()) {
    koshienStartRoundsMessage = "受付開始後は確定済みの開始ラウンドを変更できません。";
    koshienStartRoundsMessageKind = "error";
    renderActiveEventManager();
    return;
  }
  const teams = getTeams();
  const rounds = ensureKoshienStartRoundDraft(teams);
  const counts = koshienStartRoundCounts(teams, rounds);
  const rows = teams.map((team) => ({
    representativeKey: koshienRepresentativeKey(team),
    startRound: Number(rounds[team]) === 2 ? 2 : 1,
  }));
  if (teams.length !== 49 || counts[1] !== 34 || counts[2] !== 15) {
    koshienStartRoundsMessage = "1回戦34校・2回戦15校になるように設定してください。";
    koshienStartRoundsMessageKind = "error";
    renderActiveEventManager();
    return;
  }
  if (rows.some((row) => !row.representativeKey)) {
    koshienStartRoundsMessage = "正式代表校キーを確認できない高校があります。代表校を再読込してください。";
    koshienStartRoundsMessageKind = "error";
    renderActiveEventManager();
    return;
  }

  const scope = captureOnlineKoshienScope();
  const targetEvent = state.event;
  if (!scope.userId || !scope.leagueId || !scope.eventId || targetEvent.id !== scope.eventId) return;
  const request = { scope };
  const current = () => koshienStartRoundsSaving === request && state.event === targetEvent && isOnlineKoshienScopeCurrent(scope);
  koshienStartRoundsSaving = request;
  koshienStartRoundsMessage = "49校の開始ラウンドを保存しています…";
  koshienStartRoundsMessageKind = "pending";
  renderActiveEventManager();
  try {
    const saved = await window.YosoDataService?.koshien?.updateStartRounds?.({
      eventId: scope.eventId,
      rows,
    });
    if (!current()) return;
    if (Number(saved?.count) !== 49 || saved?.startRoundsConfirmed !== true) {
      throw new Error("49校の開始ラウンドを確定できませんでした。");
    }
    teams.forEach((team, index) => {
      targetEvent.config.teamMeta[team].startRound = rows[index].startRound;
      targetEvent.config.teamMeta[team].representativeKey = rows[index].representativeKey;
    });
    state.event.config.startRoundsConfirmed = true;
    state.event.config.startRoundsConfirmedAt = new Date().toISOString();
    syncActiveEvent();
    saveLocalStateOnly();
    renderEvent();
    renderScoresOnly();
    const invalidPredictionCount = Number(saved?.invalidPredictionCount) || 0;
    koshienStartRoundsMessage = invalidPredictionCount > 0
      ? `正式な開始ラウンドを反映しました。既存予想${invalidPredictionCount}件は保持され、次回保存時に最大3校ルールが適用されます。`
      : "正式な開始ラウンドを49校へ反映しました。";
    koshienStartRoundsMessageKind = "success";
  } catch (error) {
    if (!current()) return;
    koshienStartRoundsMessage = error?.message || "開始ラウンドを保存できませんでした。";
    koshienStartRoundsMessageKind = "error";
  } finally {
    if (koshienStartRoundsSaving === request) {
      koshienStartRoundsSaving = false;
      if (isOnlineKoshienScopeCurrent(scope)) renderActiveEventManager();
    }
  }
}

// Serialize same-event, same-school writes from this browser, including across workspace switches.
const koshienOddsWriteQueue = new Map();

async function saveKoshienOdds(team) {
  const meta = state.event.config.teamMeta?.[team] || {};
  const representativeKey = koshienRepresentativeKey(team);
  if (!representativeKey) {
    koshienStartRoundsMessage = `${team}の正式代表校キーを確認できません。代表校を再読込してください。`;
    koshienStartRoundsMessageKind = "error";
    renderActiveEventManager();
    return;
  }
  if (!window.YosoDataService?.shouldAutoSaveKoshien?.()) return;
  if (!currentAuthUser()) {
    koshienStartRoundsMessage = "オッズのオンライン保存にはログインが必要です。";
    koshienStartRoundsMessageKind = "error";
    renderActiveEventManager();
    return;
  }
  const scope = captureOnlineKoshienScope();
  const targetEvent = state.event;
  if (!scope.userId || !scope.leagueId || !scope.eventId || targetEvent.id !== scope.eventId) return;
  const odds = Number(meta.odds) > 0 ? Number(meta.odds) : 1;
  const key = JSON.stringify([scope.eventId, representativeKey]);
  const previous = koshienOddsWriteQueue.get(key);
  let settle;
  const request = { done: new Promise(resolve => { settle = resolve; }) };
  koshienOddsWriteQueue.set(key, request);
  const sameScope = () => state.event === targetEvent && isOnlineKoshienScopeCurrent(scope);
  const current = () => sameScope() && koshienOddsWriteQueue.get(key) === request
    && (Number(targetEvent.config.teamMeta?.[team]?.odds) > 0 ? Number(targetEvent.config.teamMeta[team].odds) : 1) === odds;
  let confirmed = true;
  try {
    if (previous && !(await previous.done)) {
      confirmed = false;
      throw new Error("先のオッズ保存を確認できません。再読込してから保存してください。");
    }
    // Skip obsolete queued edits without sending them. Already sent edits
    // must finish before the newest edit is transmitted.
    if (!current()) return;
    const service = window.YosoDataService?.koshien;
    if (typeof service?.updateOdds !== "function") throw new Error("オッズ保存機能を利用できません。");
    confirmed = false;
    await service.updateOdds({
      eventId: scope.eventId,
      rows: [{ representativeKey, odds }],
      assertScope: () => {
        if (!sameScope()) throw new Error("大会またはログイン状態が変わりました。");
      },
    });
    confirmed = true;
    if (!current()) return;
    koshienStartRoundsMessage = `${team}のオッズを保存しました。`;
    koshienStartRoundsMessageKind = "success";
  } catch (error) {
    confirmed = false;
    if (!current()) return;
    koshienStartRoundsMessage = error?.message || `${team}のオッズを保存できませんでした。`;
    koshienStartRoundsMessageKind = "error";
  } finally {
    const shouldRender = current();
    if (koshienOddsWriteQueue.get(key) === request) koshienOddsWriteQueue.delete(key);
    settle(confirmed);
    if (shouldRender) renderActiveEventManager();
  }
}

async function saveKoshienGameMultipliers() {
  if (koshienGameMultipliersSaving) return;
  const teams = getTeams();
  const multipliers = ensureKoshienGameMultiplierDraft(teams);
  const rows = teams.map((team) => ({
    representativeKey: koshienRepresentativeKey(team),
    gameMultiplier: multipliers[team],
  }));
  if (teams.length !== 49 || rows.some((row) => !row.representativeKey)) {
    koshienStartRoundsMessage = "正式代表校49校を確認できません。代表校を再読込してください。";
    koshienStartRoundsMessageKind = "error";
    renderActiveEventManager();
    return;
  }
  if (rows.some((row) => row.gameMultiplier !== null
    && (!(Number(row.gameMultiplier) > 0) || Number(row.gameMultiplier) > 50))) {
    koshienStartRoundsMessage = "倍率は0より大きく50以下で入力してください。";
    koshienStartRoundsMessageKind = "error";
    renderActiveEventManager();
    return;
  }
  if (!window.YosoDataService?.shouldAutoSaveKoshien?.()) return;
  if (!currentAuthUser()) {
    koshienStartRoundsMessage = "倍率のオンライン保存にはログインが必要です。";
    koshienStartRoundsMessageKind = "error";
    renderActiveEventManager();
    return;
  }
  const scope = captureOnlineKoshienScope();
  const targetEvent = state.event;
  if (!scope.userId || !scope.leagueId || !scope.eventId || targetEvent.id !== scope.eventId) return;
  const request = { scope };
  const current = () => koshienGameMultipliersSaving === request && state.event === targetEvent && isOnlineKoshienScopeCurrent(scope);
  koshienGameMultipliersSaving = request;
  koshienStartRoundsMessage = "49校の倍率を保存しています…";
  koshienStartRoundsMessageKind = "pending";
  renderActiveEventManager();
  try {
    const saved = await window.YosoDataService?.koshien?.updateGameMultipliers?.({
      eventId: scope.eventId,
      rows,
    });
    if (!current()) return;
    if (Number(saved?.count) !== 49) throw new Error("49校の倍率を保存できませんでした。");
    teams.forEach((team, index) => {
      targetEvent.config.teamMeta[team].gameMultiplier = rows[index].gameMultiplier;
    });
    syncActiveEvent();
    saveLocalStateOnly();
    renderEvent();
    renderScoresOnly();
    const configuredCount = rows.filter((row) => row.gameMultiplier !== null).length;
    koshienStartRoundsMessage = `49校の倍率を保存しました（設定済み ${configuredCount}校）。`;
    koshienStartRoundsMessageKind = "success";
  } catch (error) {
    if (!current()) return;
    koshienStartRoundsMessage = error?.message || "倍率を保存できませんでした。";
    koshienStartRoundsMessageKind = "error";
  } finally {
    if (koshienGameMultipliersSaving === request) {
      koshienGameMultipliersSaving = false;
      if (isOnlineKoshienScopeCurrent(scope)) renderActiveEventManager();
    }
  }
}

function koshienTeamMetaEditor(teams, canEditSettings) {
  normalizeKoshienEvent(state.event);
  const rounds = ensureKoshienStartRoundDraft(teams);
  const multipliers = ensureKoshienGameMultiplierDraft(teams);
  const counts = koshienStartRoundCounts(teams, rounds);
  const confirmed = state.event.config.startRoundsConfirmed === true;
  const startRoundsLocked = isOnlineKoshienStartRoundLocked();
  const distributionReady = teams.length === 49 && counts[1] === 34 && counts[2] === 15;
  return `
    <div class="entry-block koshien-results">
      <div class="block-head">
        <div>
          <h3>開始ラウンド・倍率・外部オッズ</h3>
          <p class="helper-text">開始ラウンドとゲーム内倍率は49校を一括保存します。外部オッズはリベンジ計算用として従来どおり個別保存できます。</p>
        </div>
        <span class="status-label ${confirmed ? "open" : "pending"}">${confirmed ? "正式データ反映済み" : "開始ラウンド未確定"}</span>
      </div>
      <div class="active-manager-note ${distributionReady ? "" : "is-disabled"}">
        <strong>1回戦 ${counts[1]}校 / 2回戦 ${counts[2]}校</strong>
        <span>${startRoundsLocked ? "受付開始後の確定済み開始ラウンドは変更できません。倍率・外部オッズは編集できます。" : confirmed ? "この正式データを予想候補と最大3校の制限判定に使用しています。" : "現在の割り当ては仮データです。組み合わせ抽選後に更新してください。"}</span>
      </div>
      <div class="koshien-result-list">
        ${teams.map((team) => {
          const gameMultiplier = multipliers[team];
          return `
            <div class="draft-row koshien-result-row">
              <span class="pill">${escapeHtml(team)}</span>
              <select data-koshien-team-start="${escapeAttr(team)}" ${canEditSettings && !startRoundsLocked && !koshienStartRoundsSaving ? "" : "disabled"}>
                ${optionList(["1", "2"], String(rounds[team] || 1))}
              </select>
              <input data-koshien-game-multiplier="${escapeAttr(team)}" type="number" min="0.0001" max="50" step="0.0001"
                value="${escapeAttr(gameMultiplier ?? "")}" placeholder="倍率未設定">
              <input data-koshien-team-odds="${escapeAttr(team)}" type="number" min="1" step="0.1"
                value="${escapeAttr(state.event.config.teamMeta?.[team]?.odds ?? 1)}" aria-label="${escapeAttr(team)}の外部オッズ">
              <span class="sub-label">${gameMultiplier ? `${formatScore(gameMultiplier)}倍` : "倍率未設定"} / √オッズ ${formatScore(state.event.config.teamMeta?.[team]?.sqrtOdds || 1)}</span>
            </div>
          `;
        }).join("")}
      </div>
      <div class="create-submit-row">
        <button class="primary-button" type="button" data-koshien-start-rounds-save
          ${canEditSettings && !startRoundsLocked && distributionReady && !koshienStartRoundsSaving ? "" : "disabled"}>
          ${koshienStartRoundsSaving ? "保存中…" : "49校の開始ラウンドを一括確定"}
        </button>
        <button class="primary-button" type="button" data-koshien-game-multipliers-save
          ${canEditSettings && teams.length === 49 && !koshienGameMultipliersSaving ? "" : "disabled"}>
          ${koshienGameMultipliersSaving ? "保存中…" : "49校の倍率を一括保存"}
        </button>
      </div>
      ${koshienStartRoundsMessage
        ? `<p class="auth-message is-${escapeHtml(koshienStartRoundsMessageKind || "pending")}" role="status">${escapeHtml(koshienStartRoundsMessage)}</p>`
        : ""}
    </div>
  `;
}

function bindActiveEventManagerInputs() {
  const root = els.activeEventManager;
  if (!root) return;
  const finalized = isResultFinalized(state.event);
  const canEditSettings = isCurrentUserAdmin() && !finalized;
  const canEditResults = isCurrentUserAdmin() && !finalized;
  const matchList = root.querySelector("[data-koshien-match-list]");
  if (matchList) {
    matchList.scrollTop = koshienMatchEditorState.listScrollTop;
    matchList.addEventListener("scroll", () => {
      koshienMatchEditorState.listScrollTop = matchList.scrollTop;
    }, { passive: true });
  }
  root.querySelectorAll("[data-koshien-match-round]").forEach((round) => {
    round.addEventListener("toggle", () => {
      const wasOpen = koshienMatchEditorState.openRounds.has(round.dataset.koshienMatchRound);
      if (round.open !== wasOpen) clearKoshienMatchMessage(root);
      if (round.open) koshienMatchEditorState.openRounds.add(round.dataset.koshienMatchRound);
      else koshienMatchEditorState.openRounds.delete(round.dataset.koshienMatchRound);
    });
  });
  root.querySelectorAll("[data-koshien-match-open]").forEach((button) => {
    button.addEventListener("click", () => {
      if (!canEditResults) return;
      clearKoshienMatchMessage(root);
      koshienMatchEditorState.listScrollTop = matchList?.scrollTop || 0;
      koshienMatchEditorState.matchId = button.dataset.koshienMatchOpen;
      const match = koshienMatchById(koshienMatchEditorState.matchId);
      if (match?.round) koshienMatchEditorState.openRounds.add(match.round);
      renderActiveEventManager();
    });
  });
  const matchSheet = root.querySelector("[data-koshien-match-sheet]");
  if (matchSheet) {
    matchSheet.querySelector("[data-koshien-match-close]")?.addEventListener("click", () => matchSheet.close());
    matchSheet.addEventListener("close", () => {
      koshienMatchEditorState.matchId = "";
    });
    if (!matchSheet.open) matchSheet.showModal();
  }

  root.querySelectorAll("[data-koshien-preview-open]").forEach((button) => {
    button.addEventListener("click", () => {
      if (!isPlatformAdmin()) return;
      openKoshienLaterPreview(button.dataset.koshienPreviewOpen);
    });
  });

  root.querySelectorAll("[data-koshien-later-prepare]").forEach((button) => {
    button.addEventListener("click", () => {
      if (!canEditResults) return;
      prepareKoshienLaterPhase(button.dataset.koshienLaterPrepare, root);
    });
  });
  root.querySelectorAll("[data-koshien-later-status]").forEach((button) => {
    button.addEventListener("click", () => {
      if (!canEditResults) return;
      const [phase, action] = button.dataset.koshienLaterStatus.split(":");
      setKoshienLaterPhaseStatus(phase, action);
    });
  });
  root.querySelectorAll("[data-koshien-later-schedule]").forEach((button) => {
    button.addEventListener("click", () => {
      if (!canEditResults) return;
      updateKoshienLaterPhaseSchedule(button.dataset.koshienLaterSchedule, root);
    });
  });
  root.querySelectorAll("[data-koshien-later-submissions-toggle]").forEach((button) => {
    button.addEventListener("click", () => {
      const panel = root.querySelector(`[data-koshien-later-submissions-panel="${button.dataset.koshienLaterSubmissionsToggle}"]`);
      if (!panel) return;
      panel.hidden = !panel.hidden;
      button.setAttribute("aria-expanded", String(!panel.hidden));
      button.textContent = panel.hidden ? "提出内容を確認" : "提出内容を閉じる";
    });
  });

  root.querySelectorAll("[data-manage-event-name]").forEach((input) => {
    input.addEventListener("change", () => {
      state.event.name = input.value.trim() || state.event.name;
      render();
    });
  });
  root.querySelectorAll("[data-manage-event-deadline]").forEach((input) => {
    input.addEventListener("change", () => {
      state.event.deadline = input.value;
      render();
    });
  });
  root.querySelectorAll("[data-list-row]").forEach((input) => {
    input.disabled = !canEditSettings;
    input.addEventListener("change", () => {
      if (!canEditSettings) return;
      const [key, indexRaw] = input.dataset.listRow.split(":");
      ensureEditableList(key);
      state.event.config[key][Number(indexRaw)] = input.value.trim();
      state.event.config[key] = state.event.config[key].filter(Boolean);
      syncEditableListDependents(key);
      render();
    });
  });
  root.querySelectorAll("[data-list-add]").forEach((button) => {
    button.disabled = !canEditSettings;
    button.addEventListener("click", () => {
      if (!canEditSettings) return;
      const list = ensureEditableList(button.dataset.listAdd);
      list.push("");
      syncEditableListDependents(button.dataset.listAdd);
      render();
    });
  });
  root.querySelectorAll("[data-list-remove]").forEach((button) => {
    button.disabled = !canEditSettings;
    button.addEventListener("click", () => {
      if (!canEditSettings) return;
      const [key, indexRaw] = button.dataset.listRemove.split(":");
      const list = ensureEditableList(key);
      list.splice(Number(indexRaw), 1);
      syncEditableListDependents(key);
      render();
    });
  });
  root.querySelectorAll("[data-koshien-finish]").forEach((input) => {
    input.disabled = !canEditResults;
    input.addEventListener("change", () => {
      if (!canEditResults) return;
      state.event.results.finishes[input.dataset.koshienFinish] = input.value;
      renderScoresOnly();
    });
  });
  root.querySelectorAll("[data-koshien-final-score-result]").forEach((input) => {
    input.disabled = !canEditResults;
    const updateFinalScoreResult = () => {
      if (!canEditResults) return;
      state.event.results.finalScore ||= { champion: "", runnerUp: "", championScore: "", runnerUpScore: "" };
      state.event.results.finalScore[input.dataset.koshienFinalScoreResult] = input.value;
      renderScoresOnly();
    };
    input.addEventListener("input", updateFinalScoreResult);
    input.addEventListener("change", updateFinalScoreResult);
  });
  root.querySelectorAll("[data-koshien-team-start]").forEach((input) => {
    input.disabled = !canEditSettings || koshienStartRoundsSaving;
    input.addEventListener("change", () => {
      if (!canEditSettings) return;
      const team = input.dataset.koshienTeamStart;
      ensureKoshienStartRoundDraft(getTeams())[team] = Number(input.value) === 2 ? 2 : 1;
      koshienStartRoundsMessage = "";
      koshienStartRoundsMessageKind = "";
      renderActiveEventManager();
    });
  });
  root.querySelector("[data-koshien-start-rounds-save]")?.addEventListener("click", () => {
    if (!canEditSettings) return;
    saveKoshienStartRounds();
  });
  root.querySelectorAll("[data-koshien-game-multiplier]").forEach((input) => {
    input.disabled = !canEditSettings || koshienGameMultipliersSaving;
    input.addEventListener("input", () => {
      if (!canEditSettings) return;
      const team = input.dataset.koshienGameMultiplier;
      const gameMultiplier = input.value === "" ? null : Number(input.value);
      ensureKoshienGameMultiplierDraft(getTeams())[team] = gameMultiplier;
    });
  });
  root.querySelectorAll("[data-koshien-team-odds]").forEach((input) => {
    input.disabled = !canEditSettings;
    input.addEventListener("input", () => {
      if (!canEditSettings) return;
      state.event.config.teamMeta ||= normalizeKoshienTeamMeta(getTeams(), state.event.config.teamMeta);
      const team = input.dataset.koshienTeamOdds;
      const odds = Number(input.value) > 0 ? Number(input.value) : 1;
      state.event.config.teamMeta[team] = {
        ...(state.event.config.teamMeta[team] || { startRound: 1 }),
        odds,
        sqrtOdds: Math.round(Math.sqrt(odds) * 1000) / 1000,
      };
      syncActiveEvent();
      saveLocalStateOnly();
    });
    input.addEventListener("change", () => {
      if (!canEditSettings) return;
      renderScoresOnly();
      saveKoshienOdds(input.dataset.koshienTeamOdds);
    });
  });
  root.querySelector("[data-koshien-game-multipliers-save]")?.addEventListener("click", () => {
    if (!canEditSettings) return;
    saveKoshienGameMultipliers();
  });
  root.querySelectorAll("[data-koshien-match-team]").forEach((input) => {
    input.disabled = !canEditResults;
    input.addEventListener("change", () => {
      if (!canEditResults) return;
      clearKoshienMatchMessage(root);
      const [matchId, side] = input.dataset.koshienMatchTeam.split(":");
      const match = koshienMatchById(matchId);
      if (!match) return;
      if (side === "a") match.team_a_id = input.value;
      if (side === "b") match.team_b_id = input.value;
      match.winner_id = window.YosoKoshienResults.inferMatchWinner(match);
      match.loser_id = "";
      match.status = "scheduled";
      applyKoshienMatchFinishes();
      renderScoresOnly();
    });
  });
  root.querySelectorAll("[data-koshien-match-score]").forEach((input) => {
    input.disabled = !canEditResults;
    input.addEventListener("input", () => {
      if (!canEditResults) return;
      clearKoshienMatchMessage(root);
      const [matchId, side] = input.dataset.koshienMatchScore.split(":");
      const match = koshienMatchById(matchId);
      if (!match) return;
      const value = input.value === "" ? "" : Number(input.value);
      if (side === "a") match.score_a = value;
      if (side === "b") match.score_b = value;
      match.winner_id = window.YosoKoshienResults.inferMatchWinner(match);
    });
  });
  root.querySelectorAll("[data-koshien-match-tiebreak]").forEach((input) => {
    input.disabled = !canEditResults;
    input.addEventListener("change", () => {
      if (!canEditResults) return;
      clearKoshienMatchMessage(root);
      const match = koshienMatchById(input.dataset.koshienMatchTiebreak);
      if (!match || match.round !== "F") return;
      match.metadata = { ...(match.metadata || {}), used_tiebreak: input.checked };
    });
  });
  root.querySelectorAll("[data-koshien-match-save]").forEach((button) => {
    button.disabled = !canEditResults;
    button.addEventListener("click", async () => {
      if (!canEditResults) return;
      const matchId = button.dataset.koshienMatchSave;
      koshienMatchEditorState.listScrollTop = matchList?.scrollTop || koshienMatchEditorState.listScrollTop;
      const saved = await saveKoshienMatchResult(matchId);
      if (!saved) {
        koshienMatchEditorState.matchId = matchId;
        renderActiveEventManager();
        return;
      }
      const nextMatchId = window.YosoKoshienResults.nextUnenteredMatchId(state.event.results.matches, matchId);
      if (nextMatchId) clearKoshienMatchMessage(root);
      koshienMatchEditorState.matchId = nextMatchId;
      const nextMatch = koshienMatchById(nextMatchId);
      if (nextMatch?.round) koshienMatchEditorState.openRounds.add(nextMatch.round);
      renderActiveEventManager();
    });
  });
  root.querySelectorAll("[data-koshien-match-cancel]").forEach((button) => {
    button.disabled = !canEditResults;
    button.addEventListener("click", async () => {
      if (!canEditResults) return;
      await cancelKoshienMatchResult(button.dataset.koshienMatchCancel);
      renderActiveEventManager();
    });
  });
  root.querySelectorAll("[data-result-submit]").forEach((button) => {
    button.addEventListener("click", submitResults);
  });
  root.querySelectorAll("[data-result-approve]").forEach((button) => {
    button.addEventListener("click", () => {
      const select = button.closest(".result-flow-actions")?.querySelector("[data-result-approver]");
      approveResults(select?.value || currentParticipantName());
    });
  });
  root.querySelectorAll("[data-result-reopen]").forEach((button) => {
    button.addEventListener("click", reopenFinalizedResults);
  });
}

function tournamentCardMarkup(event, { status, statusClass, actionLabel, missingCount, showDeadline, showManageActions = false }) {
  const sport = sportMeta(event.templateId);
  const template = templates[event.templateId];
  const candidateCount = candidateCountForEvent(event);
  const missingText = missingCount > 0 ? `未入力 ${missingCount}項目` : "入力済み";
  const adminOnly = isCurrentUserAdmin() ? "" : "disabled";
  const canUseOfficialData = canOpenOfficialDataForEvent(event);
  return `
    <article class="tournament-card">
      <div class="tournament-main">
        <span class="sport-icon" aria-hidden="true">${sport.icon}</span>
        <div>
          <span class="match-kicker">${escapeHtml(sport.label)} / ${escapeHtml(template?.name || "ルール")}</span>
          <strong>${escapeHtml(event.name || "現在の大会")}</strong>
          <small>${escapeHtml(candidateCount)}件の候補 / ${escapeHtml(state.participants.length)}人参加${event.deadline ? ` / 締切 ${escapeHtml(formatDeadline(event.deadline))}` : ""}</small>
        </div>
      </div>
      <div class="tournament-chips">
        <span class="status-label ${statusClass}">${escapeHtml(status)}</span>
        ${showDeadline ? `<span class="deadline-chip">締切間近</span>` : ""}
        <span class="missing-chip ${missingCount > 0 ? "has-missing" : ""}">${escapeHtml(missingText)}</span>
      </div>
      <div class="tournament-actions ${showManageActions ? "is-manage" : ""}">
        <a class="primary-link" href="#prediction" data-event-action="predict" data-event-id="${escapeAttr(event.id)}">${escapeHtml(actionLabel)}</a>
        ${showManageActions
          ? `
            <a class="ghost-link admin-action ${adminOnly ? "is-disabled" : ""}" href="#active" data-event-action="result" data-event-id="${escapeAttr(event.id)}">結果入力</a>
            ${canUseOfficialData ? `<a class="ghost-link admin-action" href="#active" data-event-action="official-data" data-event-id="${escapeAttr(event.id)}" data-jhbf-open-panel>公式データ取得</a>` : ""}
            ${baseTemplateId(event.templateId) === "koshien" ? sportsBullScheduleLinkMarkup({ fullRow: true }) : ""}
            <button class="ghost-link danger-action admin-action" type="button" data-event-delete data-event-id="${escapeAttr(event.id)}" ${adminOnly}>削除</button>
          `
          : `<a class="ghost-link" href="#active" data-event-action="settings" data-event-id="${escapeAttr(event.id)}">大会編集</a>`}
      </div>
      ${koshienRuleGuideMarkup({ event, compact: true, summaryLabel: "ルールを見る" })}
    </article>
  `;
}

const sportsBullKoshienUrl = "https://vk.sportsbull.jp/sp/koshien/";

function sportsBullScheduleLinkMarkup({ fullRow = false } = {}) {
  return `<a class="ghost-link external-schedule-link ${fullRow ? "is-full-row" : ""}" href="${sportsBullKoshienUrl}" target="_blank" rel="noopener noreferrer">日程・組み合わせ <span aria-hidden="true">↗︎</span></a>`;
}

function statusPreviewCardMarkup(status, text, statusClass) {
  const sport = sportMeta(state.event?.templateId);
  return `
    <article class="tournament-card muted-card">
      <div class="tournament-main">
        <span class="sport-icon" aria-hidden="true">${sport.icon}</span>
        <div>
          <span class="match-kicker">状態見本</span>
          <strong>${escapeHtml(status)}</strong>
          <small>${escapeHtml(text)}</small>
        </div>
      </div>
      <div class="tournament-chips">
        <span class="status-label ${statusClass}">${escapeHtml(status)}</span>
      </div>
    </article>
  `;
}

function resultWaitCardMarkup(event) {
  const sport = sportMeta(event.templateId);
  const adminOnly = isCurrentUserAdmin() ? "" : "disabled";
  const finalized = isResultFinalized(event);
  const canUseOfficialData = canOpenOfficialDataForEvent(event);
  return `
    <article class="tournament-card muted-card">
      <div class="tournament-main">
        <span class="sport-icon" aria-hidden="true">${sport.icon}</span>
        <div>
          <span class="match-kicker">${finalized ? "確定済み" : "締切後"}</span>
          <strong>${escapeHtml(event.name || "結果待ち")}</strong>
          <small>${finalized ? "結果は確定済みで、ランキングに反映されています。" : "締切後は管理者の結果入力と参加者の承認に進みます。"}</small>
        </div>
      </div>
      <div class="tournament-chips">
        <span class="status-label ${finalized ? "open" : "pending"}">${finalized ? "結果確定" : "結果待ち"}</span>
      </div>
      <div class="tournament-actions is-manage">
        <a class="primary-link admin-action ${adminOnly || finalized ? "is-disabled" : ""}" href="#active" data-event-action="result" data-event-id="${escapeAttr(event.id)}">結果入力</a>
        ${canUseOfficialData ? `<a class="ghost-link admin-action" href="#active" data-event-action="official-data" data-event-id="${escapeAttr(event.id)}" data-jhbf-open-panel>公式データ取得</a>` : ""}
        <a class="ghost-link ${finalized ? "is-disabled" : ""}" href="#active" data-event-action="approve" data-event-id="${escapeAttr(event.id)}">結果承認</a>
        ${baseTemplateId(event.templateId) === "koshien" ? sportsBullScheduleLinkMarkup({ fullRow: true }) : ""}
        <button class="ghost-link danger-action admin-action" type="button" data-event-delete data-event-id="${escapeAttr(event.id)}" ${adminOnly}>削除</button>
      </div>
      ${koshienRuleGuideMarkup({ event, compact: true, summaryLabel: "ルールを見る" })}
    </article>
  `;
}

function emptyTournamentMarkup(message) {
  return `<div class="history-row"><strong>${escapeHtml(message)}</strong><small>設定から大会を追加できます。</small></div>`;
}

function currentParticipantName() {
  const user = currentAuthUser();
  if (user?.displayName) return user.displayName;
  return state.participants[0] || "あなた";
}

function currentKoshienParticipantName() {
  const profileId = String(currentAuthUser()?.id || "");
  if (profileId && baseTemplateId(state.event?.templateId) === "koshien") {
    const entry = Object.entries(state.event?.predictions || {})
      .find(([, prediction]) => String(prediction?.profileId || "") === profileId);
    if (entry) return entry[0];
  }
  return currentParticipantName();
}

function isCurrentUserAdmin() {
  if (isSupabaseAuthEnabled() && currentAuthUser()) return isClubAdmin();
  return currentParticipantName() === state.participants[0];
}

function isPlatformAdmin() {
  return isSupabaseAuthEnabled()
    && String(currentAuthUser()?.id || "") === "d72f73b0-c429-4609-8311-17ae8d8dca85";
}

function eventsByStatus(...statuses) {
  const allowed = new Set(statuses);
  return (state.events || []).filter((event) => allowed.has(event.status || "open"));
}

function updateEventStatuses() {
  (state.events || []).forEach((event) => {
    if ((event.status || "open") !== "open" || !event.deadline) return;
    if (tournamentStatusFromDeadline(event.deadline) === "resultWait") event.status = "resultWait";
  });
  if (state.event?.id) {
    const latest = (state.events || []).find((event) => event.id === state.event.id);
    if (latest) state.event = latest;
  }
}

function setActiveEvent(eventId) {
  const event = (state.events || []).find((item) => item.id === eventId);
  if (!event) return;
  if (String(state.activeEventId || "") !== String(event.id)) invalidateOnlineKoshienScope();
  rankingLocalReturn = null;
  if (scopedLocalWorkspaceReady() && scopedLocalWorkspace.ids.has(event.id) && baseTemplateId(event.templateId) !== "koshien") {
    state.participants = Object.keys(event.predictions || {});
  }
  state.event = event;
  state.activeEventId = event.id;
  state.activeTemplate = event.templateId;
}

function candidateCountForCurrentEvent() {
  return candidateCountForEvent(state.event);
}

function candidateCountForEvent(event) {
  const base = baseTemplateId(event?.templateId);
  if (base === "fightCard") {
    const markets = Array.isArray(event.config?.markets) ? event.config.markets : templates.fightCard.markets;
    return markets.length;
  }
  if (base === "worldCup") {
    const countries = Array.isArray(event.config?.countries) ? event.config.countries : templates.worldCup.countries;
    return countries.length;
  }
  const teams = Array.isArray(event.config?.teams) ? event.config.teams : templates[base]?.teams || [];
  return teams.length;
}

function canOpenOfficialDataForEvent(event) {
  return Boolean(event)
    && isCurrentUserAdmin()
    && baseTemplateId(event.templateId) === "koshien"
    && !isResultFinalized(event);
}

function isOnlineKoshienResultFlow() {
  return baseTemplateId(state.event?.templateId) === "koshien"
    && Boolean(window.YosoDataService?.shouldAutoSaveKoshien?.());
}

function requiredApprovalCount() {
  return requiredApprovalCountForEvent(state.event);
}

function requiredApprovalCountForEvent(event = state.event) {
  const policy = event?.approvalPolicy || state.approvalPolicy;
  if (policy === "admin") return 1;
  if (policy === "unanimous") return Math.max(1, state.participants.length);
  return Math.max(1, Math.ceil(state.participants.length / 2));
}

function approvalCount(event = state.event) {
  return Object.keys(event?.resultFlow?.approvals || {}).filter((name) => event.resultFlow.approvals[name]).length;
}

function isResultFinalized(event = state.event) {
  return event?.resultFlow?.status === "finalized";
}

function isProtectedOnlineKoshienEvent(event) {
  return isSupabaseAuthEnabled()
    && Boolean(currentAuthUser())
    && baseTemplateId(event?.templateId) === "koshien"
    && (event.status === "finalized"
      || event.status === "archive"
      || event.resultFlow?.status === "finalized");
}

let koshienAdminFinalizeBusy = false;

function koshienResultOperationBusy() {
  return !!koshienAdminFinalizeBusy && isOnlineKoshienScopeCurrent(koshienAdminFinalizeBusy.scope);
}

function beginKoshienResultOperation() {
  const scope = captureOnlineKoshienScope();
  if (koshienResultOperationBusy() || !scope.userId || !scope.leagueId
    || !scope.eventId || String(state.event?.id || "") !== scope.eventId) return null;
  const request = { scope };
  koshienAdminFinalizeBusy = request;
  return request;
}

function isKoshienResultOperationCurrent(request) {
  return koshienAdminFinalizeBusy === request && isOnlineKoshienScopeCurrent(request.scope);
}

async function reloadKoshienResultOperation(request) {
  if (!isKoshienResultOperationCurrent(request)) return null;
  const scope = request.scope;
  const pending = loadKoshienOnlineState({ force: true, exactEventId: scope.eventId, expectedLeagueId: scope.leagueId });
  // The strict reload advances the read generation synchronously. Adopt only
  // that generation, not a different actor/club/event or a later reload.
  const next = captureOnlineKoshienScope();
  if (Object.keys(scope).some(key => key !== "version" && scope[key] !== next[key])
    || (next.version !== scope.version && next.version !== scope.version + 1)) {
    await pending;
    return null;
  }
  request.scope = next;
  const snapshot = await pending;
  return isKoshienResultOperationCurrent(request) ? snapshot : null;
}

function finishKoshienResultOperation(request) {
  if (koshienAdminFinalizeBusy !== request) return;
  koshienAdminFinalizeBusy = false;
  if (isOnlineKoshienScopeCurrent(request.scope)) render();
}

async function finalizeKoshienOnlineAsAdmin() {
  if (koshienResultOperationBusy() || !isCurrentUserAdmin()) return;
  const eventId = String(state.event?.id || "");
  if (!currentAuthUser() || !eventId
    || String(loadedKoshienOnlineEventId || "") !== eventId
    || String(onlineKoshienEventId || "") !== eventId
    || !/^[0-9a-f]{32}$/.test(String(loadedKoshienResultRevision || ""))) {
    window.alert("最新のオンライン大会情報を再読込してから操作してください。");
    return;
  }
  if (state.event.status !== "resultWait"
    || (state.event.approvalPolicy || state.approvalPolicy) !== "admin") {
    window.alert("現在の大会状態・承認方式ではオンライン確定できません。");
    return;
  }
  const service = window.YosoDataService?.koshien;
  if (!service?.finalizeAdminResults) {
    window.alert("オンライン確定機能を利用できません。");
    return;
  }
  if (!window.confirm("保存済みの全48試合と得点を確認し、大会結果をオンラインで確定しますか？")) return;
  const request = beginKoshienResultOperation();
  if (!request) return;
  try {
    const response = await service.finalizeAdminResults(eventId, loadedKoshienResultRevision);
    if (!isKoshienResultOperationCurrent(request)) return;
    if (response?.event_status !== "finalized") throw new Error("確定結果を確認できませんでした。");
    const snapshot = await reloadKoshienResultOperation(request);
    if (!isKoshienResultOperationCurrent(request)) return;
    if (!snapshot?.ok || String(state.event?.id || "") !== eventId
      || !isResultFinalized(state.event)) {
      throw new Error("確定処理の結果を再取得できませんでした。画面を再読込してください。");
    }
    setKoshienMatchMessage("大会結果がオンラインで確定しました。", "success");
  } catch (error) {
    if (isKoshienResultOperationCurrent(request)) {
      setKoshienMatchMessage(error?.message || "オンライン確定に失敗しました。", "error");
    }
  } finally {
    finishKoshienResultOperation(request);
  }
}

function submitResults() {
  if (isOnlineKoshienResultFlow()) return finalizeKoshienOnlineAsAdmin();
  ensureResultFlow();
  const name = currentParticipantName();
  state.event.resultFlow.status = "submitted";
  state.event.resultFlow.submittedBy = name;
  state.event.resultFlow.submittedAt = new Date().toISOString();
  state.event.resultFlow.approvals[name] = state.event.resultFlow.submittedAt;
  finalizeResultsIfReady();
  render();
}

function approveResults(name) {
  if (isOnlineKoshienResultFlow()) return;
  ensureResultFlow();
  const approver = name || currentParticipantName();
  if (!approver) return;
  state.event.resultFlow.status = state.event.resultFlow.status === "none" ? "submitted" : state.event.resultFlow.status;
  state.event.resultFlow.approvals[approver] = new Date().toISOString();
  finalizeResultsIfReady();
  render();
}

function finalizeResultsIfReady() {
  if (isOnlineKoshienResultFlow()) return;
  ensureResultFlow();
  if (approvalCount(state.event) < requiredApprovalCountForEvent(state.event)) return;
  state.event.resultFlow.status = "finalized";
  state.event.resultFlow.finalizedAt ||= new Date().toISOString();
  state.event.status = "finalized";
}

function ensureResultFlow() {
  if (!state.event.resultFlow) state.event.resultFlow = createResultFlow();
  state.event.resultFlow = normalizeResultFlow(state.event.resultFlow, state.participants);
}

function renderApprovalPolicy() {
  if (!els.approvalPolicyGroup) return;
  const policy = state.event?.approvalPolicy || state.approvalPolicy || "half";
  const onlineKoshien = isOnlineKoshienResultFlow();
  els.approvalPolicyGroup.querySelectorAll("[data-approval-policy]").forEach((button) => {
    button.disabled = onlineKoshien;
    button.classList.toggle("is-active", button.dataset.approvalPolicy === policy);
  });
  const note = document.querySelector("#onlineKoshienApprovalPolicyNote");
  if (note) note.hidden = !onlineKoshien;
}

function missingPredictionCount(name) {
  return missingPredictionCountForEvent(state.event, name);
}

function missingPredictionCountForEvent(event, name) {
  if (scopedLocalWorkspaceReady() && scopedLocalWorkspace.ids.has(event.id) && !Object.hasOwn(event.predictions || {}, name)) return 0;
  ensurePredictionForEvent(event, name);
  const prediction = event.predictions[name];
  const base = baseTemplateId(event.templateId);
  if (base === "rankingOdds") {
    return prediction.picks.filter((pick) => !pick).length;
  }
  if (base === "draft") {
    return prediction.teams.filter((team) => !team).length;
  }
  if (base === "koshien") {
    normalizeKoshienPrediction(event, name);
    if ((event.status || "open") !== "open") return 0;
    const pickCount = Number(event.config?.pickCount) || templates.koshien.pickCount;
    const picks = normalizeFixedArray(prediction.teams, pickCount);
    const pickMissing = picks.filter((team) => !team).length;
    return pickMissing + (prediction.captain ? 0 : 1);
  }
  if (base === "fightCard") {
    return (event.config?.markets || templates.fightCard.markets).filter((market) => !prediction.picks[market.id]).length;
  }
  if (base === "worldCup") {
    normalizeWorldCupPrediction(event, name);
    const phase = event.config?.activePhase || "phase1";
    const status = event.config?.phaseStatus?.[phase] || "locked";
    if (status !== "open") return 0;
    if (phase === "phase2") {
      const top4Missing = normalizeFixedArray(prediction.top4, 4).filter((country) => !country).length;
      const futuresMissing = normalizeWorldCupFutures(prediction.futures).filter((future) => !future.country || !future.finish).length;
      const awardsMissing = worldCupAwardMarkets.filter((award) => !prediction.awards?.[award.id]).length;
      return top4Missing + futuresMissing + awardsMissing;
    }
    if (phase === "phase3") {
      return prediction.finalScore?.home !== "" && prediction.finalScore?.away !== "" ? 0 : 1;
    }
    const groupMissing = (event.config?.groups || []).reduce((total, group) => {
      const pick = prediction.glPicks?.[group.id] || {};
      return total + (pick.first ? 0 : 1) + (pick.second ? 0 : 1);
    }, 0);
    const thirdMissing = normalizeFixedArray(prediction.thirdAdvancers, 8).filter((country) => !country).length;
    return groupMissing + thirdMissing;
  }
  return 0;
}

function ensurePredictionForEvent(event, name) {
  event.predictions ||= {};
  if (!event.predictions[name]) event.predictions[name] = createPrediction(event.templateId);
  if (baseTemplateId(event.templateId) === "koshien") normalizeKoshienPrediction(event, name);
  if (baseTemplateId(event.templateId) === "worldCup") normalizeWorldCupPrediction(event, name);
}

// datetime-local accepts no zone. Match the device time used by the event
// cards and the existing edit path without modifying the stored timestamp.
function deadlineInputValue(value) {
  if (!value || !/(?:Z|[+-]\d{2}:?\d{2})$/i.test(value)) return value || "";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, -1);
}

function formatDeadline(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("ja-JP", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

function formatDateTime(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("ja-JP", { year: "numeric", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

const ONLINE_DRAFT_RELEASED = false;

function tournamentCreationPolicy({ onlineConnected, hasUser, canManage }) {
  const onlineBlocked = Boolean(onlineConnected && hasUser && !ONLINE_DRAFT_RELEASED);
  return {
    canCreate: Boolean(canManage && !onlineBlocked),
    onlineBlocked,
  };
}

function renderTournamentCreateOptions() {
  if (!els.newTournamentTemplate) return;
  const currentValue = els.newTournamentTemplate.value || state.activeTemplate;
  const onlineKoshienAvailable = ONLINE_DRAFT_RELEASED && Boolean(window.YosoDataService?.shouldAutoSaveKoshien?.());
  els.newTournamentTemplate.innerHTML = Object.values(templates).map((template) => {
    const onlineSupported = baseTemplateId(template.id) === "koshien" && onlineKoshienAvailable;
    const label = onlineSupported ? "オンライン対応" : onlineWorkspaceMode && baseTemplateId(template.id) === "koshien" ? "現在利用不可" : "端末内のみ";
    return `<option value="${escapeAttr(template.id)}" ${template.id === currentValue ? "selected" : ""}>${escapeHtml(template.name)}（${label}）</option>`;
  }).join("");
}

function createTournamentFromSettings({ fallbackName } = {}) {
  const templateId = els.newTournamentTemplate?.value || state.activeTemplate || "rankingOdds";
  const template = templates[templateId] || templates.rankingOdds;
  const name = els.newTournamentName?.value.trim() || fallbackName || template.eventName;
  const event = createEvent(templateId, state.participants, {
    name,
    sport: els.newTournamentSport?.value || template.sport || "other",
    deadline: els.newTournamentDeadline?.value || "",
    status: tournamentStatusFromDeadline(els.newTournamentDeadline?.value || ""),
    approvalPolicy: state.approvalPolicy || "half",
  });
  return event;
}

// Explicit online draft creation is intentionally separate from ordinary saves.
let onlineKoshienDraftCreating = false;

// Keep one unresolved create request per authenticated user/club in this tab.
// Persist before any network write, so an ambiguous response or page reload
// cannot turn the same request into a second INSERT with a different ID.
// Stable per creator and exact creation inputs across tabs/devices. Existing
// pending records keep their original IDs for compatibility. Never use upsert.
async function stableKoshienDraftId(userId, leagueId, name, season, deadline) {
  if (!globalThis.crypto?.subtle || typeof TextEncoder !== "function") {
    throw new Error("安全な大会作成IDを生成できません。HTTPS接続を確認してください。");
  }
  const canonical = JSON.stringify(["yoso-koshien-create-v1", userId, leagueId, name, season, new Date(deadline).toISOString()]);
  const digest = new Uint8Array(await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonical)));
  const bytes = digest.slice(0, 16);
  // RFC 9562 UUIDv8 layout: custom deterministic data with standard variant.
  bytes[6] = (bytes[6] & 15) | 128;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, value => value.toString(16).padStart(2, "0")).join("");
  return [hex.slice(0,8), hex.slice(8,12), hex.slice(12,16), hex.slice(16,20), hex.slice(20)].join("-");
}

function pendingKoshienDraftKey(userId, leagueId) {
  return "yoso-koshien-create-pending-v1:" + JSON.stringify([userId, leagueId]);
}

function readPendingKoshienDraft(userId, leagueId) {
  const raw = sessionStorage.getItem(pendingKoshienDraftKey(userId, leagueId));
  if (!raw) return null;
  const record = JSON.parse(raw);
  const fields = JSON.parse(record.signature);
  if (!Array.isArray(fields) || fields.length !== 5 || fields[0] !== userId || fields[1] !== leagueId
    || typeof fields[2] !== "string" || !fields[2].trim()
    || !Number.isInteger(fields[3]) || fields[3] < 2020 || fields[3] > 2035
    || typeof fields[4] !== "string" || !Number.isFinite(Date.parse(fields[4]))
    || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(record.eventId || "")) {
    throw new Error("前回の大会作成記録を確認できません。大会一覧を確認してください。");
  }
  return { signature: record.signature, eventId: record.eventId, name: fields[2], season: fields[3], deadline: fields[4] };
}

function rememberPendingKoshienDraft(userId, leagueId, signature, eventId) {
  sessionStorage.setItem(pendingKoshienDraftKey(userId, leagueId), JSON.stringify({ signature, eventId }));
  const saved = readPendingKoshienDraft(userId, leagueId);
  if (!saved || saved.eventId !== eventId || saved.signature !== signature) {
    throw new Error("再試行用の大会IDを保存できません。作成は実行していません。");
  }
}

function clearPendingKoshienDraft(userId, leagueId, eventId) {
  try {
    const record = readPendingKoshienDraft(userId, leagueId);
    if (record?.eventId === eventId) sessionStorage.removeItem(pendingKoshienDraftKey(userId, leagueId));
  } catch (error) {
    console.warn("Koshien draft recovery record cleanup failed", error);
  }
}

function restorePendingKoshienDraft() {
  if (!isClubAdmin() || onlineKoshienDraftCreating || pendingKoshienLoadPromise) return;
  const userId = String(currentAuthUser()?.id || "");
  const leagueId = String(onlineLeagueId || "");
  if (!userId || !leagueId) return;
  try {
    const record = readPendingKoshienDraft(userId, leagueId);
    if (!record) return;
    if (els.newTournamentTemplate) els.newTournamentTemplate.value = "koshien";
    if (els.newTournamentSport) els.newTournamentSport.value = "baseball";
    if (els.newTournamentName) els.newTournamentName.value = record.name;
    if (els.newTournamentSeason) els.newTournamentSeason.value = String(record.season);
    if (els.newTournamentDeadline) els.newTournamentDeadline.value = record.deadline;
    setConnectionMessage("前回の作成内容を復元しました。大会一覧に該当大会があれば選択し、なければ同じ内容で作成を再試行してください。");
  } catch (error) {
    window.alert(error?.message || "前回の作成内容を確認できませんでした。");
  }
}

function discardPendingKoshienDraftRecord() {
  if (!isClubAdmin() || onlineKoshienDraftCreating || pendingKoshienLoadPromise) return;
  const userId = String(currentAuthUser()?.id || "");
  const leagueId = String(onlineLeagueId || "");
  if (!userId || !leagueId) return;
  if (!window.confirm("大会一覧で前回の大会が存在しないことを確認しましたか？ このタブの再試行記録だけを解除します。サーバー上の大会は削除されず、再作成すると重複する可能性があります。")) return;
  try {
    sessionStorage.removeItem(pendingKoshienDraftKey(userId, leagueId));
    renderOnlineKoshienCatalog();
  } catch (error) {
    window.alert(error?.message || "再試行記録を解除できませんでした。");
  }
}

async function createTournamentFromSettingsAction(options = {}) {
  if (!ONLINE_DRAFT_RELEASED && isSupabaseAuthEnabled()) return;
  if (isSupabaseAuthEnabled() && currentAuthUser() && !isClubAdmin()) return;
  const event = createTournamentFromSettings(options);
  const onlineKoshien = baseTemplateId(event.templateId) === "koshien"
    && Boolean(window.YosoDataService?.shouldAutoSaveKoshien?.());
  if (!onlineKoshien) {
    if (onlineWorkspaceMode) {
      if (baseTemplateId(event.templateId) === "koshien" || !scopedLocalWorkspaceReady()) {
        window.alert("端末内保存には利用可能な形式と確認済みのクラブが必要です。");
        return;
      }
      if (scopedLocalWorkspace.conflict) {
        window.alert("別タブで端末内データが変更されました。再読込してから大会を作成してください。");
        return;
      }
      scopedLocalWorkspace.ids.add(event.id);
    }
    const saved = addAndSelectEvent(event);
    render();
    if (onlineWorkspaceMode && !saved) window.alert("端末内大会を保存できませんでした。別タブやブラウザの保存設定を確認してください。");
    return;
  }
  if (onlineKoshienDraftCreating) return;
  const userId = String(currentAuthUser()?.id || "");
  const leagueId = String(onlineLeagueId || "");
  const originalEventId = String(state.activeEventId || state.event?.id || "");
  const season = Number(els.newTournamentSeason?.value);
  const deadline = String(event.deadline || "");
  const name = els.newTournamentName?.value.trim() || `夏の甲子園${season} YOSO`;
  if (!userId || !leagueId || !isClubAdmin()
    || typeof window.YosoDataService?.koshien?.createDraft !== "function"
    || !Number.isInteger(season) || season < 2020 || season > 2035
    || !deadline || !Number.isFinite(Date.parse(deadline)) || Date.parse(deadline) <= Date.now()) {
    window.alert("管理者ログイン・クラブ・大会年度・未来の締切を確認してください。");
    return;
  }
  if (pendingKoshienLoadPromise) {
    window.alert("大会の読込が完了してから作成してください。");
    return;
  }
  const signature = JSON.stringify([userId, leagueId, name, season, deadline]);
  let eventId;
  onlineKoshienDraftCreating = true;
  let inserted = false;
  try {
    const pending = readPendingKoshienDraft(userId, leagueId);
    if (pending && pending.signature !== signature) {
      window.alert("前回の大会作成結果が未確認です。大会一覧の確認または前回の作成内容の復元を先に行ってください。");
      return;
    }
    if (!window.confirm(pending
      ? `「${name}」の前回の作成を同じ大会IDで再確認しますか？`
      : `${season}年の甲子園大会「${name}」を準備中として作成します。結果確定は管理者承認のみです。同じ管理者・クラブ・大会名・年度・締切での作成は同じ大会として扱います。`)) return;
    eventId = pending?.eventId || await stableKoshienDraftId(userId, leagueId, name, season, deadline);
    if (!isClubAdmin() || String(currentAuthUser()?.id || "") !== userId
      || String(onlineLeagueId || "") !== leagueId
      || String(state.activeEventId || state.event?.id || "") !== originalEventId
      || pendingKoshienLoadPromise) {
      throw new Error("作成対象のクラブ・大会またはログイン状態が変わりました。大会作成は実行していません。");
    }
    rememberPendingKoshienDraft(userId, leagueId, signature, eventId);
    const response = await window.YosoDataService.koshien.createDraft({
      eventId, leagueId, name, season, deadline,
    });
    if (!response?.ok || response.eventId !== eventId || response.status !== "draft") {
      throw new Error("新規大会を確認できませんでした。");
    }
    inserted = true;
    if (String(currentAuthUser()?.id || "") !== userId
      || String(onlineLeagueId || "") !== leagueId
      || String(state.activeEventId || state.event?.id || "") !== originalEventId) {
      throw new Error("大会は保存されましたが、選択先が変わりました。画面を再読込してください。");
    }
    const snapshot = await loadKoshienOnlineState({
      force: true, exactEventId: eventId, expectedLeagueId: leagueId,
    });
    if (!snapshot?.ok || String(snapshot.event?.id || "") !== eventId
      || snapshot.event.status !== "draft" || String(state.event?.id || "") !== eventId) {
      throw new Error("大会は保存されましたが、再取得を確認できませんでした。再読込してください。");
    }
    clearPendingKoshienDraft(userId, leagueId, eventId);
    await refreshOnlineKoshienCatalog();
    if (String(currentAuthUser()?.id || "") !== userId || String(onlineLeagueId || "") !== leagueId
      || String(state.activeEventId || state.event?.id || "") !== eventId) return;
    if (els.newTournamentName) els.newTournamentName.value = "";
    setConnectionMessage(response.recovered ? "前回作成した準備中の甲子園大会を確認しました。" : "新しい甲子園大会を準備中として保存しました。");
    render();
  } catch (error) {
    // Keep the request ID on an ambiguous failure; retry cannot insert a
    // second event or overwrite the first one. Never report local success.
    window.alert(error?.message || (inserted
      ? "大会は保存されましたが、再取得できませんでした。"
      : "大会を作成できませんでした。"));
  } finally {
    onlineKoshienDraftCreating = false;
    renderOnlineKoshienCatalog();
  }
}

function tournamentStatusFromDeadline(deadline) {
  if (!deadline) return "open";
  const time = new Date(deadline).getTime();
  if (Number.isNaN(time)) return "open";
  return time <= Date.now() ? "resultWait" : "open";
}

function addAndSelectEvent(event) {
  state.events ||= [];
  state.events.push(event);
  setActiveEvent(event.id);
  if (els.newTournamentName) els.newTournamentName.value = "";
  return persist();
}

function rankingOnlineEventReady() {
  return Boolean(onlineKoshienCatalogScope())
    && baseTemplateId(state.event?.templateId) === "koshien"
    && onlineKoshienLoadState.status === "ready"
    && loadedKoshienOnlineEventId === state.event.id
    && lastKoshienOnlineLoadUserId === currentAuthUser()?.id;
}

function rankingEventChoices() {
  if (!onlineWorkspaceMode) return (state.events || []).map(row => ({ row, kind: "local" }));
  const online = [...onlineKoshienCatalogView().rows];
  if (rankingOnlineEventReady() && !online.some(row => row.id === state.event.id)) online.unshift(state.event);
  const local = scopedLocalWorkspaceReady()
    ? (state.events || []).filter(row => scopedLocalWorkspace.ids.has(row.id) && baseTemplateId(row.templateId) !== "koshien")
    : [];
  const choices = [...online.map(row => ({ row, kind: "online" })), ...local.map(row => ({ row, kind: "local" }))];
  // A duplicate id must not let a local event open a different online event.
  const counts = new Map();
  for (const { row } of choices) counts.set(row.id, (counts.get(row.id) || 0) + 1);
  return choices.filter(({ row }) => row.id && counts.get(row.id) === 1);
}

function rankingEventReady() {
  if (!state.event?.id || state.activeEventId !== state.event.id) return false;
  if (onlineWorkspaceMode && onlineKoshienLoadState.status === "loading") return false;
  const choice = rankingEventChoices().find(({ row }) => row.id === state.event.id);
  if (!choice) return false;
  if (choice.kind === "local" && rankingLocalReturn?.eventId === state.event.id
    && rankingLocalReturn.scope === onlineKoshienCatalogScope()) return false;
  return choice.kind === "online" ? rankingOnlineEventReady()
    : !onlineWorkspaceMode || (scopedLocalWorkspaceReady()
      && scopedLocalWorkspace.ids.has(state.event.id) && baseTemplateId(state.event.templateId) !== "koshien");
}

function renderRankingEventOptions() {
  const select = els.rankingEventSelect;
  if (!select) return;
  const catalog = onlineWorkspaceMode ? onlineKoshienCatalogView() : null;
  const loading = onlineWorkspaceMode && onlineKoshienLoadState.status === "loading";
  const ready = rankingEventReady();
  const choices = rankingEventChoices();
  select.replaceChildren(...choices.map(({ row, kind }) => {
    const scope = !onlineWorkspaceMode ? "" : kind === "local" ? "端末内のみ・" : "オンライン・";
    const label = row.status === "archive" ? "アーカイブ・" : "";
    return new Option(scope + label + (row.name || "名称未設定"), row.id);
  }));
  if (!ready) select.prepend(new Option(loading ? "読込中…" : "大会を選択してください", ""));
  select.value = ready ? state.event.id : "";
  select.disabled = loading || !choices.length;
  els.scoreboard.hidden = !ready;
  els.insightBand.hidden = !ready;
  els.saveButton.disabled = !ready;
  const hint = ready ? "大会を変更すると予想・編集画面も切り替わります。変更前に入力内容を保存してください。"
    : loading ? "順位を読み込んでいます。"
    : choices.length ? "順位を確認する大会を選んでください。" : "表示できる大会がありません。ホームで大会を確認してください。";
  els.rankingEventNote.textContent = catalog?.truncated ? hint + " オンライン大会一覧は最新100件までです。" : hint;
}

async function changeRankingEvent() {
  const id = els.rankingEventSelect.value;
  const choice = rankingEventChoices().find(({ row }) => row.id === id);
  if (!choice || (onlineWorkspaceMode && onlineKoshienLoadState.status === "loading")) {
    renderRankingEventOptions();
    return;
  }
  if (rankingEventReady() && id === state.event.id) return;
  if (onlineWorkspaceMode && state.event?.id
    && !window.confirm("大会を切り替えますか？予想・編集画面の未保存の入力は失われます。")) {
    renderRankingEventOptions();
    return;
  }
  if (choice.kind === "online") {
    // An unsuccessful online read must not appear to select the previous local event.
    const returnTo = scopedLocalWorkspaceReady() && scopedLocalWorkspace.ids.has(state.event?.id)
      ? { eventId: state.event.id, scope: onlineKoshienCatalogScope() } : null;
    rankingLocalReturn = returnTo;
    const selected = await selectOnlineKoshienCatalogEvent(id);
    if (selected && rankingLocalReturn === returnTo) rankingLocalReturn = null;
    renderRankingEventOptions();
    renderDashboard();
  } else {
    rankingLocalReturn = null;
    setActiveEvent(id);
    render();
  }
}

function renderArchive() {
  if (!els.archiveList) return;
  const archived = eventsByStatus("archive");
  els.archiveList.innerHTML = archived.length
    ? archived.map((event) => `
      <div class="history-row">
        <span>${escapeHtml(sportMeta(event.templateId).label)} / ${escapeHtml(templates[event.templateId]?.name || "ルール")}</span>
        <strong>${escapeHtml(event.name)}</strong>
        <small>参加者 ${state.participants.length}人 / 大会別ランキングと振り返り用に保存</small>
      </div>
    `).join("")
    : `<div class="history-row"><strong>アーカイブ済みの大会はまだありません</strong><small>結果確定後の大会がここに入ります。</small></div>`;
}

function renderOnlineKoshienCatalog() {
  const host = els.onlineKoshienCatalog;
  if (!host) return;
  const scope = onlineKoshienCatalogScope();
  host.hidden = !scope;
  if (!scope) { host.innerHTML = ""; return; }
  const view = onlineKoshienCatalog.scope === scope ? onlineKoshienCatalog : { rows: [], busy: false, error: "", truncated: false };
  const label = view.busy ? "読込中…" : "オンライン大会を更新";
  let recoveryMarkup = "";
  if (isClubAdmin()) {
    const [userId, leagueId] = JSON.parse(scope);
    try {
      const pending = readPendingKoshienDraft(userId, leagueId);
      if (pending) {
        recoveryMarkup = `<p class="field-note">作成結果が未確認：${escapeHtml(pending.name)}（${pending.season}年）。大会一覧を更新して確認してください。</p>
          <button type="button" class="ghost-button small-button" data-koshien-restore-pending>前回の作成内容を復元</button>
          <button type="button" class="ghost-button small-button" data-koshien-discard-pending>記録のみ解除</button>`;
      }
    } catch (error) {
      recoveryMarkup = '<p class="field-note">作成記録を確認できません。大会一覧を確認してください。</p><button type="button" class="ghost-button small-button" data-koshien-discard-pending>記録のみ解除</button>';
    }
  }
  host.innerHTML = `
    <button class="ghost-button small-button" type="button" data-online-koshien-list-refresh ${view.busy ? "disabled" : ""}>${label}</button>
    ${view.error ? `<p class="auth-message is-error" role="status">${escapeHtml(view.error)}</p>` : ""}
    ${recoveryMarkup}
    ${view.truncated ? '<p class="field-note">最新100件を表示しています。</p>' : ""}
    ${view.rows.map(row => `
      <article class="tournament-manage-row">
        <div>
          <span>${escapeHtml(statusLabel(row.status))}${row.season ? " / " + escapeHtml(String(row.season)) + "年" : ""}</span>
          <strong>${escapeHtml(row.name || "甲子園大会")}</strong>
          <small>${row.prediction_deadline ? "締切 " + escapeHtml(formatDeadline(row.prediction_deadline)) : ""}</small>
        </div>
        <button type="button" data-online-koshien-select="${escapeAttr(row.id)}">${row.id === loadedKoshienOnlineEventId && row.id === state.activeEventId ? "再読込" : "選択"}</button>
      </article>`).join("")}
    ${!view.busy && !view.error && !view.rows.length ? '<p class="field-note">オンライン大会がないか、一覧が未取得です。</p>' : ""}
  `;
}

async function selectTournamentFromUi(eventId) {
  const id = String(eventId || "");
  if (!id) return;
  const scope = onlineKoshienCatalogScope();
  const row = scope && onlineKoshienCatalog.scope === scope
    ? onlineKoshienCatalog.rows.find(item => String(item.id) === id) : null;
  const local = (state.events || []).find(item => String(item.id) === id);
  const online = Boolean(row) || (isSupabaseAuthEnabled() && currentAuthUser()
    && local && baseTemplateId(local.templateId) === "koshien"
    && window.YosoDataService?.shouldAutoSaveKoshien?.());
  if (!online) {
    if (local) { setActiveEvent(id); render(); }
    return;
  }
  if (!scope || pendingKoshienLoadPromise || onlineKoshienDraftCreating) {
    window.alert("オンラインクラブまたは読込状況を確認してください。");
    return;
  }
  const [userId, leagueId] = JSON.parse(scope);
  const snapshot = await loadKoshienOnlineState({ force: true, exactEventId: id, expectedLeagueId: leagueId });
  if (!snapshot?.ok || String(snapshot.event?.id || "") !== id || String(state.event?.id || "") !== id) {
    window.alert("選択した大会を読み込めませんでした。大会一覧を更新してください。");
    return;
  }
  // Explicit selection and exact read of the pending ID resolves the ambiguity,
  // even if another administrator has since prepared or opened the event.
  if (onlineKoshienCatalogScope() === scope) clearPendingKoshienDraft(userId, leagueId, id);
  await refreshOnlineKoshienCatalog();
}

function renderTournamentManageList() {
  renderOnlineKoshienCatalog();
  if (!els.tournamentManageList) return;
  const scope = onlineKoshienCatalogScope();
  const events = (state.events || []).filter(event => !scope || baseTemplateId(event.templateId) !== "koshien"
    || (String(event.id) === String(loadedKoshienOnlineEventId) && String(event.id) === String(state.activeEventId)));
  const onlineClubMode = isSupabaseAuthEnabled() && Boolean(currentAuthUser());
  const canManage = !onlineClubMode || isClubAdmin();
  const creationPolicy = tournamentCreationPolicy({
    onlineConnected: isSupabaseAuthEnabled(),
    hasUser: Boolean(currentAuthUser()),
    canManage,
  });
  if (els.settingsNewEventButton) els.settingsNewEventButton.disabled = !creationPolicy.canCreate;
  if (els.newEventButton) els.newEventButton.disabled = !creationPolicy.canCreate;
  els.tournamentCreateControls?.forEach((control) => { control.disabled = !creationPolicy.canCreate; });
  if (els.onlineTournamentCreateNotice) {
    els.onlineTournamentCreateNotice.hidden = !creationPolicy.onlineBlocked;
  }
  els.tournamentManageList.innerHTML = events.length
    ? events.map((event) => {
      const isActive = event.id === state.activeEventId;
      return `
        <article class="tournament-manage-row ${isActive ? "is-active" : ""}">
          <div>
            <span>${escapeHtml(statusLabel(event.status))} / ${escapeHtml(templates[event.templateId]?.name || "ルール")}</span>
            <strong>${escapeHtml(event.name)}</strong>
            <small>${escapeHtml(sportMeta(event.templateId).label)}${event.deadline ? ` / 締切 ${escapeHtml(formatDeadline(event.deadline))}` : ""}</small>
          </div>
          <div class="tournament-manage-actions">
            <button type="button" data-event-manage="select" data-event-id="${escapeAttr(event.id)}">選択</button>
            ${canManage ? `
              ${isSupabaseAuthEnabled() && baseTemplateId(event.templateId) === "koshien"
                ? (isActive && event.status === "finalized" && isResultFinalized(event)
                  ? `<button type="button" data-event-status="archive" data-event-id="${escapeAttr(event.id)}">アーカイブ</button>`
                  : "")
                : `<button type="button" data-event-status="open" data-event-id="${escapeAttr(event.id)}">受付</button>
                  <button type="button" data-event-status="resultWait" data-event-id="${escapeAttr(event.id)}">結果待ち</button>
                  <button type="button" data-event-status="archive" data-event-id="${escapeAttr(event.id)}">アーカイブ</button>`}
              ${isProtectedOnlineKoshienEvent(event) ? "" : `<button type="button" class="danger-action" data-event-delete data-event-id="${escapeAttr(event.id)}">削除</button>`}
            ` : ""}
          </div>
        </article>
      `;
    }).join("")
    : emptyTournamentMarkup("大会はまだありません");
}

function statusLabel(status) {
  if (status === "draft") return "準備中";
  if (status === "resultWait") return "結果待ち";
  if (status === "finalized") return "結果確定";
  if (status === "archive") return "アーカイブ";
  return "予想受付中";
}

function renderParticipants() {
  if (!els.participantList) return;
  const onlineClubMode = isSupabaseAuthEnabled() && Boolean(currentAuthUser());
  if (els.participantName) els.participantName.disabled = onlineClubMode;
  if (els.addParticipantButton) els.addParticipantButton.disabled = onlineClubMode;
  els.participantList.innerHTML = "";
  state.participants.forEach((name) => {
    const chip = document.createElement("span");
    chip.className = "chip";
    chip.innerHTML = `<span>${escapeHtml(name)}</span>${onlineClubMode ? "" : `<button type="button" aria-label="${escapeHtml(name)}を削除">×</button>`}`;
    chip.querySelector("button")?.addEventListener("click", () => {
      state.participants = state.participants.filter((item) => item !== name);
      (state.events || []).forEach((event) => delete event.predictions?.[name]);
      render();
    });
    els.participantList.append(chip);
  });
  if (onlineClubMode) {
    const helper = document.createElement("p");
    helper.className = "helper-text";
    helper.textContent = "クラブ参加者の追加・削除は加入申請とメンバー管理を使います。";
    els.participantList.append(helper);
  }
}

function renderLeagueAdminManager() {
  if (!els.leagueAdminManager) return;
  if (!isSupabaseAuthEnabled() || !currentAuthUser()) {
    els.leagueAdminManager.innerHTML = `<p class="helper-text">オンラインログイン後に管理者を設定できます。</p>`;
    return;
  }
  const viewer = currentAuthUser();
  const verified = clubPathwayState.myClubsViewerId === viewer.id;
  if (verified && !activeClubRecord()) {
    els.leagueAdminManager.innerHTML = "";
    return;
  }
  if (!onlineLeagueMembers.length) {
    els.leagueAdminManager.innerHTML = `<p class="helper-text">リーグ参加者を読み込んでいます。</p>`;
    return;
  }
  const canManage = isClubOwner();
  els.leagueAdminManager.innerHTML = `
    <div class="league-admin-list">
      ${onlineLeagueMembers.map((member) => {
        const isOwner = member.role === "owner";
        const isCoOwner = member.role === "co_owner" || member.role === "admin";
        const self = member.userId === viewer.id;
        const canToggleAdmin = !self && !isOwner && canManage;
        const canRemove = !self && member.role === "member" && isClubAdmin();
        return `
          <div class="league-admin-row">
            <div>
              <strong>${escapeHtml(member.displayName)}</strong>
              <span>${escapeHtml(clubRoleLabel(self && verified ? viewer.clubRole : member.role))}</span>
            </div>
            ${canToggleAdmin ? `<button
                class="ghost-button"
                type="button"
                data-league-admin-toggle="${escapeAttr(member.userId)}"
                data-make-admin="${isCoOwner ? "false" : "true"}"
                ${onlineLeagueAdminBusy() ? "disabled" : ""}
              >${isCoOwner ? "Co-Ownerを解除" : "Co-Ownerにする"}</button>` : ""}
              ${canRemove ? `<button class="ghost-button danger-action" type="button" data-league-member-remove="${escapeAttr(member.userId)}" ${onlineLeagueAdminBusy() ? "disabled" : ""}>削除</button>` : ""}
          </div>`;
      }).join("")}
    </div>
    <p class="auth-message" role="status">${escapeHtml(onlineLeagueAdminMessage || (canManage ? "CLUB OwnerだけがCo-Ownerを管理できます。" : "Co-Owner管理はCLUB Ownerだけが行えます。"))}</p>
  `;
  els.leagueAdminManager.querySelectorAll("[data-league-admin-toggle]").forEach((button) => {
    button.addEventListener("click", () => changeLeagueAdminRole(button));
  });
  els.leagueAdminManager.querySelectorAll("[data-league-member-remove]").forEach((button) => {
    button.addEventListener("click", () => removeLeagueMember(button));
  });
}

function onlineLeagueAdminBusy() {
  return !!onlineLeagueAdminSaving && isOnlineKoshienScopeCurrent(onlineLeagueAdminSaving.scope);
}

function beginOnlineLeagueAdminOperation() {
  const scope = captureOnlineKoshienScope();
  if (onlineLeagueAdminBusy() || !scope.userId || !scope.leagueId
    || (scope.configLeagueId && scope.configLeagueId !== scope.leagueId)) return null;
  const request = { scope };
  onlineLeagueAdminSaving = request;
  return request;
}

function isOnlineLeagueAdminOperationCurrent(request) {
  return onlineLeagueAdminSaving === request && isOnlineKoshienScopeCurrent(request.scope);
}

async function reloadOnlineLeagueAdminOperation(request) {
  if (!isOnlineLeagueAdminOperationCurrent(request)) return;
  const scope = request.scope;
  lastKoshienOnlineLoadUserId = "";
  const pending = loadKoshienOnlineState({ force: true, expectedLeagueId: scope.leagueId });
  const next = captureOnlineKoshienScope();
  if (Object.keys(scope).every(key => key === "version" || scope[key] === next[key])
    && (next.version === scope.version || next.version === scope.version + 1)) {
    request.scope = next;
  }
  await pending;
}

function finishOnlineLeagueAdminOperation(request) {
  if (onlineLeagueAdminSaving !== request) return;
  const current = isOnlineLeagueAdminOperationCurrent(request);
  onlineLeagueAdminSaving = null;
  if (current) {
    renderAuthState();
    renderLeagueAdminManager();
  }
}

async function changeLeagueAdminRole(button) {
  if (!isClubOwner() || onlineLeagueAdminBusy()) return;
  const userId = String(button.dataset.leagueAdminToggle || "");
  const makeAdmin = button.dataset.makeAdmin === "true";
  const member = onlineLeagueMembers.find((row) => row.userId === userId);
  if (!member || !onlineLeagueId) return;
  const actionLabel = makeAdmin ? "Co-Ownerに変更" : "Co-Ownerを解除";
  if (!window.confirm(`${member.displayName}さんを${actionLabel}しますか？`)) return;

  const request = beginOnlineLeagueAdminOperation();
  if (!request) return;
  onlineLeagueAdminMessage = `${actionLabel}しています…`;
  renderLeagueAdminManager();
  try {
    globalThis.YosoRankingV1?.invalidate();
    const service = window.YosoDataService;
    if (typeof service?.league?.manageAdmin !== "function") throw new Error("管理者権限を変更できませんでした。");
    await service.league.manageAdmin({ leagueId: request.scope.leagueId, userId, makeAdmin });
    if (!isOnlineLeagueAdminOperationCurrent(request)) return;
    const user = await service.auth.currentUser();
    if (!isOnlineLeagueAdminOperationCurrent(request)) return;
    if (String(user?.id || "") !== request.scope.userId) throw new Error("ログイン状態を再確認してください。");
    applyOnlineAuthUser(user);
    if (!isOnlineLeagueAdminOperationCurrent(request)) return;
    onlineLeagueAdminMessage = `${member.displayName}さんの権限を更新しました。`;
    await reloadOnlineLeagueAdminOperation(request);
  } catch (error) {
    if (!isOnlineLeagueAdminOperationCurrent(request)) return;
    onlineLeagueAdminMessage = /last league admin/i.test(error?.message || "")
      ? "最後の管理者は解除できません。先に別の管理者を追加してください。"
      : (error?.message || "管理者権限を変更できませんでした。");
  } finally {
    finishOnlineLeagueAdminOperation(request);
  }
}

async function removeLeagueMember(button) {
  if (!isClubAdmin() || onlineLeagueAdminBusy()) return;
  const userId = String(button.dataset.leagueMemberRemove || "");
  const member = onlineLeagueMembers.find((row) => row.userId === userId);
  if (!member || !onlineLeagueId) return;
  if (!window.confirm(`${member.displayName}さんをクラブから削除しますか？`)) return;

  const request = beginOnlineLeagueAdminOperation();
  if (!request) return;
  onlineLeagueAdminMessage = "メンバーを削除しています…";
  renderLeagueAdminManager();
  try {
    globalThis.YosoRankingV1?.invalidate();
    const service = window.YosoDataService;
    if (typeof service?.league?.removeMember !== "function") throw new Error("メンバーを削除できませんでした。");
    await service.league.removeMember({ leagueId: request.scope.leagueId, userId });
    if (!isOnlineLeagueAdminOperationCurrent(request)) return;
    onlineLeagueAdminMessage = `${member.displayName}さんを削除しました。`;
    await reloadOnlineLeagueAdminOperation(request);
  } catch (error) {
    if (!isOnlineLeagueAdminOperationCurrent(request)) return;
    onlineLeagueAdminMessage = error?.message || "メンバーを削除できませんでした。";
  } finally {
    finishOnlineLeagueAdminOperation(request);
  }
}

function renderTemplates() {
  if (!els.templateGrid) return;
  els.templateGrid.innerHTML = "";
  Object.values(templates).forEach((template) => {
    const button = document.createElement("button");
    button.className = `template-card ${template.id === state.activeTemplate ? "active" : ""}`;
    button.innerHTML = `<strong>${template.name}</strong><span>${template.subtitle}</span>`;
    button.addEventListener("click", () => {
      state.activeTemplate = template.id;
      if (els.newTournamentTemplate) els.newTournamentTemplate.value = template.id;
      render();
    });
    els.templateGrid.append(button);
  });
}

function renderPresetDescription() {
  if (!els.presetDescription) return;
  const template = templates[state.activeTemplate] || templates.worldCup;
  els.presetDescription.innerHTML = `
    <strong>${escapeHtml(template.name)}</strong>
    <span>${escapeHtml(presetRuleDescriptions[template.id] || template.subtitle || "")}</span>
  `;
}

function resultFlowPanel() {
  if (baseTemplateId(state.event.templateId) === "worldCup") return "";
  ensureResultFlow();
  const flow = state.event.resultFlow;
  if (state.event.status === "open" && flow.status === "none") return "";
  const required = requiredApprovalCountForEvent(state.event);
  const approvedNames = Object.keys(flow.approvals || {}).filter((name) => flow.approvals[name]);
  const approvedText = approvedNames.length ? approvedNames.join("、") : "まだ承認なし";
  const isResultWait = state.event.status === "resultWait";
  const finalized = isResultFinalized(state.event);
  const onlineKoshien = isOnlineKoshienResultFlow();
  const adminPolicy = (state.event.approvalPolicy || state.approvalPolicy) === "admin";
  const canSubmit = isResultWait && isCurrentUserAdmin() && !finalized
    && (onlineKoshien ? adminPolicy : flow.status !== "submitted");
  const canApprove = !onlineKoshien && isResultWait && flow.status === "submitted" && !finalized;
  const approverOptions = state.participants
    .filter((name) => !flow.approvals?.[name])
    .map((name) => `<option value="${escapeAttr(name)}">${escapeHtml(name)}</option>`)
    .join("");
  const statusText = finalized
    ? "結果確定済み"
    : flow.status === "submitted"
      ? `承認待ち ${approvalCount(state.event)} / ${required}`
      : isResultWait
        ? "結果入力待ち"
        : "予想受付中";
  return `
    <div class="entry-block result-flow-panel">
      <div class="result-flow-head">
        <div>
          <span class="match-kicker">結果確定の進行</span>
          <h3>${escapeHtml(statusText)}</h3>
          <p class="helper-text">${escapeHtml(onlineKoshien && !adminPolicy
            ? "オンラインの複数人承認は現在準備中です。ローカル承認で確定することはできません。"
            : resultFlowMessage())}</p>
        </div>
        <span class="status-label ${finalized ? "open" : "pending"}">${escapeHtml(flow.status === "none" ? "未提出" : flow.status === "submitted" ? "承認待ち" : "確定")}</span>
      </div>
      <div class="result-flow-meta">
        <span>必要承認: ${required}人</span>
        <span>承認済み: ${escapeHtml(approvedText)}</span>
      </div>
      <div class="result-flow-actions">
        ${canSubmit ? `<button class="primary-button" type="button" data-result-submit>${onlineKoshien ? "オンラインで結果を確定" : "結果を提出"}</button>` : ""}
        ${canApprove && approverOptions ? `
          <select data-result-approver>${approverOptions}</select>
          <button class="ghost-button" type="button" data-result-approve>承認する</button>
        ` : ""}
        ${finalized && isCurrentUserAdmin()
          ? `<button class="ghost-button danger-action" type="button" data-result-reopen>結果確定を取り消す</button>`
          : ""}
      </div>
    </div>
  `;
}

function resultFlowMessage() {
  if (isResultFinalized(state.event)) return state.event.status === "archive"
    ? "アーカイブ済みです。管理者が確定を取り消すとアーカイブも解除されます。"
    : "承認条件を満たしたためランキングへ反映済みです。管理者は確定を取り消して修正できます。";
  if (state.event.status === "resultWait" && state.event.resultFlow?.status === "submitted") {
    return "結果は提出済みです。必要承認数に達するまでランキングには反映されません。";
  }
  if (state.event.status === "resultWait" && isOnlineKoshienResultFlow()) {
    return "保存済みの全試合と得点を確認し、管理者がオンラインで確定してください。";
  }
  if (state.event.status === "resultWait") return "管理者が結果を入力して提出すると、参加者承認へ進みます.";
  return "予想受付中です。結果はまだランキングに反映されません。";
}

async function reopenFinalizedResults() {
  if (!isCurrentUserAdmin() || !isResultFinalized(state.event)) return;
  const archived = state.event.status === "archive";
  const shouldSaveOnline = baseTemplateId(state.event?.templateId) === "koshien"
    && window.YosoDataService?.shouldAutoSaveKoshien?.();
  if (shouldSaveOnline && koshienResultOperationBusy()) return;
  if (!window.confirm(archived
    ? "アーカイブと結果確定を取り消しますか？大会は結果待ちに戻り、自動同期の対象に戻ります。入力済みの試合結果は残ります。"
    : "大会全体の結果確定を取り消しますか？入力済みの試合結果は残り、承認だけがリセットされます。")) return;
  const previousStatus = state.event.status;
  const previousFlow = JSON.parse(JSON.stringify(state.event.resultFlow || createResultFlow()));
  const request = shouldSaveOnline ? beginKoshienResultOperation() : null;
  if (shouldSaveOnline && !request) return;
  const applyReopenedState = () => {
    state.event.status = "resultWait";
    state.event.resultFlow.status = "none";
    state.event.resultFlow.submittedBy = "";
    state.event.resultFlow.submittedAt = "";
    state.event.resultFlow.approvals = {};
    state.event.resultFlow.finalizedAt = "";
    saveLocalStateOnly();
  };
  try {
    if (shouldSaveOnline) {
      if (!currentAuthUser()) throw new Error("オンラインの管理者ログインが必要です。");
      if (!window.YosoDataService?.koshien?.reopenKoshienResults) {
        throw new Error("結果確定取消のDB更新機能を利用できません。");
      }
      const reopenedEventId = request.scope.eventId;
      await window.YosoDataService.koshien.reopenKoshienResults(reopenedEventId);
      if (!isKoshienResultOperationCurrent(request)) return;
      const snapshot = await reloadKoshienResultOperation(request);
      if (!isKoshienResultOperationCurrent(request)) return;
      if (!snapshot?.ok || String(state.event?.id || "") !== reopenedEventId
        || state.event.status !== "resultWait"
        || state.event.resultFlow?.status !== "none"
        || (archived && snapshot.event?.archived_at !== null)) {
        throw new Error("サーバーで確定取消が受理されましたが、再取得できませんでした。画面を再読込してください。");
      }
    } else {
      applyReopenedState();
    }
    setKoshienMatchMessage("大会全体の結果確定を取り消しました。必要な結果を修正して再提出してください。", "success");
  } catch (error) {
    if (shouldSaveOnline) {
      if (!isKoshienResultOperationCurrent(request)) return;
      // Online reopen never mutates optimistically: preserve the server snapshot
      // instead of rolling an unrelated or newer event back to old local data.
      setKoshienMatchMessage(error?.message || "結果確定を取り消せませんでした。再読込してください。", "error");
    } else {
      state.event.status = previousStatus;
      state.event.resultFlow = previousFlow;
      saveLocalStateOnly();
      setKoshienMatchMessage(error?.message || "結果確定を取り消せませんでした。", "error");
    }
  } finally {
    if (shouldSaveOnline) finishKoshienResultOperation(request);
    else render();
  }
}

function updatePresetSummary() {
  if (!els.presetDetails || !els.presetSummary) return;
  els.presetSummary.textContent = els.presetDetails.open ? "▼ プリセット一覧を閉じる" : "▶ プリセット一覧を表示";
}

function renderEvent() {
  if (els.resetButton) els.resetButton.hidden = onlineWorkspaceMode;
  if (!state.event?.id) {
    els.eventTitle.textContent = "オンライン大会未選択";
    els.eventSubtitle.textContent = "大会一覧から選択して、最新データを読み込んでください。";
    if (els.eventRuleGuide) els.eventRuleGuide.innerHTML = "";
    els.eventForm.innerHTML = "";
    if (els.saveButton) els.saveButton.disabled = true;
    return;
  }
  if (els.saveButton) els.saveButton.disabled = false;
  ensureResultFlow();
  const template = templates[state.event.templateId];
  els.eventTitle.textContent = state.event.name;
  els.eventSubtitle.textContent = template.subtitle;
  const base = baseTemplateId(template.id);
  if (base === "rankingOdds") renderRankingOddsForm();
  if (base === "draft") renderDraftForm();
  if (base === "koshien") renderKoshienForm();
  if (base === "fightCard") renderFightForm();
  if (base === "worldCup") renderWorldCupTournamentForm();
}

function renderRankingOddsForm() {
  const template = { ...templates.rankingOdds, ...templates[state.event.templateId] };
  const teams = getTeams();
  els.eventForm.innerHTML = `
    ${resultFlowPanel()}
    <div class="form-grid">
      <label class="field"><span>イベント名</span><input data-path="event.name" value="${escapeAttr(state.event.name)}"></label>
      ${template.resultLabels.map((label, index) => `
        <label class="field"><span>結果 ${label}</span>
          <select data-result-index="${index}">${optionList(teams, state.event.results.finalTop4[index])}</select>
        </label>`).join("")}
    </div>
    ${editableTeamsBlock("候補チーム/国", teams)}
    ${oddsToolsBlock("候補別オッズ", teams)}
    ${state.participants.map((name) => participantRankingBlock(name, template, teams)).join("")}
  `;
  bindGenericInputs();
}

function participantRankingBlock(name, template, teams) {
  ensurePrediction(name);
  const prediction = state.event.predictions[name];
  return `
    <div class="entry-block">
      <h3>${escapeHtml(name)}</h3>
      <div class="prediction-grid">
        ${template.resultLabels.map((label, index) => `
          <label class="field">
            <span>${label}予想</span>
            <select data-pick="${escapeAttr(name)}:${index}">${optionList(teams, prediction.picks[index])}</select>
          </label>
          <label class="field">
            <span>オッズ</span>
            <input data-odds="${escapeAttr(name)}:${index}" type="number" min="0" step="0.1" value="${prediction.odds[index] || 1}">
          </label>
        `).join("")}
      </div>
    </div>
  `;
}

function renderDraftForm() {
  const template = { ...templates.draft, ...templates[state.event.templateId] };
  const teams = getTeams();
  els.eventForm.innerHTML = `
    ${resultFlowPanel()}
    <div class="form-grid">
      <label class="field"><span>イベント名</span><input data-path="event.name" value="${escapeAttr(state.event.name)}"></label>
      <label class="field"><span>スコア予想ボーナス勝者</span><select data-result-key="scoreBonusWinner">${optionList(["", ...state.participants], state.event.results.scoreBonusWinner)}</select></label>
    </div>
    ${editableTeamsBlock("出場チーム", teams)}
    ${oddsToolsBlock("参考オッズ", teams)}
    <div class="entry-block">
      <h3>チーム到達結果</h3>
      ${teams.map((team) => `
        <div class="draft-row">
          <span class="pill">${escapeHtml(team)}</span>
          <select data-finish="${escapeAttr(team)}">
            ${optionList(["", "champion", "runnerUp", "semifinal", "quarterfinal"], state.event.results.finishes[team])}
          </select>
          <span class="sub-label">${finishLabel(state.event.results.finishes[team])}</span>
        </div>
      `).join("")}
    </div>
    ${state.participants.map((name) => participantDraftBlock(name, teams)).join("")}
  `;
  bindGenericInputs();
}

function participantDraftBlock(name, teams) {
  ensurePrediction(name);
  const prediction = state.event.predictions[name];
  return `
    <div class="entry-block">
      <h3>${escapeHtml(name)}</h3>
      <div class="form-grid">
        <label class="field"><span>指名1</span><select data-draft="${escapeAttr(name)}:0">${optionList(teams, prediction.teams[0])}</select></label>
        <label class="field"><span>指名2</span><select data-draft="${escapeAttr(name)}:1">${optionList(teams, prediction.teams[1])}</select></label>
      </div>
    </div>
  `;
}

function koshienPhase1PredictionsPublic(event = state.event) {
  if (["resultWait", "finalized", "archive"].includes(event?.status)) return true;
  return Boolean(event?.deadline && Date.now() >= Date.parse(event.deadline));
}

function renderKoshienForm() {
  if (isOnlineKoshienResultFlow() && state.event?.status === "draft") {
    els.eventForm.innerHTML = '<div class="entry-block"><h3>大会準備中</h3><p>公式代表校と開始ラウンドを登録するまで、予想受付は開始しません。</p></div>';
    return;
  }
  normalizeKoshienEvent(state.event);
  const teams = getTeams();
  const participant = currentKoshienParticipantName();
  const activePhase = state.event.config.activePhase || "phase1";
  const showPublic = koshienPhase1PredictionsPublic(state.event);
  els.eventForm.innerHTML = `
    <div class="worldcup-phase-panel koshien-preset-panel">
      <span class="match-kicker">甲子園${/^[0-9]{4}$/.test(String(state.event.season || "")) ? escapeHtml(String(state.event.season)) : ""} / 8校指名</span>
      <h3>夏の甲子園 8校ピック</h3>
      <p>49代表から8校を選び、キャプテン校は1.2倍で加点します。準々決勝以降の再抽選に左右されない、甲子園向けのYOSOプリセットです。</p>
      <div class="koshien-score-strip">
        ${koshienOfficialStageOptions.map((stage) => `<span>${stage.label} +${stage.points}</span>`).join("")}
      </div>
      <div class="worldcup-phase-tabs">
        ${koshienPhases.map((phase) => `
          <button type="button" class="phase-tab ${activePhase === phase.id ? "is-active" : ""}" data-koshien-phase="${phase.id}">
            <strong>${escapeHtml(phase.label)}</strong>
            <span>${escapeHtml(phase.caption)}</span>
          </button>
        `).join("")}
      </div>
    </div>
    <div class="active-manager-note">
      <strong>この画面は予想入力専用です</strong>
      <span>出場校編集と勝ち上がり結果は「大会編集」タブで管理します。</span>
    </div>
    ${activePhase === "phase1" ? participantKoshienBlock(participant, teams) : ""}
    ${activePhase === "phase2" ? `${koshienRevengeBlock()}${participantKoshienDraftBlock(participant, teams)}` : ""}
    ${activePhase === "phase3" ? `${koshienZombieBlock()}${participantKoshienFinalScoreBlock()}` : ""}
    ${showPublic ? koshienPublicPredictions(teams) : ""}
  `;
  bindGenericInputs();
}

const koshienOfficialStageOptions = [
  { value: "initial_loss", label: "初戦敗退", points: 0 },
  { value: "first_win_then_loss", label: "1勝後敗退", points: 1 },
  { value: "best16", label: "ベスト16", points: 1.5 },
  { value: "best8", label: "ベスト8", points: 2 },
  { value: "best4", label: "ベスト4", points: 2.5 },
  { value: "runner_up", label: "準優勝", points: 3.5 },
  { value: "champion", label: "優勝", points: 5 },
];

function normalizeKoshienMatches(matches = [], teams = []) {
  const sourceById = new Map((Array.isArray(matches) ? matches : []).map((match, index) => {
    const round = match.round || match.round_key || "R1";
    const matchId = match.match_id || match.id || `${round}-${Number(match.match_no || index + 1)}`;
    return [matchId, { ...match, match_id: matchId, round }];
  }));
  const normalized = [];
  koshienMatchRounds.forEach((round) => {
    for (let index = 0; index < round.count; index += 1) {
      const matchId = `${round.id}-${index + 1}`;
      normalized.push(normalizeKoshienMatch(sourceById.get(matchId), round.id, index + 1, teams));
      sourceById.delete(matchId);
    }
  });
  sourceById.forEach((match) => {
    const round = koshienMatchRoundIds.has(match.round) ? match.round : "R1";
    normalized.push(normalizeKoshienMatch(match, round, Number(match.match_no) || normalized.length + 1, teams));
  });
  return normalized;
}

function normalizeKoshienMatch(match = {}, round = "R1", matchNo = 1, teams = []) {
  const teamSet = new Set(teams || []);
  const teamA = match.team_a_id || match.team1_id || match.teamA || "";
  const teamB = match.team_b_id || match.team2_id || match.teamB || "";
  const scoreA = match.score_a ?? match.team1_score ?? "";
  const scoreB = match.score_b ?? match.team2_score ?? "";
  const winner = match.winner_id || match.winner_team_id || "";
  const loser = match.loser_id || "";
  const status = match.status === "completed" || match.status === "final" ? "completed" : "scheduled";
  return {
    match_id: match.match_id || `${round}-${matchNo}`,
    round,
    match_no: Number(match.match_no) || matchNo,
    team_a_id: teamSet.has(teamA) ? teamA : teamA,
    team_b_id: teamSet.has(teamB) ? teamB : teamB,
    score_a: scoreA === "" || scoreA === null || scoreA === undefined ? "" : Number(scoreA),
    score_b: scoreB === "" || scoreB === null || scoreB === undefined ? "" : Number(scoreB),
    winner_id: teamSet.has(winner) ? winner : winner,
    loser_id: teamSet.has(loser) ? loser : loser,
    status,
    metadata: match.metadata && typeof match.metadata === "object" ? { ...match.metadata } : {},
  };
}

function koshienMatchById(matchId) {
  normalizeKoshienEvent(state.event);
  return state.event.results.matches.find((match) => match.match_id === matchId);
}

function koshienRoundLabel(roundId) {
  return koshienMatchRounds.find((round) => round.id === roundId)?.label || roundId;
}

function koshienStageLabel(finish) {
  if (!finish) return "未確定";
  return koshienOfficialStageOptions.find((stage) => stage.value === koshienNormalizeFinish(finish))?.label || labelForOption(finish);
}

function koshienLoserFinishForRound(round, team) {
  return window.YosoKoshienResults.loserFinishForRound(round, koshienStartRound(team));
}

function applyKoshienMatchFinishes() {
  normalizeKoshienEvent(state.event);
  const finishes = {};
  state.event.results.finalScore = {
    champion: "",
    runnerUp: "",
    championScore: "",
    runnerUpScore: "",
  };
  state.event.results.matches
    .filter((match) => match.status === "completed" && match.winner_id && match.loser_id)
    .forEach((match) => {
      const loserFinish = koshienLoserFinishForRound(match.round, match.loser_id);
      if (loserFinish) finishes[match.loser_id] = loserFinish;
      if (match.round === "F") {
        finishes[match.winner_id] = "champion";
        state.event.results.finalScore = {
          champion: match.winner_id,
          runnerUp: match.loser_id,
          championScore: match.winner_id === match.team_a_id ? match.score_a : match.score_b,
          runnerUpScore: match.winner_id === match.team_a_id ? match.score_b : match.score_a,
        };
      }
    });
  state.event.results.finishes = finishes;
}

function validateKoshienMatchResult(match) {
  return window.YosoKoshienResults.validateMatchResult(match);
}

async function saveKoshienMatchResult(matchId) {
  const importApi = window.YosoJhbfResults;
  const importScope = importApi?.captureImportScope?.();
  const targetEvent = state.event;
  const scope = captureOnlineKoshienScope();
  const scopeIsCurrent = () => state.event === targetEvent
    && isOnlineKoshienScopeCurrent(scope)
    && (!importScope?.eventId || importApi.isImportScopeCurrent(importScope));
  const match = koshienMatchById(matchId);
  if (!match) return false;
  match.winner_id = window.YosoKoshienResults.inferMatchWinner(match);
  const validation = validateKoshienMatchResult(match);
  if (!validation.ok) {
    setKoshienMatchMessage(validation.message, "error");
    renderActiveEventManager();
    return false;
  }
  const completed = window.YosoKoshienResults.completeMatch(match);
  const previousMatch = { ...match };
  Object.assign(match, completed.match);
  const advancement = window.YosoKoshienResults.advanceOfficialWinner(state.event.results.matches, match);
  if (!advancement.ok) {
    Object.assign(match, previousMatch);
    setKoshienMatchMessage("進出先の2回戦カードと矛盾しています。公式組み合わせを確認してください。", "error");
    renderActiveEventManager();
    return false;
  }
  applyKoshienMatchFinishes();
  if (koshienLaterPhaseView.eventId === String(state.event.id)) koshienLaterPhaseView.official_scores = [];
  saveLocalStateOnly();
  setKoshienMatchMessage(`${koshienRoundLabel(match.round)} ${match.match_no} を保存しました。ランキングを再計算しました。`, "success");
  renderScoresOnly();
  if (!window.YosoDataService?.shouldAutoSaveKoshien?.()) return true;
  if (!currentAuthUser()) {
    setKoshienMatchMessage("Supabaseには未保存です。オンラインログイン後に再保存してください。", "error");
    renderScoresOnly();
    return false;
  }
  setKoshienMatchMessage("Supabaseへ保存しています...", "success");
  renderActiveEventManager();
  try {
    const result = await saveKoshienOnlineNow({ participantName: currentKoshienParticipantName(), updateConnection: false });
    if (!scopeIsCurrent()) return false;
    if (result?.skipped || result?.partial) {
      setKoshienMatchMessage(koshienSaveOutcomeMessage(result, ""), "error");
      renderScoresOnly();
      return false;
    }
    await Promise.all([
      refreshKoshienPhase2DraftState({ renderAfter: false }),
      refreshKoshienLaterPhaseState({ renderAfter: false }),
    ]);
    if (!scopeIsCurrent()) return false;
    if (importApi?.recordPendingImportForMatch) {
      try {
        await importApi.recordPendingImportForMatch(matchId, importScope);
        if (!scopeIsCurrent()) return false;
      } catch (auditError) {
        console.warn("JHBF import audit failed", auditError);
        if (!scopeIsCurrent()) return false;
        setKoshienMatchMessage("試合結果は保存されましたが、公式取得履歴を記録できませんでした。再取得して状態を確認してください。", "error");
        renderScoresOnly();
        return false;
      }
    }
    setKoshienMatchMessage(koshienSaveOutcomeMessage(result, "Supabaseへ結果を保存しました。"), result?.skipped || result?.partial ? "error" : "success");
    renderScoresOnly();
    return !(result?.skipped || result?.partial);
  } catch (error) {
    if (!scopeIsCurrent()) return false;
    setKoshienMatchMessage(koshienStructuredSaveErrorMessage(error), "error");
    renderScoresOnly();
    return false;
  }
}

function hasPreparedKoshienDownstream(roundKey) {
  if (["R1", "R2", "R3"].includes(roundKey)) {
    return Boolean(
      koshienPhase2DraftView.formalDraftExists
      || koshienLaterPhaseView.rounds?.revenge,
    );
  }
  if (roundKey === "QF") return Boolean(koshienLaterPhaseView.rounds?.zombie);
  if (roundKey === "SF") return Boolean(koshienLaterPhaseView.rounds?.phase3);
  return false;
}

async function cancelKoshienMatchResult(matchId) {
  const match = koshienMatchById(matchId);
  if (!match || match.status !== "completed" || !isCurrentUserAdmin()) return;
  if (hasPreparedKoshienDownstream(match.round)) {
    setKoshienMatchMessage("後半フェーズを準備済みのため、この試合結果は取り消せません。先に対象フェーズのリセットが必要です。", "error");
    renderActiveEventManager();
    return;
  }
  if (!currentAuthUser() || !window.YosoDataService?.koshien?.cancelKoshienMatchResult) {
    setKoshienMatchMessage("公式結果の取り消しにはオンラインの管理者ログインが必要です。", "error");
    renderActiveEventManager();
    return;
  }
  if (!window.confirm(`${koshienRoundLabel(match.round)} ${match.match_no} の確定結果を取り消しますか？得点とランキングも再計算されます。`)) return;

  const scope = captureOnlineKoshienScope();
  const targetEvent = state.event;
  if (!scope.userId || !scope.leagueId || !scope.eventId || targetEvent.id !== scope.eventId) return;
  const scopeIsCurrent = () => state.event === targetEvent && isOnlineKoshienScopeCurrent(scope);
  const previousResults = JSON.parse(JSON.stringify(state.event.results));
  const clearedAdvancement = window.YosoKoshienResults.clearOfficialAdvancement(state.event.results.matches, match);
  if (!clearedAdvancement.ok) {
    setKoshienMatchMessage("進出先の2回戦カードと矛盾しています。先に公式組み合わせを確認してください。", "error");
    renderActiveEventManager();
    return;
  }
  match.score_a = "";
  match.score_b = "";
  match.winner_id = "";
  match.loser_id = "";
  match.status = "scheduled";
  if (match.round === "F") match.metadata = { ...(match.metadata || {}), used_tiebreak: false };
  applyKoshienMatchFinishes();
  const optimisticResults = JSON.stringify(targetEvent.results);
  if (koshienLaterPhaseView.eventId === String(state.event.id)) koshienLaterPhaseView.official_scores = [];
  saveLocalStateOnly();
  setKoshienMatchMessage("試合結果を取り消し、Supabaseへ反映しています…", "success");
  renderScoresOnly();

  try {
    await window.YosoDataService.koshien.cancelKoshienMatchResult({
      eventId: scope.eventId,
      roundKey: match.round,
      matchNo: Number(match.match_no),
      resultsPayload: state.event.results,
      scoreRows: koshienScoreRows(),
    });
    if (!scopeIsCurrent()) return;
    await Promise.all([
      refreshKoshienPhase2DraftState({ renderAfter: false }),
      refreshKoshienLaterPhaseState({ renderAfter: false }),
    ]);
    if (!scopeIsCurrent()) return;
    setKoshienMatchMessage(`${koshienRoundLabel(match.round)} ${match.match_no} の結果を取り消しました。得点とランキングを再計算しました。`, "success");
  } catch (error) {
    if (!scopeIsCurrent()) return;
    // Do not undo newer edits made while the cancellation was in flight.
    const currentResults = { ...targetEvent.results };
    const optimistic = JSON.parse(optimisticResults);
    delete currentResults.matchMessage;
    delete optimistic.matchMessage;
    if (JSON.stringify(currentResults) !== JSON.stringify(optimistic)) {
      setKoshienMatchMessage("取消結果を確認できません。別の編集があるため元に戻さず、再読込してください。", "error");
      renderScoresOnly();
      return;
    }
    state.event.results = previousResults;
    saveLocalStateOnly();
    setKoshienMatchMessage(/dependent completed match exists/i.test(error?.message || "")
      ? "この勝者が進んだ後続試合は確定済みです。先に後続試合の結果を取り消してください。"
      : /downstream phase is already prepared/i.test(error?.message || "")
        ? "後半フェーズを準備済みのため取り消せません。先に対象フェーズのリセットが必要です。"
      : (error?.message || "試合結果を取り消せませんでした。元の結果へ戻しました。"), "error");
  }
  renderScoresOnly();
}

function setKoshienMatchMessage(text, type = "success") {
  state.event.results ||= createResults("koshien");
  state.event.results.matchMessage = text ? { text, type } : null;
}

function clearKoshienMatchMessage(root = els.activeEventManager) {
  setKoshienMatchMessage("");
  root?.querySelectorAll("[data-koshien-match-message], [data-koshien-sheet-message]").forEach((message) => {
    message.textContent = "";
    message.classList.remove("is-error", "is-success");
  });
}

function koshienStructuredSaveErrorMessage(error) {
  const stageLabels = { matches: "試合", scores: "得点", results: "結果データ", result_transaction: "試合・得点・結果データ", structured: "構造化テーブル", teams: "高校", start_rounds: "開始ラウンド", odds: "オッズ", players: "参加者" };
  const stage = stageLabels[error?.stage] || "Supabase";
  return `${stage}保存に失敗しました。再保存しても重複しないため、設定・マイグレーション・参加者対応を確認して再試行してください。`;
}

function koshienResultBlock(teams) {
  return `
    <div class="entry-block koshien-results">
      <div class="block-head">
        <div>
          <h3>勝ち上がり結果</h3>
          <p class="helper-text">管理者が各校の到達段階を入力します。優勝校は「優勝」、準優勝校は「決勝」を選びます。</p>
        </div>
      </div>
      <div class="koshien-result-list">
        ${teams.map((team) => `
          <div class="draft-row koshien-result-row">
            <span class="pill">${escapeHtml(team)}</span>
            <select data-koshien-finish="${escapeAttr(team)}">${optionList(["", ...koshienOfficialStageOptions.map((stage) => stage.value)], state.event.results.finishes[team])}</select>
            <span class="sub-label">${labelForOption(state.event.results.finishes[team])}</span>
          </div>
        `).join("")}
      </div>
    </div>
  `;
}

function participantKoshienBlock(name, teams) {
  ensurePrediction(name);
  const prediction = state.event.predictions[name];
  const picks = normalizeFixedArray(prediction.teams, state.event.config.pickCount || 8);
  const pickedTeams = [...new Set(picks.filter(Boolean))];
  return `
    <div class="entry-block koshien-participant">
      <div class="wc-participant-head">
        <h3>${escapeHtml(name)} のYOSO</h3>
        <span data-koshien-pick-count="${escapeAttr(name)}">${koshienPickCountLabel(picks)}</span>
      </div>
      <p class="wc-phase-intro">${koshienStartRoundsConfirmed()
        ? "8校を選び、その中からキャプテンを1校選びます。1回戦スタート校は最低5校、2回戦スタート校は最大3校までです。"
        : "開始ラウンドは組み合わせ抽選前の仮データです。現在は仮の2回戦スタート校を最大3校として判定し、抽選後に正式データへ切り替わります。"}</p>
      ${sportsBullScheduleLinkMarkup()}
      <div class="prediction-grid koshien-pick-grid">
        ${picks.map((pick, index) => `
          <label class="field">
            <span>指名${index + 1}</span>
            <select data-koshien-pick="${escapeAttr(name)}:${index}">${koshienGroupedOptionList(koshienPickOptionsForSlot(teams, picks, index), pick)}</select>
          </label>
        `).join("")}
      </div>
      <div class="form-grid">
        <label class="field"><span class="koshien-captain-label">キャプテン校</span><select data-koshien-captain="${escapeAttr(name)}">${koshienGroupedOptionList(pickedTeams, prediction.captain)}</select></label>
      </div>
      <div class="create-submit-row">
        <button class="primary-button" type="button" data-koshien-phase1-save="${escapeAttr(name)}">フェーズ1予想を保存</button>
      </div>
      <p class="helper-text" data-koshien-phase1-message="${escapeAttr(name)}"></p>
    </div>
  `;
}

function koshienPickOptionsForSlot(teams, picks, index) {
  const current = picks[index] || "";
  const selectedByOtherSlots = new Set(picks.filter((team, pickIndex) => team && pickIndex !== index));
  return teams.filter((team) => team === current || !selectedByOtherSlots.has(team));
}

function koshienPickCountLabel(picks) {
  const pickedTeams = [...new Set(picks.filter(Boolean))];
  if (!koshienStartRoundsConfirmed()) {
    const firstRoundCount = pickedTeams.filter((team) => koshienStartRound(team) !== 2).length;
    const secondRoundCount = pickedTeams.filter((team) => koshienStartRound(team) === 2).length;
    return `${pickedTeams.length} / ${picks.length}（仮: 1回戦 ${firstRoundCount} / 2回戦 ${secondRoundCount}・未確定）`;
  }
  const firstRoundCount = pickedTeams.filter((team) => koshienStartRound(team) !== 2).length;
  const secondRoundCount = pickedTeams.filter((team) => koshienStartRound(team) === 2).length;
  return `${pickedTeams.length} / ${picks.length}（1回戦 ${firstRoundCount} / 2回戦 ${secondRoundCount}）`;
}

function koshienGroupedOptionList(teams, selected) {
  const selectedValue = selected || "";
  const option = (value, label = value) => `<option value="${escapeAttr(value)}" ${String(value) === String(selectedValue) ? "selected" : ""}>${escapeHtml(label || "未選択")}</option>`;
  const group = (label, values) => values.length
    ? `<optgroup label="${escapeAttr(label)}">${values.map((team) => option(team, koshienTeamOptionLabel(team))).join("")}</optgroup>`
    : "";
  if (!koshienStartRoundsConfirmed()) {
    const provisionalFirstRoundTeams = teams.filter((team) => koshienStartRound(team) !== 2);
    const provisionalSecondRoundTeams = teams.filter((team) => koshienStartRound(team) === 2);
    return [
      option("", "未選択"),
      group("仮・1回戦スタート校（未確定）", provisionalFirstRoundTeams),
      group("仮・2回戦スタート校（未確定）", provisionalSecondRoundTeams),
    ].join("");
  }
  const firstRoundTeams = teams.filter((team) => koshienStartRound(team) !== 2);
  const secondRoundTeams = teams.filter((team) => koshienStartRound(team) === 2);
  return [
    option("", "未選択"),
    group("1回戦スタート校", firstRoundTeams),
    group("2回戦スタート校", secondRoundTeams),
  ].join("");
}

function koshienTeamOptionLabel(team) {
  if (!team) return "";
  const gameMultiplier = Number(state.event.config.teamMeta?.[team]?.gameMultiplier);
  if (!(gameMultiplier > 0) || gameMultiplier > 50) return `${team}（倍率未設定）`;
  return `${team}（${formatScore(gameMultiplier)}倍）`;
}

function updateKoshienPhase1Controls(name) {
  ensurePrediction(name);
  const teams = getTeams();
  const prediction = state.event.predictions[name];
  const picks = normalizeFixedArray(prediction.teams, state.event.config.pickCount || 8);
  prediction.teams = picks;
  const pickedTeams = [...new Set(picks.filter(Boolean))];
  if (prediction.captain && !pickedTeams.includes(prediction.captain)) prediction.captain = "";

  els.eventForm.querySelectorAll("[data-koshien-pick]").forEach((select) => {
    const [selectName, index] = select.dataset.koshienPick.split(":");
    if (selectName !== name) return;
    const pickIndex = Number(index);
    select.innerHTML = koshienGroupedOptionList(koshienPickOptionsForSlot(teams, picks, pickIndex), picks[pickIndex]);
  });

  els.eventForm.querySelectorAll("[data-koshien-captain]").forEach((select) => {
    if (select.dataset.koshienCaptain !== name) return;
    select.innerHTML = koshienGroupedOptionList(pickedTeams, prediction.captain);
  });

  const counter = [...els.eventForm.querySelectorAll("[data-koshien-pick-count]")]
    .find((item) => item.dataset.koshienPickCount === name);
  if (counter) counter.textContent = koshienPickCountLabel(picks);
  setKoshienPhase1Message(name, "");
}

function setKoshienPhase1Message(name, message) {
  const target = [...els.eventForm.querySelectorAll("[data-koshien-phase1-message]")]
    .find((item) => item.dataset.koshienPhase1Message === name);
  if (target) target.textContent = message;
}

function participantKoshienDraftBlock() {
  const view = !koshienPhase2DraftView.eventId || koshienPhase2DraftView.eventId === String(state.event?.id || "")
    ? koshienPhase2DraftView
    : { available: false, status: "not_ready" };
  const statusLabels = {
    not_ready: "準備前",
    ready: "開始待ち",
    drafting: "ドラフト中",
    completed: "全16指名完了",
    locked: "ロック済み",
    error: "読込エラー",
  };
  const messageClass = koshienPhase2DraftMessageKind ? ` is-${koshienPhase2DraftMessageKind}` : "";
  if (koshienPhase2DraftLoading && !view.available) {
    return `
      <div class="entry-block koshien-phase2-draft koshien-phase2-board">
        <div class="wc-participant-head"><h3>フェーズ2・ベスト16ドラフト</h3><span>読込中</span></div>
        <p class="koshien-phase2-message is-pending" role="status" aria-live="polite">正式データを読み込んでいます…</p>
      </div>
    `;
  }
  if (!view.available) {
    return `
      <div class="entry-block koshien-phase2-draft koshien-phase2-board">
        <div class="wc-participant-head">
          <h3>フェーズ2・ベスト16ドラフト</h3>
          <span>${escapeHtml(statusLabels[view.status] || statusLabels.not_ready)}</span>
        </div>
        <p class="wc-phase-intro">受付開始までお待ちください。正式なドラフトデータが準備されると、固定済みの順序と16校をここに表示します。</p>
        <div class="koshien-phase2-actions">
          <button class="ghost-button" type="button" data-koshien-phase2-refresh ${koshienPhase2DraftLoading ? "disabled" : ""}>最新状態を取得</button>
        </div>
        <p class="koshien-phase2-message${messageClass}" role="status" aria-live="polite">${escapeHtml(koshienPhase2DraftMessage)}</p>
      </div>
    `;
  }

  const receptionRound = koshienLaterPhaseView.rounds?.revenge;
  if (view.status === "ready" || receptionRound?.status === "ready") {
    return `
      <div class="entry-block koshien-phase2-draft koshien-phase2-board">
        <div class="wc-participant-head"><h3>フェーズ2・ベスト16ドラフト</h3><span>開始待ち</span></div>
        <p class="wc-phase-intro">受付開始までお待ちください。</p>
        <div class="koshien-phase2-actions">
          <button class="ghost-button" type="button" data-koshien-phase2-refresh ${koshienPhase2DraftLoading ? "disabled" : ""}>最新状態を取得</button>
        </div>
        <p class="koshien-phase2-message${messageClass}" role="status" aria-live="polite">${escapeHtml(koshienPhase2DraftMessage)}</p>
      </div>
    `;
  }

  const playersById = new Map(view.players.map((player) => [player.playerId, player.displayName]));
  const teamsById = new Map(view.eligibleTeams.map((team) => [team.teamId, team.name]));
  const picksByNo = new Map(view.picks.map((pick) => [pick.pickNo, pick]));
  const pickedSet = new Set(view.pickedTeamIds);
  const startsBefore = view.startsAt && Date.now() < Date.parse(view.startsAt);
  const deadlinePassed = view.deadlineAt && Date.now() >= Date.parse(view.deadlineAt);
  const canSubmit = view.canViewerPick && !startsBefore && !deadlinePassed && !koshienPhase2DraftSaving;
  const currentText = view.completed
    ? "すべての指名が完了しました。"
    : `${view.currentTurn.pickNo}番目・${view.currentTurn.draftRound}巡目：${view.currentTurn.displayName}`;
  const teamOptions = view.eligibleTeams.map((team) => {
    const owner = view.ownerByTeamId[team.teamId];
    const suffix = owner ? ` — 指名済み: ${owner.displayName}` : "";
    return `<option value="${escapeAttr(team.teamId)}" ${pickedSet.has(team.teamId) ? "disabled" : ""}>${escapeHtml(team.name + suffix)}</option>`;
  }).join("");
  return `
    <div class="entry-block koshien-phase2-draft koshien-phase2-board">
      <div class="wc-participant-head">
        <h3>フェーズ2・ベスト16ドラフト</h3>
        <span>${escapeHtml(statusLabels[view.status] || view.status)} / 16校中${view.picks.length}校を指名済み</span>
      </div>
      <p class="wc-phase-intro">${escapeHtml(currentText)} 指名の確定と復元には正式データを使用します。</p>
      <div class="koshien-phase2-meta">
        <span>開始 ${escapeHtml(receptionRound?.start_mode === "manual" && receptionRound?.status === "ready" ? "管理者が手動開始" : formatKoshienJapanDateTime(receptionRound?.opens_at || view.startsAt))}</span>
        <span>締切日時 ${escapeHtml(receptionRound?.end_mode === "manual" && receptionRound?.status === "open" ? "管理者が受付終了するまで" : `${formatKoshienJapanDateTime(receptionRound?.deadline_at || view.deadlineAt)}（日本時間）`)}</span>
        <span>更新番号 ${view.version}</span>
      </div>
      <p class="koshien-later-reception-message">${escapeHtml(koshienParticipantReceptionMessage(receptionRound, view.status))}</p>
      <div class="koshien-phase2-team-grid" aria-label="ドラフト指名順">
        ${view.snakeOrder.map((playerId, index) => {
          const pickNo = index + 1;
          const pick = picksByNo.get(pickNo);
          return `
            <div class="koshien-phase2-slot ${pick ? "is-picked" : view.currentTurn?.pickNo === pickNo ? "is-current" : ""}">
              <span>${pickNo} / ${Math.floor(index / 4) + 1}巡目</span>
              <strong>${escapeHtml(playersById.get(playerId) || "参加者")}</strong>
              <small>${escapeHtml(pick ? teamsById.get(pick.teamId) || "高校" : view.currentTurn?.pickNo === pickNo ? "現在の手番" : "未指名")}</small>
            </div>
          `;
        }).join("")}
      </div>
      <div class="koshien-phase2-pick-form">
        <label class="field">
          <span>指名校（ベスト16）</span>
          <select data-koshien-phase2-team ${canSubmit ? "" : "disabled"}>
            <option value="">高校を選択</option>
            ${teamOptions}
          </select>
        </label>
        <div class="koshien-phase2-actions">
          <button class="primary-button" type="button" data-koshien-phase2-confirm ${canSubmit ? "" : "disabled"}>${koshienPhase2DraftSaving ? "保存中…" : "この高校を指名する"}</button>
          <button class="ghost-button" type="button" data-koshien-phase2-refresh ${koshienPhase2DraftSaving || koshienPhase2DraftLoading ? "disabled" : ""}>最新状態を取得</button>
        </div>
      </div>
      <p class="helper-text">正式ドラフトの参加者ID・高校IDから得点を計算します。旧ローカル指名は正式得点に加算しません。</p>
      ${!view.canViewerPick && !view.completed ? `<p class="helper-text">現在の参加者本人だけが操作できます。他の手番は閲覧のみです。</p>` : ""}
      ${startsBefore && !view.completed ? `<p class="helper-text">開始時刻前のため指名できません。</p>` : ""}
      ${deadlinePassed && !view.completed ? `<p class="helper-text">締切を過ぎているため指名できません。</p>` : ""}
      <p class="koshien-phase2-message${messageClass}" role="status" aria-live="polite">${escapeHtml(koshienPhase2DraftMessage)}</p>
    </div>
  `;
}

function koshienLaterTeamName(teamId) {
  return koshienLaterPhaseView.teams?.find((team) => String(team.team_id) === String(teamId))?.name || "高校";
}

function koshienLaterRoundOpen(round) {
  return Boolean(round?.status === "open"
    && (!round.opens_at || Date.now() >= Date.parse(round.opens_at))
    && (round.end_mode === "manual" || !round.deadline_at || Date.now() < Date.parse(round.deadline_at)));
}

function koshienParticipantReceptionMessage(round, fallbackStatus = "") {
  if (!round || round.status === "ready" || fallbackStatus === "ready") return "受付開始までお待ちください";
  if (round.status === "open" || fallbackStatus === "drafting") {
    if (round.end_mode === "automatic" && round.deadline_at && Date.now() >= Date.parse(round.deadline_at)) {
      return "受付終了";
    }
    return round.end_mode === "manual"
      ? "受付中です。管理者が受付を終了するまで提出できます。"
      : `受付中です。締切日時は ${formatKoshienJapanDateTime(round.deadline_at)}（日本時間）です。`;
  }
  return "受付終了";
}

function koshienLaterMessage() {
  const kind = koshienLaterPhaseMessageKind ? ` is-${koshienLaterPhaseMessageKind}` : "";
  return `<p class="koshien-phase2-message${kind}" role="status" aria-live="polite">${escapeHtml(koshienLaterPhaseMessage)}</p>`;
}

function koshienRevengeBlock() {
  const round = koshienLaterPhaseView.rounds?.revenge;
  const eligibility = koshienLaterPhaseView.revenge?.eligibility;
  const pick = koshienLaterPhaseView.revenge?.pick;
  if (koshienLaterPhaseLoading) return `<div class="entry-block"><h3>リベンジカード</h3><p>正式状態を読み込んでいます…</p></div>`;
  if (!round) return `<div class="entry-block"><h3>リベンジカード</h3><p class="helper-text">受付開始までお待ちください。ベスト16確定後、対象者だけ選択できます。</p>${koshienLaterMessage()}</div>`;
  if (round.status === "ready") return `<div class="entry-block"><h3>リベンジカード</h3><p class="helper-text">受付開始までお待ちください</p></div>`;
  if (!eligibility?.eligible) return `<div class="entry-block"><h3>リベンジカード</h3><p class="helper-text">フェーズ1指名校がベスト16に残っているため、今回は対象外です。</p></div>`;
  if (["locked", "completed"].includes(round.status)) return `<div class="entry-block"><h3>リベンジカード</h3><p class="helper-text">受付終了</p><p class="helper-text">提出内容: ${escapeHtml(pick ? koshienLaterTeamName(pick.target_team_id) : "未提出")}</p></div>`;
  const options = (eligibility.allowed_team_ids || []).map((teamId) => `<option value="${escapeAttr(teamId)}" ${String(pick?.target_team_id || "") === String(teamId) ? "selected" : ""}>${escapeHtml(koshienLaterTeamName(teamId))}</option>`).join("");
  const canSave = koshienLaterRoundOpen(round) && !koshienLaterPhaseSaving;
  return `
    <div class="entry-block koshien-later-participant">
      <div class="wc-participant-head"><h3>リベンジカード</h3><span>${eligibility.fallback_allowed ? "ベスト16から選択" : "直接倒した高校から選択"}</span></div>
      <p class="wc-phase-intro">ベスト16到達分1.5を差し引き、それ以降の勝ち上がりだけ得点になります。</p>
      <p class="koshien-later-reception-message">${escapeHtml(koshienParticipantReceptionMessage(round))}</p>
      <label class="field"><span>リベンジ校</span><select data-koshien-revenge-team ${canSave ? "" : "disabled"}><option value="">高校を選択</option>${options}</select></label>
      <div class="koshien-phase2-actions"><button class="primary-button" type="button" data-koshien-later-save="revenge" ${canSave ? "" : "disabled"}>リベンジ校を保存</button></div>
      <p class="helper-text">締切日時 ${escapeHtml(round.end_mode === "manual" ? "管理者が受付終了するまで" : `${formatKoshienJapanDateTime(round.deadline_at)}（日本時間）`)}</p>${koshienLaterMessage()}
    </div>`;
}

function koshienZombieBlock() {
  const round = koshienLaterPhaseView.rounds?.zombie;
  const eligibility = koshienLaterPhaseView.zombie?.eligibility;
  const prediction = koshienLaterPhaseView.zombie?.prediction;
  if (!round) return `<div class="entry-block"><h3>ゾンビモード</h3><p class="helper-text">受付開始までお待ちください。ベスト4確定後、フェーズ2の4校が全滅した人だけ参加できます。</p></div>`;
  if (round.status === "ready") return `<div class="entry-block"><h3>ゾンビモード</h3><p class="helper-text">受付開始までお待ちください</p></div>`;
  if (!eligibility?.eligible) return `<div class="entry-block"><h3>ゾンビモード</h3><p class="helper-text">フェーズ2保有校がベスト4に残っているため、今回は対象外です。</p></div>`;
  if (["locked", "completed"].includes(round.status)) return `<div class="entry-block"><h3>ゾンビモード</h3><p class="helper-text">受付終了</p><p class="helper-text">提出内容: ${escapeHtml(prediction ? koshienLaterTeamName(prediction.team_id) : "未提出")}</p></div>`;
  const options = (eligibility.allowed_team_ids || []).map((teamId) => `<option value="${escapeAttr(teamId)}" ${String(prediction?.team_id || "") === String(teamId) ? "selected" : ""}>${escapeHtml(koshienLaterTeamName(teamId))}</option>`).join("");
  const canSave = koshienLaterRoundOpen(round) && !koshienLaterPhaseSaving;
  return `
    <div class="entry-block koshien-later-participant">
      <div class="wc-participant-head"><h3>ゾンビモード</h3><span>準決勝敗退校を予想</span></div>
      <p class="wc-phase-intro">的中1人なら所有者の40点を20点へ、2人以上なら0点へ調整します。ゾンビ本人への加点はありません。</p>
      <p class="koshien-later-reception-message">${escapeHtml(koshienParticipantReceptionMessage(round))}</p>
      <label class="field"><span>準決勝で敗退する高校</span><select data-koshien-zombie-team ${canSave ? "" : "disabled"}><option value="">高校を選択</option>${options}</select></label>
      <div class="koshien-phase2-actions"><button class="primary-button" type="button" data-koshien-later-save="zombie" ${canSave ? "" : "disabled"}>ゾンビ予想を保存</button></div>
      <p class="helper-text">締切日時 ${escapeHtml(round.end_mode === "manual" ? "管理者が受付終了するまで" : `${formatKoshienJapanDateTime(round.deadline_at)}（日本時間）`)}</p>${koshienLaterMessage()}
    </div>`;
}

function participantKoshienFinalScoreBlock() {
  const round = koshienLaterPhaseView.rounds?.phase3;
  const prediction = koshienLaterPhaseView.phase3?.prediction;
  if (!round) return `<div class="entry-block"><h3>フェーズ3・決勝スコア</h3><p class="helper-text">受付開始までお待ちください。決勝進出2校が確定すると入力できます。</p>${koshienLaterMessage()}</div>`;
  if (round.status === "ready") return `<div class="entry-block"><h3>フェーズ3・決勝スコア</h3><p class="helper-text">受付開始までお待ちください</p></div>`;
  if (["locked", "completed"].includes(round.status)) {
    const submittedNormalScore = prediction ? `${prediction.predicted_score_a} - ${prediction.predicted_score_b}` : "未提出";
    const submittedTiebreakScore = prediction ? `${prediction.predicted_tiebreak_score_a} - ${prediction.predicted_tiebreak_score_b}` : "未提出";
    const publicPredictions = koshienLaterPhaseView.phase3?.predictions || [];
    return `
      <div class="entry-block">
        <h3>フェーズ3・決勝スコア</h3>
        <p class="helper-text">受付終了</p>
        <p class="helper-text">あなたの通常決着予想: ${escapeHtml(submittedNormalScore)}</p>
        <p class="helper-text">あなたのタイブレーク予想: ${escapeHtml(submittedTiebreakScore)}</p>
        <div class="history-list">
          ${publicPredictions.length ? publicPredictions.map((row) => `
            <div class="history-row wc-public-row">
              <strong>${escapeHtml(row.display_name || "参加者")}</strong>
              <span>${escapeHtml(`通常 ${row.predicted_score_a} - ${row.predicted_score_b} / TB ${row.predicted_tiebreak_score_a} - ${row.predicted_tiebreak_score_b}`)}</span>
            </div>
          `).join("") : `<p class="helper-text">提出済み予想はありません。</p>`}
        </div>
      </div>`;
  }
  const canSave = koshienLaterRoundOpen(round) && !koshienLaterPhaseSaving;
  return `
    <div class="entry-block koshien-later-participant">
      <div class="wc-participant-head">
        <h3>フェーズ3・決勝スコア</h3>
        <span>決勝スコア</span>
      </div>
      <div class="koshien-phase3-score-badges"><span>完全一致 <strong>50pt</strong></span><span>最接近 <strong>30pt</strong></span></div>
      <p class="wc-phase-intro">決勝2校は公式結果から固定されています。完全一致50点、完全一致者がいない場合の最接近者は30点です。</p>
      <div class="koshien-phase3-matchup" aria-label="決勝カード">
        <strong>${escapeHtml(koshienLaterTeamName(round.team_a_id))}</strong><span>VS</span><strong>${escapeHtml(koshienLaterTeamName(round.team_b_id))}</strong>
      </div>
      <p class="koshien-later-reception-message">${escapeHtml(koshienParticipantReceptionMessage(round))}</p>
      <div class="koshien-phase3-predictions">
        <section class="koshien-phase3-case is-normal">
          <div class="koshien-phase3-case-head"><div><strong>通常決着の場合</strong><span>タイブレークなしで終了した場合に採点</span></div></div>
          <div class="form-grid">
            <label class="field"><span>${escapeHtml(koshienLaterTeamName(round.team_a_id))}</span><input data-koshien-phase3-score="a" type="number" min="0" step="1" inputmode="numeric" value="${escapeAttr(prediction?.predicted_score_a ?? "")}" ${canSave ? "" : "disabled"}></label>
            <label class="field"><span>${escapeHtml(koshienLaterTeamName(round.team_b_id))}</span><input data-koshien-phase3-score="b" type="number" min="0" step="1" inputmode="numeric" value="${escapeAttr(prediction?.predicted_score_b ?? "")}" ${canSave ? "" : "disabled"}></label>
          </div>
        </section>
        <section class="koshien-phase3-case is-tiebreak">
          <div class="koshien-phase3-case-head"><span class="koshien-phase3-tb-badge">TB</span><div><strong>タイブレークの場合</strong><span>タイブレークが実施された場合のみ採点</span></div></div>
          <div class="form-grid">
            <label class="field"><span>${escapeHtml(koshienLaterTeamName(round.team_a_id))}</span><input data-koshien-phase3-tiebreak-score="a" type="number" min="0" step="1" inputmode="numeric" value="${escapeAttr(prediction?.predicted_tiebreak_score_a ?? "")}" ${canSave ? "" : "disabled"}></label>
            <label class="field"><span>${escapeHtml(koshienLaterTeamName(round.team_b_id))}</span><input data-koshien-phase3-tiebreak-score="b" type="number" min="0" step="1" inputmode="numeric" value="${escapeAttr(prediction?.predicted_tiebreak_score_b ?? "")}" ${canSave ? "" : "disabled"}></label>
          </div>
        </section>
      </div>
      <p class="koshien-phase3-applicable-note">実際の試合状況に応じて、どちらか一方のみ採点します。</p>
      <div class="koshien-phase2-actions"><button class="primary-button" type="button" data-koshien-later-save="phase3" ${canSave ? "" : "disabled"}>2つの予想を保存</button></div>
      <p class="helper-text">どちらも同点予想はできません。締切日時 ${escapeHtml(round.end_mode === "manual" ? "管理者が受付終了するまで" : `${formatKoshienJapanDateTime(round.deadline_at)}（日本時間）`)}</p>${koshienLaterMessage()}
    </div>
  `;
}

function koshienPublicPredictions() {
  return `
    <div class="entry-block koshien-results">
      <h3>締切後公開: 全員のYOSO</h3>
      <div class="history-list">
        ${state.participants.map((name) => `
          <div class="history-row wc-public-row">
            <strong>${escapeHtml(name)}</strong>
            <small>${escapeHtml(koshienPredictionSummary(name))}</small>
            <span>${escapeHtml(koshienPredictionDetails(name))}</span>
          </div>
        `).join("")}
      </div>
    </div>
  `;
}

function koshienPredictionSummary(name) {
  ensurePrediction(name);
  const prediction = state.event.predictions[name];
  const picked = normalizeFixedArray(prediction.teams, state.event.config.pickCount || 8).filter(Boolean);
  return `指名 ${picked.length}/${state.event.config.pickCount || 8}、キャプテン ${prediction.captain || "未選択"}`;
}

function koshienPredictionDetails(name) {
  ensurePrediction(name);
  const prediction = state.event.predictions[name];
  const picked = normalizeFixedArray(prediction.teams, state.event.config.pickCount || 8).filter(Boolean);
  return picked.join(" / ") || "未入力";
}

function renderFightForm() {
  const markets = getMarkets();
  els.eventForm.innerHTML = `
    ${resultFlowPanel()}
    <div class="form-grid">
      <label class="field"><span>イベント名</span><input data-path="event.name" value="${escapeAttr(state.event.name)}"></label>
      <label class="field"><span>KOラウンドボーナス勝者</span><select data-result-key="bonusWinner">${optionList(["", ...state.participants], state.event.results.bonusWinner)}</select></label>
    </div>
    ${editableMarketsBlock(markets)}
    ${oddsToolsBlock("カード別オッズ", marketOddsKeys(markets))}
    <div class="entry-block">
      <h3>確定結果</h3>
      ${markets.map((market) => `
        <div class="market-row">
          <span class="pill">${escapeHtml(market.label)}</span>
          <select data-market-result="${market.id}">${optionList(market.options, state.event.results.winners[market.id])}</select>
          <span></span>
        </div>
      `).join("")}
    </div>
    ${state.participants.map((name) => participantFightBlock(name, markets)).join("")}
  `;
  bindGenericInputs();
}

function participantFightBlock(name, markets) {
  ensurePrediction(name);
  const prediction = state.event.predictions[name];
  return `
    <div class="entry-block">
      <h3>${escapeHtml(name)}</h3>
      ${markets.map((market) => `
        <div class="market-row">
          <label class="field">
            <span>${escapeHtml(market.label)}</span>
            <select data-fight-pick="${escapeAttr(name)}:${market.id}">${optionList(market.options, prediction.picks[market.id])}</select>
          </label>
          <label class="field">
            <span>獲得pt</span>
            <input data-fight-odds="${escapeAttr(name)}:${market.id}" type="number" min="0" step="0.1" value="${formatOddsInput(prediction.odds[market.id] || 0)}">
          </label>
          <span></span>
        </div>
      `).join("")}
    </div>
  `;
}

function getWorldCupGroups() {
  normalizeWorldCupEvent(state.event);
  return state.event.config.groups || [];
}

function worldCupPhaseOneResultBlock(groups, countries) {
  if (!["resultWait", "finalized"].includes(worldCupPhaseStatus("phase1"))) return "";
  return `
    <div class="entry-block worldcup-results">
      <h3>実際のグループリーグ結果</h3>
      <div class="wc-group-grid">
        ${groups.map((group) => `
          <div class="wc-group-card">
            <div class="wc-group-head">
              <strong>グループ ${escapeHtml(group.id)}</strong>
              <span>${group.teams.filter(Boolean).length || 4}か国</span>
            </div>
            ${worldCupTeamList(group)}
            <label class="field"><span>1位結果</span><select data-wc-gl-result="${escapeAttr(group.id)}:first">${optionList(countryOptionsForGroup(group, countries), state.event.results.gl[group.id]?.first)}</select></label>
            <label class="field"><span>2位結果</span><select data-wc-gl-result="${escapeAttr(group.id)}:second">${optionList(countryOptionsForGroup(group, countries), state.event.results.gl[group.id]?.second)}</select></label>
          </div>
        `).join("")}
      </div>
      <div class="wc-third-section">
        <h4>3位突破国 8カ国</h4>
        <div class="wc-third-grid">
          ${Array.from({ length: 8 }).map((_, index) => `
            <label class="field"><span>${index + 1}枠</span><select data-wc-third-result="${index}">${optionList(countries, state.event.results.thirdAdvancers[index])}</select></label>
          `).join("")}
        </div>
      </div>
    </div>
  `;
}

function participantWorldCupPhaseOneBlock(name, groups, countries) {
  ensurePrediction(name);
  const prediction = state.event.predictions[name];
  const pickedCount = worldCupPickedCount(prediction, groups);
  return `
    <div class="entry-block worldcup-participant">
      <div class="wc-participant-head">
        <h3>${escapeHtml(name)}</h3>
        <span>${pickedCount} / 32 入力済み</span>
      </div>
      <div class="wc-group-grid">
        ${groups.map((group) => {
          const pick = prediction.glPicks[group.id] || { first: "", second: "" };
          const options = countryOptionsForGroup(group, countries);
          return `
            <div class="wc-group-card">
              <div class="wc-group-head">
                <strong>グループ ${escapeHtml(group.id)}</strong>
                <span>上位2カ国</span>
              </div>
              ${worldCupTeamList(group)}
              <label class="field"><span>1位予想</span><select data-wc-gl-pick="${escapeAttr(name)}:${escapeAttr(group.id)}:first">${optionList(options, pick.first)}</select></label>
              <label class="field"><span>2位予想</span><select data-wc-gl-pick="${escapeAttr(name)}:${escapeAttr(group.id)}:second">${optionList(options, pick.second)}</select></label>
            </div>
          `;
        }).join("")}
      </div>
      <div class="wc-third-section">
        <div class="wc-participant-head">
          <h4>3位突破国 8カ国</h4>
          <span>${prediction.thirdAdvancers.filter(Boolean).length} / 8</span>
        </div>
        <div class="wc-third-grid">
          ${Array.from({ length: 8 }).map((_, index) => `
            <label class="field"><span>${index + 1}枠</span><select data-wc-third-pick="${escapeAttr(name)}:${index}">${optionList(countries, prediction.thirdAdvancers[index])}</select></label>
          `).join("")}
        </div>
      </div>
    </div>
  `;
}

function worldCupTeamList(group) {
  const teams = group.teams.filter(Boolean);
  if (!teams.length) return `<div class="wc-team-list"><span>参加国未設定</span></div>`;
  return `<div class="wc-team-list">${teams.map((team) => `<span>${escapeHtml(team)}</span>`).join("")}</div>`;
}

function countryOptionsForGroup(group, countries) {
  const groupTeams = group.teams.filter(Boolean);
  return [...new Set([...groupTeams, ...countries])];
}

function worldCupPickedCount(prediction, groups) {
  const groupCount = groups.reduce((total, group) => {
    const pick = prediction.glPicks?.[group.id] || {};
    return total + (pick.first ? 1 : 0) + (pick.second ? 1 : 0);
  }, 0);
  return groupCount + normalizeFixedArray(prediction.thirdAdvancers, 8).filter(Boolean).length;
}

function renderWorldCupTournamentForm() {
  normalizeWorldCupEvent(state.event);
  const countries = getCountries();
  const groups = getWorldCupGroups();
  const activePhase = state.event.config.activePhase || "phase1";
  const activeStatus = worldCupPhaseStatus(activePhase);
  const participant = currentParticipantName();
  const showPublic = ["resultWait", "finalized"].includes(activeStatus);
  els.eventForm.innerHTML = `
    ${resultFlowPanel()}
    <div class="worldcup-phase-panel">
      <span class="match-kicker">W杯2026 / YOSO専用ルール</span>
      <h3>W杯2026 予想王決定戦</h3>
      <p>この大会は通常の複合型ではなく、第1回・第2回・第3回が点数でつながるW杯専用プリセットです。入力は自分のYOSOだけ、締切後に全員分を公開します。</p>
      <div class="worldcup-rule-strip">
        ${worldCupPhases.map((phase) => `<button class="wc-phase-tab ${phase.id === activePhase ? "is-active" : ""}" type="button" data-wc-phase="${phase.id}">${phase.label}<small>${worldCupPhaseStatusLabel(worldCupPhaseStatus(phase.id))}</small></button>`).join("")}
      </div>
      ${worldCupPhaseAdminControls()}
      ${worldCupPhaseGuide(activePhase, activeStatus, participant, groups)}
    </div>
    <div class="form-grid">
      <label class="field"><span>大会名</span><input data-path="event.name" value="${escapeAttr(state.event.name)}"></label>
    </div>
    ${worldCupCountrySeedBlock(countries, groups)}
    ${activePhase === "phase1" ? worldCupPhaseOneScreen(participant, groups, countries, showPublic) : ""}
    ${activePhase === "phase2" ? worldCupPhaseTwoScreen(participant, countries, showPublic) : ""}
    ${activePhase === "phase3" ? worldCupPhaseThreeScreen(participant, countries, showPublic) : ""}
  `;
  bindGenericInputs();
}

function worldCupPhaseGuide(phase, status, participant, groups) {
  const phaseInfo = worldCupPhases.find((item) => item.id === phase) || worldCupPhases[0];
  const progress = worldCupPhaseProgress(participant, phase, groups);
  const actionText = {
    locked: "このフェーズはまだ入力できません。",
    open: `${participant} のYOSOを入力できます。`,
    resultWait: "受付は締切済みです。管理者が結果を入力できます。",
    finalized: "このフェーズは確定済みです。ランキングに反映されています。",
  }[status] || "";
  return `
    <div class="wc-phase-guide">
      <div>
        <span class="match-kicker">${escapeHtml(phaseInfo.caption)}</span>
        <strong>${escapeHtml(actionText)}</strong>
      </div>
      <div class="wc-progress-meter" aria-label="入力進捗">
        <span>${progress.done} / ${progress.total}</span>
        <div><i style="width: ${progress.percent}%"></i></div>
      </div>
    </div>
  `;
}

function worldCupPhaseProgress(name, phase, groups) {
  ensurePrediction(name);
  const prediction = state.event.predictions[name];
  if (phase === "phase1") {
    const done = worldCupPickedCount(prediction, groups);
    const total = (groups.length * 2) + 8;
    return { done, total, percent: progressPercent(done, total) };
  }
  if (phase === "phase2") {
    const top4Done = normalizeFixedArray(prediction.top4, 4).filter(Boolean).length;
    const futuresDone = normalizeWorldCupFutures(prediction.futures).filter((future) => future.country && future.finish).length;
    const awardsDone = worldCupAwardMarkets.filter((award) => prediction.awards?.[award.id]).length;
    const done = top4Done + futuresDone + awardsDone;
    return { done, total: 19, percent: progressPercent(done, 19) };
  }
  const final = prediction.finalScore || {};
  const done = (final.home !== "" ? 1 : 0) + (final.away !== "" ? 1 : 0);
  return { done, total: 2, percent: progressPercent(done, 2) };
}

function progressPercent(done, total) {
  if (!total) return 0;
  return Math.max(0, Math.min(100, Math.round((done / total) * 100)));
}

function worldCupCountrySeedBlock(countries, groups) {
  if (!isCurrentUserAdmin()) return "";
  const canEditSeeds = worldCupPhaseStatus("phase1") === "open";
  return `
    <details class="entry-block wc-seed-editor">
      <summary class="odds-summary">
        <span>
          <strong>出場国とグループ割り</strong>
          <small>国リストの順番で、AからLまで4カ国ずつ自動配置します。</small>
        </span>
      </summary>
      <div class="odds-tools-body">
        <div class="block-head">
          <div>
            <h3>出場国/候補国</h3>
            <p class="helper-text">${canEditSeeds ? "確定国が増えたらここを更新します。第1回のグループ表示と予想候補に反映されます。" : "第1回の受付開始後に使った国リストです。締切後は変更できません。"}</p>
          </div>
          <button class="ghost-button small-button" type="button" data-list-add="countries" ${canEditSeeds ? "" : "disabled"}>＋国を追加</button>
        </div>
        <div class="edit-list">
          ${countries.map((country, index) => `
            <div class="edit-row">
              <label class="field compact-field">
                <span>${worldCupSeedLabel(index)}</span>
                <input data-list-row="countries:${index}" value="${escapeAttr(country)}" placeholder="例: 日本" ${canEditSeeds ? "" : "disabled"}>
              </label>
              <button class="icon-button danger-button" type="button" data-list-remove="countries:${index}" aria-label="削除" ${canEditSeeds ? "" : "disabled"}>×</button>
            </div>
          `).join("")}
        </div>
        <div class="wc-seed-preview">
          ${groups.map((group) => `
            <div>
              <strong>グループ ${escapeHtml(group.id)}</strong>
              <span>${group.teams.filter(Boolean).map(escapeHtml).join(" / ") || "未設定"}</span>
            </div>
          `).join("")}
        </div>
      </div>
    </details>
  `;
}

function worldCupSeedLabel(index) {
  const group = templates.worldCup.groups[Math.floor(index / 4)] || "-";
  return `グループ ${group} ${index % 4 + 1}枠`;
}

function worldCupPhaseOneScreen(participant, groups, countries, showPublic) {
  return `
    ${worldCupPhaseOneResultBlock(groups, countries)}
    ${participantWorldCupPhaseOneBlock(participant, groups, countries)}
    ${showPublic ? worldCupPublicPredictions("phase1", groups, countries) : ""}
  `;
}

function worldCupPhaseTwoScreen(participant, countries, showPublic) {
  return `
    ${worldCupPhaseTwoResultBlock(countries)}
    ${participantWorldCupPhaseTwoBlock(participant, countries)}
    ${showPublic ? worldCupPublicPredictions("phase2", [], countries) : ""}
  `;
}

function worldCupPhaseThreeScreen(participant, countries, showPublic) {
  return `
    ${worldCupPhaseThreeResultBlock(countries)}
    ${participantWorldCupPhaseThreeBlock(participant)}
    ${worldCupStakePreview()}
    ${showPublic ? worldCupPublicPredictions("phase3", [], countries) : ""}
  `;
}

function worldCupPhaseAdminControls() {
  if (!isCurrentUserAdmin()) return "";
  return `
    <div class="wc-phase-admin">
      ${worldCupPhases.map((phase) => `
        <label class="field compact-field">
          <span>${phase.label}</span>
          <select data-wc-phase-status="${phase.id}">
            ${worldCupPhaseStatusOptions(phase.id).map((status) => `<option value="${status}" ${status === worldCupPhaseStatus(phase.id) ? "selected" : ""}>${worldCupPhaseStatusLabel(status)}</option>`).join("")}
          </select>
        </label>
      `).join("")}
    </div>
  `;
}

function worldCupPhaseStatusOptions(phaseId) {
  return phaseId === "phase1" ? ["open", "resultWait", "finalized"] : ["locked", "open", "resultWait", "finalized"];
}

function worldCupPhaseStatusLabel(status) {
  return { locked: "ロック中", open: "受付中", resultWait: "結果待ち", finalized: "確定済み" }[status] || status;
}

function worldCupPhaseTwoResultBlock(countries) {
  if (!["resultWait", "finalized"].includes(worldCupPhaseStatus("phase2"))) return "";
  return `
    <div class="entry-block worldcup-results">
      <h3>第2回 結果入力</h3>
      <div class="prediction-grid">
        ${[0, 1, 2, 3].map((index) => `
          <label class="field"><span>${index + 1}位結果</span><select data-wc-top-result="${index}">${optionList(countries, state.event.results.top4[index])}</select></label>
        `).join("")}
      </div>
      <div class="wc-third-section">
        <h4>ベスト16以上の到達結果</h4>
        ${countries.map((country) => `
          <div class="draft-row">
            <span class="pill">${escapeHtml(country)}</span>
            <select data-wc-country-finish="${escapeAttr(country)}">${optionList(["", ...worldCupFinishOptions], state.event.results.futures[country])}</select>
            <span class="sub-label">${labelForOption(state.event.results.futures[country]) || "未確定"}</span>
          </div>
        `).join("")}
      </div>
      <div class="wc-third-section">
        <h4>個人賞受賞国</h4>
        <div class="wc-third-grid">
          ${worldCupAwardMarkets.map((award) => `
            <label class="field"><span>${award.label}</span><select data-wc-award-result="${award.id}">${optionList(countries, state.event.results.awards[award.id])}</select></label>
          `).join("")}
        </div>
      </div>
    </div>
  `;
}

function participantWorldCupPhaseTwoBlock(name, countries) {
  ensurePrediction(name);
  const prediction = state.event.predictions[name];
  return `
    <div class="entry-block worldcup-participant">
      <div class="wc-participant-head">
        <h3>${escapeHtml(name)} のYOSO</h3>
        <span>第2回</span>
      </div>
      <p class="wc-phase-intro">1〜4位を選び、さらにベスト16以上へ進みそうな国を10枠まで選びます。複勝枠は到達点とオッズで加点します。</p>
      <div class="prediction-grid">
        ${[0, 1, 2, 3].map((index) => `
          <label class="field"><span>${index + 1}位予想</span><select data-wc-top-pick="${escapeAttr(name)}:${index}">${optionList(countries, prediction.top4[index])}</select></label>
        `).join("")}
      </div>
      <div class="wc-third-section">
        <h4>複勝枠 10カ国</h4>
        <div class="wc-future-list">
          ${Array.from({ length: 10 }).map((_, index) => {
            const future = prediction.futures[index] || { country: "", finish: "", odds: 1 };
            return `
              <div class="phase-row wc-future-row">
                <span class="wc-row-index">${index + 1}</span>
                <label>
                  <span class="wc-row-label">国</span>
                  <select data-wc-future-country="${escapeAttr(name)}:${index}">${optionList(countries, future.country)}</select>
                </label>
                <label>
                  <span class="wc-row-label">到達</span>
                  <select data-wc-future-finish="${escapeAttr(name)}:${index}">${optionList(["", ...worldCupFinishOptions], future.finish)}</select>
                </label>
                <label>
                  <span class="wc-row-label">倍率</span>
                  <input data-wc-future-odds="${escapeAttr(name)}:${index}" type="number" min="0" max="200" step="0.1" value="${formatOddsInput(future.odds || 1)}">
                </label>
                <span class="sub-label">到達点 × オッズ</span>
              </div>
            `;
          }).join("")}
        </div>
      </div>
      <div class="wc-third-section">
        <h4>個人賞受賞国</h4>
        <div class="wc-third-grid">
          ${worldCupAwardMarkets.map((award) => `
            <label class="field"><span>${award.label}</span><select data-wc-award-pick="${escapeAttr(name)}:${award.id}">${optionList(countries, prediction.awards[award.id])}</select></label>
          `).join("")}
        </div>
      </div>
    </div>
  `;
}

function worldCupPhaseThreeResultBlock(countries) {
  if (!["resultWait", "finalized"].includes(worldCupPhaseStatus("phase3"))) return "";
  const final = state.event.results.finalMatch || {};
  return `
    <div class="entry-block worldcup-results">
      <h3>第3回 決勝戦結果</h3>
      <div class="form-grid">
        <label class="field"><span>決勝 ホーム側</span><select data-wc-final-result="home">${optionList(countries, final.home)}</select></label>
        <label class="field"><span>決勝 アウェイ側</span><select data-wc-final-result="away">${optionList(countries, final.away)}</select></label>
        <label class="field"><span>ホーム得点</span><input data-wc-final-result="homeScore" type="number" min="0" step="1" value="${escapeAttr(final.homeScore)}"></label>
        <label class="field"><span>アウェイ得点</span><input data-wc-final-result="awayScore" type="number" min="0" step="1" value="${escapeAttr(final.awayScore)}"></label>
      </div>
    </div>
  `;
}

function participantWorldCupPhaseThreeBlock(name) {
  ensurePrediction(name);
  const prediction = state.event.predictions[name];
  return `
    <div class="entry-block worldcup-participant">
      <div class="wc-participant-head">
        <h3>${escapeHtml(name)} のYOSO</h3>
        <span>第3回 決勝スコア</span>
      </div>
      <div class="form-grid">
        <label class="field"><span>決勝 ホーム側得点</span><input data-wc-final-score="${escapeAttr(name)}:home" type="number" min="0" step="1" value="${escapeAttr(prediction.finalScore.home)}"></label>
        <label class="field"><span>決勝 アウェイ側得点</span><input data-wc-final-score="${escapeAttr(name)}:away" type="number" min="0" step="1" value="${escapeAttr(prediction.finalScore.away)}"></label>
      </div>
    </div>
  `;
}

function worldCupStakePreview() {
  const rows = worldCupSettlementRows();
  const pool = rows.reduce((total, row) => total + row.stake, 0);
  const final = state.event.results.finalMatch || {};
  const finalScoreKnown = final.homeScore !== "" && final.awayScore !== "";
  return `
    <div class="entry-block worldcup-results">
      <h3>5%ベット暫定計算</h3>
      <p class="helper-text">第1回 + 第2回の暫定ptから5%を掛け金として計算します。最終反映は結果確定後です。</p>
      <div class="history-list">
        ${rows.map((row) => `
          <div class="history-row">
            <span>${escapeHtml(row.name)}</span>
            <strong>${formatScore(row.base)}pt / 掛け金 ${formatScore(row.stake)}pt</strong>
            <small>${finalScoreKnown ? (row.exact ? `ピタリ賞込み +${formatScore(row.phase3)}pt` : `${formatScore(row.phase3)}pt`) : "決勝結果待ち"}</small>
          </div>
        `).join("")}
      </div>
      <div class="insight-band">プール合計 ${formatScore(pool)}pt</div>
    </div>
  `;
}

function worldCupPublicPredictions(phase, groups, countries) {
  return `
    <div class="entry-block worldcup-results">
      <h3>締切後公開: 全員のYOSO</h3>
      <div class="history-list">
        ${state.participants.map((name) => `
          <div class="history-row wc-public-row">
            <strong>${escapeHtml(name)}</strong>
            <small>${escapeHtml(worldCupPredictionSummary(name, phase, groups, countries))}</small>
            <span>${worldCupPredictionDetails(name, phase, groups)}</span>
          </div>
        `).join("")}
      </div>
    </div>
  `;
}

function worldCupPredictionSummary(name, phase, groups) {
  ensurePrediction(name);
  const prediction = state.event.predictions[name];
  if (phase === "phase1") return `${worldCupPickedCount(prediction, groups)} / ${(groups.length * 2) + 8} 入力済み`;
  if (phase === "phase2") {
    const futuresDone = normalizeWorldCupFutures(prediction.futures).filter((future) => future.country && future.finish).length;
    return `単勝 ${prediction.top4.filter(Boolean).length}/4、複勝 ${futuresDone}/10、個人賞 ${Object.values(prediction.awards || {}).filter(Boolean).length}/5`;
  }
  return `決勝スコア ${prediction.finalScore?.home !== "" && prediction.finalScore?.away !== "" ? `${prediction.finalScore.home}-${prediction.finalScore.away}` : "未入力"}`;
}

function worldCupPredictionDetails(name, phase, groups) {
  ensurePrediction(name);
  const prediction = state.event.predictions[name];
  if (phase === "phase1") {
    const groupText = groups.map((group) => {
      const pick = prediction.glPicks?.[group.id] || {};
      return `${group.id}: ${pick.first || "-"} / ${pick.second || "-"}`;
    }).join(" | ");
    const thirdText = normalizeFixedArray(prediction.thirdAdvancers, 8).filter(Boolean).join("、") || "-";
    return escapeHtml(`${groupText} / 3位突破: ${thirdText}`);
  }
  if (phase === "phase2") {
    const top4Text = normalizeFixedArray(prediction.top4, 4)
      .map((country, index) => `${index + 1}位 ${country || "-"}`)
      .join(" / ");
    const futuresText = normalizeWorldCupFutures(prediction.futures)
      .filter((future) => future.country || future.finish)
      .map((future) => `${future.country || "-"} ${labelForOption(future.finish)} x${formatOddsInput(future.odds || 1)}`)
      .join("、") || "-";
    const awardsText = worldCupAwardMarkets
      .map((award) => `${award.label}: ${prediction.awards?.[award.id] || "-"}`)
      .join(" / ");
    return escapeHtml(`${top4Text} / 複勝: ${futuresText} / 個人賞: ${awardsText}`);
  }
  return escapeHtml(`決勝スコア: ${prediction.finalScore?.home || "-"}-${prediction.finalScore?.away || "-"}`);
}

function bindGenericInputs() {
  els.eventForm.querySelectorAll("[data-koshien-phase]").forEach((button) => {
    button.addEventListener("click", async () => {
      state.event.config.activePhase = button.dataset.koshienPhase;
      render();
      if (button.dataset.koshienPhase === "phase2") await refreshKoshienPhase2DraftState();
      if (["phase2", "phase3"].includes(button.dataset.koshienPhase)) await refreshKoshienLaterPhaseState();
    });
  });
  els.eventForm.querySelectorAll("[data-wc-phase]").forEach((button) => {
    button.addEventListener("click", () => {
      state.event.config.activePhase = button.dataset.wcPhase;
      render();
    });
  });
  els.eventForm.querySelectorAll("[data-wc-phase-status]").forEach((input) => {
    input.addEventListener("change", () => {
      state.event.config.phaseStatus ||= normalizeWorldCupPhaseStatus();
      state.event.config.phaseStatus[input.dataset.wcPhaseStatus] = input.value;
      render();
    });
  });
  els.eventForm.querySelectorAll("[data-path]").forEach((input) => {
    input.addEventListener("input", () => setByPath(input.dataset.path, coerceValue(input.value)));
  });
  els.eventForm.querySelectorAll("[data-list-row]").forEach((input) => {
    input.addEventListener("change", () => {
      const [key, indexRaw] = input.dataset.listRow.split(":");
      ensureEditableList(key);
      state.event.config[key][Number(indexRaw)] = input.value.trim();
      state.event.config[key] = state.event.config[key].filter(Boolean);
      syncEditableListDependents(key);
      render();
    });
  });
  els.eventForm.querySelectorAll("[data-list-add]").forEach((button) => {
    button.addEventListener("click", () => {
      const list = ensureEditableList(button.dataset.listAdd);
      list.push("");
      syncEditableListDependents(button.dataset.listAdd);
      render();
    });
  });
  els.eventForm.querySelectorAll("[data-list-remove]").forEach((button) => {
    button.addEventListener("click", () => {
      const [key, indexRaw] = button.dataset.listRemove.split(":");
      const list = ensureEditableList(key);
      list.splice(Number(indexRaw), 1);
      syncEditableListDependents(key);
      render();
    });
  });
  els.eventForm.querySelectorAll("[data-config-list]").forEach((input) => {
    input.addEventListener("change", () => {
      state.event.config[input.dataset.configList] = parseLines(input.value);
      syncEditableListDependents(input.dataset.configList);
      render();
    });
  });
  els.eventForm.querySelectorAll("[data-market-label]").forEach((input) => {
    input.addEventListener("change", () => {
      const market = getMarkets()[Number(input.dataset.marketLabel)];
      if (!market) return;
      const nextLabel = input.value.trim() || market.label;
      if (nextLabel !== market.label) {
        market.options.forEach((option) => migrateOddsKey(marketOddsKey(market, option), `${nextLabel} / ${option}`));
        market.label = nextLabel;
      }
      render();
    });
  });
  els.eventForm.querySelectorAll("[data-market-option]").forEach((input) => {
    input.addEventListener("change", () => {
      const [marketIndexRaw, optionIndexRaw] = input.dataset.marketOption.split(":");
      const market = getMarkets()[Number(marketIndexRaw)];
      if (!market) return;
      const optionIndex = Number(optionIndexRaw);
      const previousOption = market.options[optionIndex];
      const nextOption = input.value.trim() || previousOption;
      if (nextOption !== previousOption) {
        migrateOddsKey(`${market.label} / ${previousOption}`, `${market.label} / ${nextOption}`);
        market.options[optionIndex] = nextOption;
      }
      render();
    });
  });
  els.eventForm.querySelectorAll("[data-market-option-odds]").forEach((input) => {
    input.addEventListener("change", () => {
      const [marketIndexRaw, optionIndexRaw] = input.dataset.marketOptionOdds.split(":");
      const market = getMarkets()[Number(marketIndexRaw)];
      if (!market) return;
      const option = market.options[Number(optionIndexRaw)];
      setOddsBookValue(marketOddsKey(market, option), input.value);
      render();
    });
  });
  els.eventForm.querySelectorAll("[data-market-option-add]").forEach((button) => {
    button.addEventListener("click", () => {
      const market = getMarkets()[Number(button.dataset.marketOptionAdd)];
      if (!market) return;
      market.options.push("");
      render();
    });
  });
  els.eventForm.querySelectorAll("[data-market-option-remove]").forEach((button) => {
    button.addEventListener("click", () => {
      const [marketIndexRaw, optionIndexRaw] = button.dataset.marketOptionRemove.split(":");
      const market = getMarkets()[Number(marketIndexRaw)];
      if (!market) return;
      const [removed] = market.options.splice(Number(optionIndexRaw), 1);
      delete state.event.config.oddsBook?.[marketOddsKey(market, removed)];
      render();
    });
  });
  els.eventForm.querySelectorAll("[data-market-add]").forEach((button) => {
    button.addEventListener("click", () => {
      ensureConfig();
      state.event.config.markets ||= [];
      state.event.config.markets.push({ id: uniqueMarketId(), label: "", options: ["", ""] });
      render();
    });
  });
  els.eventForm.querySelectorAll("[data-market-remove]").forEach((button) => {
    button.addEventListener("click", () => {
      const market = getMarkets()[Number(button.dataset.marketRemove)];
      if (!market) return;
      market.options.forEach((option) => delete state.event.config.oddsBook?.[marketOddsKey(market, option)]);
      state.event.config.markets.splice(Number(button.dataset.marketRemove), 1);
      render();
    });
  });
  els.eventForm.querySelectorAll("[data-config-markets]").forEach((input) => {
    input.addEventListener("change", () => {
      state.event.config.markets = parseMarkets(input.value);
      render();
    });
  });
  els.eventForm.querySelectorAll("[data-odds-key], [data-odds-value]").forEach((input) => {
    input.addEventListener("change", () => {
      const row = input.closest("[data-odds-row]");
      if (!row) return;
      const previousKey = row.dataset.oddsRow;
      const nextKey = row.querySelector("[data-odds-key]").value.trim();
      const nextValue = row.querySelector("[data-odds-value]").value;
      if (previousKey && previousKey !== nextKey) delete state.event.config.oddsBook?.[previousKey];
      setOddsBookValue(nextKey, nextValue);
      render();
    });
  });
  els.eventForm.querySelectorAll("[data-odds-remove]").forEach((button) => {
    button.addEventListener("click", () => {
      ensureConfig();
      delete state.event.config.oddsBook?.[button.dataset.oddsRemove];
      render();
    });
  });
  els.eventForm.querySelectorAll("[data-odds-add]").forEach((button) => {
    button.addEventListener("click", () => {
      ensureConfig();
      state.event.config.oddsBook ||= {};
      let index = Object.keys(state.event.config.oddsBook).length + 1;
      while (state.event.config.oddsBook[`新規候補 ${index}`] !== undefined) index += 1;
      state.event.config.oddsBook[`新規候補 ${index}`] = 1;
      render();
    });
  });
  els.eventForm.querySelectorAll("[data-odds-book]").forEach((input) => {
    input.addEventListener("change", () => {
      ensureConfig();
      state.event.config.oddsBook = parseOddsBook(input.value);
      render();
    });
  });
  els.eventForm.querySelectorAll("[data-odds-action]").forEach((button) => {
    button.addEventListener("click", () => {
      if (button.dataset.oddsAction === "popularity") {
        generatePopularityOdds();
      }
      if (button.dataset.oddsAction === "apply") {
        applyOddsBookToPredictions();
      }
      if (button.dataset.oddsAction === "import") {
        const textarea = button.closest(".odds-tools")?.querySelector("[data-odds-book-import]");
        if (textarea) state.event.config.oddsBook = { ...(state.event.config.oddsBook || {}), ...parseOddsBook(textarea.value) };
      }
      render();
    });
  });
  els.eventForm.querySelectorAll("[data-result-submit]").forEach((button) => {
    button.addEventListener("click", submitResults);
  });
  els.eventForm.querySelectorAll("[data-result-approve]").forEach((button) => {
    button.addEventListener("click", () => {
      const select = button.closest(".result-flow-actions")?.querySelector("[data-result-approver]");
      approveResults(select?.value || currentParticipantName());
    });
  });
  els.eventForm.querySelectorAll("[data-result-reopen]").forEach((button) => {
    button.addEventListener("click", reopenFinalizedResults);
  });
  els.eventForm.querySelectorAll("[data-result-index]").forEach((input) => {
    input.addEventListener("change", () => {
      state.event.results.finalTop4[Number(input.dataset.resultIndex)] = input.value;
      renderScoresOnly();
    });
  });
  els.eventForm.querySelectorAll("[data-pick]").forEach((input) => {
    input.addEventListener("change", () => {
      const [name, index] = input.dataset.pick.split(":");
      state.event.predictions[name].picks[Number(index)] = input.value;
      renderScoresOnly();
    });
  });
  els.eventForm.querySelectorAll("[data-odds]").forEach((input) => {
    input.addEventListener("input", () => {
      const [name, index] = input.dataset.odds.split(":");
      state.event.predictions[name].odds[Number(index)] = Number(input.value) || 0;
      renderScoresOnly();
    });
  });
  els.eventForm.querySelectorAll("[data-result-key]").forEach((input) => {
    input.addEventListener("change", () => {
      state.event.results[input.dataset.resultKey] = coerceValue(input.value);
      renderScoresOnly();
    });
  });
  els.eventForm.querySelectorAll("[data-finish]").forEach((input) => {
    input.addEventListener("change", () => {
      state.event.results.finishes[input.dataset.finish] = input.value;
      renderScoresOnly();
    });
  });
  els.eventForm.querySelectorAll("[data-draft]").forEach((input) => {
    input.addEventListener("change", () => {
      const [name, index] = input.dataset.draft.split(":");
      state.event.predictions[name].teams[Number(index)] = input.value;
      renderScoresOnly();
    });
  });
  els.eventForm.querySelectorAll("[data-koshien-finish]").forEach((input) => {
    input.addEventListener("change", () => {
      state.event.results.finishes[input.dataset.koshienFinish] = input.value;
      renderScoresOnly();
    });
  });
  els.eventForm.querySelectorAll("[data-koshien-pick]").forEach((input) => {
    input.addEventListener("change", () => {
      const [name, index] = input.dataset.koshienPick.split(":");
      const pickIndex = Number(index);
      const scrollTop = window.scrollY;
      ensurePrediction(name);
      state.event.predictions[name].teams = normalizeFixedArray(
        state.event.predictions[name].teams,
        state.event.config.pickCount || 8,
      );
      const previous = state.event.predictions[name].teams[pickIndex] || "";
      state.event.predictions[name].teams[pickIndex] = input.value;
      const picks = state.event.predictions[name].teams.filter(Boolean);
      const duplicate = input.value && picks.filter((team) => team === input.value).length > 1;
      const round2Count = picks.filter((team) => koshienStartRound(team) === 2).length;
      if (duplicate || round2Count > 3) {
        state.event.predictions[name].teams[pickIndex] = previous;
        input.value = previous;
        updateKoshienPhase1Controls(name);
        setKoshienPhase1Message(name, duplicate
          ? "同じ高校は同じ人の8校内で重複選択できません。"
          : "2回戦スタート校は最大3校までです。");
        requestAnimationFrame(() => window.scrollTo({ top: scrollTop, left: 0, behavior: "auto" }));
        return;
      }
      if (state.event.predictions[name].captain && !state.event.predictions[name].teams.includes(state.event.predictions[name].captain)) {
        state.event.predictions[name].captain = "";
      }
      updateKoshienPhase1Controls(name);
      requestAnimationFrame(() => window.scrollTo({ top: scrollTop, left: 0, behavior: "auto" }));
    });
  });
  els.eventForm.querySelectorAll("[data-koshien-captain]").forEach((input) => {
    input.addEventListener("change", () => {
      ensurePrediction(input.dataset.koshienCaptain);
      state.event.predictions[input.dataset.koshienCaptain].captain = input.value;
      setKoshienPhase1Message(input.dataset.koshienCaptain, "");
    });
  });
  els.eventForm.querySelectorAll("[data-koshien-phase2-confirm]").forEach((button) => {
    button.addEventListener("click", confirmKoshienPhase2DraftPick);
  });
  els.eventForm.querySelectorAll("[data-koshien-phase2-refresh]").forEach((button) => {
    button.addEventListener("click", () => refreshKoshienPhase2DraftState());
  });
  els.eventForm.querySelectorAll("[data-koshien-later-save]").forEach((button) => {
    button.addEventListener("click", () => saveKoshienLaterChoice(button.dataset.koshienLaterSave));
  });
  els.eventForm.querySelectorAll("[data-koshien-revenge-pick]").forEach((input) => {
    input.addEventListener("change", () => {
      ensurePrediction(input.dataset.koshienRevengePick);
      state.event.predictions[input.dataset.koshienRevengePick].revengePick = input.value;
      renderScoresOnly();
    });
  });
  els.eventForm.querySelectorAll("[data-koshien-zombie-pick]").forEach((input) => {
    input.addEventListener("change", () => {
      ensurePrediction(input.dataset.koshienZombiePick);
      state.event.predictions[input.dataset.koshienZombiePick].zombiePick = input.value;
      renderScoresOnly();
    });
  });
  els.eventForm.querySelectorAll("[data-koshien-final-score]").forEach((input) => {
    const updateFinalScorePrediction = () => {
      const [name, key] = input.dataset.koshienFinalScore.split(":");
      ensurePrediction(name);
      state.event.predictions[name].finalScorePrediction ||= { champion: "", runnerUp: "", championScore: "", runnerUpScore: "" };
      state.event.predictions[name].finalScorePrediction[key] = input.value;
      renderScoresOnly();
    };
    input.addEventListener("input", updateFinalScorePrediction);
    input.addEventListener("change", updateFinalScorePrediction);
  });
  els.eventForm.querySelectorAll("[data-koshien-phase1-save]").forEach((button) => {
    button.addEventListener("click", async () => {
      const name = button.dataset.koshienPhase1Save;
      ensurePrediction(name);
      const validation = koshienPhase1Validation(state.event.predictions[name]);
      if (!validation.ok) {
        setKoshienPhase1Message(name, validation.message);
        return;
      }
      const shouldSaveOnline = name === currentKoshienParticipantName() && window.YosoDataService?.shouldAutoSaveKoshien?.();
      if (shouldSaveOnline && !currentAuthUser()) {
        setKoshienPhase1Message(name, "オンライン保存にはログインが必要です。ログインまたは新規登録してください。");
        return;
      }
      persist();
      renderScores();
      if (shouldSaveOnline) {
        renderDashboard();
        setKoshienPhase1Message(name, "Supabaseへ保存しています...");
        try {
          const result = await saveKoshienOnlineNow({ participantName: name });
          setKoshienPhase1Message(name, koshienSaveOutcomeMessage(result, "フェーズ1予想を保存しました。"));
        } catch (error) {
          setKoshienPhase1Message(name, error?.message || "フェーズ1予想を保存できませんでした。");
        }
        return;
      }
      renderDashboard();
      setKoshienPhase1Message(name, state.connection?.mode === "supabase"
        ? "オンライン保存にはログインが必要です。ログインまたは新規登録してください。"
        : "フェーズ1予想を保存しました。");
    });
  });
  els.eventForm.querySelectorAll("[data-market-result]").forEach((input) => {
    input.addEventListener("change", () => {
      state.event.results.winners[input.dataset.marketResult] = input.value;
      renderScoresOnly();
    });
  });
  els.eventForm.querySelectorAll("[data-fight-pick]").forEach((input) => {
    input.addEventListener("change", () => {
      const [name, market] = input.dataset.fightPick.split(":");
      state.event.predictions[name].picks[market] = input.value;
      renderScoresOnly();
    });
  });
  els.eventForm.querySelectorAll("[data-fight-odds]").forEach((input) => {
    input.addEventListener("input", () => {
      const [name, market] = input.dataset.fightOdds.split(":");
      state.event.predictions[name].odds[market] = Math.round((Number(input.value) || 0) * 10) / 10;
      renderScoresOnly();
    });
  });
  els.eventForm.querySelectorAll("[data-wc-top-result]").forEach((input) => {
    input.addEventListener("change", () => {
      state.event.results.top4[Number(input.dataset.wcTopResult)] = input.value;
      syncTop4FutureResults();
      renderScoresOnly();
    });
  });
  els.eventForm.querySelectorAll("[data-wc-gl-result]").forEach((input) => {
    input.addEventListener("change", () => {
      const [groupId, place] = input.dataset.wcGlResult.split(":");
      state.event.results.gl[groupId] ||= { first: "", second: "" };
      state.event.results.gl[groupId][place] = input.value;
      renderScoresOnly();
    });
  });
  els.eventForm.querySelectorAll("[data-wc-third-result]").forEach((input) => {
    input.addEventListener("change", () => {
      state.event.results.thirdAdvancers[Number(input.dataset.wcThirdResult)] = input.value;
      renderScoresOnly();
    });
  });
  els.eventForm.querySelectorAll("[data-wc-country-finish]").forEach((input) => {
    input.addEventListener("change", () => {
      state.event.results.futures[input.dataset.wcCountryFinish] = input.value;
      renderScoresOnly();
    });
  });
  els.eventForm.querySelectorAll("[data-wc-award-result]").forEach((input) => {
    input.addEventListener("change", () => {
      state.event.results.awards[input.dataset.wcAwardResult] = input.value;
      renderScoresOnly();
    });
  });
  els.eventForm.querySelectorAll("[data-wc-final-result]").forEach((input) => {
    input.addEventListener("input", () => {
      state.event.results.finalMatch ||= { home: "", away: "", homeScore: "", awayScore: "" };
      state.event.results.finalMatch[input.dataset.wcFinalResult] = input.value;
      renderScoresOnly();
    });
    input.addEventListener("change", () => {
      state.event.results.finalMatch ||= { home: "", away: "", homeScore: "", awayScore: "" };
      state.event.results.finalMatch[input.dataset.wcFinalResult] = input.value;
      renderScoresOnly();
    });
  });
  els.eventForm.querySelectorAll("[data-wc-top-pick]").forEach((input) => {
    input.addEventListener("change", () => {
      const [name, index] = input.dataset.wcTopPick.split(":");
      state.event.predictions[name].top4[Number(index)] = input.value;
      renderScoresOnly();
    });
  });
  els.eventForm.querySelectorAll("[data-wc-gl-pick]").forEach((input) => {
    input.addEventListener("change", () => {
      const [name, groupId, place] = input.dataset.wcGlPick.split(":");
      ensurePrediction(name);
      state.event.predictions[name].glPicks[groupId] ||= { first: "", second: "" };
      state.event.predictions[name].glPicks[groupId][place] = input.value;
      renderScoresOnly();
    });
  });
  els.eventForm.querySelectorAll("[data-wc-third-pick]").forEach((input) => {
    input.addEventListener("change", () => {
      const [name, index] = input.dataset.wcThirdPick.split(":");
      ensurePrediction(name);
      state.event.predictions[name].thirdAdvancers[Number(index)] = input.value;
      renderScoresOnly();
    });
  });
  els.eventForm.querySelectorAll("[data-wc-future-country], [data-wc-future-finish], [data-wc-future-odds]").forEach((input) => {
    input.addEventListener("input", updateFutureInput);
    input.addEventListener("change", updateFutureInput);
  });
  els.eventForm.querySelectorAll("[data-wc-award-pick]").forEach((input) => {
    input.addEventListener("change", () => {
      const [name, awardId] = input.dataset.wcAwardPick.split(":");
      ensurePrediction(name);
      state.event.predictions[name].awards[awardId] = input.value;
      renderScoresOnly();
    });
  });
  els.eventForm.querySelectorAll("[data-wc-final-score]").forEach((input) => {
    input.addEventListener("input", () => {
      const [name, side] = input.dataset.wcFinalScore.split(":");
      ensurePrediction(name);
      state.event.predictions[name].finalScore ||= { home: "", away: "" };
      state.event.predictions[name].finalScore[side] = input.value;
      renderScoresOnly();
    });
  });
  els.eventForm.querySelectorAll("[data-wc-gl-score]").forEach((input) => {
    input.addEventListener("input", () => {
      state.event.predictions[input.dataset.wcGlScore].glScore = Number(input.value) || 0;
      renderScoresOnly();
    });
  });
  els.eventForm.querySelectorAll("[data-wc-award-score]").forEach((input) => {
    input.addEventListener("input", () => {
      state.event.predictions[input.dataset.wcAwardScore].awardScore = Number(input.value) || 0;
      renderScoresOnly();
    });
  });
  applyResultInputPermissions();
}

function applyResultInputPermissions() {
  const canEditResults = state.event.status === "resultWait" && isCurrentUserAdmin() && !isResultFinalized(state.event);
  const selectors = [
    "[data-result-index]",
    "[data-result-key]",
    "[data-finish]",
    "[data-koshien-finish]",
    "[data-koshien-final-score-result]",
    "[data-market-result]",
    "[data-wc-top-result]",
    "[data-wc-gl-result]",
    "[data-wc-third-result]",
    "[data-wc-country-finish]",
    "[data-wc-award-result]",
    "[data-wc-final-result]",
    "[data-path='event.results.thirdQualified']",
  ];
  els.eventForm.querySelectorAll(selectors.join(",")).forEach((input) => {
    input.disabled = !canEditResults;
  });
  applyKoshienPermissions();
  applyWorldCupPhasePermissions();
}

function applyKoshienPermissions() {
  if (baseTemplateId(state.event.templateId) !== "koshien") return;
  const canPredict = (state.event.status || "open") === "open";
  els.eventForm.querySelectorAll(".koshien-participant input, .koshien-participant select, .koshien-participant button").forEach((input) => {
    input.disabled = !canPredict;
  });
}

function applyWorldCupPhasePermissions() {
  if (baseTemplateId(state.event.templateId) !== "worldCup") return;
  const activePhase = state.event.config.activePhase || "phase1";
  const status = worldCupPhaseStatus(activePhase);
  const canPredict = status === "open";
  const canEditResults = status === "resultWait" && isCurrentUserAdmin();
  els.eventForm.querySelectorAll(".worldcup-participant input, .worldcup-participant select").forEach((input) => {
    input.disabled = !canPredict;
  });
  els.eventForm.querySelectorAll(".worldcup-results input, .worldcup-results select").forEach((input) => {
    input.disabled = !canEditResults;
  });
}

function updateFutureInput(event) {
  const attr = Object.keys(event.target.dataset)[0];
  const [name, indexRaw] = event.target.dataset[attr].split(":");
  const index = Number(indexRaw);
  const prediction = state.event.predictions[name];
  prediction.futures[index] ||= { country: "", finish: "", odds: 1 };
  const future = prediction.futures[index];
  if (attr === "wcFutureCountry") future.country = event.target.value;
  if (attr === "wcFutureFinish") future.finish = event.target.value;
  if (attr === "wcFutureOdds") future.odds = Math.min(200, Number(event.target.value) || 0);
  renderScoresOnly();
}

function renderScoresOnly() {
  if (els.eventTitle) els.eventTitle.textContent = state.event.name;
  renderScores();
  renderDashboard();
  renderActiveTournaments();
  renderActiveEventManager();
  renderShellMeta();
  persist();
}

function renderShellMeta() {
  if (els.matchFeatureTitle) els.matchFeatureTitle.textContent = state.event?.name || "現在のイベント";
  if (els.matchFeatureMeta) {
    const template = templates[state.event?.templateId];
    const base = baseTemplateId(state.event?.templateId);
    const count = base === "fightCard"
      ? getMarkets().length
      : base === "worldCup"
        ? getCountries().length
        : getTeams().length;
    els.matchFeatureMeta.textContent = `${template?.name || "ルール"} / ${count}件の候補`;
  }
  if (els.historyEventName) els.historyEventName.textContent = state.event?.name || "未保存";
  if (els.resultEventName) els.resultEventName.textContent = state.event?.name || "未設定";
}

function legacyEditableTeamsBlock(title, teams) {
  return `
    <div class="entry-block">
      <h3>${escapeHtml(title)}</h3>
      <label class="field">
        <span>1行に1チームずつ入力</span>
        <textarea data-config-list="teams">${escapeHtml(teams.join("\n"))}</textarea>
      </label>
    </div>
  `;
}

function legacyEditableCountriesBlock(countries) {
  return `
    <div class="entry-block">
      <h3>出場国/候補国</h3>
      <label class="field">
        <span>1行に1カ国ずつ入力</span>
        <textarea data-config-list="countries">${escapeHtml(countries.join("\n"))}</textarea>
      </label>
    </div>
  `;
}

function legacyEditableMarketsBlock(markets) {
  return `
    <div class="entry-block">
      <h3>対戦カード/予想項目</h3>
      <label class="field">
        <span>形式: カード名 | 選択肢1, 選択肢2, 選択肢3</span>
        <textarea data-config-markets="markets">${escapeHtml(formatMarkets(markets))}</textarea>
      </label>
    </div>
  `;
}

function legacyOddsToolsBlock(title, keys) {
  ensureConfig();
  const oddsBook = state.event.config.oddsBook || {};
  const knownKeys = Array.from(new Set([...keys, ...Object.keys(oddsBook)]));
  const rows = knownKeys.map((key) => `${key}, ${oddsBook[key] ?? ""}`).join("\n");
  return `
    <div class="entry-block">
      <h3>${escapeHtml(title)}</h3>
      <label class="field">
        <span>形式: 候補名, オッズ。カード別は「カード名 / 選択肢, オッズ」</span>
        <textarea data-odds-book="oddsBook">${escapeHtml(rows)}</textarea>
      </label>
      <div class="inline-form">
        <button type="button" data-odds-action="popularity">人気度から倍率生成</button>
        <button type="button" data-odds-action="apply">選択済みに適用</button>
      </div>
    </div>
  `;
}

function editableTeamsBlock(title, teams) {
  return editableListBlock(title, "teams", teams, "候補を追加");
}

function editableCountriesBlock(countries) {
  return editableListBlock("出場国/候補国", "countries", countries, "国を追加");
}

function editableListBlock(title, key, items, addLabel) {
  return `
    <div class="entry-block">
      <div class="block-head">
        <h3>${escapeHtml(title)}</h3>
        <button class="ghost-button small-button" type="button" data-list-add="${escapeAttr(key)}">＋ ${escapeHtml(addLabel)}</button>
      </div>
      <div class="edit-list">
        ${items.map((item, index) => `
          <div class="edit-row">
            <label class="field compact-field">
              <span>候補名</span>
              <input data-list-row="${escapeAttr(key)}:${index}" value="${escapeAttr(item)}" placeholder="例: 日本 / 大阪桐蔭 / 選手名">
            </label>
            <button class="icon-button danger-button" type="button" data-list-remove="${escapeAttr(key)}:${index}" aria-label="削除">×</button>
          </div>
        `).join("")}
      </div>
    </div>
  `;
}

function editableMarketsBlock(markets) {
  const visibleMarkets = markets.length ? markets : [{ id: uniqueMarketId(), label: "", options: ["", ""] }];
  return `
    <div class="entry-block">
      <div class="block-head">
        <h3>対戦カード/予想項目</h3>
        <button class="ghost-button small-button" type="button" data-market-add="1">＋ カードを追加</button>
      </div>
      <div class="market-editor-list">
        ${visibleMarkets.map((market, marketIndex) => `
          <div class="market-editor">
            <div class="market-editor-head">
              <label class="field compact-field market-title-field">
                <span>カード名/予想項目名</span>
                <input class="market-title-input" data-market-label="${marketIndex}" value="${escapeAttr(market.label)}" placeholder="例: 井上尚弥 vs 中谷潤人">
              </label>
              <button class="icon-button danger-button" type="button" data-market-remove="${marketIndex}" aria-label="カード削除">×</button>
            </div>
            <div class="option-editor-head">
              <span>選択肢</span>
              <span>基準オッズ/pt</span>
              <span></span>
            </div>
            ${market.options.map((option, optionIndex) => `
              <div class="option-editor-row">
                <input data-market-option="${marketIndex}:${optionIndex}" value="${escapeAttr(option)}" placeholder="例: 井上尚弥 KO">
                <input data-market-option-odds="${marketIndex}:${optionIndex}" type="number" min="0" step="0.1" value="${escapeAttr(formatOddsInput(lookupMarketOdds(market, option, "")))}" placeholder="例: 2.1">
                <button class="icon-button danger-button" type="button" data-market-option-remove="${marketIndex}:${optionIndex}" aria-label="選択肢削除">×</button>
              </div>
            `).join("")}
            <button class="ghost-button small-button" type="button" data-market-option-add="${marketIndex}">＋ 選択肢を追加</button>
          </div>
        `).join("")}
      </div>
    </div>
  `;
}

function oddsToolsBlock(title, keys) {
  ensureConfig();
  const oddsBook = state.event.config.oddsBook || {};
  const knownKeys = Array.from(new Set([...keys, ...Object.keys(oddsBook)])).filter(Boolean);
  const rows = knownKeys.length ? knownKeys : [""];
  return `
    <details class="entry-block odds-tools">
      <summary class="odds-summary">
        <span>
          <strong>${escapeHtml(title)}</strong>
          <small>必要な時だけ開いて、全体の基準オッズをまとめて調整します。</small>
        </span>
      </summary>
      <div class="odds-tools-body">
        <div class="block-head">
          <div>
            <h3>${escapeHtml(title)}</h3>
            <p class="helper-text">ここが全体の基準オッズ表です。下の「予想欄へオッズ反映」で、各メンバーが選択済みの予想にこの値をコピーします。</p>
          </div>
          <button class="ghost-button small-button" type="button" data-odds-add="1">＋ 行を追加</button>
        </div>
        <div class="odds-table">
          <div class="odds-table-head">
            <span>候補/カード別選択肢</span>
            <span>オッズ/pt</span>
            <span></span>
          </div>
          ${rows.map((key) => `
            <div class="odds-row" data-odds-row="${escapeAttr(key)}">
              <input data-odds-key="1" value="${escapeAttr(key)}" placeholder="例: 日本 / 井上尚弥 vs 中谷潤人 / 井上尚弥 KO">
              <input data-odds-value="1" type="number" min="0" step="0.1" value="${escapeAttr(formatOddsInput(oddsBook[key] ?? ""))}" placeholder="例: 2.4">
              <button class="icon-button danger-button" type="button" data-odds-remove="${escapeAttr(key)}" aria-label="オッズ行削除">×</button>
            </div>
          `).join("")}
        </div>
        <div class="inline-form odds-actions">
          <button type="button" data-odds-action="popularity">人気度から倍率生成</button>
          <button type="button" data-odds-action="apply">予想欄へオッズ反映</button>
        </div>
        <details class="bulk-import">
          <summary>CSV貼り付けで一括取り込み</summary>
          <label class="field">
            <span>候補名, オッズ / カード名 / 選択肢, オッズ</span>
            <textarea data-odds-book-import>${escapeHtml(knownKeys.map((key) => `${key}, ${oddsBook[key] ?? ""}`).join("\n"))}</textarea>
          </label>
          <button class="ghost-button" type="button" data-odds-action="import">貼り付け内容をオッズ表に反映</button>
        </details>
      </div>
    </details>
  `;
}

function getTeams() {
  ensureConfig();
  const base = baseTemplateId(state.event.templateId);
  return Array.isArray(state.event.config.teams) ? state.event.config.teams : templates[state.event.templateId].teams || templates[base]?.teams || [];
}

function getCountries() {
  ensureConfig();
  return Array.isArray(state.event.config.countries) ? state.event.config.countries : templates[state.event.templateId].countries || templates.worldCup.countries;
}

function getMarkets() {
  ensureConfig();
  return Array.isArray(state.event.config.markets) ? state.event.config.markets : templates[state.event.templateId].markets || templates.fightCard.markets;
}

function ensureConfig() {
  if (!state.event.config) state.event.config = createConfig(state.event.templateId);
}

function ensureEditableList(key) {
  ensureConfig();
  if (Array.isArray(state.event.config[key])) return state.event.config[key];
  if (key === "countries") state.event.config[key] = [...getCountries()];
  else if (key === "teams") state.event.config[key] = [...getTeams()];
  else state.event.config[key] = [];
  return state.event.config[key];
}

function syncEditableListDependents(key) {
  if (key !== "countries" || baseTemplateId(state.event.templateId) !== "worldCup") return;
  syncWorldCupGroupsFromCountries();
}

function syncWorldCupGroupsFromCountries() {
  ensureConfig();
  const countries = getCountries();
  const groupIds = state.event.config.groups?.length
    ? state.event.config.groups.map((group) => group.id)
    : templates.worldCup.groups;
  state.event.config.groups = createWorldCupGroups(groupIds, countries);
  normalizeWorldCupEvent(state.event);
}

function parseLines(value) {
  return value
    .split(/\r?\n/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function parseMarkets(value) {
  return value
    .split(/\r?\n/)
    .map((line, index) => {
      const [labelPart, optionsPart] = line.split("|");
      const label = labelPart?.trim();
      if (!label) return null;
      const options = (optionsPart || "")
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean);
      return {
        id: `market${index + 1}`,
        label,
        options: options.length ? options : ["的中", "外れ"],
      };
    })
    .filter(Boolean);
}

function formatMarkets(markets) {
  return markets.map((market) => `${market.label} | ${market.options.join(", ")}`).join("\n");
}

function parseOddsBook(value) {
  const oddsBook = {};
  value.split(/\r?\n/).forEach((line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    const parts = trimmed.split(/,|\t/).map((part) => part.trim()).filter(Boolean);
    if (parts.length < 2) return;
    const odds = Number(parts.at(-1));
    if (!Number.isFinite(odds) || odds <= 0) return;
    const key = parts.slice(0, -1).join(" / ");
    oddsBook[key] = odds;
  });
  return oddsBook;
}

function marketOddsKeys(markets) {
  return markets.flatMap((market) => market.options.map((option) => marketOddsKey(market, option)));
}

function marketOddsKey(market, option) {
  return `${market.label} / ${option}`;
}

function lookupOdds(key, fallback = 1) {
  ensureConfig();
  const value = state.event.config.oddsBook?.[key];
  return Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value) : fallback;
}

function lookupMarketOdds(market, option, fallback = 0) {
  return lookupOdds(marketOddsKey(market, option), lookupOdds(option, fallback));
}

function setOddsBookValue(key, value) {
  ensureConfig();
  state.event.config.oddsBook ||= {};
  const normalizedKey = String(key || "").trim();
  const odds = Number(value);
  if (!normalizedKey || !Number.isFinite(odds) || odds <= 0) {
    if (normalizedKey) delete state.event.config.oddsBook[normalizedKey];
    return;
  }
  state.event.config.oddsBook[normalizedKey] = Math.round(odds * 10) / 10;
}

function migrateOddsKey(previousKey, nextKey) {
  ensureConfig();
  if (!previousKey || !nextKey || previousKey === nextKey) return;
  const oddsBook = state.event.config.oddsBook || {};
  if (oddsBook[previousKey] === undefined || oddsBook[nextKey] !== undefined) return;
  oddsBook[nextKey] = oddsBook[previousKey];
  delete oddsBook[previousKey];
}

function uniqueMarketId() {
  const ids = new Set((state.event.config?.markets || []).map((market) => market.id));
  let index = ids.size + 1;
  while (ids.has(`market${index}`)) index += 1;
  return `market${index}`;
}

function generatePopularityOdds() {
  ensureConfig();
  const templateId = baseTemplateId(state.event.templateId);
  const counts = new Map();
  const add = (key) => {
    if (!key) return;
    counts.set(key, (counts.get(key) || 0) + 1);
  };

  if (templateId === "rankingOdds") {
    state.participants.forEach((name) => (state.event.predictions[name]?.picks || []).forEach(add));
    state.event.config.oddsBook = buildPopularityOdds(getTeams(), counts);
  }
  if (templateId === "draft") {
    state.participants.forEach((name) => (state.event.predictions[name]?.teams || []).forEach(add));
    state.event.config.oddsBook = buildPopularityOdds(getTeams(), counts);
  }
  if (templateId === "koshien") {
    state.participants.forEach((name) => (state.event.predictions[name]?.teams || []).forEach(add));
    state.event.config.oddsBook = buildPopularityOdds(getTeams(), counts);
  }
  if (templateId === "fightCard") {
    const markets = getMarkets();
    state.participants.forEach((name) => {
      const picks = state.event.predictions[name]?.picks || {};
      markets.forEach((market) => {
        if (picks[market.id]) add(marketOddsKey(market, picks[market.id]));
      });
    });
    state.event.config.oddsBook = buildPopularityOdds(marketOddsKeys(markets), counts);
  }
  if (templateId === "worldCup") {
    state.participants.forEach((name) => {
      const prediction = state.event.predictions[name] || {};
      (prediction.top4 || []).forEach(add);
      (prediction.futures || []).forEach((future) => add(future?.country));
    });
    state.event.config.oddsBook = buildPopularityOdds(getCountries(), counts);
  }
}

function buildPopularityOdds(keys, counts) {
  const total = Math.max(1, state.participants.length);
  return Object.fromEntries(keys.filter(Boolean).map((key) => {
    const count = counts.get(key) || 0;
    const raw = count === 0 ? total + 1 : (total + 1) / count;
    return [key, Math.round(Math.max(1.1, raw) * 10) / 10];
  }));
}

function applyOddsBookToPredictions() {
  ensureConfig();
  const templateId = baseTemplateId(state.event.templateId);
  if (templateId === "rankingOdds") {
    state.participants.forEach((name) => {
      const prediction = state.event.predictions[name];
      prediction.picks.forEach((pick, index) => {
        if (pick) prediction.odds[index] = lookupOdds(pick, prediction.odds[index] || 1);
      });
    });
  }
  if (templateId === "fightCard") {
    const markets = getMarkets();
    state.participants.forEach((name) => {
      const prediction = state.event.predictions[name];
      markets.forEach((market) => {
        const pick = prediction.picks[market.id];
        if (pick) prediction.odds[market.id] = lookupMarketOdds(market, pick, prediction.odds[market.id] || 0);
      });
    });
  }
  if (templateId === "worldCup") {
    state.participants.forEach((name) => {
      const prediction = state.event.predictions[name];
      (prediction.futures || []).forEach((future) => {
        if (future?.country) future.odds = lookupOdds(future.country, future.odds || 1);
      });
    });
  }
}

function renderScores() {
  const rows = calculateScores();
  els.scoreboard.innerHTML = rows.map((row, index) => `
    <div class="score-row ${scoreRowClass(index)}">
      <div class="rank ${rankClass(row.rank ?? index + 1)}">${rankLabel(row.rank ?? index + 1)}</div>
      <div class="score-meta">
        <strong>${escapeHtml(row.name)}</strong>
        <span>${escapeHtml(row.detail)}</span>
        ${scoreBreakdownMarkup(row)}
      </div>
      <div class="score-value">${formatScore(row.score)}</div>
    </div>
  `).join("");
  els.insightBand.textContent = scoreboardInsight(rows);
}

function scoreBreakdownMarkup(row) {
  const breakdown = row?.breakdown;
  if (!breakdown) return "";
  const schoolLines = Array.isArray(breakdown.schoolLines) ? breakdown.schoolLines : [];
  return `
    <div class="score-breakdown">
      <div class="score-breakdown-grid">
        <span>総合 ${formatScore(row.score)}pt</span>
        <span>フェーズ1 ${formatScore(breakdown.phase1 || 0)}pt</span>
        <span>リベンジ ${formatScore(breakdown.revenge || 0)}pt</span>
        <span>フェーズ2 ${formatScore(breakdown.phase2 || 0)}pt</span>
        <span>ゾンビ影響 ${formatScore(breakdown.zombie || 0)}pt</span>
        <span>フェーズ3 ${formatScore(breakdown.phase3 || 0)}pt</span>
      </div>
      ${schoolLines.length ? `
        <details class="school-score-details">
          <summary>学校別得点内訳</summary>
          <ul>
            ${schoolLines.map((line) => `<li>${escapeHtml(line)}</li>`).join("")}
          </ul>
        </details>
      ` : ""}
    </div>
  `;
}

function rankLabel(rank) {
  return String(rank || "-");
}

function rankClass(rank) {
  return ({ 1: "rank-gold", 2: "rank-silver", 3: "rank-bronze" })[rank] || "";
}

function scoreRowClass(index) {
  return index === 0 ? "score-row-leader" : "";
}

function scoreboardInsight(rows) {
  if (!rows.length) return "参加者を追加するとスコアが表示されます。";
  const hasScore = rows.some((row) => Number(row.score) > 0);
  if (!hasScore) {
    return "まだスコアは動いていません。確定結果を入力すると順位が更新されます。";
  }
  const topScore = rows[0].score;
  const topNames = rows.filter((row) => row.score === topScore).map((row) => row.name);
  const nextDifferent = rows.find((row) => row.score < topScore);
  if (topNames.length > 1) {
    return `現在は${topNames.join("、")}が同点トップです。 このアプリはポイント記録用で、決済・送金・リアルマネーを扱う機能は含めていません。`;
  }
  return `${topNames[0]}が現在トップ。${nextDifferent ? `2位との差は${formatScore(topScore - nextDifferent.score)}ptです。` : ""} このアプリはポイント記録用で、決済・送金・リアルマネーを扱う機能は含めていません。`;
}

function calculateScores() {
  const templateId = baseTemplateId(state.event.templateId);
  const koshienScorable = templateId === "koshien" && koshienHasScorableResults(state.event);
  const hasOfficialKoshienScores = templateId === "koshien"
    && koshienOnlineRankingView.loadedFromDb
    && koshienOnlineRankingView.eventId === String(state.event?.id || "");
  const koshienRows = koshienScorable || hasOfficialKoshienScores ? koshienScoreRows() : [];
  if (koshienScorable || hasOfficialKoshienScores) return window.YosoKoshienResults.rankScoreRows(koshienRows);
  const rows = state.participants.map((name) => {
    ensurePrediction(name);
    if (baseTemplateId(state.event.templateId) !== "worldCup" && !isResultFinalized(state.event) && !koshienScorable) {
      return { name, score: 0, detail: state.event?.resultFlow?.status === "submitted" ? "結果承認待ち" : "結果未確定" };
    }
    const templateId = baseTemplateId(state.event.templateId);
    let score = 0;
    let detail = "";
    if (templateId === "rankingOdds") {
      const template = templates.rankingOdds;
      const prediction = state.event.predictions[name];
      score = prediction.picks.reduce((total, pick, index) => {
        if (!pick) return total;
        const actualIndex = state.event.results.finalTop4.indexOf(pick);
        if (actualIndex === -1) return total;
        const base = actualIndex === index ? template.basePoints[index] : 2;
        return total + base * (Number(prediction.odds[index]) || 1);
      }, 0);
      detail = "順位予想 × オッズ";
    }
    if (templateId === "draft") {
      const template = templates.draft;
      const prediction = state.event.predictions[name];
      score = prediction.teams.reduce((total, team) => total + (template.finishPoints[state.event.results.finishes[team]] || 0), 0);
      if (state.event.results.scoreBonusWinner === name) score += 30;
      detail = "ドラフト到達点 + スコアボーナス";
    }
    if (templateId === "fightCard") {
      const prediction = state.event.predictions[name];
      score = Object.entries(state.event.results.winners).reduce((total, [market, result]) => {
        if (!result || prediction.picks[market] !== result) return total;
        return total + (Number(prediction.odds[market]) || 0);
      }, 0);
      if (state.event.results.bonusWinner === name) score += 3;
      detail = "的中マーケットのpt合計";
    }
    if (templateId === "worldCup") {
      const prediction = state.event.predictions[name];
      normalizeWorldCupPrediction(state.event, name);
      const phase1 = worldCupPhaseStatus("phase1") === "finalized" ? worldCupPhaseOneScore(name) : 0;
      const phase2 = worldCupPhaseStatus("phase2") === "finalized" ? worldCupPhaseTwoScore(name) : 0;
      const phase3 = worldCupPhaseStatus("phase3") === "finalized" ? worldCupPhaseThreeScore(name) : 0;
      score += phase1 + phase2 + phase3;
      detail = `W杯: 第1回 ${formatScore(phase1)} / 第2回 ${formatScore(phase2)} / 第3回 ${formatScore(phase3)}pt`;
    }
    if (templateId === "worldCup" && false) {
      const prediction = state.event.predictions[name];
      score += Number(prediction.glScore) || 0;
      score += Number(prediction.awardScore) || 0;
      score += [200, 100, 50, 30].reduce((total, points, index) => {
        return total + (prediction.top4[index] && prediction.top4[index] === state.event.results.top4[index] ? points : 0);
      }, 0);
      score += (prediction.futures || []).reduce((total, future) => {
        if (!future || !future.country || !future.finish) return total;
        const reached = finishForCountry(future.country);
        if (!reached) return total;
        const reachedRank = finishRank(reached);
        const pickedRank = finishRank(future.finish);
        if (reachedRank > pickedRank) return total;
        return total + futureBasePoints(reached) * Math.min(200, Number(future.odds) || 0);
      }, 0);
      if (state.event.results.finalScoreWinner === name) score += state.event.results.exactScore ? 95 : 45;
      detail = "GL + 単勝 + 複勝 + 個人賞 + 決勝";
    }
    return { name, score, detail };
  });
  return rows.sort((a, b) => (b.score - a.score) || ((a.tiebreakDelta ?? Infinity) - (b.tiebreakDelta ?? Infinity)));
}

function koshienHasScorableResults(event = state.event) {
  const finishes = event?.results?.finishes || {};
  const hasFinish = Object.values(finishes).some(Boolean);
  const hasCompletedMatch = (event?.results?.matches || []).some((match) => match.status === "completed");
  return hasFinish || hasCompletedMatch || isResultFinalized(event);
}

function koshienScoreRows() {
  if (koshienOnlineRankingView.eventId === String(state.event?.id || "")
    && koshienOnlineRankingView.loadedFromDb) {
    return window.YosoKoshienResults.buildOfficialScoreRows(koshienOnlineRankingView).map((row) => ({
      ...row,
      detail: `フェーズ1 ${formatScore(row.breakdown.phase1)} / リベンジ ${formatScore(row.breakdown.revenge)} / フェーズ2 ${formatScore(row.breakdown.phase2)} / ゾンビ ${formatScore(row.breakdown.zombie)} / フェーズ3 ${formatScore(row.breakdown.phase3)}`,
    }));
  }
  const officialRows = koshienLaterPhaseView.eventId === String(state.event?.id || "")
    && koshienLaterPhaseView.loadedFromDb
    ? koshienLaterPhaseView.official_scores || []
    : [];
  if (officialRows.length && koshienHasScorableResults(state.event)) {
    return window.YosoKoshienResults.rankScoreRows(officialRows.map((row) => ({
      name: row.display_name || "参加者",
      playerId: row.player_id || "",
      profileId: row.profile_id || "",
      score: Number(row.total_score) || 0,
      breakdown: {
        phase1: Number(row.phase1_score) || 0,
        revenge: Number(row.revenge_score) || 0,
        phase2: Number(row.phase2_score) || 0,
        zombie: Number(row.zombie_score) || 0,
        phase3: Number(row.phase3_score) || 0,
        ...(row.breakdown || {}),
      },
      detail: `フェーズ1 ${formatScore(row.phase1_score)} / リベンジ ${formatScore(row.revenge_score)} / フェーズ2 ${formatScore(row.phase2_score)} / ゾンビ ${formatScore(row.zombie_score)} / フェーズ3 ${formatScore(row.phase3_score)}`,
    })));
  }
  const phase2Projection = koshienFormalPhase2Projection();
  const participants = phase2Projection
    ? window.YosoKoshienPhase2Draft.resolveFormalPhase2Participants({
      players: koshienPhase2DraftView.players,
      predictions: state.event.predictions,
    })
    : state.participants.map((name) => ({
      playerId: "",
      profileId: state.event.predictions[name]?.profileId || "",
      displayName: state.event.predictions[name]?.displayName || name,
      prediction: state.event.predictions[name] || createPrediction("koshien"),
    }));
  return participants.map((participant) => {
    const name = participant.displayName;
    const prediction = participant.prediction || createPrediction("koshien");
    const phase1Breakdown = koshienPhase1Breakdown(prediction);
    const phase1 = phase1Breakdown.total;
    const revenge = koshienRevengeScore(prediction);
    const phase2Base = phase2Projection
      ? Number(phase2Projection.byPlayerId[participant.playerId]) || 0
      : 0;
    const phase2Adjusted = phase2Base;
    const zombie = phase2Adjusted - phase2Base;
    const phase3 = koshienPhase3Score(name, prediction);
    const score = phase1 + revenge + phase2Base + zombie + phase3;
    return {
      name,
      playerId: participant.playerId || "",
      profileId: participant.profileId || "",
      score,
      tiebreakDelta: Infinity,
      breakdown: { phase1, revenge, phase2: phase2Base, zombie, phase3, schoolLines: phase1Breakdown.lines },
      detail: `フェーズ1 ${formatScore(phase1)} / リベンジ ${formatScore(revenge)} / フェーズ2 ${formatScore(phase2Base)} / ゾンビ ${formatScore(zombie)} / フェーズ3 ${formatScore(phase3)}`,
    };
  });
}

function koshienFormalPhase2Projection() {
  const currentEventId = String(state.event?.id || "");
  if (!koshienPhase2DraftView.available
    || !koshienPhase2DraftView.loadedFromDb
    || koshienPhase2DraftView.eventId !== currentEventId
    || koshienPhase2DraftView.formalDraftExists !== true) return null;
  const finishesByTeamId = Object.fromEntries(koshienPhase2DraftView.eligibleTeams.map((team) => [
    team.teamId,
    team.finish,
  ]));
  return window.YosoKoshienPhase2Draft.calculateFormalPhase2Scores({
    players: koshienPhase2DraftView.players,
    picks: koshienPhase2DraftView.picks,
    finishesByTeamId,
  });
}

function koshienPhase1Score(prediction) {
  return koshienPhase1Breakdown(prediction).total;
}

function koshienPhase1Breakdown(prediction) {
  const uniquePicks = [...new Set(normalizeFixedArray(prediction.teams, state.event.config.pickCount || 8).filter(Boolean))];
  const captainMultiplier = Number(state.event.config.captainMultiplier) || templates.koshien.captainMultiplier || 1.2;
  const breakdown = window.YosoKoshienResults.calculatePhase1Breakdown({
    picks: uniquePicks,
    captain: prediction.captain,
    finishes: state.event.results.finishes,
    teamMeta: state.event.config.teamMeta,
    stagePoints: state.event.config.stagePoints || templates.koshien.stagePoints,
    captainMultiplier,
    gameMultiplierCap: Number(state.event.config.sqrtOddsCap) || templates.koshien.sqrtOddsCap || 50,
  });
  return {
    total: breakdown.total,
    lines: breakdown.rows.map((row) => `${row.team}: ${koshienStageLabel(row.finish)} ${formatScore(row.stagePoint)} x 倍率 ${formatScore(row.gameMultiplier)} x captain ${formatScore(row.multiplier)} = ${formatScore(row.score)}pt`),
  };
}

function koshienRevengeScore(prediction) {
  if (!koshienRevengeEligible(prediction)) return 0;
  const team = prediction.revengePick;
  if (!team) return 0;
  const finish = koshienNormalizeFinish(state.event.results.finishes[team]);
  return window.YosoKoshienLaterPhases?.calculateRevengeScore({
    finishKey: finish,
    sqrtOdds: koshienSqrtOdds(team),
    sqrtOddsCap: Number(state.event.config.sqrtOddsCap) || 50,
  }) || 0;
}

function koshienPhase3Score(name, prediction) {
  const pick = prediction.finalScorePrediction || {};
  const actual = state.event.results.finalScore || {};
  if (!koshienFinalScoreReady(actual) || !koshienFinalScoreReady(pick)) return 0;
  if (koshienFinalScoreExact(pick, actual)) return 50;
  const exactExists = state.participants.some((participant) => {
    ensurePrediction(participant);
    return koshienFinalScoreExact(state.event.predictions[participant].finalScorePrediction || {}, actual);
  });
  if (exactExists) return 0;
  const closest = koshienClosestFinalScoreNames(actual);
  return closest.includes(name) ? 30 : 0;
}

function koshienSqrtOdds(team) {
  const meta = state.event.config.teamMeta?.[team];
  const odds = Number(meta?.odds) > 0 ? Number(meta.odds) : 1;
  const raw = Number(meta?.sqrtOdds) > 0 ? Number(meta.sqrtOdds) : Math.sqrt(odds);
  const cap = Number(state.event.config.sqrtOddsCap) || templates.koshien.sqrtOddsCap || 50;
  return Math.min(raw, cap);
}

function koshienTeamScore(finish) {
  const normalized = koshienNormalizeFinish(finish);
  return Number(state.event.config.stagePoints?.[normalized] ?? templates.koshien.stagePoints?.[normalized] ?? 0);
}

function koshienNormalizeFinish(finish) {
  return window.YosoKoshienResults.normalizeFinish(finish) || "initial_loss";
}

function koshienFinishRank(finish) {
  const order = ["initial_loss", "first_win_then_loss", "best16", "best8", "best4", "runner_up", "champion"];
  return order.indexOf(koshienNormalizeFinish(finish));
}

function koshienStartRound(team) {
  return Number(state.event.config.teamMeta?.[team]?.startRound) === 2 ? 2 : 1;
}

function koshienStartRoundsConfirmed() {
  return state.event?.config?.startRoundsConfirmed === true;
}

function koshienPhase1Validation(prediction) {
  const pickCount = state.event.config.pickCount || 8;
  const allPicks = normalizeFixedArray(prediction.teams, pickCount);
  const picks = allPicks.filter(Boolean);
  if (picks.length !== pickCount) return { ok: false, message: "8校すべて選択してください。" };
  const uniqueCount = new Set(picks).size;
  if (picks.length !== uniqueCount) return { ok: false, message: "同じ高校を複数回選ぶことはできません。" };
  const round2Count = picks.filter((team) => koshienStartRound(team) === 2).length;
  if (round2Count > 3) return { ok: false, message: "2回戦スタート校は最大3校までです。" };
  if (!prediction.captain) return { ok: false, message: "キャプテンを1校選んでください。" };
  if (!picks.includes(prediction.captain)) return { ok: false, message: "キャプテンは選択済み8校の中から選んでください。" };
  return { ok: true, message: "" };
}

function koshienReachedAtLeast(team, finish) {
  const actualFinish = state.event.results.finishes[team];
  return Boolean(actualFinish) && koshienFinishRank(actualFinish) >= koshienFinishRank(finish);
}

function koshienRevengeOptions(prediction, fallbackTeams = []) {
  if (!koshienRevengeEligible(prediction)) return [];
  const best16 = fallbackTeams.filter((team) => koshienReachedAtLeast(team, "best16"));
  const direct = normalizeFixedArray(prediction.teams, state.event.config.pickCount || 8)
    .map((team) => state.event.results.directEliminators?.[team])
    .filter((team) => team && best16.includes(team));
  const options = [...new Set(direct)];
  return options.length ? options : best16;
}

function koshienZombieOptions(name) {
  if (!state.event.config.zombieEnabled) return [];
  ensurePrediction(name);
  const prediction = state.event.predictions[name];
  if (!koshienZombieEligible(prediction)) return [];
  const ownedByOthers = state.participants.flatMap((participant) => {
    if (participant === name) return [];
    ensurePrediction(participant);
    return normalizeFixedArray(state.event.predictions[participant].phase2DraftPicks, state.event.config.phase2DraftCount || 4);
  });
  return [...new Set(ownedByOthers.filter((team) => team && koshienReachedAtLeast(team, "best4")))];
}

function koshienPhase2TakenByOther(team, ownerName) {
  return state.participants.some((name) => {
    if (name === ownerName) return false;
    ensurePrediction(name);
    return normalizeFixedArray(state.event.predictions[name].phase2DraftPicks, state.event.config.phase2DraftCount || 4).includes(team);
  });
}

function koshienRevengeEligible(prediction) {
  const picks = normalizeFixedArray(prediction.teams, state.event.config.pickCount || 8).filter(Boolean);
  return picks.length === (state.event.config.pickCount || 8)
    && picks.every((team) => state.event.results.finishes[team] && !koshienReachedAtLeast(team, "best16"));
}

function koshienZombieEligible(prediction) {
  const picks = normalizeFixedArray(prediction.phase2DraftPicks, state.event.config.phase2DraftCount || 4).filter(Boolean);
  return picks.length === (state.event.config.phase2DraftCount || 4)
    && picks.every((team) => state.event.results.finishes[team] && !koshienReachedAtLeast(team, "best4"));
}

function koshienFinalScoreReady(score) {
  return Boolean(score?.champion
    && score?.runnerUp
    && score.champion !== score.runnerUp
    && score.championScore !== ""
    && score.runnerUpScore !== ""
    && Number(score.championScore) !== Number(score.runnerUpScore));
}

function koshienFinalScoreExact(pick, actual) {
  return koshienFinalScoreReady(pick)
    && pick.champion === actual.champion
    && pick.runnerUp === actual.runnerUp
    && Number(pick.championScore) === Number(actual.championScore)
    && Number(pick.runnerUpScore) === Number(actual.runnerUpScore);
}

function koshienFinalScoreMetric(pick, actual) {
  const pickWinnerScore = Number(pick.championScore);
  const pickRunnerScore = Number(pick.runnerUpScore);
  const actualWinnerScore = Number(actual.championScore);
  const actualRunnerScore = Number(actual.runnerUpScore);
  return {
    totalError: Math.abs(pickWinnerScore - actualWinnerScore) + Math.abs(pickRunnerScore - actualRunnerScore),
    winnerHit: pick.champion === actual.champion ? 0 : 1,
    marginError: Math.abs((pickWinnerScore - pickRunnerScore) - (actualWinnerScore - actualRunnerScore)),
    totalPointsError: Math.abs((pickWinnerScore + pickRunnerScore) - (actualWinnerScore + actualRunnerScore)),
  };
}

function koshienClosestFinalScoreNames(actual) {
  const rows = state.participants.map((name) => {
    ensurePrediction(name);
    const pick = state.event.predictions[name].finalScorePrediction || {};
    if (!koshienFinalScoreReady(pick)) return null;
    return { name, metric: koshienFinalScoreMetric(pick, actual) };
  }).filter(Boolean);
  if (!rows.length) return [];
  rows.sort((a, b) => (
    a.metric.totalError - b.metric.totalError
    || a.metric.winnerHit - b.metric.winnerHit
    || a.metric.marginError - b.metric.marginError
    || a.metric.totalPointsError - b.metric.totalPointsError
  ));
  const best = rows[0].metric;
  return rows
    .filter((row) => row.metric.totalError === best.totalError
      && row.metric.winnerHit === best.winnerHit
      && row.metric.marginError === best.marginError
      && row.metric.totalPointsError === best.totalPointsError)
    .map((row) => row.name);
}

function worldCupGroupStageScore(prediction, results, groups) {
  return groups.reduce((total, group) => {
    const pick = prediction.glPicks?.[group.id] || {};
    const actual = results.gl?.[group.id] || {};
    return total + worldCupGroupPickScore(pick.first, actual, "first") + worldCupGroupPickScore(pick.second, actual, "second");
  }, 0);
}

function worldCupGroupPickScore(pick, actual, expectedPlace) {
  if (!pick || !actual.first || !actual.second) return 0;
  if (pick === actual[expectedPlace]) return 10;
  if (pick === actual.first || pick === actual.second) return 5;
  return 0;
}

function worldCupThirdAdvancerScore(prediction, results) {
  const actual = new Set(normalizeFixedArray(results.thirdAdvancers, 8).filter(Boolean));
  const picks = [...new Set(normalizeFixedArray(prediction.thirdAdvancers, 8).filter(Boolean))];
  return picks.reduce((total, country) => total + (actual.has(country) ? 5 : 0), 0);
}

function worldCupPhaseOneScore(name) {
  const prediction = state.event.predictions[name];
  return worldCupGroupStageScore(prediction, state.event.results, getWorldCupGroups())
    + worldCupThirdAdvancerScore(prediction, state.event.results);
}

function worldCupPhaseTwoScore(name) {
  const prediction = state.event.predictions[name];
  const top4Points = [200, 100, 50, 30].reduce((total, points, index) => {
    return total + (prediction.top4[index] && prediction.top4[index] === state.event.results.top4[index] ? points : 0);
  }, 0);
  const futuresPoints = (prediction.futures || []).reduce((total, future) => {
    if (!future || !future.country || !future.finish) return total;
    const reached = finishForCountry(future.country);
    if (!reached) return total;
    if (finishRank(reached) > finishRank(future.finish)) return total;
    return total + futureBasePoints(reached) * Math.min(200, Number(future.odds) || 0);
  }, 0);
  const awardsPoints = worldCupAwardMarkets.reduce((total, award) => {
    const picked = prediction.awards?.[award.id];
    return total + (picked && picked === state.event.results.awards?.[award.id] ? award.points : 0);
  }, 0);
  return top4Points + futuresPoints + awardsPoints;
}

function worldCupPhaseThreeScore(name) {
  return worldCupSettlementRows().find((row) => row.name === name)?.phase3 || 0;
}

function worldCupSettlementRows() {
  const final = state.event.results.finalMatch || {};
  const finalScoreKnown = final.homeScore !== "" && final.awayScore !== "";
  const baseRows = state.participants.map((name) => ({
    name,
    base: worldCupPhaseOneScore(name) + worldCupPhaseTwoScore(name),
  }));
  const rows = baseRows.map((row) => ({
    ...row,
    stake: Math.round(row.base * 0.05 * 100) / 100,
    exact: finalScoreKnown && worldCupHasExactFinalScore(row.name),
    phase3: 0,
  }));
  if (!finalScoreKnown) return rows;
  const pool = rows.reduce((total, row) => total + row.stake, 0);
  const winners = rows.filter((row) => row.exact);
  rows.forEach((row) => {
    if (!winners.length) {
      row.phase3 = -row.stake;
      return;
    }
    if (row.exact) {
      row.phase3 = Math.round(((pool / winners.length) - row.stake + 50) * 100) / 100;
    } else {
      row.phase3 = -row.stake;
    }
  });
  return rows;
}

function worldCupHasExactFinalScore(name) {
  const final = state.event.results.finalMatch || {};
  if (final.homeScore === "" || final.awayScore === "") return false;
  const prediction = state.event.predictions[name]?.finalScore || {};
  return String(prediction.home) === String(final.homeScore) && String(prediction.away) === String(final.awayScore);
}

function finishForCountry(country) {
  const top4 = state.event.results.top4;
  const index = top4.indexOf(country);
  if (index === 0) return "champion";
  if (index === 1) return "runnerUp";
  if (index === 2) return "third";
  if (index === 3) return "fourth";
  return state.event.results.futures?.[country] || "";
}

function syncTop4FutureResults() {
  const [champion, runnerUp, third, fourth] = state.event.results.top4;
  if (champion) state.event.results.futures[champion] = "champion";
  if (runnerUp) state.event.results.futures[runnerUp] = "runnerUp";
  if (third) state.event.results.futures[third] = "third";
  if (fourth) state.event.results.futures[fourth] = "fourth";
}

function futureBasePoints(finish) {
  return { champion: 3, runnerUp: 2, third: 1, fourth: 0.5, best8: 0.3, best16: 0.1 }[finish] || 0;
}

function finishRank(finish) {
  return { champion: 1, runnerUp: 2, third: 3, fourth: 4, best8: 8, best16: 16 }[finish] || 99;
}

function finishLabel(value) {
  return { champion: "優勝", runnerUp: "準優勝", semifinal: "ベスト4", quarterfinal: "ベスト8" }[value] || "未確定";
}

function ensurePrediction(name) {
  if (!state.event.predictions[name]) state.event.predictions[name] = createPrediction(state.event.templateId);
  if (baseTemplateId(state.event.templateId) === "koshien") normalizeKoshienPrediction(state.event, name);
  if (baseTemplateId(state.event.templateId) === "worldCup") normalizeWorldCupPrediction(state.event, name);
}

function optionList(options, selected) {
  const normalized = options[0] === "" ? options : ["", ...options];
  return normalized.map((option) => `<option value="${escapeAttr(option)}" ${String(option) === String(selected) ? "selected" : ""}>${escapeHtml(labelForOption(option))}</option>`).join("");
}

function labelForOption(option) {
  const labels = {
    champion: "優勝",
    runnerUp: "準優勝",
    semifinal: "ベスト4",
    quarterfinal: "ベスト8",
    third: "3位",
    fourth: "4位",
    best32: "32強",
    best8: "ベスト8",
    best16: "ベスト16",
    true: "はい",
    false: "いいえ",
  };
  return labels[option] || option || "未選択";
}

function setByPath(path, value) {
  const parts = path.split(".");
  let target = state;
  while (parts.length > 1) {
    target = target[parts.shift()];
  }
  target[parts[0]] = value;
  renderScoresOnly();
}

function coerceValue(value) {
  if (value === "true") return true;
  if (value === "false") return false;
  return value;
}

function formatScore(value) {
  return `${(Math.round(value * 100) / 100).toLocaleString("ja-JP")}`;
}

function formatOddsInput(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return "";
  return String(Math.round(number * 10) / 10);
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
}

function escapeAttr(value) {
  return escapeHtml(value);
}

function renderShellMeta() {
  const sport = sportMeta(state.event?.templateId);
  if (els.matchFeatureIcon) {
    els.matchFeatureIcon.textContent = sport.icon;
    els.matchFeatureIcon.setAttribute("aria-label", sport.label);
  }
  if (els.matchFeatureTitle) els.matchFeatureTitle.textContent = state.event?.name || "現在のイベント";
  if (els.matchFeatureMeta) {
    const template = templates[state.event?.templateId];
    const base = baseTemplateId(state.event?.templateId);
    const count = base === "fightCard"
      ? getMarkets().length
      : base === "worldCup"
        ? getCountries().length
        : getTeams().length;
    els.matchFeatureMeta.textContent = `${sport.label} / ${template?.name || "ルール"} / ${count}件の候補`;
  }
  if (els.historyEventName) els.historyEventName.textContent = state.event?.name || "未保存";
  if (els.resultEventName) els.resultEventName.textContent = state.event?.name || "未設定";
}

els.leagueName?.addEventListener("input", () => {
  state.leagueName = els.leagueName.value;
  persist();
});

els.addParticipantButton?.addEventListener("click", () => {
  if (isSupabaseAuthEnabled() && currentAuthUser()) return;
  const name = els.participantName.value.trim();
  if (!name || state.participants.includes(name)) return;
  state.participants.push(name);
  (state.events || []).forEach((event) => {
    event.predictions ||= {};
    event.predictions[name] = createPrediction(event.templateId);
  });
  els.participantName.value = "";
  render();
});

els.participantName?.addEventListener("keydown", (event) => {
  if (event.key === "Enter") els.addParticipantButton.click();
});

function guardTournamentCreation() {
  const onlineConnected = isSupabaseAuthEnabled();
  const hasUser = Boolean(currentAuthUser());
  const onlineClubMode = onlineConnected && hasUser;
  const policy = tournamentCreationPolicy({
    onlineConnected,
    hasUser,
    canManage: !onlineClubMode || isClubAdmin(),
  });
  if (policy.onlineBlocked) {
    alert("オンライン大会の新規作成は安全な公開準備中です。現在はクラブの既存大会を選んでください。");
  }
  return policy.canCreate;
}

els.newEventButton?.addEventListener("click", () => {
  if (!guardTournamentCreation()) return;
  return createTournamentFromSettingsAction({ fallbackName: templates[state.activeTemplate]?.eventName });
});

els.settingsNewEventButton?.addEventListener("click", () => {
  if (!guardTournamentCreation()) return;
  return createTournamentFromSettingsAction();
});

els.presetDetails?.addEventListener("toggle", updatePresetSummary);

els.saveButton?.addEventListener("click", () => {
  if (els.confirmDialog?.showModal) {
    els.confirmDialog.showModal();
    return;
  }
  confirmSave();
});

els.confirmSaveButton?.addEventListener("click", () => {
  confirmSave();
});

els.koshienLaterPreviewDialog?.querySelector("[data-koshien-preview-close]")?.addEventListener("click", closeKoshienLaterPreview);
els.koshienLaterPreviewDialog?.addEventListener("close", () => {
  koshienLaterPreviewState = null;
  if (els.koshienLaterPreviewRoot) els.koshienLaterPreviewRoot.innerHTML = "";
});

async function confirmSave() {
  if (!state.event?.id) return;
  const localSaved = persist();
  if (window.YosoDataService?.shouldAutoSaveKoshien?.() && baseTemplateId(state.event?.templateId) === "koshien") {
    els.saveButton.textContent = UI_TEXT.save.syncing;
    try {
      const result = await saveKoshienOnlineNow();
      els.saveButton.textContent = result?.skipped ? (onlineWorkspaceMode ? "未保存" : UI_TEXT.save.local) : result?.partial ? UI_TEXT.save.partial : UI_TEXT.save.saved;
    } catch (error) {
      console.warn("Koshien Supabase save failed", error);
      els.saveButton.textContent = onlineWorkspaceMode ? "未保存" : UI_TEXT.save.local;
    }
    setTimeout(() => {
      els.saveButton.textContent = UI_TEXT.save.confirm;
    }, 900);
    return;
  }
  // Local-format saves are never presented as shared confirmation.
  els.saveButton.textContent = localSaved ? UI_TEXT.save.local : "未保存";
  if (!localSaved) {
    if (onlineWorkspaceMode && scopedLocalWorkspace?.conflict) {
      els.saveButton.textContent = "別タブで変更・未保存";
    }
    return;
  }
  setTimeout(() => {
    els.saveButton.textContent = UI_TEXT.save.confirm;
  }, 900);
}

els.resetButton?.addEventListener("click", () => {
  if (onlineWorkspaceMode || isSupabaseAuthEnabled()) return;
  if (!confirm("ローカル保存データを初期化しますか？")) return;
  localStorage.removeItem(STORAGE_KEY);
  state = createDefaultState();
  render();
});

els.exportButton.addEventListener("click", () => {
  els.exportText.value = JSON.stringify(state, null, 2);
  els.exportDialog.showModal();
});

els.navLinks.forEach((link) => {
  link.addEventListener("click", () => {
    requestAnimationFrame(renderPage);
  });
});

let onlineKoshienDraftOpening = false;

async function openOnlineKoshienDraft(eventId) {
  if (!ONLINE_DRAFT_RELEASED) return;
  const id = String(eventId || "");
  const leagueId = String(onlineLeagueId || "");
  const userId = String(currentAuthUser()?.id || "");
  if (onlineKoshienDraftOpening || pendingKoshienLoadPromise) return;
  if (!userId || !leagueId || !isClubAdmin()
    || state.event?.status !== "draft" || String(state.event?.id || "") !== id
    || String(state.activeEventId || "") !== id || String(loadedKoshienOnlineEventId || "") !== id
    || String(onlineKoshienEventId || "") !== id
    || !/^[0-9a-f]{32}$/.test(String(loadedKoshienResultRevision || ""))
    || state.event.config?.startRoundsConfirmed !== true || state.event.config?.teams?.length !== 49) {
    window.alert("公式代表校と開始ラウンドを確定し、オンライン大会を再読込してください。");
    return;
  }
  if (!window.confirm("49校と開始ラウンドを確認し、予想受付を開始しますか？")) return;
  onlineKoshienDraftOpening = true;
  try {
    await window.YosoDataService.koshien.openDraft({ eventId: id, expectedRevision: loadedKoshienResultRevision });
    if (String(currentAuthUser()?.id || "") !== userId || String(onlineLeagueId || "") !== leagueId
      || String(state.activeEventId || "") !== id) return;
    const snapshot = await loadKoshienOnlineState({ force: true, exactEventId: id, expectedLeagueId: leagueId });
    if (!snapshot?.ok || snapshot.event?.id !== id || snapshot.event?.status !== "open"
      || String(state.event?.id || "") !== id) throw new Error("受付開始後の再取得を確認できませんでした。大会一覧から再読込してください。");
    setConnectionMessage("予想受付を開始しました。");
    await refreshOnlineKoshienCatalog();
  } catch (error) {
    if (String(currentAuthUser()?.id || "") === userId && String(onlineLeagueId || "") === leagueId) {
      window.alert(error?.message || "受付を開始できませんでした。");
    }
  } finally { onlineKoshienDraftOpening = false; }
}

let onlineKoshienArchiveBusy = false;

async function archiveOnlineKoshienEvent(item, requestedStatus) {
  if (onlineKoshienArchiveBusy) return;
  if (requestedStatus !== "archive" || item.status !== "finalized" || !isResultFinalized(item)) {
    alert("オンライン大会の状態変更は、この操作からはできません。");
    return;
  }
  const scope = onlineKoshienCatalogScope();
  if (!scope || !isClubAdmin() || String(item.id) !== String(loadedKoshienOnlineEventId)
      || String(item.id) !== String(state.activeEventId)) {
    alert("大会を選択して最新のオンライン状態を読み込んでください。");
    return;
  }
  const archive = window.YosoDataService?.koshien?.archiveEvent;
  if (typeof archive !== "function") {
    alert("アーカイブ機能を読み込めませんでした。再読み込みしてください。");
    return;
  }
  if (!confirm(`「${item.name}」をアーカイブしますか？`)) return;
  onlineKoshienArchiveBusy = true;
  try {
    await archive({ eventId: item.id, leagueId: onlineLeagueId, userId: currentAuthUser().id });
    if (scope !== onlineKoshienCatalogScope() || state.activeEventId !== item.id
        || loadedKoshienOnlineEventId !== item.id) return;
    const snapshot = await loadKoshienOnlineState({ force: true, exactEventId: item.id, expectedLeagueId: onlineLeagueId });
    if (scope !== onlineKoshienCatalogScope()) return;
    if (!snapshot?.ok || snapshot.event?.id !== item.id || snapshot.event?.status !== "archive") {
      throw new Error("保存後の状態を確認できませんでした。再読み込みして確認してください。");
    }
  } catch (error) {
    if (scope === onlineKoshienCatalogScope()) alert(error?.message || "オンライン大会をアーカイブできませんでした。");
  } finally {
    onlineKoshienArchiveBusy = false;
  }
}

document.addEventListener("click", async (event) => {
  const onlineCatalogSelect = event.target.closest("[data-online-catalog-select]");
  if (onlineCatalogSelect) {
    await selectOnlineKoshienCatalogEvent(onlineCatalogSelect.dataset.onlineCatalogSelect);
    return;
  }
  if (event.target.closest("[data-online-catalog-refresh]")) {
    await refreshOnlineKoshienCatalog();
    return;
  }
  const onlineTournamentRetry = event.target.closest("[data-online-tournament-retry]");
  if (onlineTournamentRetry) {
    onlineTournamentRetry.disabled = true;
    await loadKoshienOnlineState({ force: true });
    return;
  }
  const clubButton = event.target.closest("[data-club-action]");
  if (clubButton) {
    handleClubPathwayAction(clubButton);
    return;
  }
  const deleteButton = event.target.closest("[data-event-delete]");
  if (deleteButton) {
    if (isSupabaseAuthEnabled() && currentAuthUser() && !isClubAdmin()) return;
    const eventId = deleteButton.dataset.eventId;
    const target = (state.events || []).find((candidate) => candidate.id === eventId);
    if (!target) return;
    if (isProtectedOnlineKoshienEvent(target)) {
      alert("結果確定済み・アーカイブ済みの甲子園大会は削除できません。");
      return;
    }
    if ((state.events || []).length <= 1) {
      alert("最後の大会は削除できません。");
      return;
    }
    if (!confirm(`「${target.name}」を削除しますか？`)) return;
    if (isSupabaseAuthEnabled() && baseTemplateId(target.templateId) === "koshien") {
      const scope = onlineKoshienCatalogScope();
      const remove = window.YosoDataService?.koshien?.deleteEvent;
      if (!scope || typeof remove !== "function" || !isClubAdmin()
          || eventId !== loadedKoshienOnlineEventId || eventId !== state.activeEventId) {
        alert("削除する大会を選択して最新のオンライン状態を読み込んでください。");
        return;
      }
      try {
        const result = await remove({
          eventId,
          leagueId: onlineLeagueId,
          userId: currentAuthUser().id,
          confirmationName: target.name,
        });
        if (scope !== onlineKoshienCatalogScope() || !state.events.includes(target)) return;
        if (!result?.ok || result.eventId !== eventId) throw new Error("大会の削除を確認できませんでした。");
        if (loadedKoshienOnlineEventId === eventId) loadedKoshienOnlineEventId = "";
        void refreshOnlineKoshienCatalog();
      } catch (error) {
        if (scope === onlineKoshienCatalogScope()) alert(error?.message || "オンラインの大会を削除できませんでした。");
        return;
      }
    }
    state.events = state.events.filter((candidate) => candidate.id !== eventId);
    if (state.activeEventId === eventId) setActiveEvent(state.events[0]?.id);
    render();
    return;
  }
  const openDraftButton = event.target.closest("[data-koshien-open-draft]");
  if (openDraftButton) {
    await openOnlineKoshienDraft(openDraftButton.dataset.koshienOpenDraft);
    return;
  }
  const statusButton = event.target.closest("[data-event-status]");
  if (statusButton) {
    if (isSupabaseAuthEnabled() && currentAuthUser() && !isClubAdmin()) return;
    const item = (state.events || []).find((candidate) => candidate.id === statusButton.dataset.eventId);
    if (!item) return;
    if (isSupabaseAuthEnabled() && baseTemplateId(item.templateId) === "koshien") {
      await archiveOnlineKoshienEvent(item, statusButton.dataset.eventStatus);
      return;
    }
    item.status = statusButton.dataset.eventStatus;
    if (state.event?.id === item.id) state.event = item;
    render();
    return;
  }
  if (event.target.closest("[data-koshien-restore-pending]")) {
    restorePendingKoshienDraft();
    return;
  }
  if (event.target.closest("[data-koshien-discard-pending]")) {
    discardPendingKoshienDraftRecord();
    return;
  }
  const refreshCatalog = event.target.closest("[data-online-koshien-list-refresh]");
  if (refreshCatalog) {
    await refreshOnlineKoshienCatalog();
    return;
  }
  const catalogSelection = event.target.closest("[data-online-koshien-select]");
  if (catalogSelection) {
    const scope = onlineKoshienCatalogScope();
    const id = catalogSelection.dataset.onlineKoshienSelect;
    if (scope && onlineKoshienCatalog.scope === scope && onlineKoshienCatalog.rows.some(row => row.id === id)) {
      await selectTournamentFromUi(id);
    }
    return;
  }
  const manageButton = event.target.closest("[data-event-manage]");
  if (manageButton) {
    await selectTournamentFromUi(manageButton.dataset.eventId);
    return;
  }
  const trigger = event.target.closest("[data-event-id]");
  if (!trigger) return;
  await selectTournamentFromUi(trigger.dataset.eventId);
});

els.rankingEventSelect?.addEventListener("change", changeRankingEvent);

els.approvalPolicyGroup?.querySelectorAll("[data-approval-policy]").forEach((button) => {
  button.addEventListener("click", () => {
    if (isOnlineKoshienResultFlow()) return;
    state.approvalPolicy = button.dataset.approvalPolicy;
    if (state.event) state.event.approvalPolicy = button.dataset.approvalPolicy;
    render();
  });
});

window.addEventListener("hashchange", renderPage);
window.addEventListener("storage", (event) => {
  const workspace = scopedLocalWorkspace;
  if (!workspace || !scopedLocalWorkspaceReady() || (event.key !== null && event.key !== workspace.key)) return;
  try {
    if (localStorage.getItem(workspace.key) === workspace.raw) return;
  } catch {
    // Treat unreadable storage as unavailable, not as permission to overwrite.
  }
  workspace.conflict = true;
  if (els.saveButton && workspace.ids.has(state.event?.id)) {
    els.saveButton.textContent = "別タブで変更・未保存";
  }
});

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") void refreshPendingClubMembershipOnResume();
});

els.themeToggle?.addEventListener("click", () => {
  applyTheme(document.body.dataset.theme === "day" ? "dark" : "day");
});

els.authModeButtons?.forEach((button) => {
  button.addEventListener("click", () => setAuthMode(button.dataset.authMode));
});

els.authForm?.addEventListener("submit", handleAuthSubmit);
els.authRecoveryForm?.addEventListener("submit", handlePasswordRecoverySubmit);
els.authRecoveryCancelButton?.addEventListener("click", cancelPasswordRecovery);
els.authResetButton?.addEventListener("click", handleAuthReset);
els.logoutButton?.addEventListener("click", logoutAuthUser);
els.settingsLogoutButton?.addEventListener("click", logoutAuthUser);
els.accountSaveButton?.addEventListener("click", handleAccountSave);
els.accountPasswordButton?.addEventListener("click", handlePasswordChange);
els.accountDeleteButton?.addEventListener("click", handleAccountDelete);
els.dataConnectionSaveButton?.addEventListener("click", handleConnectionSave);
els.dataConnectionMode?.addEventListener("change", handleConnectionModeChange);
els.dataConnectionTestButton?.addEventListener("click", handleConnectionTest);
els.dataConnectionSyncToButton?.addEventListener("click", handleConnectionSyncTo);
els.dataConnectionSyncFromButton?.addEventListener("click", handleConnectionSyncFrom);
els.dataConnectionCopyStateButton?.addEventListener("click", copyCurrentStateForSheets);

["click", "input", "keydown", "touchstart"].forEach((eventName) => {
  document.addEventListener(eventName, () => touchAuthSession(), { passive: true });
});
setInterval(enforceAuthTimeout, 60000);

applyTheme(localStorage.getItem(THEME_KEY) || "dark");
bootstrapSupabaseAuth();
renderAuthState();
render();
