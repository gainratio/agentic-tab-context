/** Screenshot masking executed in the tab before capture (S-04). */
globalThis.__atcMaskSecrets = {
  selector: 'input[type="password"],[autocomplete~="one-time-code"],[autocomplete*="cc-"],canvas,video',
  mask() {
    const queue = [[document, 0, 0]];
    while (queue.length > 0) {
      const [doc, offsetX, offsetY] = queue.pop();
      if (doc && doc.documentElement) this.maskDocument(doc, offsetX, offsetY, queue);
    }
  },
  unmask() {
    for (const mask of document.querySelectorAll("[data-atc-redact]")) mask.remove();
  },
  maskDocument(doc, offsetX, offsetY, queue) {
    for (const element of doc.querySelectorAll(this.selector)) {
      const rect = element.getBoundingClientRect();
      this.addMask(offsetX + rect.left, offsetY + rect.top, rect.width, rect.height);
    }
    for (const frame of doc.querySelectorAll("iframe")) this.maskFrame(frame, offsetX, offsetY, queue);
  },
  maskFrame(frame, offsetX, offsetY, queue) {
    const rect = frame.getBoundingClientRect();
    let child = null;
    try { child = frame.contentDocument; } catch { child = null; }
    if (child && child.documentElement) queue.push([child, offsetX + rect.left, offsetY + rect.top]);
    else this.addMask(offsetX + rect.left, offsetY + rect.top, rect.width, rect.height);
  },
  addMask(left, top, width, height) {
    if (width === 0 || height === 0) return;
    const mask = document.createElement("div");
    mask.dataset.atcRedact = "1";
    mask.style.cssText = `position:fixed;left:${left}px;top:${top}px;width:${width}px;height:${height}px;background:#111;z-index:2147483647;pointer-events:none`;
    document.documentElement.append(mask);
  },
};
