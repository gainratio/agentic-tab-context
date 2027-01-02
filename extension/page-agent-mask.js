/** Covers what must not be in a screenshot. It runs in every frame by itself, so each finds its own fields. */
globalThis.__atcMask = {
  /** `all` also covers what atc can't look into: canvas, video and embedded pages from other sites. */
  cover(agent, all) {
    const sheets = this.elements(agent).filter((el) => this.hides(agent, el, all)).map((el) => this.sheet(el.getBoundingClientRect()));
    document.documentElement.append(...sheets);
    for (const sheet of sheets) sheet.showPopover?.(); // Above everything else, also above an open dialog.
    return { ok: true };
  },
  uncover() {
    for (const sheet of document.querySelectorAll("[data-atc-redact]")) sheet.remove();
    return { ok: true };
  },
  hides(agent, el, all) {
    if (agent.secret(el)) return all || (el.value !== "" && !__atcSecrets.dotted(el));
    return all && (el.matches("canvas,video") || (el.tagName === "IFRAME" && el.contentDocument === null));
  },
  /** Every element, also in closed shadow roots where the browser lets an extension look into them. */
  elements(agent, root = document) {
    return agent.elements(root).flatMap((el) => {
      const closed = el.shadowRoot ? null : __atcSnapshot.closedRoot(el);
      return closed === null ? [el] : [el, ...this.elements(agent, closed)];
    });
  },
  sheet({ left, top, width, height }) {
    const sheet = document.createElement("div");
    sheet.dataset.atcRedact = "1";
    sheet.popover = "manual";
    sheet.style.cssText = `position:fixed;inset:auto;left:${left}px;top:${top}px;width:${width}px;height:${height}px;margin:0;border:0;padding:0;background:#111;z-index:2147483647;pointer-events:none`;
    return sheet;
  },
};
