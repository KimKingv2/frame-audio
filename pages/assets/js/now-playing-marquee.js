(() => {
  "use strict";

  const fields = [
    document.getElementById("player-title"),
    document.getElementById("player-subtitle")
  ].filter(Boolean);

  if (!fields.length) return;

  let frameId = 0;

  function ensureTrack(field) {
    const text = field.textContent || "";
    let track = field.querySelector(":scope > .dock-marquee-track");

    if (!track) {
      track = document.createElement("span");
      track.className = "dock-marquee-track";
      track.textContent = text;
      field.replaceChildren(track);
    } else if (track.textContent !== text) {
      track.textContent = text;
    }

    return track;
  }

  function measure(field) {
    if (!field.isConnected) return;

    const track = ensureTrack(field);
    field.classList.remove("is-marquee");
    track.classList.remove("is-marquee");
    field.style.removeProperty("--marquee-start");
    field.style.removeProperty("--marquee-end");
    field.style.removeProperty("--marquee-duration");

    const availableWidth = Math.floor(field.clientWidth);
    const contentWidth = Math.ceil(track.getBoundingClientRect().width);
    if (availableWidth <= 0 || contentWidth - availableWidth <= 4) return;

    // Start completely outside the right edge, then move left until the
    // complete text has cleared the left edge. The next cycle restarts at right.
    const travelDistance = availableWidth + contentWidth;
    const duration = Math.max(6, travelDistance / 27);

    field.style.setProperty("--marquee-start", `${availableWidth}px`);
    field.style.setProperty("--marquee-end", `${contentWidth}px`);
    field.style.setProperty("--marquee-duration", `${duration.toFixed(2)}s`);
    track.classList.add("is-marquee");
  }

  function scheduleMeasure() {
    if (frameId) cancelAnimationFrame(frameId);
    frameId = requestAnimationFrame(() => {
      frameId = 0;
      fields.forEach(measure);
    });
  }

  const textObserver = new MutationObserver(scheduleMeasure);
  const resizeObserver = typeof ResizeObserver === "function"
    ? new ResizeObserver(scheduleMeasure)
    : null;

  fields.forEach((field) => {
    textObserver.observe(field, {
      childList: true,
      characterData: true,
      subtree: true
    });
    resizeObserver?.observe(field);
    if (field.parentElement) resizeObserver?.observe(field.parentElement);
  });

  window.addEventListener("resize", scheduleMeasure, { passive: true });
  document.fonts?.ready?.then(scheduleMeasure).catch(() => {});
  scheduleMeasure();
})();
