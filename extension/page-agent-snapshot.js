/** Frame and shadow-root traversal for inspect snapshots (S-23). */
globalThis.__atcSnapshot = {
  inspect(agent) {
    const lines = agent.elements(document.body).filter((el) => agent.visible(el)).flatMap((el) => agent.describe(el));
    const frames = [];
    const unsupported = [];
    this.appendFrames(agent, document, lines, frames, unsupported, 0);
    this.appendClosedShadowRoots(agent, lines, unsupported);
    return { lines, frames, unsupported };
  },
  appendFrames(agent, doc, lines, frames, unsupported, depth) {
    if (depth > 3) return;
    const iframes = typeof doc.querySelectorAll === "function" ? [...doc.querySelectorAll("iframe")].filter((frame) => agent.visible(frame)) : [];
    for (const frame of iframes) this.appendFrame(agent, frame, lines, frames, unsupported, depth);
  },
  appendFrame(agent, frame, lines, frames, unsupported, depth) {
    const src = String(frame.getAttribute("src") || "").slice(0, 240);
    let child = null;
    try { child = frame.contentDocument; } catch { child = null; }
    if (child === null || child === undefined || child.body === null) {
      frames.push({ url: src, title: "", supported: false, reason: "cross-origin" });
      unsupported.push({ kind: "cross-origin-frame", detail: src });
      lines.push(`- frame ${JSON.stringify(src)} [unsupported: cross-origin]`);
      return;
    }
    const title = String(child.title || "").slice(0, 240);
    frames.push({ url: src, title, supported: true });
    lines.push(`- frame ${JSON.stringify(title || src)} [same-origin]:`);
    const inner = agent.elements(child.body).filter((el) => agent.visible(el)).flatMap((el) => agent.describe(el));
    lines.push(...inner.map((line) => `  ${line}`));
    this.appendFrames(agent, child, lines, frames, unsupported, depth + 1);
  },
  appendClosedShadowRoots(agent, lines, unsupported) {
    for (const el of agent.elements(document)) {
      if (el.shadowRoot) continue;
      const root = this.closedRoot(el);
      if (root === null) continue;
      unsupported.push({ kind: "closed-shadow-root", detail: el.tagName.toLowerCase() });
      lines.push(`- group [closed shadow root: ${JSON.stringify(this.closedRootName(el))}]:`);
      const inner = agent.elements(root).filter((item) => agent.visible(item)).flatMap((item) => agent.describe(item));
      lines.push(...inner.map((line) => `  ${line}`));
    }
  },
  closedRoot(el) {
    const api = globalThis.chrome && globalThis.chrome.dom;
    if (!api || typeof api.openOrClosedShadowRoot !== "function") return null;
    try { return api.openOrClosedShadowRoot(el) || null; } catch { return null; }
  },
  closedRootName(el) {
    return el.getAttribute("aria-label") || el.id || el.tagName.toLowerCase();
  },
};
