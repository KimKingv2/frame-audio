(() => {
  "use strict";

  const fields = [
    document.getElementById("player-title"),
    document.getElementById("player-subtitle")
  ].filter(Boolean);

  if (!fields.length) return;

  let frameId = 0;

  function measure(field) {
    if (!field.isConnected) return;

    field.classList.remove("is-marquee");
    field.style.removeProperty("--marquee-distance");
    field.style.removeProperty("--marquee-duration");

    const availableWidth = field.clientWidth;
    const overflow = Math.ceil(field.scrollWidth - availableWidth);
    if (availableWidth <= 0 || overflow <= 4) return;

    const distance = overflow + 14;
    const duration = Math.min(22, Math.max(8, 6.5 + distance / 22));
    field.style.setProperty("--marquee-distance", `${distance}px`);
    field.style.setProperty("--marquee-duration", `${duration.toFixed(1)}s`);
    field.classList.add("is-marquee");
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
