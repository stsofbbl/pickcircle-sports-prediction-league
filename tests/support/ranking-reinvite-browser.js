// Loaded only by the local authenticated Chrome fixture, after the real panel.
// The display mode never selects credentials. Each RPC uses this profile's SDK.
(() => {
  const panel = document.body.appendChild(document.createElement("aside"));
  const control = action => panel.querySelector('[data-action="' + action + '"]');
  const ready = () => until(() => panel.getAttribute("aria-busy") === "false", "reinvite");
  let session;
  async function rpc(name, args) {
    const client = await YosoSupabase.client();
    const { data, error } = await client.rpc("fixture_" + name, args);
    if (error) throw error;
    return data;
  }
  // Login clears the legacy workspace ID. Use the same effective club as
  // the ranking panel, rejecting an empty or conflicting selection.
  function ownerScope() {
    const club = rankingV1HostContext().leagueId;
    check(club, "missing selected club");
    return { club };
  }
  async function show(owner) {
    session?.abort();
    session = new AbortController();
    await mountReinvite(panel, { owner, signal: session.signal, call(name, key) {
      if (name === "owner_panel") return rpc(name, ownerScope());
      if (name === "recipient_panel") return rpc(name, {});
      if (name === "offer") return rpc(name, { prior: key });
      if (name === "withdraw" || name === "cancel") {
        return rpc("cancel", { invitation: key, withdraw: name === "withdraw" });
      }
      return rpc(name, { invitation: key });
    } });
  }
  async function confirm(action, expectedName) {
    const cards = panel.querySelectorAll("article");
    check(cards.length === 1 && cards[0].querySelector("strong").textContent === expectedName, "unexpected candidate");
    control(action).click();
    check(document.activeElement === control("back") && control("confirm"), "missing explicit confirmation");
    control("confirm").click();
    await ready();
    check(document.activeElement === control("refresh"), "reinvite recovery focus");
  }
  async function reconcileRejected(expected) {
    const message = () => panel.querySelector('[role="status"]').textContent;
    check(message().includes("この招待は操作できません") && !panel.querySelector("article"), "missing rejection");
    control("refresh").click();
    await ready();
    const notices = {
      accept: "申請の受付を確認しました。",
      cancel: "辞退済みであることを確認しました。",
      unavailable: "この招待は操作できません。最新の一覧をご確認ください。",
    };
    check(message() === notices[expected], "incorrect decision after refresh");
    check(!panel.querySelector("article button") && !control("confirm"), "stale invitation controls");
    check(panel.textContent.includes("承認待ち") === (expected === "accept"), "pending state mismatch");
    if (expected !== "accept") check(!panel.querySelector("article"), "obsolete invitation");
  }
  Object.assign(window.fixture, {
    async offerReturn(leagueId) {
      check(ownerScope().club === leagueId, "wrong selected club");
      await show(true);
      await confirm("offer", "Browser member");
      check(panel.textContent.includes("再招待しました。") && control("withdraw"), "offer not sent");
      const rows = await rpc("owner_panel", ownerScope());
      return rows[0].invitation;
    },
    async rejectWrongRecipient(invitation) {
      await show(false);
      check(panel.textContent.includes("再招待や申請状況はありません。"), "outsider saw invitation");
      const { error } = await (await YosoSupabase.client()).rpc("fixture_accept", { invitation });
      check(error?.code === "42501", "outsider consent not rejected");
    },
    async verifyNoOffer() {
      await show(true);
      check(panel.textContent.includes("再招待できる人はいません。") && !panel.querySelector("article"), "cooldown not applied");
    },
    async prepareDecline() {
      await show(false);
      check(control("cancel") && control("accept"), "missing invitation choices");
    },
    async closeInvitation(action, wins) {
      const owner = action === "withdraw";
      await confirm(action, owner ? "Browser member" : "Fixture Club");
      if (wins) {
        check(panel.textContent.includes(owner ? "招待を取り消しました。" : "辞退しました。")
          && !panel.querySelector("article"), "closed invitation remained actionable");
      } else {
        await reconcileRejected(owner ? "unavailable" : "accept");
      }
    },
    async consentAfterRemoval(winner) {
      await show(false);
      await confirm("accept", "Fixture Club");
      if (winner !== "accept") {
        await reconcileRejected(winner === "withdraw" ? "unavailable" : "cancel");
        return;
      }
      check(panel.textContent.includes("参加申請の結果を確認できません。再送せず") && !control("accept"), "false consent acknowledgement");
      control("refresh").click();
      await ready();
      check(panel.textContent.includes("申請の受付を確認しました。") && panel.textContent.includes("承認待ち")
        && !control("accept") && !control("cancel"), "consent receipt not reconciled");
    },
    async pendingReturn(leagueId, userId) {
      const rows = await YosoDataService.league.listPendingJoinRequests({ leagueId });
      check(rows.length === 1 && rows[0].requester_id === userId, "expected one pending return");
      return rows[0].request_id;
    },
    returnToPrediction() {
      check(document.activeElement === control("refresh"), "lost invitation focus");
      button("refresh").focus();
    },
    async verifyApprovedReturn() {
      await show(false);
      check(panel.textContent.includes("参加中 ・ 承認日時") && !control("accept"), "approved return missing");
    },
    dismissReturn() {
      session.abort();
      check(!panel.textContent, "invitation retained");
    }
  });
})();
