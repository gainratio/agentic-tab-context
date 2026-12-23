/** Keypress and file-upload actions for the page agent. Kept out of
 * page-agent.js so each source file stays inside the project's size gate. */
globalThis.__atcActions = {
  press(agent, op) {
    const key = this.key(op.key);
    if (key === "") return { ok: false, error: "INVALID_ARGUMENT", message: `unsupported key ${JSON.stringify(String(op.key || ""))}` };
    const active = document.activeElement;
    const target = active && active !== document.body ? active : document.body;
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
  upload(agent, op) {
    const picked = agent.pick(op.target, op.label);
    if (!picked.element) return { ok: false, ...picked };
    const el = picked.element;
    if (!el || el.tagName !== "INPUT" || el.type !== "file") return { ok: false, error: "ACTION_FAILED", message: "target is not a file input" };
    const transfer = new DataTransfer();
    for (const entry of op.files || []) {
      const bytes = Uint8Array.from(atob(entry.base64), (char) => char.charCodeAt(0));
      transfer.items.add(new File([bytes], entry.name, { type: entry.type || "application/octet-stream" }));
    }
    el.files = transfer.files;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    return { ok: true, matched: 1 };
  },

  destructiveName: /\b(delete|remove|destroy|discard|drop|erase|purge|reset|revoke|deactivate|unsubscribe|sign out|log out|logout|signout|pay|purchase|buy|checkout|place order|transfer|send|submit|publish|post|invite|approve|confirm|accept|archive|cancel (subscription|plan|order|booking|account)|change password|update password|turn off)\b/i,
  risk(agent, op) {
    if (op.action === "navigate") {
      const state = this.formState(agent);
      return state.dirty
        ? { ok: true, risk: "commit", summary: `navigate away from ${state.fields} unsaved form field(s)` }
        : { ok: true, risk: "read", summary: "navigate" };
    }
    if (op.action === "press") {
      const risk = this.pressRisk(agent, op.key);
      return risk === undefined ? { ok: true, risk: "read", summary: "press key" } : { ok: true, ...risk };
    }
    if (op.action === "upload") return this.uploadRisk(agent, op);
    return this.targetRisk(agent, op);
  },
  uploadRisk(agent, op) {
    const picked = agent.pick(op.target, op.label);
    if (!picked.element) return { ok: false, ...picked };
    if (!picked.element || picked.element.tagName !== "INPUT" || picked.element.type !== "file") {
      return { ok: false, error: "ACTION_FAILED", message: "target is not a file input", matched: 1 };
    }
    return { ok: true, risk: "commit", summary: "upload a local file to the page" };
  },
  targetRisk(agent, op) {
    const picked = agent.pick(op.target, op.label);
    if (!picked.element) return { ok: false, ...picked };
    const el = picked.element;
    if (agent.disabled(el)) return { ok: false, error: "ELEMENT_DISABLED", message: `${op.label} is disabled`, matched: 1 };
    if (op.action === "type" && agent.password(el)) {
      return { ok: true, risk: "commit", summary: "type into a password, one-time-code, or payment field" };
    }
    const click = op.action === "click" ? this.clickRisk(agent, el) : undefined;
    return click === undefined ? this.inputRisk(op) : { ok: true, ...click };
  },
  inputRisk(op) {
    return { ok: true, risk: op.action === "type" || op.action === "select" ? "input" : "read", summary: op.label || op.action };
  },
  clickRisk(agent, el) {
    const name = (agent.name(el) || agent.text(el)).slice(0, 160);
    if (el.tagName === "INPUT" && el.type === "file") return { risk: "commit", summary: `upload via ${JSON.stringify(name || "file input")}` };
    if (this.destructiveName.test(name)) return { risk: "commit", summary: `click destructive control ${JSON.stringify(name)}` };
    if (this.submitControl(el)) return { risk: "commit", summary: `submit a form via ${JSON.stringify(name || "submit control")}` };
    return undefined;
  },
  submitControl(el) {
    if (el.tagName === "INPUT") return el.type === "submit" || el.type === "image";
    if (el.tagName === "BUTTON") {
      const type = (el.getAttribute("type") || "submit").toLowerCase();
      return type === "submit" && el.form !== null;
    }
    return false;
  },
  pressRisk(agent, key) {
    const active = document.activeElement;
    if (!active || active === document.body || active.nodeType !== 1) return undefined;
    if (key !== "Enter" && key !== " ") return undefined;
    if (active.closest("form") !== null) return { risk: "commit", summary: "submit the focused form with the keyboard" };
    if (active.tagName === "BUTTON" || active.tagName === "A") {
      return { risk: "commit", summary: "activate the focused control with the keyboard" };
    }
    return undefined;
  },
  formState(agent) {
    let dirty = 0;
    for (const el of agent.elements(document)) if (this.fieldDirty(el)) dirty += 1;
    return { dirty: dirty > 0, fields: dirty };
  },
  fieldDirty(el) {
    if (!el || !["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName)) return false;
    if (el.disabled) return false;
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
