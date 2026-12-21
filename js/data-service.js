(function () {
  "use strict";

  const phase2DraftInFlight = new Map();

  function config() {
    return window.YosoSupabase?.config?.() || {};
  }

  function isConfigured() {
    return Boolean(window.YosoSupabase?.hasConfig?.());
  }

  function isAuthEnabled() {
    const current = config();
    return isConfigured() && current.auth?.enabled !== false;
  }

  function shouldAutoSaveKoshien() {
    const current = config();
    return isConfigured() && current.sync?.autoSaveKoshien === true;
  }

  function displayNameFromUser(user, profile) {
    return profile?.display_name || user?.user_metadata?.display_name || user?.email?.split("@")[0] || "YOSO member";
  }

  function clubRoleFromMembership(membership) {
    const role = String(membership?.role || "member");
    return role === "admin" ? "co_owner" : role;
  }

  function isClubAdminRole(role) {
    return ["owner", "co_owner", "admin"].includes(String(role || ""));
  }

  function isMissingRelationError(error) {
    return ["42P01", "PGRST205"].includes(error?.code)
      || /relation .* does not exist|could not find the table .* in the schema cache/i.test(error?.message || "");
  }

  function koshienSaveError(stage, error, fallbackMessage) {
    const rawMessage = String(error?.message || "");
    const message = /exactly four submitted players are required/i.test(rawMessage)
      ? "予想を提出済みの参加者が4人必要です"
      : rawMessage || fallbackMessage || "Supabaseへの保存に失敗しました。";
    const wrapped = new Error(message, error instanceof Error ? { cause: error } : undefined);
    wrapped.name = "KoshienSaveError";
    wrapped.stage = stage;
    wrapped.code = error?.code || "";
    return wrapped;
  }

  async function phase2DraftContext() {
    const supabase = await supabaseClient();
    const user = await window.YosoSupabase?.sessionUser?.();
    if (!supabase || !user) throw new Error("フェーズ2ドラフトにはオンラインログインが必要です。");
    return { supabase, user };
  }

  async function laterPhaseContext() {
    const supabase = await supabaseClient();
    const user = await window.YosoSupabase?.sessionUser?.();
    if (!supabase || !user) throw new Error("後半フェーズにはオンラインログインが必要です。");
    return { supabase, user };
  }

  async function laterPhaseRpc(name, args, stage) {
    const { supabase } = await laterPhaseContext();
    const { data, error } = await supabase.rpc(name, args);
    if (error) throw koshienSaveError(stage, error, "後半フェーズの保存に失敗しました。");
    return data;
  }

  function normalizedLaterPayload(payload = {}) {
    return {
      eventId: String(payload.eventId || "").trim(),
      teamId: String(payload.teamId || "").trim(),
      version: Number(payload.version),
      requestId: String(payload.requestId || "").trim(),
    };
  }

  async function loadLaterPhaseState(eventId) {
    const normalizedEventId = String(eventId || "").trim();
    if (!normalizedEventId) throw new Error("後半フェーズのevent_idが必要です。");
    await laterPhaseRpc("refresh_koshien_phase_schedule", { p_event_id: normalizedEventId }, "later_phase_schedule");
    const state = await laterPhaseRpc("get_koshien_later_phase_state", { p_event_id: normalizedEventId }, "later_phase_load");
    if (!state?.is_admin) return state;
    const adminProgress = await laterPhaseRpc(
      "get_koshien_later_phase_admin_progress",
      { p_event_id: normalizedEventId },
      "later_phase_admin_progress",
    );
    return { ...state, admin_progress: adminProgress };
  }

  async function saveRevengePick(payload = {}) {
    const value = normalizedLaterPayload(payload);
    if (!value.eventId || !value.teamId || !Number.isInteger(value.version) || !value.requestId) throw new Error("リベンジ保存payloadを確認してください。");
    return laterPhaseRpc("save_koshien_revenge_pick", {
      p_event_id: value.eventId,
      p_target_team_id: value.teamId,
      p_expected_version: value.version,
      p_request_id: value.requestId,
    }, "revenge_pick");
  }

  async function saveZombiePrediction(payload = {}) {
    const value = normalizedLaterPayload(payload);
    if (!value.eventId || !value.teamId || !Number.isInteger(value.version) || !value.requestId) throw new Error("ゾンビ保存payloadを確認してください。");
    return laterPhaseRpc("save_koshien_zombie_prediction", {
      p_event_id: value.eventId,
      p_target_team_id: value.teamId,
      p_expected_version: value.version,
      p_request_id: value.requestId,
    }, "zombie_prediction");
  }

  async function savePhase3Prediction(payload = {}) {
    const eventId = String(payload.eventId || "").trim();
    const requestId = String(payload.requestId || "").trim();
    const scoreA = Number(payload.scoreA);
    const scoreB = Number(payload.scoreB);
    const tiebreakScoreA = Number(payload.tiebreakScoreA);
    const tiebreakScoreB = Number(payload.tiebreakScoreB);
    const version = Number(payload.version);
    if (!eventId || !requestId || !Number.isInteger(version) || !Number.isInteger(scoreA) || scoreA < 0
      || !Number.isInteger(scoreB) || scoreB < 0 || scoreA === scoreB
      || !Number.isInteger(tiebreakScoreA) || tiebreakScoreA < 0
      || !Number.isInteger(tiebreakScoreB) || tiebreakScoreB < 0
      || tiebreakScoreA === tiebreakScoreB) throw new Error("フェーズ3保存payloadを確認してください。");
    return laterPhaseRpc("save_koshien_phase3_prediction", {
      p_event_id: eventId,
      p_score_a: scoreA,
      p_score_b: scoreB,
      p_tiebreak_score_a: tiebreakScoreA,
      p_tiebreak_score_b: tiebreakScoreB,
      p_expected_version: version,
      p_request_id: requestId,
    }, "phase3_prediction");
  }

  async function prepareLaterPhase({
    eventId, phase, opensAt, deadlineAt, startMode = "automatic", endMode = "automatic",
  } = {}) {
    const normalizedEventId = String(eventId || "").trim();
    if (!normalizedEventId || !["best16", "zombie", "phase3"].includes(phase)
      || !opensAt || !deadlineAt || !["manual", "automatic"].includes(startMode)
      || !["manual", "automatic"].includes(endMode)) throw new Error("後半フェーズ準備payloadを確認してください。");
    return laterPhaseRpc("prepare_koshien_later_phase", {
      p_event_id: normalizedEventId,
      p_phase_key: phase,
      p_opens_at: opensAt,
      p_deadline_at: deadlineAt,
      p_start_mode: startMode,
      p_end_mode: endMode,
    }, `${phase}_prepare`);
  }

  async function updateLaterPhaseSchedule({
    eventId, phase, opensAt, deadlineAt, startMode = "automatic", endMode = "automatic",
  } = {}) {
    const normalizedEventId = String(eventId || "").trim();
    if (!normalizedEventId || !["best16", "zombie", "phase3"].includes(phase)
      || !opensAt || !deadlineAt || !["manual", "automatic"].includes(startMode)
      || !["manual", "automatic"].includes(endMode)) throw new Error("後半フェーズ日程payloadを確認してください。");
    return laterPhaseRpc("update_koshien_later_phase_schedule", {
      p_event_id: normalizedEventId,
      p_phase_key: phase,
      p_opens_at: opensAt,
      p_deadline_at: deadlineAt,
      p_start_mode: startMode,
      p_end_mode: endMode,
    }, `${phase}_schedule`);
  }

  async function setLaterPhaseStatus({ eventId, phase, action } = {}) {
    const normalizedEventId = String(eventId || "").trim();
    if (!normalizedEventId || !["best16", "zombie", "phase3"].includes(phase)
      || !["open", "lock"].includes(action)) throw new Error("後半フェーズ操作payloadを確認してください。");
    return laterPhaseRpc("set_koshien_later_phase_status", {
      p_event_id: normalizedEventId,
      p_phase_key: phase,
      p_action: action,
    }, `${phase}_${action}`);
  }

  async function manageLeagueAdmin({ leagueId, userId, makeAdmin } = {}) {
    const normalizedLeagueId = String(leagueId || "").trim();
    const normalizedUserId = String(userId || "").trim();
    if (!normalizedLeagueId || !normalizedUserId || typeof makeAdmin !== "boolean") {
      throw new Error("管理者変更payloadを確認してください。");
    }
    const { supabase } = await laterPhaseContext();
    const { data, error } = await supabase.rpc("manage_league_admin", {
      p_league_id: normalizedLeagueId,
      p_user_id: normalizedUserId,
      p_make_admin: makeAdmin,
    });
    if (error) throw koshienSaveError("league_admin", error, "管理者権限を変更できませんでした。");
    return data;
  }

  async function loadPhase2DraftState(eventId) {
    const normalizedEventId = String(eventId || "").trim();
    if (!normalizedEventId) throw new Error("フェーズ2ドラフトのevent_idが必要です。");
    const { supabase } = await phase2DraftContext();
    const { data, error } = await supabase.rpc("get_koshien_phase2_draft_state", {
      p_event_id: normalizedEventId,
    });
    if (error) throw koshienSaveError("phase2_load", error, "フェーズ2ドラフト状態を取得できませんでした。");
    return data;
  }

  function phase2ConflictError(error) {
    return ["23505", "40001", "PT409", "55000"].includes(error?.code)
      || /already|conflict|deadline|turn changed|not active/i.test(error?.message || "");
  }

  function savePhase2DraftPick({ eventId, draftId, teamId, pickNo, requestId } = {}) {
    const payload = {
      eventId: String(eventId || "").trim(),
      draftId: String(draftId || "").trim(),
      teamId: String(teamId || "").trim(),
      pickNo: Number(pickNo),
      requestId: String(requestId || "").trim(),
    };
    if (!payload.eventId || !payload.draftId || !payload.teamId || !payload.requestId
      || !Number.isInteger(payload.pickNo) || payload.pickNo < 1 || payload.pickNo > 16) {
      return Promise.reject(new Error("フェーズ2指名payloadを確認してください。"));
    }

    const inFlightKey = `${payload.draftId}:${payload.pickNo}`;
    const signature = `${payload.teamId}:${payload.requestId}`;
    const existing = phase2DraftInFlight.get(inFlightKey);
    if (existing) {
      if (existing.signature === signature) return existing.promise;
      const error = new Error("同じ手番の指名を保存中です。");
      error.code = "phase2_save_in_progress";
      return Promise.reject(error);
    }

    const promise = (async () => {
      const { supabase } = await phase2DraftContext();
      const { data, error } = await supabase.rpc("save_koshien_phase2_draft_pick", {
        p_draft_id: payload.draftId,
        p_team_id: payload.teamId,
        p_expected_pick_no: payload.pickNo,
        p_request_id: payload.requestId,
      });
      if (!error) return data;

      const wrapped = koshienSaveError("phase2_pick", error, "フェーズ2指名を保存できませんでした。");
      if (phase2ConflictError(error)) {
        wrapped.retryable = true;
        try {
          wrapped.latestState = await loadPhase2DraftState(payload.eventId);
        } catch (reloadError) {
          wrapped.reloadError = reloadError;
        }
      }
      throw wrapped;
    })();
    phase2DraftInFlight.set(inFlightKey, { signature, promise });
    promise.finally(() => {
      if (phase2DraftInFlight.get(inFlightKey)?.promise === promise) phase2DraftInFlight.delete(inFlightKey);
    }).catch(() => {});
    return promise;
  }

  function normalizedKoshienStartRound(value, index) {
    const round = Number(value);
    return round === 1 || round === 2 ? round : (index < 15 ? 2 : 1);
  }

  function koshienTeamMeta(event, name, index) {
    const meta = event?.config?.teamMeta?.[name] || {};
    const odds = Number(meta.odds) > 0 ? Number(meta.odds) : 1;
    const startRound = normalizedKoshienStartRound(meta.startRound, index);
    const gameMultiplier = Number(meta.gameMultiplier) > 0 && Number(meta.gameMultiplier) <= 50
      ? Number(meta.gameMultiplier)
      : null;
    return {
      startRound,
      odds,
      sqrtOdds: Math.round(Math.sqrt(odds) * 10000) / 10000,
      gameMultiplier,
      district: meta.district || "",
      source: meta.source || "",
      sourceYear: Number.isInteger(Number(meta.sourceYear)) ? Number(meta.sourceYear) : null,
      representativeKey: String(meta.representativeKey || "").trim(),
    };
  }

  function koshienRepresentativeMetadata(name, meta, fallbackSource) {
    const district = String(meta?.district || "").trim();
    const stablePart = (value) => String(value || "")
      .trim()
      .toLocaleLowerCase("ja-JP")
      .replace(/[\s　]+/gu, "");
    const districtKey = stablePart(district);
    const schoolKey = stablePart(name);
    const representativeKey = String(meta?.representativeKey || "").trim()
      || (districtKey && schoolKey ? `${districtKey}:${schoolKey}` : "");
    return {
      source: meta?.source || fallbackSource,
      district: district || null,
      source_year: meta?.sourceYear || null,
      startRound: normalizedKoshienStartRound(meta?.startRound, 49),
      ...(representativeKey
        ? {
          district_key: districtKey,
          representative_key: representativeKey,
        }
        : {}),
    };
  }

  function fixedArray(value, count) {
    const rows = Array.isArray(value) ? value.slice(0, count) : [];
    while (rows.length < count) rows.push("");
    return rows;
  }

  function buildKoshienMatchRows({ eventId, event, teamByName }) {
    const matches = Array.isArray(event.results?.matches) ? event.results.matches : [];
    if (!matches.length) return [];
    return window.YosoKoshienResults.buildMatchRows({
      eventId,
      matches,
      teams: [...teamByName.values()],
    });
  }

  async function buildKoshienScoreRows({ supabase, eventId, leagueId, scoreRows }) {
    if (!Array.isArray(scoreRows) || !scoreRows.length) return [];
    const { data: players, error: playersError } = await supabase
      .from("players")
      .select("id, profile_id, display_name")
      .eq("league_id", leagueId);
    if (playersError) throw playersError;
    return window.YosoKoshienResults.buildScoreRows({ eventId, players: players || [], scoreRows });
  }

  async function cancelKoshienMatchResult({
    eventId,
    roundKey,
    matchNo,
    resultsPayload,
    scoreRows = [],
  } = {}) {
    const normalizedEventId = String(eventId || "").trim();
    const normalizedRoundKey = String(roundKey || "").trim();
    const normalizedMatchNo = Number(matchNo);
    if (!normalizedEventId || !normalizedRoundKey || !Number.isInteger(normalizedMatchNo) || normalizedMatchNo < 1
      || !resultsPayload || typeof resultsPayload !== "object" || !Array.isArray(scoreRows)) {
      throw new Error("試合結果取消payloadを確認してください。");
    }
    const { supabase } = await laterPhaseContext();
    const league = await ensureLeagueMembership();
    if (!league?.id) throw new Error("参加リーグを確認できませんでした。");
    const persistedScoreRows = await buildKoshienScoreRows({
      supabase,
      eventId: normalizedEventId,
      leagueId: league.id,
      scoreRows,
    });
    const { data, error } = await supabase.rpc("cancel_koshien_match_result", {
      p_event_id: normalizedEventId,
      p_round_key: normalizedRoundKey,
      p_match_no: normalizedMatchNo,
      p_results_payload: resultsPayload,
      p_score_rows: persistedScoreRows,
    });
    if (error) throw koshienSaveError("result_cancel", error, "試合結果を取り消せませんでした。");
    return data;
  }

  async function reopenKoshienResults(eventId) {
    const normalizedEventId = String(eventId || "").trim();
    if (!normalizedEventId) throw new Error("結果確定取消のevent_idが必要です。");
    return laterPhaseRpc("reopen_koshien_results", {
      p_event_id: normalizedEventId,
    }, "result_reopen");
  }

  async function finalizeKoshienAdminResults(eventId, expectedRevision) {
    const normalizedEventId = String(eventId || "").trim();
    if (!normalizedEventId) throw new Error("甲子園大会IDが必要です。");
    const supabase = await supabaseClient();
    const user = await window.YosoSupabase?.sessionUser?.();
    if (!supabase || !user) throw new Error("オンラインのログインが必要です。");
    const reviewedRevision = String(expectedRevision || "");
    if (!/^[0-9a-f]{32}$/.test(reviewedRevision)) {
      throw new Error("画面で確認した大会結果がありません。再読込してください。");
    }
    const { data, error } = await supabase.rpc("finalize_koshien_admin_results", {
      p_event_id: normalizedEventId,
      p_expected_revision: reviewedRevision,
    });
    if (error) throw error;
    return data;
  }

  async function saveKoshienResultTransaction({ supabase, league, event, teamRows, scoreRows, assertScope }) {
    const eventId = String(event.id);
    const teamByName = new Map(teamRows.map((team) => [team.name, team]));
    let matchRows;
    let persistedScoreRows;
    try {
      matchRows = buildKoshienMatchRows({ eventId, event, teamByName });
    } catch (error) {
      throw koshienSaveError("matches", error, "matches保存用データの作成に失敗しました。");
    }
    try {
      persistedScoreRows = await buildKoshienScoreRows({ supabase, eventId, leagueId: league.id, scoreRows });
    } catch (error) {
      throw koshienSaveError("scores", error, "scores保存用データの作成に失敗しました。");
    }
    if (!matchRows.length) {
      throw koshienSaveError("matches", null, "確定済み試合のmatches保存用データが空です。");
    }
    if (!persistedScoreRows.length) {
      throw koshienSaveError("scores", null, "scores保存用データが空です。");
    }
    await assertScope();
    const { error } = await supabase.rpc("save_koshien_result_snapshot", {
      p_event_id: eventId,
      p_match_rows: matchRows,
      p_score_rows: persistedScoreRows,
      p_results_payload: event.results,
    });
    if (error) {
      throw koshienSaveError("result_transaction", error, "matches・scores・resultsの一括保存に失敗しました。");
    }
  }

  function toAppUser(user, membership, profile) {
    if (!user) return null;
    const clubRole = clubRoleFromMembership(membership);
    return {
      id: user.id,
      username: user.email || user.id,
      displayName: displayNameFromUser(user, profile),
      email: user.email || "",
      role: isClubAdminRole(clubRole) ? "admin" : "member",
      clubRole,
      provider: "supabase",
      rememberDefault: true,
      idleTimeoutMinutes: 0,
      createdAt: user.created_at || new Date().toISOString(),
    };
  }

  function appUrl() {
    return window.location.href.split("#")[0].split("?")[0];
  }

  function emailRedirectTo() {
    return config().emailRedirectTo || config().redirectTo || appUrl();
  }

  function passwordResetRedirectTo() {
    return config().passwordResetRedirectTo || config().redirectTo || appUrl();
  }

  async function supabaseClient() {
    return window.YosoSupabase?.client ? window.YosoSupabase.client() : null;
  }

  async function getCurrentMembership(userId) {
    const supabase = await supabaseClient();
    const current = config();
    if (!supabase || !userId) return null;
    const { data: leagues, error: leagueError } = await supabase
      .from("leagues")
      .select("id")
      .eq(current.activeLeagueId ? "id" : "invite_code", current.activeLeagueId || current.inviteCode)
      .limit(1);
    if (leagueError || !leagues?.length) return null;
    const { data, error } = await supabase
      .from("league_members")
      .select("role, league_id")
      .eq("league_id", leagues[0].id)
      .eq("user_id", userId)
      .maybeSingle();
    if (error) return null;
    return data;
  }

  async function getProfile(userId) {
    const supabase = await supabaseClient();
    if (!supabase || !userId) return null;
    const { data, error } = await supabase
      .from("profiles")
      .select("display_name")
      .eq("id", userId)
      .maybeSingle();
    if (error) return null;
    return data;
  }

  async function currentUser() {
    if (!isAuthEnabled()) return null;
    const user = await window.YosoSupabase.sessionUser();
    const [membership, profile] = await Promise.all([
      getCurrentMembership(user?.id),
      getProfile(user?.id),
    ]);
    return toAppUser(user, membership, profile);
  }

  async function signUp({ email, password, displayName }) {
    const supabase = await supabaseClient();
    if (!supabase) throw new Error("Supabase is not configured");
    const { data, error } = await supabase.auth.signUp({
      email: String(email || "").trim().toLowerCase(),
      password,
      options: {
        emailRedirectTo: emailRedirectTo(),
        data: {
          display_name: displayName || String(email || "").split("@")[0],
        },
      },
    });
    if (error) throw error;
    return {
      ok: true,
      user: data.user || null,
      message: "確認メールを送信しました。メール内のリンクを開いた後、この画面からログインしてください。",
    };
  }

  async function signIn({ email, password }) {
    const supabase = await supabaseClient();
    if (!supabase) throw new Error("Supabase is not configured");
    const { data, error } = await supabase.auth.signInWithPassword({
      email: String(email || "").trim().toLowerCase(),
      password,
    });
    if (error) throw error;
    const [membership, profile] = await Promise.all([
      getCurrentMembership(data.user?.id),
      getProfile(data.user?.id),
    ]);
    return toAppUser(data.user, membership, profile);
  }

  async function sendPasswordResetEmail(email) {
    const supabase = await supabaseClient();
    if (!supabase) throw new Error("Supabase is not configured");
    const { error } = await supabase.auth.resetPasswordForEmail(String(email || "").trim().toLowerCase(), {
      redirectTo: passwordResetRedirectTo(),
    });
    if (error) throw error;
    return { ok: true };
  }

  async function updatePassword(password) {
    const supabase = await supabaseClient();
    if (!supabase) throw new Error("Supabase is not configured");
    const { data, error } = await supabase.auth.updateUser({ password });
    if (error) throw error;
    return { ok: true, user: data.user || null };
  }

  async function updateProfile({ displayName } = {}) {
    const normalizedDisplayName = String(displayName || "").trim();
    if (!normalizedDisplayName) throw new Error("表示名を入力してください。");
    const supabase = await supabaseClient();
    const user = await window.YosoSupabase?.sessionUser?.();
    if (!supabase || !user?.id) throw new Error("Supabaseログインを確認できませんでした。");
    const { data, error } = await supabase
      .from("profiles")
      .update({ display_name: normalizedDisplayName })
      .eq("id", user.id)
      .select("display_name")
      .single();
    if (error) throw error;
    const { error: playerError } = await supabase
      .from("players")
      .update({ display_name: normalizedDisplayName })
      .eq("profile_id", user.id);
    if (playerError) throw playerError;
    return { ok: true, profile: data || { display_name: normalizedDisplayName } };
  }

  async function onAuthStateChange(callback) {
    const supabase = await supabaseClient();
    if (!supabase) return null;
    const { data } = supabase.auth.onAuthStateChange(callback);
    return data?.subscription || null;
  }

  async function signOut() {
    const supabase = await supabaseClient();
    if (!supabase) return;
    await supabase.auth.signOut();
  }

  async function deleteAccount({ password } = {}) {
    const confirmedPassword = String(password || "");
    if (confirmedPassword.length < 6) throw new Error("現在のパスワードを入力してください。");
    const supabase = await supabaseClient();
    if (!supabase) throw new Error("Supabase is not configured");
    const { data, error } = await supabase.functions.invoke("delete-account", {
      body: { password: confirmedPassword },
    });
    if (error) {
      let details = {};
      try {
        details = await error.context?.json?.() || {};
      } catch {
        details = {};
      }
      const message = details.message
        || (details.error === "password_confirmation_failed" ? "現在のパスワードが違います。" : "")
        || error.message
        || "アカウントを削除できませんでした。";
      const failure = new Error(message);
      failure.code = details.error || error.code || "";
      throw failure;
    }
    if (!data?.deleted) {
      const failure = new Error(data?.message || "アカウントを削除できませんでした。");
      failure.code = data?.error || "";
      throw failure;
    }
    return data;
  }

  async function ensureLeagueMembership({ createIfMissing = false } = {}) {
    const supabase = await supabaseClient();
    const current = config();
    const user = await window.YosoSupabase.sessionUser();
    const leagueId = String(current.activeLeagueId || "").trim();
    const inviteCode = String(current.inviteCode || "").trim();
    if (!supabase || !user || (!leagueId && !inviteCode)) return null;

    const { data: existingLeagues } = await supabase
      .from("leagues")
      .select("id, name, invite_code")
      .eq(leagueId ? "id" : "invite_code", leagueId || inviteCode)
      .limit(1);
    if (existingLeagues?.length) {
      const existingLeague = existingLeagues[0];
      const membership = await getCurrentMembership(user.id);
      if (String(membership?.league_id || "") === String(existingLeague.id)) return existingLeague;
    }
    return null;
  }

  async function clubRpc(name, args = {}) {
    const supabase = await supabaseClient();
    if (!supabase) throw new Error("Supabase is not configured");
    const { data, error } = await supabase.rpc(name, args);
    if (error) throw error;
    return data;
  }

  async function createClub({ name } = {}) {
    const rows = await clubRpc("create_club", { p_name: String(name || "").trim() });
    return Array.isArray(rows) ? rows[0] || null : rows;
  }

  async function searchClubs({ query } = {}) {
    const normalizedQuery = String(query || "").trim();
    if (normalizedQuery.length < 2) throw new Error("クラブ名は2文字以上で入力してください。");
    return (await clubRpc("search_clubs", { p_query: normalizedQuery })) || [];
  }

  async function lookupClubInvite({ inviteCode } = {}) {
    const rows = await clubRpc("lookup_club_invite", { p_invite_code: String(inviteCode || "").trim() });
    return Array.isArray(rows) ? rows[0] || null : rows;
  }

  async function requestClubJoin({ leagueId } = {}) {
    const rows = await clubRpc("request_club_join", { p_league_id: String(leagueId || "").trim() });
    return Array.isArray(rows) ? rows[0] || null : rows;
  }

  async function listMyClubJoinRequests() {
    return (await clubRpc("list_my_club_join_requests")) || [];
  }

  async function listMyClubs() {
    return (await clubRpc("list_my_clubs")) || [];
  }

  // Only enabled in the isolated club browser fixture. No fallback to an
  // account-based decision if the scoped review endpoints are unavailable.
  const scopedReviews = false;
  const isReviewUuid = value => typeof value === "string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value);

  async function listPendingClubJoinRequests({ leagueId } = {}) {
    try {
      if (scopedReviews) {
        if (!isReviewUuid(leagueId)) throw new Error();
        const rows = await clubRpc("club_review_queue", { p_league_id: leagueId });
        const seen = new Set();
        const keys = new Set();
        return rows.map(row => {
          if (row.league_id !== leagueId || !isReviewUuid(row.request_id) || !isReviewUuid(row.review_key)
              || typeof row.reviewable !== "boolean" || seen.has(row.request_id) || keys.has(row.review_key)) throw new Error();
          keys.add(row.review_key);
          seen.add(row.request_id);
          const { request_id, requested_at, review_key, reviewable } = row;
          return { request_id, requested_at, review_key, reviewable,
            requester_display_name: reviewable ? row.requester_display_name : "退会済み" };
        });
      }
      return (await clubRpc("list_pending_club_join_requests", { p_league_id: String(leagueId || "").trim() })) || [];
    } catch {
      throw new Error("加入申請を取得できませんでした。再読み込みしてください。");
    }
  }

  async function readMyClubReview({ leagueId, requestId } = {}) {
    if (!scopedReviews || !isReviewUuid(leagueId) || !isReviewUuid(requestId)) return null;
    return clubRpc("my_club_review", { p_league_id: leagueId, p_request_id: requestId });
  }

  async function reviewClubJoinRequest({ requestId, approve, leagueId, reviewKey } = {}) {
    if (scopedReviews) {
      if (!isReviewUuid(requestId) || !isReviewUuid(reviewKey) || !isReviewUuid(leagueId)
          || typeof approve !== "boolean") return { invalidReceipt: true };
      const receipts = await clubRpc("decide_club_request", {
        p_league_id: leagueId, p_request_id: requestId, p_review_key: reviewKey, p_approve: approve,
      });
      // Only absence permits a follow-up read. Never reconcile conflicting receipts.
      if (receipts == null) return null;
      if (!Array.isArray(receipts) || receipts.length !== 1 || !receipts[0]) return { invalidReceipt: true };
      return receipts[0];
    }
    const rows = await clubRpc("review_club_join_request", {
      p_request_id: String(requestId || "").trim(),
      p_approve: Boolean(approve),
    });
    if (!Array.isArray(rows)) return rows;
    return rows.length === 1 ? rows[0] || null : null;
  }

  async function renameClub({ leagueId, name } = {}) {
    const rows = await clubRpc("rename_club", {
      p_league_id: String(leagueId || "").trim(),
      p_name: String(name || "").trim(),
    });
    return Array.isArray(rows) ? rows[0] || null : rows;
  }

  async function deleteClub({ leagueId, confirmationName } = {}) {
    return clubRpc("delete_club", {
      p_league_id: String(leagueId || "").trim(),
      p_confirm_name: String(confirmationName || "").trim(),
    });
  }

  async function removeClubMember({ leagueId, userId } = {}) {
    return clubRpc("remove_club_member", {
      p_league_id: String(leagueId || "").trim(),
      p_user_id: String(userId || "").trim(),
    });
  }

  async function replaceKoshienRepresentatives({ eventId, rows, year, assertScope } = {}) {
    const normalizedEventId = String(eventId || "").trim();
    const normalizedRows = (Array.isArray(rows) ? rows : []).map((row) => ({
      district_name: String(row?.districtName || "").trim(),
      school_name: String(row?.schoolName || "").trim(),
    }));
    if (!normalizedEventId) throw new Error("代表校を反映するevent_idが必要です。");
    const supabase = await supabaseClient();
    if (!supabase) throw new Error("Supabase is not configured");
    if (assertScope) await assertScope();
    const { data, error } = await supabase.rpc("replace_koshien_representatives", {
      p_event_id: normalizedEventId,
      p_rows: normalizedRows,
      p_source_year: Number.isInteger(Number(year)) ? Number(year) : null,
    });
    if (error) throw koshienSaveError("teams", error, "49代表校を保存できませんでした。");
    return data;
  }

  async function updateKoshienStartRounds({ eventId, rows } = {}) {
    const normalizedEventId = String(eventId || "").trim();
    const normalizedRows = (Array.isArray(rows) ? rows : []).map((row) => ({
      representative_key: String(row?.representativeKey || "").trim(),
      start_round: Number(row?.startRound),
    }));
    if (!normalizedEventId) throw new Error("開始ラウンドを反映するevent_idが必要です。");
    if (normalizedRows.length !== 49) throw new Error("49校すべての開始ラウンドを選択してください。");
    const supabase = await supabaseClient();
    if (!supabase) throw new Error("Supabase is not configured");
    const { data, error } = await supabase.rpc("confirm_koshien_start_rounds", {
      p_event_id: normalizedEventId,
      p_rows: normalizedRows,
    });
    if (error) throw koshienSaveError("start_rounds", error, "開始ラウンドを確定できませんでした。");
    return data;
  }

  async function registerOfficialFirstRoundMatches({ eventId, matches, sourceUrl, fetchedAt } = {}) {
    const normalizedEventId = String(eventId || "").trim();
    const normalizedMatches = (Array.isArray(matches) ? matches : []).map((match) => ({
      round_key: String(match?.roundKey || ""),
      match_no: Number(match?.matchNo),
      team1_id: String(match?.team1Id || ""),
      team2_id: String(match?.team2Id || ""),
    }));
    if (!normalizedEventId) throw new Error("公式組み合わせを反映するevent_idが必要です。");
    const supabase = await supabaseClient();
    if (!supabase) throw new Error("Supabase is not configured");
    const { data, error } = await supabase.rpc("register_koshien_official_first_round_matches", {
      p_event_id: normalizedEventId,
      p_matches: normalizedMatches,
      p_source_url: String(sourceUrl || "").trim(),
      p_fetched_at: String(fetchedAt || "").trim(),
    });
    if (error) throw koshienSaveError("matches", error, "公式組み合わせを試合カードへ反映できませんでした。");
    return data;
  }

  async function registerOfficialSecondRoundSlots({ eventId, matches, sourceUrl, fetchedAt } = {}) {
    const normalizedEventId = String(eventId || "").trim();
    const normalizedMatches = (Array.isArray(matches) ? matches : []).map((match) => ({
      round_key: String(match?.roundKey || ""),
      match_no: Number(match?.matchNo),
      team1_id: match?.team1Id ? String(match.team1Id) : null,
      team2_id: match?.team2Id ? String(match.team2Id) : null,
      team1_source_match_no: match?.team1SourceMatchNo ? Number(match.team1SourceMatchNo) : null,
      team2_source_match_no: match?.team2SourceMatchNo ? Number(match.team2SourceMatchNo) : null,
    }));
    if (!normalizedEventId) throw new Error("公式2回戦配置を反映するevent_idが必要です。");
    const supabase = await supabaseClient();
    if (!supabase) throw new Error("Supabase is not configured");
    const { data, error } = await supabase.rpc("register_koshien_official_second_round_slots", {
      p_event_id: normalizedEventId,
      p_matches: normalizedMatches,
      p_source_url: String(sourceUrl || "").trim(),
      p_fetched_at: String(fetchedAt || "").trim(),
    });
    if (error) throw koshienSaveError("matches", error, "公式2回戦配置を試合カードへ反映できませんでした。");
    return data;
  }

  async function updateKoshienOdds({ eventId, rows, assertScope } = {}) {
    const normalizedEventId = String(eventId || "").trim();
    const normalizedRows = (Array.isArray(rows) ? rows : []).map((row) => ({
      representative_key: String(row?.representativeKey || "").trim(),
      odds: Number(row?.odds),
    }));
    if (!normalizedEventId) throw new Error("オッズを反映するevent_idが必要です。");
    if (!normalizedRows.length || normalizedRows.length > 49) throw new Error("更新する高校のオッズを確認してください。");
    const supabase = await supabaseClient();
    if (!supabase) throw new Error("Supabase is not configured");
    if (assertScope) assertScope();
    const { data, error } = await supabase.rpc("update_koshien_odds", {
      p_event_id: normalizedEventId,
      p_rows: normalizedRows,
    });
    if (error) throw koshienSaveError("odds", error, "オッズを保存できませんでした。");
    return data;
  }

  async function updateKoshienGameMultipliers({ eventId, rows } = {}) {
    const normalizedEventId = String(eventId || "").trim();
    const normalizedRows = (Array.isArray(rows) ? rows : []).map((row) => {
      const value = row?.gameMultiplier;
      return {
        representative_key: String(row?.representativeKey || "").trim(),
        game_multiplier: value === null || value === "" || value === undefined ? null : Number(value),
      };
    });
    if (!normalizedEventId) throw new Error("倍率を反映するevent_idが必要です。");
    if (normalizedRows.length !== 49) throw new Error("49校すべての倍率を確認してください。");
    if (normalizedRows.some((row) => !row.representative_key
      || (row.game_multiplier !== null && (!(row.game_multiplier > 0) || row.game_multiplier > 50)))) {
      throw new Error("倍率は0より大きく50以下で入力してください。");
    }
    const supabase = await supabaseClient();
    if (!supabase) throw new Error("Supabase is not configured");
    const { data, error } = await supabase.rpc("update_koshien_game_multipliers", {
      p_event_id: normalizedEventId,
      p_rows: normalizedRows,
    });
    if (error) throw koshienSaveError("multipliers", error, "倍率を保存できませんでした。");
    return data;
  }

  function requireKoshienManagementScope(user, userId, leagueId) {
    if (!user?.id || user.id !== userId) throw new Error("オンラインログインを確認してください。");
    const activeLeagueId = config().activeLeagueId;
    if (typeof leagueId !== "string" || !leagueId.trim() || (activeLeagueId && activeLeagueId !== leagueId)) {
      throw new Error("選択中のクラブを再確認してください。");
    }
  }

  async function deleteKoshienEvent({ eventId, confirmationName, leagueId, userId } = {}) {
    const normalizedEventId = String(eventId || "").trim();
    const normalizedName = String(confirmationName || "").trim();
    if (!normalizedEventId || !normalizedName) throw new Error("削除対象の大会を確認できませんでした。");
    const supabase = await supabaseClient();
    if (!supabase) throw new Error("Supabase is not configured");
    const user = await window.YosoSupabase?.sessionUser?.();
    requireKoshienManagementScope(user, userId, leagueId);
    const { data, error } = await supabase
      .from("events")
      .delete()
      .eq("id", normalizedEventId)
      .eq("league_id", leagueId)
      .eq("preset_type", "koshien")
      .in("status", ["draft", "open", "resultWait"])
      .is("archived_at", null)
      .eq("name", normalizedName)
      .select("id,league_id,preset_type");
    if (error) throw error;
    if (!Array.isArray(data) || data.length !== 1 || String(data[0].id) !== normalizedEventId
      || data[0].league_id !== leagueId || data[0].preset_type !== "koshien") {
      throw new Error("対象大会だけを削除できませんでした。");
    }
    return { ok: true, eventId: normalizedEventId };
  }

  async function saveKoshienStructuredTables({
    supabase,
    user,
    league,
    membership,
    event,
    participantName,
    profile,
    scoreRows,
    savePrediction,
    assertScope,
  }) {
    const displayName = participantName || displayNameFromUser(user, profile);
    const playerPayload = {
      league_id: league.id,
      profile_id: user.id,
      display_name: displayName,
      is_admin: isClubAdminRole(clubRoleFromMembership(membership)),
    };
    await assertScope();
    const { data: player, error: playerError } = await supabase
      .from("players")
      .upsert(playerPayload, { onConflict: "league_id,profile_id" })
      .select("id")
      .single();
    if (playerError) throw playerError;

    const eventId = String(event.id);
    const { data, error } = await supabase
      .from("teams")
      .select("id, name, odds, sqrt_odds")
      .eq("event_id", eventId);
    if (error) throw error;
    const teamRows = data || [];

    const teamByName = new Map(teamRows.map((team) => [team.name, team]));
    if (!savePrediction) return { player, teamRows, predictionSaved: false };

    const prediction = event.predictions?.[participantName];
    if (!prediction || !player?.id) return { player, teamRows, predictionSaved: false };

    const phase1Picks = fixedArray(prediction.teams, Number(event.config?.pickCount) || 8)
      .map((name, index) => ({ name, index }))
      .filter((pick) => pick.name && teamByName.has(pick.name));
    const pickCount = Number(event.config?.pickCount) || 8;
    if (phase1Picks.length !== pickCount) return { player, teamRows, predictionSaved: false };
    const captain = teamByName.get(prediction.captain);
    if (!captain) throw new Error("キャプテンは選択した8校から選んでください。");
    await assertScope();
    const { error: phase1Error } = await supabase.rpc("save_koshien_phase1_prediction", {
      p_event_id: eventId,
      p_team_ids: phase1Picks.map((pick) => teamByName.get(pick.name).id),
      p_captain_team_id: captain.id,
      p_payload: prediction,
    });
    if (phase1Error) throw phase1Error;

    return { player, teamRows, predictionSaved: true };
  }

  async function koshienEventWithStoredRoster({ supabase, event, existingEvent }) {
    const storedConfig = existingEvent.rules?.config || {};
    const [
      { data: storedTeams, error: eventTeamsError },
      { data: structuredTeams, error: structuredTeamsError },
    ] = await Promise.all([
      supabase
        .from("event_teams")
        .select("name, seed, metadata")
        .eq("event_id", String(event.id))
        .order("seed", { ascending: true }),
      supabase
        .from("teams")
        .select("name, metadata")
        .eq("event_id", String(event.id)),
    ]);
    if (eventTeamsError) throw eventTeamsError;
    if (structuredTeamsError) {
      if (isMissingRelationError(structuredTeamsError)) return { event, rosterComplete: false };
      throw structuredTeamsError;
    }
    const eventTeamKeys = new Set((storedTeams || []).map((row) => String(row.metadata?.representative_key || "")).filter(Boolean));
    const structuredTeamKeys = new Set((structuredTeams || []).map((row) => String(row.metadata?.representative_key || "")).filter(Boolean));
    const rosterComplete = Array.isArray(storedTeams)
      && Array.isArray(structuredTeams)
      && storedTeams.length === 49
      && structuredTeams.length === 49
      && eventTeamKeys.size === 49
      && structuredTeamKeys.size === 49
      && [...eventTeamKeys].every((key) => structuredTeamKeys.has(key));
    if (!rosterComplete) {
      const recoveryTeams = Array.isArray(storedConfig.teams) && storedConfig.teams.length === 49
        ? storedConfig.teams.map((name) => String(name || "")).filter(Boolean)
        : (Array.isArray(event.config?.teams) && event.config.teams.length === 49
          ? event.config.teams
          : []);
      return {
        rosterComplete: false,
        event: {
          ...event,
          config: {
            ...(event.config || {}),
            ...(recoveryTeams.length === 49 ? { teams: recoveryTeams } : {}),
            teamMeta: {
              ...(event.config?.teamMeta || {}),
              ...(storedConfig.teamMeta || {}),
            },
          },
        },
      };
    }

    const storedConfirmationKnown = typeof storedConfig.startRoundsConfirmed === "boolean";
    const storedRoundsAreConfirmed = storedConfig.startRoundsConfirmed === true;
    const localTeamMeta = event.config?.teamMeta || {};
    const storedTeamMeta = storedConfig.teamMeta || {};
    const teamMeta = Object.fromEntries(storedTeams.map((row, index) => {
      const name = String(row.name || "");
      const current = localTeamMeta[name] || {};
      const stored = row.metadata || {};
      const confirmed = storedTeamMeta[name] || {};
      const odds = Number(current.odds) > 0 ? Number(current.odds) : 1;
      const gameMultiplierSource = confirmed.gameMultiplier ?? stored.gameMultiplier ?? current.gameMultiplier;
      const gameMultiplier = Number(gameMultiplierSource) > 0 && Number(gameMultiplierSource) <= 50
        ? Number(gameMultiplierSource)
        : null;
      const roundSource = storedConfirmationKnown
        ? (confirmed.startRound ?? stored.startRound)
        : (current.startRound ?? stored.startRound);
      return [name, {
        startRound: normalizedKoshienStartRound(roundSource, index),
        odds,
        sqrtOdds: Math.round(Math.sqrt(odds) * 10000) / 10000,
        gameMultiplier,
        ...(current.district || stored.district ? { district: current.district || stored.district } : {}),
        ...(current.source || stored.source ? { source: current.source || stored.source } : {}),
        ...(confirmed.representativeKey || stored.representative_key
          ? { representativeKey: confirmed.representativeKey || stored.representative_key }
          : {}),
        ...(Number.isInteger(Number(current.sourceYear ?? stored.source_year))
          ? { sourceYear: Number(current.sourceYear ?? stored.source_year) }
          : {}),
      }];
    }));

    return {
      rosterComplete: true,
      event: {
        ...event,
        config: {
          ...(event.config || {}),
          teams: storedTeams.map((row) => String(row.name || "")).filter(Boolean),
          teamMeta,
          startRoundsConfirmed: storedConfirmationKnown
            ? storedRoundsAreConfirmed
            : event.config?.startRoundsConfirmed === true,
          ...(storedRoundsAreConfirmed && storedConfig.startRoundsConfirmedAt
            ? { startRoundsConfirmedAt: storedConfig.startRoundsConfirmedAt }
            : {}),
        },
      },
    };
  }

  async function saveKoshienSnapshot({ event, eventId, leagueId, userId, participantName, scoreRows = [], isCurrent }) {
    if (!shouldAutoSaveKoshien()) return { skipped: true, reason: "autoSaveKoshien is disabled" };
    if (!event || event.templateId !== "koshien") return { skipped: true, reason: "event is not koshien" };
    const normalizedEventId = String(eventId || event.id || "").trim();
    if (!normalizedEventId || String(event.id || "").trim() !== normalizedEventId) {
      throw new Error("表示中の甲子園大会IDが一致しません。");
    }

    const supabase = await supabaseClient();
    const user = await window.YosoSupabase.sessionUser();
    if (!supabase || !user) return { skipped: true, reason: "Supabase session is not ready" };

    const requestedLeagueId = String(leagueId || "").trim();
    const requestedUserId = String(userId || "").trim();
    if (!requestedLeagueId || !requestedUserId || String(user.id) !== requestedUserId) {
      throw new Error("保存対象のクラブとログイン状態を確認してください。");
    }
    const initialConfig = config();
    const initialStatus = event.status;
    const assertScope = async () => {
      const actor = await window.YosoSupabase.sessionUser();
      const current = config();
      if ((isCurrent && !isCurrent())
        || String(actor?.id || "") !== requestedUserId
        || (current.activeLeagueId && String(current.activeLeagueId) !== requestedLeagueId)
        || current.activeLeagueId !== initialConfig.activeLeagueId
        || current.inviteCode !== initialConfig.inviteCode
        || event.id !== normalizedEventId || event.status !== initialStatus) {
        throw new Error("保存中にクラブまたはログイン状態が変わりました。再読込してください。");
      }
    };
    const membership = await getCurrentMembership(user.id);
    if (String(membership?.league_id || "") !== requestedLeagueId) {
      throw new Error("保存対象クラブへの参加を確認できませんでした。");
    }
    const league = { id: membership.league_id };
    const profile = await getProfile(user.id);
    const isAdmin = isClubAdminRole(clubRoleFromMembership(membership));
    const savePrediction = event.status === "open"
      && (!event.deadline || Date.now() < Date.parse(event.deadline));
    const hasStructuredResultData = isAdmin && (
      (event.results?.matches || []).some((match) => match.status === "completed")
      || Object.values(event.results?.finishes || {}).some(Boolean)
    );
    if (hasStructuredResultData && (!Array.isArray(scoreRows) || !scoreRows.length)) {
      throw koshienSaveError("scores", null, "試合結果はありますが、scores保存用の行が空です。");
    }

    const deadline = event.deadline ? new Date(event.deadline).toISOString() : null;
    const { data: existingEvent, error: existingEventError } = await supabase
      .from("events")
      .select("id,league_id,preset_type,status,rules")
      .eq("id", normalizedEventId)
      .eq("league_id", requestedLeagueId)
      .eq("preset_type", "koshien")
      .maybeSingle();
    if (existingEventError) throw existingEventError;
    if (String(existingEvent?.id || "") !== normalizedEventId
      || String(existingEvent.league_id || "") !== requestedLeagueId
      || existingEvent.preset_type !== "koshien"
      || !["open", "resultWait"].includes(existingEvent.status)
      || !["open", "resultWait"].includes(event.status)
      || (existingEvent.status === "resultWait" && event.status === "open")) {
      throw new Error("保存対象の既存甲子園大会を確認できませんでした。大会一覧から再読込してください。");
    }
    const {
      event: eventForSave,
      rosterComplete,
    } = await koshienEventWithStoredRoster({ supabase, event, existingEvent });

    if (isAdmin) {
      const eventSettings = {
        name: eventForSave.name,
        status: initialStatus,
        prediction_deadline: deadline,
      };
      await assertScope();
      const { data: updated, error: eventError } = await supabase
        .from("events")
        .update(eventSettings)
        .eq("status", existingEvent.status)
        .eq("id", normalizedEventId)
        .eq("league_id", requestedLeagueId)
        .eq("preset_type", "koshien")
        .select("id,league_id,preset_type")
        .maybeSingle();
      if (eventError) throw eventError;
      if (String(updated?.id || "") !== normalizedEventId
        || String(updated.league_id || "") !== requestedLeagueId || updated.preset_type !== "koshien") {
        throw new Error("対象大会の更新を確認できませんでした。");
      }

      const teams = Array.isArray(eventForSave.config?.teams) ? eventForSave.config.teams : [];
      if (!rosterComplete) {
        if (teams.length !== 49) {
          throw new Error("代表校49校の保存済みデータを復元できません。公式代表校を再読込してください。");
        }
        await replaceKoshienRepresentatives({
          eventId: normalizedEventId,
          assertScope,
          year: eventForSave.config?.externalResults?.year,
          rows: teams.map((name) => ({
            districtName: eventForSave.config?.teamMeta?.[name]?.district || "",
            schoolName: name,
          })),
        });
      }
    }

    let structuredSaved = false;
    let structuredContext = null;
    const warnings = [];
    try {
      structuredContext = await saveKoshienStructuredTables({
        supabase,
        user,
        league,
        membership,
        event: eventForSave,
        participantName,
        profile,
        scoreRows,
        savePrediction,
        assertScope,
      });
      structuredSaved = true;
    } catch (error) {
      const stagedError = error?.stage ? error : koshienSaveError("structured", error, "structured tablesの保存に失敗しました。");
      if (isMissingRelationError(stagedError) && !hasStructuredResultData) {
        console.warn("Koshien structured tables are not installed yet. Run supabase/schema.sql and supabase/rls-policies.sql to enable them.", stagedError);
        warnings.push("structured_tables_missing");
      } else {
        throw stagedError;
      }
    }

    let rawResultsSaved = !isAdmin || !event.results;
    let scoresSaved = !hasStructuredResultData;
    if (hasStructuredResultData) {
      await saveKoshienResultTransaction({
        supabase,
        league,
        event: eventForSave,
        teamRows: structuredContext?.teamRows || [],
        scoreRows,
        assertScope,
      });
      rawResultsSaved = true;
      scoresSaved = true;
    } else if (isAdmin && eventForSave.results) {
      await assertScope();
      const { error: resultsError } = await supabase.from("results").upsert({
        event_id: normalizedEventId,
        payload: eventForSave.results,
        updated_by: user.id,
      }, { onConflict: "event_id" });
      if (resultsError) throw koshienSaveError("results", resultsError, "resultsスナップショットの保存に失敗しました。");
      rawResultsSaved = true;
    }

    return {
      ok: true,
      ...(warnings.length ? { partial: true, warnings } : {}),
      stages: {
        structured: structuredSaved,
        scores: scoresSaved,
        results: rawResultsSaved,
      },
    };
  }

  // A new event has no loaded snapshot. Create a draft explicitly; never upsert
  // or copy a local event's predictions, results, roster or scores into it.
  async function createKoshienDraft({ eventId, leagueId, name, season, deadline } = {}) {
    const id = String(eventId || "").trim();
    const requestedLeagueId = String(leagueId || "").trim();
    const normalizedName = String(name || "").trim();
    const year = Number(season);
    const deadlineMs = Date.parse(deadline);
    if (!shouldAutoSaveKoshien() || !/^[0-9a-f-]{36}$/i.test(id)
      || !requestedLeagueId || !normalizedName || normalizedName.length > 120
      || !Number.isInteger(year) || year < 2020 || year > 2035
      || !Number.isFinite(deadlineMs) || deadlineMs <= Date.now()) {
      throw new Error("新規大会の年度・名前・未来の締切を確認してください。");
    }
    const supabase = await supabaseClient();
    const user = await window.YosoSupabase?.sessionUser?.();
    if (!supabase || !user?.id) throw new Error("オンラインログインが必要です。");
    const league = await ensureLeagueMembership();
    const membership = await getCurrentMembership(user.id);
    if (String(league?.id || "") !== requestedLeagueId
      || String(membership?.league_id || "") !== requestedLeagueId
      || !isClubAdminRole(clubRoleFromMembership(membership))) {
      throw new Error("選択中のクラブの管理者権限が必要です。");
    }
    const payload = {
      id, league_id: requestedLeagueId, name: normalizedName,
      preset_type: "koshien", sport_type: "baseball", season: String(year),
      status: "draft", prediction_deadline: new Date(deadlineMs).toISOString(),
      rules: {
        approvalPolicy: "admin",
        resultFlow: { status: "none", submittedBy: "", submittedAt: "", approvals: {}, finalizedAt: "" },
        config: {
          teams: [], teamMeta: {}, startRoundsConfirmed: false,
          externalResults: { competitionType: "summer", year },
        },
        localEventId: id,
      },
      created_by: user.id,
    };
    const { data, error } = await supabase.from("events")
      .insert(payload)
      .select("id,league_id,preset_type,status,season")
      .single();
    if (error?.code === "23505") {
      // The previous INSERT may have committed while its response or strict reload failed.
      // Recover only this exact untouched draft through the caller's normal RLS.
      const { data: existing, error: readError } = await supabase.from("events")
        .select("id,league_id,name,preset_type,sport_type,season,status,prediction_deadline,rules,created_by")
        .eq("id", id)
        .eq("league_id", requestedLeagueId)
        .maybeSingle();
      if (readError) throw koshienSaveError("event_create_recovery", readError, "保存済み大会を確認できませんでした。");
      const sameJson = (left, right) => {
        if (left === right) return true;
        if (!left || !right || typeof left !== "object" || typeof right !== "object"
          || Array.isArray(left) !== Array.isArray(right)) return false;
        const keys = Object.keys(left);
        return keys.length === Object.keys(right).length
          && keys.every((key) => Object.hasOwn(right, key) && sameJson(left[key], right[key]));
      };
      const draftMatches = existing?.id === id
        && existing.league_id === requestedLeagueId
        && existing.name === normalizedName
        && existing.preset_type === "koshien"
        && existing.sport_type === "baseball"
        && String(existing.season) === String(year)
        && existing.status === "draft"
        && Date.parse(existing.prediction_deadline) === deadlineMs
        && existing.created_by === user.id
        && sameJson(existing.rules, payload.rules);
      if (!draftMatches) throw koshienSaveError("event_create", error, "新規大会を保存できませんでした。");
      return { ok: true, eventId: id, status: "draft", recovered: true };
    }
    if (error) throw koshienSaveError("event_create", error, "新規大会を保存できませんでした。");
    if (String(data?.id || "") !== id
      || String(data?.league_id || "") !== requestedLeagueId
      || data?.preset_type !== "koshien" || data?.status !== "draft"
      || String(data?.season || "") !== String(year)) {
      throw new Error("新規大会の保存結果を確認できませんでした。再読込してください。");
    }
    return { ok: true, eventId: id, status: "draft" };
  }

  async function openKoshienDraft({ eventId, expectedRevision } = {}) {
    const id = String(eventId || "").trim();
    if (!id || !/^[0-9a-f]{32}$/.test(String(expectedRevision || ""))) {
      throw new Error("最新の大会情報を取得してください。");
    }
    const supabase = await supabaseClient();
    const user = await window.YosoSupabase?.sessionUser?.();
    if (!supabase || !user?.id) throw new Error("オンラインログインが必要です。");
    const { data, error } = await supabase.rpc("open_koshien_draft", {
      p_event_id: id, p_expected_revision: expectedRevision,
    });
    if (error) {
      const wrapped = koshienSaveError("event_open", error, "受付を開始できませんでした。");
      if (["40001", "PT409"].includes(error.code)
        && ["draft changed; reload before opening", "draft not opened"].includes(error.message)) {
        wrapped.message = "大会情報が変更されました。大会一覧から再読込し、内容を確認してから受付を開始してください。";
      }
      throw wrapped;
    }
    if (data?.event_id !== id || data?.status !== "open") throw new Error("受付開始を確認できませんでした。");
    return data;
  }

  async function archiveKoshienEvent({ eventId, leagueId, userId } = {}) {
    const normalizedEventId = String(eventId || "").trim();
    const requestedLeagueId = String(leagueId || "").trim();
    const requestedUserId = String(userId || "").trim();
    if (!normalizedEventId || !requestedLeagueId || !requestedUserId) {
      throw new Error("アーカイブする大会とクラブを指定してください。");
    }
    const supabase = await supabaseClient();
    const user = await window.YosoSupabase?.sessionUser?.();
    if (!supabase || String(user?.id || "") !== requestedUserId) throw new Error("オンラインログインが必要です。");
    requireKoshienManagementScope(user, requestedUserId, requestedLeagueId);
    const { data, error } = await supabase
      .from("events")
      .update({ status: "archive", archived_at: new Date().toISOString() })
      .eq("id", normalizedEventId)
      .eq("league_id", requestedLeagueId)
      .eq("preset_type", "koshien")
      .eq("status", "finalized")
      .is("archived_at", null)
      .select("id,league_id,preset_type,status,archived_at")
      .maybeSingle();
    if (error) throw koshienSaveError("event_archive", error, "大会をアーカイブできませんでした。");
    if (data?.id !== normalizedEventId || String(data.league_id) !== requestedLeagueId
      || data.preset_type !== "koshien" || data.status !== "archive" || !data.archived_at) {
      throw new Error("大会の状態が変更されたか、アーカイブ権限がありません。再読み込みして確認してください。");
    }
    return data;
  }

  function isPredictionPublic(event) {
    const status = event?.status || "open";
    if (status === "resultWait" || status === "finalized" || status === "archive") return true;
    if (!event?.prediction_deadline) return false;
    return Date.now() >= Date.parse(event.prediction_deadline);
  }

  // Summaries are deliberately separate from the loaded scoring/prediction snapshot.
  async function listKoshienEvents({ leagueId } = {}) {
    const id = String(leagueId || "").trim();
    if (!id || !shouldAutoSaveKoshien()) throw new Error("オンラインクラブを選択してください。");
    const supabase = await supabaseClient();
    const user = await window.YosoSupabase?.sessionUser?.();
    if (!supabase || !user?.id) throw new Error("オンラインログインが必要です。");
    const league = await ensureLeagueMembership();
    const membership = await getCurrentMembership(user.id);
    if (String(league?.id || "") !== id || String(membership?.league_id || "") !== id) {
      throw new Error("選択中のクラブへの参加を確認できませんでした。");
    }
    const { data, error } = await supabase.from("events")
      .select("id,league_id,name,preset_type,status,season,prediction_deadline,archived_at,created_at")
      .eq("league_id", id)
      .eq("preset_type", "koshien")
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(101);
    if (error) throw koshienSaveError("event_list", error, "大会一覧を取得できませんでした。");
    if (!Array.isArray(data) || data.some(row => !row?.id || String(row.league_id) !== id || row.preset_type !== "koshien"
      || !["draft","open","resultWait","finalized","archive"].includes(row.status))) {
      throw new Error("大会一覧の取得結果を確認できませんでした。");
    }
    return { leagueId: id, userId: String(user.id), events: data.slice(0, 100), truncated: data.length > 100 };
  }

  async function loadKoshienSnapshot({ eventId, strictEventId = false } = {}) {
    if (!shouldAutoSaveKoshien()) return { skipped: true, reason: "autoSaveKoshien is disabled" };

    const supabase = await supabaseClient();
    const user = await window.YosoSupabase.sessionUser();
    if (!supabase || !user) return { skipped: true, reason: "Supabase session is not ready" };

    const league = await ensureLeagueMembership();
    if (!league?.id) return { skipped: true, reason: "league is not ready" };
    const membership = await getCurrentMembership(user.id);
    const profile = await getProfile(user.id);

    const selectedEventId = String(eventId || "").trim();
    const eventQuery = () => supabase
      .from("events")
      .select("id, league_id, name, preset_type, status, archived_at, prediction_deadline, rules, created_by, updated_at, season")
      .eq("league_id", league.id)
      .eq("preset_type", "koshien");
    let eventResponse = selectedEventId
      ? await eventQuery().eq("id", selectedEventId).maybeSingle()
      : await eventQuery().order("updated_at", { ascending: false }).limit(1);
    if (selectedEventId && !strictEventId && !eventResponse.error && !eventResponse.data) {
      eventResponse = await eventQuery().order("updated_at", { ascending: false }).limit(1);
    }
    const events = Array.isArray(eventResponse.data)
      ? eventResponse.data
      : (eventResponse.data ? [eventResponse.data] : []);
    const eventError = eventResponse.error;
    if (eventError) throw eventError;
    const event = events?.[0];
    if (!event || (strictEventId && String(event.id) !== selectedEventId)) return { skipped: true, reason: "koshien event is not found", league, membership };

    const readResultRevision = async () => {
      const { data, error } = await supabase.rpc("koshien_admin_result_revision", {
        p_event_id: event.id,
      });
      if (error) throw error;
      if (typeof data !== "string" || !/^[0-9a-f]{32}$/.test(data)) {
        throw new Error("大会結果の照合情報を取得できませんでした。");
      }
      return data;
    };
    // Never combine tables from different versions into one reviewed snapshot.
    const revisionBefore = await readResultRevision();
    const [
      { data: teams, error: teamsError },
      { data: structuredTeams, error: structuredTeamsError },
      { data: results, error: resultsError },
      { data: matches, error: matchesError },
      { data: members, error: membersError },
      { data: players, error: playersError },
      { data: scores, error: scoresError },
    ] = await Promise.all([
      supabase
        .from("event_teams")
        .select("name, seed, metadata")
        .eq("event_id", event.id)
        .order("seed", { ascending: true }),
      supabase
        .from("teams")
        .select("id, name, start_round, game_multiplier, metadata")
        .eq("event_id", event.id),
      supabase
        .from("results")
        .select("payload, updated_at")
        .eq("event_id", event.id)
        .maybeSingle(),
      supabase
        .from("matches")
        .select("id, round_key, match_no, team1_id, team2_id, team1_score, team2_score, winner_team_id, loser_team_id, status, metadata")
        .eq("event_id", event.id),
      supabase
        .from("league_members")
        .select("user_id, role, membership_status, profiles(display_name)")
        .eq("league_id", league.id)
        .eq("membership_status", "active"),
      supabase
        .from("players")
        .select("id, profile_id, display_name")
        .eq("league_id", league.id),
      supabase
        .from("scores")
        .select("player_id, phase1_score, phase2_score, phase3_score, revenge_score, zombie_score, total_score, breakdown")
        .eq("event_id", event.id),
    ]);
    if (teamsError) throw teamsError;
    if (structuredTeamsError) throw structuredTeamsError;
    if (resultsError) throw resultsError;
    if (matchesError) throw matchesError;
    if (membersError) throw membersError;
    if (playersError) throw playersError;
    if (scoresError) throw scoresError;

    const structuredTeamByRepresentativeKey = new Map();
    const structuredTeamsByName = new Map();
    (structuredTeams || []).forEach((team) => {
      const representativeKey = String(team.metadata?.representative_key || "").trim();
      const name = String(team.name || "").trim();
      if (representativeKey) structuredTeamByRepresentativeKey.set(representativeKey, team);
      if (name) {
        const rows = structuredTeamsByName.get(name) || [];
        rows.push(team);
        structuredTeamsByName.set(name, rows);
      }
    });
    const teamsWithGameMultipliers = (teams || []).map((team) => {
      const representativeKey = String(team.metadata?.representative_key || "").trim();
      const nameMatches = structuredTeamsByName.get(String(team.name || "").trim()) || [];
      const structuredTeam = (representativeKey && structuredTeamByRepresentativeKey.get(representativeKey))
        || (nameMatches.length === 1 ? nameMatches[0] : null);
      if (!structuredTeam) return team;
      return {
        ...team,
        metadata: {
          ...(team.metadata || {}),
          gameMultiplier: structuredTeam.game_multiplier === null
            ? null
            : Number(structuredTeam.game_multiplier),
        },
      };
    });

    const predictionSelect = isPredictionPublic(event)
      ? supabase
        .from("predictions")
        .select("user_id, payload, submitted_at, profiles(display_name)")
        .eq("event_id", event.id)
      : supabase
        .from("predictions")
        .select("user_id, payload, submitted_at, profiles(display_name)")
        .eq("event_id", event.id)
        .eq("user_id", user.id);
    const { data: predictions, error: predictionError } = await predictionSelect;
    if (predictionError) throw predictionError;

    const revisionAfter = await readResultRevision();
    if (revisionBefore !== revisionAfter) {
      throw new Error("大会結果が読み込み中に変更されました。もう一度読み込んでください。");
    }
    const mergedResults = results?.payload
      ? {
        ...results,
        payload: window.YosoKoshienResults.mergeStructuredMatchesIntoResults(
          results.payload,
          matches || [],
          structuredTeams || [],
        ),
      }
      : results;

    return {
      ok: true,
      resultRevision: revisionAfter,
      league,
      membership,
      currentUser: {
        id: user.id,
        displayName: profile?.display_name || user.user_metadata?.display_name || user.email?.split("@")[0] || "あなた",
      },
      event,
      teams: teamsWithGameMultipliers,
      members: members || [],
      players: players || [],
      scores: scores || [],
      predictions: predictions || [],
      results: mergedResults || null,
      predictionsPublic: isPredictionPublic(event),
    };
  }

  function loadLocalState(storageKey) {
    const stored = localStorage.getItem(storageKey);
    return stored ? JSON.parse(stored) : null;
  }

  function saveLocalState(storageKey, state) {
    localStorage.setItem(storageKey, JSON.stringify(state));
  }

  window.YosoDataService = {
    isConfigured,
    isAuthEnabled,
    shouldAutoSaveKoshien,
    auth: {
      currentUser,
      signUp,
      signIn,
      sendPasswordResetEmail,
      updatePassword,
      updateProfile,
      onAuthStateChange,
      signOut,
      deleteAccount,
    },
    league: {
      ensureMembership: ensureLeagueMembership,
      manageAdmin: manageLeagueAdmin,
      createClub,
      searchClubs,
      lookupClubInvite,
      requestJoin: requestClubJoin,
      listMyJoinRequests: listMyClubJoinRequests,
      listMyClubs,
      scopedReviews,
      listPendingJoinRequests: listPendingClubJoinRequests,
      reviewJoinRequest: reviewClubJoinRequest,
      reviewRecord: readMyClubReview,
      renameClub,
      deleteClub,
      removeMember: removeClubMember,
    },
    koshien: {
      createDraft: createKoshienDraft,
      openDraft: openKoshienDraft,
      listEvents: listKoshienEvents,
      saveSnapshot: saveKoshienSnapshot,
      loadSnapshot: loadKoshienSnapshot,
      replaceRepresentatives: replaceKoshienRepresentatives,
      updateStartRounds: updateKoshienStartRounds,
      registerOfficialFirstRoundMatches,
      registerOfficialSecondRoundSlots,
      updateOdds: updateKoshienOdds,
      updateGameMultipliers: updateKoshienGameMultipliers,
      deleteEvent: deleteKoshienEvent,
      archiveEvent: archiveKoshienEvent,
      loadPhase2DraftState,
      savePhase2DraftPick,
      loadLaterPhaseState,
      saveRevengePick,
      saveZombiePrediction,
      savePhase3Prediction,
      prepareLaterPhase,
      updateLaterPhaseSchedule,
      setLaterPhaseStatus,
      cancelKoshienMatchResult,
      reopenKoshienResults,
      finalizeAdminResults: finalizeKoshienAdminResults,
    },
    local: {
      loadState: loadLocalState,
      saveState: saveLocalState,
    },
  };
})();
