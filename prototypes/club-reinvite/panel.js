// Isolated UI rehearsal. The caller supplies a session-bound adapter for a
// single club (owner) or the current account (recipient). No SDK or storage.
function mountReinvite(root, { owner, call, isCurrent = () => true }) {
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
      verified: "送信済みの招待を確認しました。",
      label: "再招待", confirm: "招待を送る", success: "再招待しました。",
      explanation: "本人が申請し、管理者が承認すると参加できます。",
    },
    withdraw: {
      label: "招待を取り消す", confirm: "取り消す", success: "招待を取り消しました。",
      verified: "取消済みであることを確認しました。",
      explanation: "この招待は使えなくなります。このクラブからは7日間、この人を再招待できません。",
    },
    accept: {
      verified: "申請の受付を確認しました。",
      label: "参加を申請", confirm: "申請する", success: "申請しました。現在は承認待ちです。",
      explanation: "申請後は管理者の承認が必要です。",
    },
    cancel: {
      verified: "辞退済みであることを確認しました。",
      label: "辞退", confirm: "辞退する", success: "招待を辞退しました。",
      explanation: "この招待は使えなくなります。このクラブからは7日間、再招待されません。",
    },
  };
  const status = node("p");
  status.setAttribute("role", "status");
  const list = node("div");
  const confirm = node("section");
  const valid = () => root.isConnected && root.contains(list) && isCurrent();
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
  header.append(node("h2", owner ? "クラブに再招待" : "届いた再招待"), refresh);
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

  function render(rows) {
    if (!Array.isArray(rows)) throw Error("invalid list");
    if (!rows.length) return list.replaceChildren(node("p", owner ? "再招待できる人はいません。" : "新しい招待はありません。"));
    const counts = new Map();
    const choices = rows.map((row) => {
      const name = owner ? row.display_name : row.club_name;
      const sent = owner && row.invitation !== null;
      const key = owner && !sent ? row.prior : row.invitation;
      if (owner && !uuid.test(row.prior)) throw Error("invalid history");
      const when = owner ? row.reviewed_at : row.expires_at;
      if (typeof name !== "string" || !name.trim() || !uuid.test(key) || !when) throw Error("invalid row");
      const detail = (owner ? "前回の審査 " : "申請期限 ") + date.format(new Date(when)) + "（日本時間）";
      const identity = JSON.stringify([name.normalize("NFKC").trim().replace(/\s+/g, " "), detail]);
      counts.set(identity, (counts.get(identity) || 0) + 1);
      if (sent && !row.expires_at) throw Error("missing deadline");
      const description = sent
        ? "送信済み ・ " + detail + " ・ 申請期限 " + date.format(new Date(row.expires_at)) + "（日本時間）"
        : detail;
      const options = owner ? [sent ? "withdraw" : "offer"] : ["accept", "cancel"];
      return { name, key, detail: description, identity, options };
    });
    const cards = choices.map(({ name, key, detail, identity, options }) => {
      const card = node("article");
      card.append(node("strong", name), node("small", detail));
      if (counts.get(identity) > 1) {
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

  function reconciliationMessage(verified) {
    if (!verified) return "前回の操作結果は確認できません。最新の一覧をご確認ください。";
    const { action } = unconfirmed;
    unconfirmed = undefined;
    return actions[action].verified;
  }

  async function load(write) {
    if (!valid()) return;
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
        message = reconciliationMessage(decision === unconfirmed.action);
      }
      const rows = await call(owner ? "owner_panel" : "inbox");
      if (!valid()) return;
      if (unconfirmed?.action === "offer") {
        message = reconciliationMessage(rows.some((row) => row.prior === unconfirmed.key && uuid.test(row.invitation)));
      }
      render(rows);
      status.textContent = message;
    } catch {
      if (valid()) status.textContent = message + "最新の状況を確認できません。更新してご確認ください。";
    } finally {
      if (valid()) {
        busy = false;
        refresh.disabled = false;
        root.setAttribute("aria-busy", "false");
        if (write) refresh.focus();
      }
    }
  }
  return load();
}
