export function createCinematicsController(ui) {
  let timer = null;

  function show({
    kicker = "SYSTEM",
    title = "READY",
    subtitle = "",
    tone = "default",
    duration = 2600
  } = {}) {
    clearTimeout(timer);

    ui.directorBanner.dataset.tone = tone;
    ui.directorBannerKicker.textContent = kicker;
    ui.directorBannerTitle.textContent = title;
    ui.directorBannerSubtitle.textContent = subtitle;

    ui.directorBanner.classList.remove("hidden");

    requestAnimationFrame(() => {
      ui.directorBanner.classList.add("is-visible");
    });

    if (duration > 0) {
      timer = setTimeout(hide, duration);
    }
  }

  function hide() {
    clearTimeout(timer);
    ui.directorBanner.classList.remove("is-visible");

    setTimeout(() => {
      if (!ui.directorBanner.classList.contains("is-visible")) {
        ui.directorBanner.classList.add("hidden");
      }
    }, 260);
  }

  return {
    show,
    hide
  };
}