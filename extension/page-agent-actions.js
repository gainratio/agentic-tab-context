/** Keypress and file-upload actions for the page agent. Kept out of
 * page-agent.js so each source file stays inside the project's size gate. */
globalThis.__atcActions = {
  press(agent, op, allowed) {
    const key = this.key(op.key);
    if (key === "") return { ok: false, error: "INVALID_ARGUMENT", message: `unsupported key ${JSON.stringify(String(op.key || ""))}` };
    const target = agent.focused();
    const held = globalThis.__atcRisk.hold(agent, op, target, allowed);
    if (held) return held;
    const init = { key, bubbles: true, cancelable: true };
    const notPrevented = target.dispatchEvent(new KeyboardEvent("keydown", init));
    this.pressDefault(key, target, notPrevented);
    target.dispatchEvent(new KeyboardEvent("keyup", init));
    return { ok: true, matched: 1 };
  },
  key(raw) {
    const value = String(raw || "");
    const allowed = ["Enter", "Escape", "Tab", " ", "Backspace", "Delete", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown"];
    return allowed.includes(value) ? value : "";
  },
  pressDefault(key, target, notPrevented) {
    const button = target.tagName === "BUTTON" || target.tagName === "A";
    if (notPrevented && key === "Enter" && button) target.click();
    else if (notPrevented && key === "Enter" && target.tagName === "INPUT" && target.form) target.form.requestSubmit();
    else if (notPrevented && key === " " && target.tagName === "BUTTON") target.click();
    else if (key === "Tab") this.tab(target);
  },
  tab(target) {
    const selector = 'a[href],button,input,select,textarea,[tabindex]:not([tabindex="-1"])';
    const focusable = [...document.querySelectorAll(selector)].filter((el) => !el.disabled && el.getClientRects().length > 0);
    const next = focusable[(focusable.indexOf(target) + 1) % focusable.length];
    if (next) next.focus();
  },
  upload(agent, op, allowed) {
    const picked = globalThis.__atcMatch.pick(agent, op.target, op.label);
    if (!picked.element) return { ok: false, ...picked };
    const el = picked.element;
    if (el.tagName !== "INPUT" || el.type !== "file") return { ok: false, error: "ACTION_FAILED", message: "target is not a file input" };
    const held = globalThis.__atcRisk.hold(agent, op, el, allowed);
    if (held) return held;
    const control = agent.control(el);
    el.files = this.fileList(op.files);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    return { ok: true, matched: 1, control };
  },
  fileList(files) {
    const transfer = new DataTransfer();
    for (const entry of files) {
      const bytes = Uint8Array.from(atob(entry.base64), (char) => char.charCodeAt(0));
      transfer.items.add(new File([bytes], entry.name, { type: entry.type || "application/octet-stream" }));
    }
    return transfer.files;
  },
  /** How many fields hold something typed that leaving the page would lose. */
  unsaved(agent) {
    return { fields: agent.elements(document).filter((el) => this.fieldDirty(el)).length };
  },
  fieldDirty(el) {
    if (!["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName) || el.disabled) return false;
    if (el.type === "search" || el.closest("[role=search],search")) return false;
    if (el.tagName === "INPUT" && (el.type === "checkbox" || el.type === "radio")) return el.checked !== el.defaultChecked;
    if (el.tagName === "INPUT" && el.type === "file") return Boolean(el.files && el.files.length > 0);
    if (el.tagName === "SELECT") {
      const marked = [...el.options].findIndex((option) => option.defaultSelected);
      return el.selectedIndex !== (marked === -1 ? 0 : marked);
    }
    return el.value !== el.defaultValue;
  },
  signature(agent) {
    const all = agent.elements(document);
    const shadows = all.filter((el) => el.shadowRoot).map((el) => el.shadowRoot.innerHTML);
    const values = all.map((el) => this.controlValue(el)).filter(Boolean);
    const html = document.documentElement ? document.documentElement.outerHTML : "";
    return { url: location.href, title: document.title, dom: this.hash(`${html}|${shadows.join("|")}|${values.join("|")}`) };
  },
  controlValue(el) {
    if (el.tagName === "INPUT") return `${el.type}:${el.value}:${el.checked}`;
    if (el.tagName === "TEXTAREA" || el.tagName === "SELECT") return el.value;
    return "";
  },
  hash(text) {
    let hash = 2166136261;
    for (let index = 0; index < text.length; index += 1) {
      hash ^= text.charCodeAt(index);
      hash = Math.imul(hash, 16777619);
    }
    return (hash >>> 0).toString(16);
  },
  keepalivePhase: 0,
  keepalive() {
    const root = document.documentElement || document.body;
    if (root) this.pulseEvents(root);
    if (typeof scrollBy === "function") scrollBy(0, 0);
    this.touchSession();
    return { ok: true, pulsed: true, url: location.href };
  },
  pulseEvents(root) {
    const pos = this.keepalivePhase++ % 2 === 0 ? 1 : 2;
    const init = { bubbles: true, composed: true, clientX: pos, clientY: pos };
    if (typeof PointerEvent === "function") root.dispatchEvent(new PointerEvent("pointermove", init));
    if (typeof MouseEvent === "function") root.dispatchEvent(new MouseEvent("mousemove", init));
  },
  touchSession() {
    if (!/^https?:$/.test(location.protocol) || typeof fetch !== "function") return;
    const opts = { credentials: "include", cache: "no-store" };
    void fetch(location.href, { method: "HEAD", ...opts })
      .then((res) => (res && (res.status === 405 || res.status === 501) ? fetch(location.href, { method: "GET", ...opts }) : undefined))
      .catch(() => undefined);
  },
};
