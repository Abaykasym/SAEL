(() => {
  "use strict";

  const panel = document.getElementById("team-price-access");
  const list = document.getElementById("team-price-list");
  const status = document.getElementById("team-price-status");
  const refresh = document.getElementById("team-price-refresh");
  const endpoint = "/api/support/price-permissions";
  let sessionUser = null;
  let request;
  let version = 0;
  let pendingChanges = 0;

  function notice(message, error = false) {
    status.textContent = message;
    status.classList.toggle("error", error);
  }

  async function loadAccounts() {
    if (!sessionUser || !panel.open || pendingChanges) return;
    const loaded = ++version;
    refresh.disabled = true;
    list.replaceChildren();
    notice("Загружаем список специалистов…");
    try {
      const { accounts } = await request(endpoint);
      if (loaded !== version) return;
      list.replaceChildren(...accounts.map(accountRow));
      notice(accounts.length ? "" : "Специалистов для назначения пока нет.");
    } catch (err) {
      if (loaded === version) notice(err.message, true);
    } finally {
      if (loaded === version) refresh.disabled = false;
    }
  }

  function accountRow(account) {
    const row = document.createElement("li");
    const label = document.createElement("label");
    label.className = "check";
    const input = document.createElement("input");
    input.type = "checkbox";
    input.checked = account.canEditPrices === true;
    const name = account.fullName ? account.fullName + " (" + account.username + ")" : account.username;
    const caption = document.createElement("span");
    caption.textContent = name + (account.state === "pending" ? " · ожидает активации" : "");
    label.append(input, caption);
    row.append(label);
    input.addEventListener("change", async () => {
      const key = version;
      const selected = input.checked;
      input.disabled = true;
      pendingChanges++;
      refresh.disabled = true;
      notice("");
      try {
        const data = await request(endpoint + "/" + encodeURIComponent(account.id), {
          method: "PATCH", body: { canEditPrices: selected }
        });
        if (key !== version) return;
        account.canEditPrices = data.account.canEditPrices;
        input.checked = account.canEditPrices;
        notice(name + (input.checked ? " — доступ к прайсу разрешён." : " — право редактирования отозвано."));
      } catch (err) {
        if (key !== version) return;
        input.checked = account.canEditPrices;
        notice(err.message + " Обновите список, чтобы проверить сохранённое право.", true);
      } finally {
        if (key === version) {
          input.disabled = false;
          pendingChanges--;
          refresh.disabled = pendingChanges > 0;
        }
      }
    });
    return row;
  }

  panel.addEventListener("toggle", () => {
    if (panel.open) loadAccounts();
  });
  refresh.addEventListener("click", loadAccounts);

  window.saelSupportPermissions = {
    setUser(user, api) {
      const userId = user?.canManageSupportPrices === true ? user.id : null;
      request = api;
      panel.hidden = !userId;
      if (sessionUser === userId) return;
      sessionUser = userId;
      pendingChanges = 0;
      version++;
      panel.open = false;
      refresh.disabled = false;
      list.replaceChildren();
      notice("");
    }
  };
})();
