// Isolated UI rehearsal. The caller supplies a session-bound adapter for a
// single club (owner) or the current account (recipient). No SDK or storage.
function mountReinvite(root, { owner, call }) {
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
      label: "再招待", confirm: "招待を送る", success: "再招待しました。",
      explanation: "本人が申請し、管理者が承認すると参加できます。",
    },
    accept: {
      label: "参加を申請", confirm: "申請する", success: "申請しました。現在は承認待ちです。",
      explanation: "申請後は管理者の承認が必要です。",
    },
    cancel: {
      label: "辞退", confirm: "辞退する", success: "招待を辞退しました。",
      explanation: "この招待は使えなくなります。このクラブからは7日間、再招待されません。",
    },
  };
  const status = node("p");
  status.setAttribute("role", "status");
  const list = node("div");
  const confirm = node("section");
  const valid = () => root.isConnected && root.contains(list);
  let busy = false;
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
      const key = owner ? row.prior : row.invitation;
      const when = owner ? row.reviewed_at : row.expires_at;
      if (typeof name !== "string" || !name.trim() || !uuid.test(key) || !when) throw Error("invalid row");
      const detail = (owner ? "前回の審査 " : "申請期限 ") + date.format(new Date(when)) + "（日本時間）";
      const identity = JSON.stringify([name.normalize("NFKC").trim().replace(/\s+/g, " "), detail]);
      counts.set(identity, (counts.get(identity) || 0) + 1);
      return { name, key, detail, identity };
    });
    const cards = choices.map(({ name, key, detail, identity }) => {
      const card = node("article");
      card.append(node("strong", name), node("small", detail));
      if (counts.get(identity) > 1) {
        card.append(node("p", "同じ名前と日時の候補があるため、ここでは選択できません。"));
        return card;
      }
      for (const action of owner ? ["offer"] : ["accept", "cancel"]) {
        card.append(button(action, actions[action].label, (origin) => ask(action, key, name, detail, origin)));
      }
      return card;
    });
    list.replaceChildren(...cards);
  }

  async function load(write) {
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
        const result = await call(write.action, write.key);
        if (!valid()) return;
        if (!uuid.test(result) || (write.action === "cancel" && result !== write.key)) {
          throw Error("invalid receipt");
        }
        message = actions[write.action].success;
      }
      const rows = await call(owner ? "candidates" : "inbox");
      if (!valid()) return;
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
