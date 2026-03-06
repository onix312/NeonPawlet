export function createModalController(ui) {
  let currentCleanup = null;
  let currentLocked = false;

  function close() {
    if (currentCleanup) {
      currentCleanup();
      currentCleanup = null;
    }

    ui.modalBackdrop.classList.add("hidden");
    currentLocked = false;
  }

  function open({
    title = "ALERT",
    body = "",
    actions = [],
    closeOnBackdrop = true,
    closeOnEscape = true,
    locked = false,
    autoCloseMs = 0
  } = {}) {
    close();

    ui.modalTitle.textContent = title;
    ui.modalBody.innerHTML = body;
    ui.modalActions.innerHTML = "";
    ui.modalBackdrop.classList.remove("hidden");

    currentLocked = locked;
    ui.modalClose.style.visibility = locked ? "hidden" : "visible";

    return new Promise((resolve) => {
      let resolved = false;
      let autoTimer = null;

      const finish = (value = null) => {
        if (resolved) return;
        resolved = true;

        if (autoTimer) {
          clearTimeout(autoTimer);
          autoTimer = null;
        }

        close();
        resolve(value);
      };

      const onBackdrop = (event) => {
        if (!closeOnBackdrop || locked) return;
        if (event.target === ui.modalBackdrop) {
          finish(null);
        }
      };

      const onEsc = (event) => {
        if (!closeOnEscape || locked) return;
        if (event.code === "Escape") {
          finish(null);
        }
      };

      const onClose = () => {
        if (locked) return;
        finish(null);
      };

      ui.modalClose.addEventListener("click", onClose);
      ui.modalBackdrop.addEventListener("click", onBackdrop);
      document.addEventListener("keydown", onEsc);

      if (!actions.length) {
        const button = document.createElement("button");
        button.className = "btn btn--primary";
        button.textContent = "OK";
        button.addEventListener("click", () => finish(true));
        ui.modalActions.appendChild(button);
      } else {
        for (const action of actions) {
          const button = document.createElement("button");
          button.className = action.className || "btn btn--primary";
          button.innerHTML = action.html || escapeHtml(action.label || "OK");
          button.addEventListener("click", async () => {
            if (action.beforeClose) {
              await action.beforeClose();
            }

            finish(action.value ?? true);

            if (action.onClick) {
              await action.onClick();
            }
          });

          ui.modalActions.appendChild(button);
        }
      }

      if (autoCloseMs > 0) {
        autoTimer = setTimeout(() => finish(null), autoCloseMs);
      }

      currentCleanup = () => {
        ui.modalClose.removeEventListener("click", onClose);
        ui.modalBackdrop.removeEventListener("click", onBackdrop);
        document.removeEventListener("keydown", onEsc);
        ui.modalClose.style.visibility = "visible";
      };
    });
  }

  function alert(title, body, options = {}) {
    return open({
      title,
      body,
      ...options
    });
  }

  function choose(title, body, actions, options = {}) {
    return open({
      title,
      body,
      actions,
      ...options
    });
  }

  return {
    open,
    close,
    alert,
    choose,
    isLocked() {
      return currentLocked;
    }
  };
}

function escapeHtml(text) {
  return String(text ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}