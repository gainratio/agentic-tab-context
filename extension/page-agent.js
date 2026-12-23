/**
 * atc page agent: the single source of in-page logic (inspect, act, console and
 * network capture). The browser extension injects this file with
 * chrome.scripting; the macOS driver evaluates it through Apple Events.
 * It defines `globalThis.__atcAgent` and is safe to inject repeatedly.
 */
globalThis.__atcWatch.checkUpgrade(globalThis.__atcAgent);
globalThis.__atcAgent =
  globalThis.__atcAgent && globalThis.__atcAgent.version === 3
    ? globalThis.__atcAgent
    : {
        version: 3,
        store: globalThis.__atcAgent?.store ?? { console: [], network: [], seq: 0, watching: false },
        pressKeys: ["Enter", "Escape", "Tab", " ", "Backspace", "Delete", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown"],
        cap: 500,
        entryByteCap: 4096,
        bufferByteCap: 262144,

        run(op) {
          if (op.op === "inspect") return this.inspect(op);
          if (op.op === "act") return this.act(op);
          if (op.op === "press") return this.press(op);
          if (op.op === "upload") return this.upload(op);
          if (op.op === "watch") return this.watch();
          if (op.op === "unwatch") return this.unwatch();
          if (op.op === "logs") return this.logs(op.kind, op.since);
          if (op.op === "risk") return globalThis.__atcActions.risk(this, op);
          if (op.op === "signature") return globalThis.__atcActions.signature(this);
          if (op.op === "keepalive") return globalThis.__atcActions.keepalive();
          return { ok: false, error: "INVALID_ARGUMENT", message: "unknown page operation" };
        },
        visible(el) {
          if (!el || el.nodeType !== 1 || el.closest("[hidden], [aria-hidden='true']")) return false;
          const style = getComputedStyle(el);
          if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) return false;
          const rect = el.getBoundingClientRect();
          return rect.width > 0 && rect.height > 0;
        },
        role(el) {
          const explicit = el.getAttribute("role");
          if (explicit) return explicit;
          const tag = el.tagName.toLowerCase();
          const type = (el.getAttribute("type") || "").toLowerCase();
          if (tag === "button" || (tag === "input" && ["button", "submit", "reset"].includes(type))) return "button";
          if (tag === "a" && el.hasAttribute("href")) return "link";
          if (tag === "select") return "combobox";
          if (tag === "input" && (type === "checkbox" || type === "radio")) return type;
          if (tag === "textarea" || tag === "input") return "textbox";
          return /^h[1-6]$/.test(tag) ? "heading" : "";
        },
        label(el) {
          const aria = el.getAttribute("aria-label");
          if (aria) return aria.trim();
          const byFor = el.id ? el.getRootNode().querySelector(`label[for="${CSS.escape(el.id)}"]`) : null;
          if (byFor) return (byFor.textContent || "").trim();
          const wrapping = el.closest("label");
          if (!wrapping) return "";
          const clone = wrapping.cloneNode(true);
          for (const control of clone.querySelectorAll("input,select,textarea,button")) control.remove();
          return (clone.textContent || "").trim();
        },
        name(el) {
          const label = this.label(el);
          if (label) return label;
          if (el.tagName === "INPUT" && ["button", "submit", "reset"].includes(el.type)) return el.value.trim();
          return this.text(el);
        },
        text(el) {
          return (el.textContent || "").replace(/\s+/g, " ").trim();
        },
        describe(el) {
          const role = this.role(el);
          const name = JSON.stringify(this.name(el));
          if (this.password(el)) return [`- textbox ${name} [redacted]`];
          if (role === "textbox") return [`- textbox ${name}${el.value ? `: ${JSON.stringify(el.value)}` : ""}`];
          if (role === "combobox" && el.tagName === "SELECT") {
            const options = [...el.options].map((o) => `  - option ${JSON.stringify(o.label || o.value)}${o.selected ? " [selected]" : ""}`);
            return [`- combobox ${name}:`, ...options];
          }
          if (["heading", "button", "link", "checkbox", "radio"].includes(role) && this.name(el)) return [`- ${role} ${name}`];
          return el.children.length === 0 && this.text(el) ? [`- text: ${this.text(el)}`] : [];
        },
        inspect(op) {
          const LIMIT = 100000;
          const requested = Number(op && op.maxChars);
          const limit = Number.isSafeInteger(requested) && requested > 0 ? requested : LIMIT;
          const snapshot = globalThis.__atcSnapshot.inspect(this);
          const aria = snapshot.lines.join("\n");
          if (aria.length > limit) {
            return { ok: false, error: "SNAPSHOT_TOO_LARGE", length: aria.length, limit,
              message: `page snapshot is ${aria.length} characters; the limit is ${limit}. Set ATC_INSPECT_MAX_CHARS to raise it.` };
          }
          return { url: location.href, title: document.title, aria, provenance: "untrusted-page", frames: snapshot.frames, unsupported: snapshot.unsupported };
        },
        elements(root = document) {
          const elements = root && typeof root.querySelectorAll === "function" ? [...root.querySelectorAll("*")] : [];
          for (const el of [...elements]) {
            if (el.shadowRoot) elements.push(...this.elements(el.shadowRoot));
          }
          return elements;
        },
        candidates(target) {
          const matches = this.matchKind(target, this.elements());
          return target.within === undefined ? matches : this.within(matches, target.within);
        },
        matchKind(target, all) {
          if (target.kind === "selector") return all.filter((el) => el.matches(target.selector));
          if (target.kind === "role") return this.matchRole(target, all);
          if (target.kind === "label") return all.filter((el) => /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName) && this.label(el) === target.label);
          if (target.kind === "text") return all.filter((el) => this.text(el) === target.text);
          const attribute = target.kind === "placeholder" ? "placeholder" : "data-testid";
          return all.filter((el) => el.getAttribute(attribute) === target[target.kind]);
        },
        matchRole(target, all) {
          const byRole = all.filter((el) => this.role(el) === target.role);
          if (target.name === undefined) return byRole;
          const exact = byRole.filter((el) => this.name(el) === target.name);
          return exact.length > 0 ? exact : this.nameFallback(byRole, target.name);
        },
        within(matches, text) {
          const needle = text.toLowerCase();
          const containers = this.elements().filter((el) => this.visible(el) && this.text(el).toLowerCase().includes(needle));
          return matches.filter((el) => containers.some((container) => container !== el && container.contains(el)));
        },
        nameFallback(byRole, wanted) {
          const needle = this.normalizeName(wanted);
          if (needle.length < 6) return [];
          return byRole.filter((el) => this.normalizeName(this.name(el)).includes(needle));
        },
        normalizeName(value) {
          return String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, "");
        },
        pick(target, label) {
          const all = this.candidates(target);
          const matches = all.filter((el) => this.visible(el));
          const count = matches.length;
          if (count === 0 && all.length > 0) return { error: "ELEMENT_HIDDEN", message: `${all.length} matching element(s) are hidden`, matched: all.length };
          if (count === 0) return { error: "TARGET_NOT_FOUND", message: `no visible element matches ${label}`, matched: 0 };
          if (target.nth === undefined && count > 1) {
            return { error: "AMBIGUOUS_TARGET", message: `${count} visible elements match ${label}; pass --nth N (0-based)`, matched: count };
          }
          const index = target.nth ?? 0;
          if (index >= count) return { error: "TARGET_NOT_FOUND", message: `nth=${index} is out of range (${count} matched)`, matched: count };
          return { element: matches[index] };
        },
        act(op) {
          const picked = this.pick(op.target, op.label);
          if (!picked.element) return { ok: false, ...picked };
          const el = picked.element;
          if (this.disabled(el)) return { ok: false, error: "ELEMENT_DISABLED", message: `${op.label} is disabled`, matched: 1 };
          if (op.action === "click") el.click();
          if (op.action === "type") this.fill(el, op.value);
          if (op.action === "select") return this.choose(el, op.value, op.label);
          return { ok: true, matched: 1 };
        },
        disabled(el) {
          return el.matches(":disabled") || el.getAttribute("aria-disabled") === "true";
        },
        press(op) {
          return globalThis.__atcActions.press(this, op);
        },
        upload(op) {
          return globalThis.__atcActions.upload(this, op);
        },
        fill(el, value) {
          el.focus();
          el.value = value;
          el.dispatchEvent(new Event("input", { bubbles: true }));
          el.dispatchEvent(new Event("change", { bubbles: true }));
        },
        choose(el, value, label) {
          if (!el || el.tagName !== "SELECT") return { ok: false, error: "ACTION_FAILED", message: `${label} is not a <select>` };
          const options = [...el.options];
          const option = options.find((o) => o.label === value) || options.find((o) => o.value === value);
          if (!option) return { ok: false, error: "TARGET_NOT_FOUND", message: `${label} has no option matching the value`, matched: 0 };
          el.value = option.value;
          el.dispatchEvent(new Event("input", { bubbles: true }));
          el.dispatchEvent(new Event("change", { bubbles: true }));
          return { ok: true, matched: 1 };
        },
        password(el) {
          if (!el || el.tagName !== "INPUT") return false;
          const tokens = (el.getAttribute("autocomplete") || "").toLowerCase().split(/\s+/);
          this.passwords ??= new WeakSet();
          const secret = el.type === "password" || tokens.some((v) => ["current-password", "new-password", "one-time-code"].includes(v) || v.startsWith("cc-"));
          if (secret) this.passwords.add(el);
          return this.passwords.has(el);
        },
        watch() {
          return globalThis.__atcWatch.start(this);
        },
        unwatch() {
          return globalThis.__atcWatch.stop(this);
        },
        logs(kind, since) {
          return this.store[kind === "network" ? "network" : "console"].filter((entry) => entry.seq > since);
        },
      };
