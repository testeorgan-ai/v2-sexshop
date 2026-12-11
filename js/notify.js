// SISTEMA DE NOTIFICAÇÕES E CONFIRMAÇÕES — PALETA CHERRY SEX SHOP
(function () {
  const ICONS = {
    success: "✓",
    error: "!",
    warning: "⚠",
    info: "🍒"
  };

  function getToastContainer() {
    let container = document.getElementById("cherryToastContainer");
    if (!container) {
      container = document.createElement("div");
      container.id = "cherryToastContainer";
      container.className = "cherry-toast-container";
      container.setAttribute("aria-live", "polite");
      document.body.appendChild(container);
    }
    return container;
  }

  window.cherryToast = function (title, message, type = "info", duration = 5500) {
    const container = getToastContainer();
    const safeType = ICONS[type] ? type : "info";

    // Se vier apenas 1 argumento (ex: cherryToast("Mensagem")), usa título padrão por tipo
    let finalTitle = title;
    let finalMsg = message;
    if (message === undefined) {
      finalMsg = title;
      finalTitle =
        safeType === "success"
          ? "Tudo certo!"
          : safeType === "error"
            ? "Ops! Algo deu errado"
            : safeType === "warning"
              ? "Atenção"
              : "Cherry Sex Shop";
    }

    const toast = document.createElement("div");
    toast.className = `cherry-toast cherry-toast--${safeType}`;
    toast.setAttribute("role", safeType === "error" ? "alert" : "status");

    const iconEl = document.createElement("div");
    iconEl.className = "cherry-toast-icon";
    iconEl.textContent = ICONS[safeType];

    const bodyEl = document.createElement("div");
    bodyEl.className = "cherry-toast-body";

    const titleEl = document.createElement("strong");
    titleEl.className = "cherry-toast-title";
    titleEl.textContent = String(finalTitle || "");

    const msgEl = document.createElement("span");
    msgEl.className = "cherry-toast-msg";
    msgEl.textContent = String(finalMsg || "");

    bodyEl.appendChild(titleEl);
    if (finalMsg) bodyEl.appendChild(msgEl);

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "cherry-toast-close";
    closeBtn.setAttribute("aria-label", "Fechar aviso");
    closeBtn.textContent = "✕";

    const progress = document.createElement("div");
    progress.className = "cherry-toast-progress";
    progress.style.animationDuration = `${duration}ms`;

    toast.appendChild(iconEl);
    toast.appendChild(bodyEl);
    toast.appendChild(closeBtn);
    toast.appendChild(progress);
    container.appendChild(toast);

    let removed = false;
    const dismiss = () => {
      if (removed) return;
      removed = true;
      toast.classList.add("is-leaving");
      setTimeout(() => toast.remove(), 220);
    };

    closeBtn.addEventListener("click", dismiss);
    const timer = setTimeout(dismiss, duration);
    toast.addEventListener("mouseenter", () => clearTimeout(timer), { once: true });
    toast.addEventListener("mouseleave", () => setTimeout(dismiss, 2200), { once: true });
  };

  window.cherryConfirm = function ({
    title = "Confirmar ação",
    message = "Deseja continuar?",
    confirmText = "Confirmar",
    cancelText = "Cancelar",
    danger = false
  } = {}) {
    return new Promise((resolve) => {
      const existing = document.getElementById("cherryConfirmModal");
      if (existing) existing.remove();

      const backdrop = document.createElement("div");
      backdrop.id = "cherryConfirmModal";
      backdrop.className = "modal-backdrop active cherry-confirm-backdrop";
      backdrop.setAttribute("role", "dialog");
      backdrop.setAttribute("aria-modal", "true");

      const card = document.createElement("div");
      card.className = "modal-card cherry-confirm-card";

      const badge = document.createElement("div");
      badge.className = `cherry-confirm-badge ${danger ? "is-danger" : ""}`;
      badge.textContent = danger ? "!" : "🍒";

      const heading = document.createElement("h3");
      heading.className = "cherry-confirm-title";
      heading.textContent = title;

      const text = document.createElement("p");
      text.className = "cherry-confirm-message";
      text.textContent = message;

      const actions = document.createElement("div");
      actions.className = "cherry-confirm-actions";

      const btnCancel = document.createElement("button");
      btnCancel.type = "button";
      btnCancel.className = "btn btn-ghost";
      btnCancel.textContent = cancelText;

      const btnConfirm = document.createElement("button");
      btnConfirm.type = "button";
      btnConfirm.className = "btn btn-primary";
      btnConfirm.textContent = confirmText;

      actions.appendChild(btnCancel);
      actions.appendChild(btnConfirm);

      card.appendChild(badge);
      card.appendChild(heading);
      card.appendChild(text);
      card.appendChild(actions);
      backdrop.appendChild(card);
      document.body.appendChild(backdrop);

      const close = (result) => {
        document.removeEventListener("keydown", onKeyDown);
        backdrop.remove();
        resolve(result);
      };

      const onKeyDown = (e) => {
        if (e.key === "Escape") close(false);
      };

      btnCancel.addEventListener("click", () => close(false));
      btnConfirm.addEventListener("click", () => close(true));
      backdrop.addEventListener("click", (e) => {
        if (e.target === backdrop) close(false);
      });
      document.addEventListener("keydown", onKeyDown);
      btnConfirm.focus();
    });
  };

  window.cherryPrompt = function ({
    title = "Editar valor",
    message = "",
    defaultValue = "",
    placeholder = "",
    confirmText = "Salvar",
    cancelText = "Cancelar",
    maxLength = 60
  } = {}) {
    return new Promise((resolve) => {
      const existing = document.getElementById("cherryPromptModal");
      if (existing) existing.remove();

      const backdrop = document.createElement("div");
      backdrop.id = "cherryPromptModal";
      backdrop.className = "modal-backdrop active cherry-confirm-backdrop";
      backdrop.setAttribute("role", "dialog");
      backdrop.setAttribute("aria-modal", "true");

      const card = document.createElement("div");
      card.className = "modal-card cherry-confirm-card";

      const badge = document.createElement("div");
      badge.className = "cherry-confirm-badge";
      badge.textContent = "🍒";

      const heading = document.createElement("h3");
      heading.className = "cherry-confirm-title";
      heading.textContent = title;

      const text = document.createElement("p");
      text.className = "cherry-confirm-message";
      text.textContent = message;

      const input = document.createElement("input");
      input.type = "text";
      input.className = "cherry-prompt-input";
      input.value = String(defaultValue || "");
      input.placeholder = String(placeholder || "");
      input.maxLength = maxLength;

      const actions = document.createElement("div");
      actions.className = "cherry-confirm-actions";

      const btnCancel = document.createElement("button");
      btnCancel.type = "button";
      btnCancel.className = "btn btn-ghost";
      btnCancel.textContent = cancelText;

      const btnConfirm = document.createElement("button");
      btnConfirm.type = "button";
      btnConfirm.className = "btn btn-primary";
      btnConfirm.textContent = confirmText;

      actions.appendChild(btnCancel);
      actions.appendChild(btnConfirm);

      card.appendChild(badge);
      card.appendChild(heading);
      if (message) card.appendChild(text);
      card.appendChild(input);
      card.appendChild(actions);
      backdrop.appendChild(card);
      document.body.appendChild(backdrop);

      const close = (result) => {
        document.removeEventListener("keydown", onKeyDown);
        backdrop.remove();
        resolve(result);
      };

      const onKeyDown = (e) => {
        if (e.key === "Escape") close(null);
        if (e.key === "Enter") {
          e.preventDefault();
          close(input.value);
        }
      };

      btnCancel.addEventListener("click", () => close(null));
      btnConfirm.addEventListener("click", () => close(input.value));
      backdrop.addEventListener("click", (e) => {
        if (e.target === backdrop) close(null);
      });
      document.addEventListener("keydown", onKeyDown);
      input.focus();
      input.select();
    });
  };
})();

