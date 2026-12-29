// Isolated UI rehearsal. The caller supplies a session-bound adapter for a
// single club (owner) or the current account (recipient). No SDK or storage.
// Abort the session signal when leaving the account or club.
function mountReinvite(root, { owner, call, isCurrent = () => true, signal }) {
  if (signal?.aborted || !isCurrent()) return Promise.resolve();
  function node(tag, text) {
    const el = document.createElement(tag);
    if (text !== undefined) el.textContent = text;
    return el;
  }
  const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
  const date = new Intl.DateTimeFormat("ja-JP", {
    timeZone: "Asia/Tokyo", dateStyle: "medium", timeStyle: "short",
  });
  const actions = {
    offer: {
      operation: "再招待",
      verified: "送信済みの招待を確認しました。",
      label: "再招待", confirm: "招待を送る", success: "再招待しました。",
      explanation: "本人が申請し、管理者が承認すると参加できます。",
    },
    withdraw: {
      operation: "取り消し",
      label: "招待を取り消す", confirm: "取り消す", success: "招待を取り消しました。",
      verified: "取消済みであることを確認しました。",
      explanation: "この招待は使えなくなります。このクラブからは7日間、この人を再招待できません。",
    },
    accept: {
      operation: "参加申請",
      verified: "申請の受付を確認しました。",
      label: "参加を申請", confirm: "申請する", success: "参加申請を受け付けました。",
      explanation: "申請後は管理者の承認が必要です。",
    },
    cancel: {
      operation: "辞退",
      verified: "辞退済みであることを確認しました。",
      label: "辞退", confirm: "辞退する", success: "招待を辞退しました。",
      explanation: "この招待は使えなくなります。このクラブからは7日間、再招待されません。",
    },
  };
  const status = node("p");
  status.setAttribute("role", "status");
  const list = node("div");
  const confirm = node("section");
  const valid = () => root.isConnected && root.contains(list) && !signal?.aborted && isCurrent();
  signal?.addEventListener("abort", () => {
    if (!root.contains(list)) return;
    root.replaceChildren();
    root.removeAttribute("aria-busy");
  }, { once: true });
  let busy = false;
  let unconfirmed;
  function button(action, label, handler) {
    const el = node("button", label);
    el.type = "button";
    el.dataset.action = action;
    el.addEventListener("click", () => {
      if (valid() && !busy && root.contains(el)) handler(el);
    });
    return el;
  }
  const refresh = button("refresh", "更新", () => load());
  const header = node("header");
  header.append(node("h2", owner ? "クラブに再招待" : "再招待と申請状況"), refresh);
  root.replaceChildren(header, node("p", owner
    ? "審査日時と名前を確認して選んでください。招待の有効期間は7日間です。"
    : "参加を希望する場合は、期限までに申請してください。"), status, list, confirm);

  function ask(action, key, name, detail, origin) {
    const { explanation, confirm: label } = actions[action];
    list.hidden = true;
    refresh.hidden = true;
    const back = button("back", "戻る", () => {
      confirm.replaceChildren();
      list.hidden = refresh.hidden = false;
      origin.focus();
    });
    const submit = button("confirm", label, () => load({ action, key }));
    confirm.replaceChildren(node("strong", name), node("small", detail), node("p", explanation), back, submit);
    back.focus();
  }

  function timestamp(value) {
    if (typeof value !== "string" && !(value instanceof Date)) throw Error("missing date");
    return date.format(new Date(value)) + "（日本時間）";
  }

  function ownerChoice(row) {
    if (!uuid.test(row.prior)) throw Error("invalid history");
    const review = "前回の審査 " + timestamp(row.reviewed_at);
    const sent = row.invitation !== null;
    return {
      name: row.display_name, key: sent ? row.invitation : row.prior, options: [sent ? "withdraw" : "offer"],
      identityTime: review,
      detail: sent ? "送信済み ・ " + review + " ・ 申請期限 " + timestamp(row.expires_at) : review,
    };
  }

  function recipientChoice(row) {
    const labels = { invited: "申請期限", pending: "承認待ち ・ 申請日時", approved: "参加中 ・ 承認日時", rejected: "承認されませんでした ・ 審査日時" };
    if (!Object.hasOwn(labels, row.state)) throw Error("invalid state");
    const invited = row.state === "invited";
    if (!invited && row.invitation !== null) throw Error("unexpected invitation");
    const detail = labels[row.state] + " " + timestamp(row.state_at);
    return {
      name: row.club_name, key: row.invitation, options: invited ? ["accept", "cancel"] : [],
      identityTime: detail, detail,
    };
  }

  function render(rows) {
    if (!Array.isArray(rows)) throw Error("invalid list");
    if (!rows.length) return list.replaceChildren(node("p", owner ? "再招待できる人はいません。" : "再招待や申請状況はありません。"));
    const counts = new Map();
    const choices = rows.map((row) => {
      const choice = owner ? ownerChoice(row) : recipientChoice(row);
      const { name, key, options, identityTime } = choice;
      if (typeof name !== "string" || !name.trim() || (options.length && !uuid.test(key))) throw Error("invalid row");
      const identity = JSON.stringify([name.normalize("NFKC").trim().replace(/\s+/g, " "), identityTime]);
      counts.set(identity, (counts.get(identity) || 0) + 1);
      return { ...choice, identity };
    });
    const cards = choices.map(({ name, key, detail, identity, options }) => {
      const card = node("article");
      card.append(node("strong", name), node("small", detail));
      if (options.length && counts.get(identity) > 1) {
        card.append(node("p", "同じ名前と日時の候補があるため、ここでは選択できません。"));
        return card;
      }
      for (const action of options) {
        card.append(button(action, actions[action].label, (origin) => ask(action, key, name, detail, origin)));
      }
      return card;
    });
    list.replaceChildren(...cards);
  }

  function reconciliationMessage(decision) {
    const { action, unavailable } = unconfirmed;
    // The same account may have confirmed the opposite choice on another device.
    // Never infer another person's decision from a missing invitation.
    const ownDecision = !owner && (action === "accept" || action === "cancel")
      && (decision === "accept" || decision === "cancel");
    if (decision === action || ownDecision) {
      unconfirmed = undefined;
      return actions[decision].verified;
    }
    if (unavailable && decision === null) {
      unconfirmed = undefined;
      return "この招待は操作できません。最新の一覧をご確認ください。";
    }
    return "前回の操作結果は確認できません。最新の一覧をご確認ください。";
  }

  async function load(write) {
    if (!valid()) return;
    const restoreFocus = Boolean(write) || document.activeElement === refresh;
    busy = true;
    root.setAttribute("aria-busy", "true");
    status.textContent = write ? "処理中…" : "確認中…";
    list.replaceChildren();
    confirm.replaceChildren();
    list.hidden = refresh.hidden = false;
    refresh.disabled = true;
    let message = "";
    try {
      if (write) {
        unconfirmed = write;
        const result = await call(write.action, write.key);
        if (!valid()) return;
        if (!uuid.test(result) || (["cancel", "withdraw"].includes(write.action) && result !== write.key)) {
          throw Error("invalid receipt");
        }
        unconfirmed = undefined;
        message = actions[write.action].success;
      }
      // A delayed commit can land at receipt lookup. Read the list afterwards.
      if (unconfirmed && unconfirmed.action !== "offer") {
        const decision = await call("receipt", unconfirmed.key);
        if (!valid()) return;
        message = reconciliationMessage(decision);
      }
      const rows = await call(owner ? "owner_panel" : "recipient_panel");
      if (!valid()) return;
      if (unconfirmed?.action === "offer") {
        const sent = rows.some((row) => row.prior === unconfirmed.key && uuid.test(row.invitation));
        message = reconciliationMessage(sent ? "offer" : null);
      }
      render(rows);
      status.textContent = message;
    } catch (error) {
      if (valid()) {
        if (write && unconfirmed && error?.code === "42501" && error.message === "unavailable") {
          unconfirmed = { ...write, unavailable: true };
        }
        if (unconfirmed?.unavailable) {
          status.textContent = "この招待は操作できません。「更新」で状況を確認してください。";
          return;
        }
        status.textContent = unconfirmed
          ? actions[unconfirmed.action].operation + "の結果を確認できません。再送せず「更新」で状況を確認してください。"
          : message + "最新の状況を確認できません。更新してご確認ください。";
      }
    } finally {
      if (valid()) {
        busy = false;
        refresh.disabled = false;
        root.setAttribute("aria-busy", "false");
        if (restoreFocus && document.activeElement === document.body) refresh.focus();
      }
    }
  }
  return load();
}

// The host owns one binding per root and aborts it on account/club change.
// Re-resolve the session-bound adapter after every suspension. Never replay a write.
function bindReinvite(root, { signal, resolveSession }) {
  if (signal.aborted) return;
  let active;
  let away = false;

  function suspend() {
    active?.abort();
    active = undefined;
    root.replaceChildren();
    root.removeAttribute("aria-busy");
  }

  async function resume() {
    if (active || away || document.hidden || signal.aborted) return;
    const current = new AbortController();
    active = current;
    try {
      const session = await resolveSession(current.signal);
      if (current.signal.aborted) return;
      if (!session || typeof session.call !== "function" || typeof session.owner !== "boolean"
          || (session.isCurrent && !session.isCurrent())) throw Error("session unavailable");
      await mountReinvite(root, { ...session, signal: current.signal });
    } catch {
      if (current.signal.aborted) return;
      const retry = document.createElement("button");
      retry.type = "button";
      retry.textContent = "ログイン状態を再確認";
      retry.addEventListener("click", () => {
        suspend();
        resume();
      }, { signal: current.signal });
      root.replaceChildren(retry);
    }
  }

  signal.addEventListener("abort", suspend, { once: true });
  window.addEventListener("pagehide", () => { away = true; suspend(); }, { signal });
  window.addEventListener("pageshow", () => { away = false; resume(); }, { signal });
  document.addEventListener("visibilitychange", () => document.hidden ? suspend() : resume(), { signal });
  suspend();
  resume();
}
