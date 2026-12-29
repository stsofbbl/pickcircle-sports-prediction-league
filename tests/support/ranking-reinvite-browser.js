// Loaded only by the local authenticated Chrome fixture, after the real panel.
// The display mode never selects credentials. Each RPC uses this profile's SDK.
(() => {
  const panel = document.body.appendChild(document.createElement("aside"));
  const control = action => panel.querySelector('[data-action="' + action + '"]');
  const ready = () => until(() => panel.getAttribute("aria-busy") === "false", "reinvite");
  const panelCleared = () => !panel.childNodes.length && !panel.hasAttribute("aria-busy");
  let session, delayedReceipt, receiptFailedAfterLogout;
  const rpcNames = [];
  async function rpc(name, args) {
    const client = await YosoSupabase.client();
    rpcNames.push(name);
    const { data, error } = await client.rpc("fixture_" + name, args);
    if (name === "receipt" && error?.message === "fixture delayed receipt failure") {
      receiptFailedAfterLogout = session.signal.aborted;
    }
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
  async function show(owner, holdReceipt) {
    session?.abort();
    const binding = new AbortController();
    session = binding;
    const viewer = currentAuthUser().id;
    const client = await YosoSupabase.client();
    if (binding.signal.aborted) return;
    const { data: { subscription } } = client.auth.onAuthStateChange((_event, next) => {
      if (next?.user.id !== viewer) binding.abort();
    });
    binding.signal.addEventListener("abort", () => subscription.unsubscribe(), { once: true });
    await mountReinvite(panel, { owner, signal: binding.signal, call(name, key) {
      if (name === "owner_panel") return rpc(name, ownerScope());
      if (name === "recipient_panel") return rpc(name, {});
      if (name === "offer") return rpc(name, { prior: key });
      if (name === "withdraw" || name === "cancel") {
        return rpc("cancel", { invitation: key, withdraw: name === "withdraw" });
      }
      const response = rpc(name, { invitation: key });
      return name === "receipt" && holdReceipt ? response.then(holdReceipt) : response;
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
    async logoutPendingReceipt() {
      check(panel.getAttribute("aria-busy") === "true" && !session.signal.aborted, "no pending receipt");
      await window.fixture.logout({ scope: "local" });
      check(session.signal.aborted && panelCleared(), "logout retained panel");
    },
    async acceptAfterDecline() {
      await confirm("accept", "Fixture Club");
      check(panel.textContent.includes("この招待は操作できません"), "expected earlier decline");
      const beforeRefresh = rpcNames.length;
      receiptFailedAfterLogout = undefined;
      control("refresh").click();
      await until(() => receiptFailedAfterLogout !== undefined, "failed receipt after logout");
      await sleep(0);
      check(receiptFailedAfterLogout && panelCleared(),
        "late error changed signed-out panel");
      check(rpcNames.slice(beforeRefresh).join() === "receipt", "follow-up after logout");
    },
    async prepareDelayedReceipt() {
      // Delay only delivery to the panel, after the real SDK has read the receipt.
      delayedReceipt = Promise.withResolvers();
      const gate = delayedReceipt;
      await show(false, async decision => {
        gate.decision = decision;
        await gate.promise;
        return decision;
      });
      check(control("cancel"), "no invitation before switch");
    },
    async switchDuringReceipt(email, password, uid, invitation) {
      await confirm("cancel", "Fixture Club");
      check(panel.textContent.includes("この招待は操作できません"), "expected lost race");
      const beforeSwitch = rpcNames.length;
      control("refresh").click();
      try {
        await until(() => "decision" in delayedReceipt, "receipt from prior account");
        check(delayedReceipt.decision === "accept", "missing prior account receipt");
        await window.fixture.login(email, password, uid);
        check(panelCleared(), "prior account panel retained");
        await show(false);
        check(panel.textContent.includes("再招待や申請状況はありません。"), "new account saw invitation");
        check(await rpc("receipt", { invitation }) === null, "receipt visible after switch");
        control("refresh").focus();
      } finally {
        delayedReceipt.resolve();
        delayedReceipt = undefined;
      }
      // Flush the held promise chain before checking the replacement panel.
      await sleep(0);
      check(rpcNames.slice(beforeSwitch).join() === "receipt,recipient_panel,receipt", "unexpected reinvite request after switching");
      check(!panel.querySelector("article") && !panel.querySelector('[role="status"]').textContent
        && document.activeElement === control("refresh"), "late receipt changed replacement panel");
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
