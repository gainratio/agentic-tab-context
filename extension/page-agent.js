/**
 * atc page agent: the single source of in-page logic (inspect, act, console and
 * network capture). The browser extension injects it with chrome.scripting, last of
 * the files in sw/page-files.js. It defines `globalThis.__atcAgent` and is safe to
 * inject repeatedly.
 */
globalThis.__atcWatch.checkUpgrade(globalThis.__atcAgent);
globalThis.__atcAgent =
  globalThis.__atcAgent && globalThis.__atcAgent.version === globalThis.__atcWatch.version
    ? globalThis.__atcAgent
    : {
        version: globalThis.__atcWatch.version,
        store: globalThis.__atcAgent?.store ?? { console: [], network: [], seq: 0, watching: false },
        /** Each element we asked the person about, with the id of that question. */
        asked: new WeakMap(),
        /** Fields that held a password or a code when atc looked at them. */
        secrets: new WeakSet(),
        cap: 500,
        entryByteCap: 4096,
        bufferByteCap: 262144,
        /** Longest name or row text repeated in an answer or a question. */
        longestName: 120,

        /** Every operation and what it takes. Anything else may be what makes a request safe, so it is refused and never ignored. */
        OPS: {
          inspect: { takes: ["maxChars"], run: (agent, op) => agent.inspect(op) },
          act: { takes: ["action", "target", "label", "value"], run: (agent, op, allowed) => agent.act(op, allowed) },
          press: { takes: ["key"], run: (agent, op, allowed) => globalThis.__atcActions.press(agent, op, allowed) },
          upload: { takes: ["target", "label", "files"], run: (agent, op, allowed) => globalThis.__atcActions.upload(agent, op, allowed) },
          logs: { takes: ["kind", "since"], run: (agent, op) => agent.logs(op.kind, op.since) },
          watch: { takes: [], run: (agent) => globalThis.__atcWatch.start(agent) },
          unwatch: { takes: [], run: (agent) => agent.unwatch() },
          unsaved: { takes: [], run: (agent) => globalThis.__atcActions.unsaved(agent) },
          signature: { takes: [], run: (agent) => globalThis.__atcActions.signature(agent) },
          keepalive: { takes: [], run: () => globalThis.__atcActions.keepalive() },
          mask: { takes: ["all"], run: (agent, op) => globalThis.__atcMask.cover(agent, op.all) },
          unmask: { takes: [], run: () => globalThis.__atcMask.uncover() },
        },
        ACTIONS: ["click", "type", "select"],

        /** `allowed` is the id of the question the person said yes to. It never comes from `op`, which others can write. */
        run(op, allowed) {
          const unknown = this.unknownIn(op);
          if (unknown !== undefined) {
            return { ok: false, error: "INVALID_ARGUMENT", message: `this version of Tab Context doesn't know ${JSON.stringify(unknown)}, so nothing was done; ask the person to update the extension` };
          }
          return this.OPS[op.op].run(this, op, allowed);
        },
        /** The first thing in a request that only a newer atc can have sent. */
        unknownIn({ op, ...fields }) {
          if (!Object.hasOwn(this.OPS, op)) return String(op);
          const { action, target } = fields;
          if (action !== undefined && !this.ACTIONS.includes(action)) return String(action);
          return Object.keys(fields).find((field) => !this.OPS[op].takes.includes(field)) ?? (target && globalThis.__atcMatch.unknownIn(target));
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
        labelledBy(el) {
          const ids = (el.getAttribute("aria-labelledby") ?? "").split(/\s+/);
          return ids.map((id) => el.getRootNode().getElementById?.(id)?.textContent);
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
          if (this.secret(el)) return [`- textbox ${JSON.stringify(this.label(el))} [redacted]`];
          const name = JSON.stringify(this.name(el));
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
        /** The element that really has the focus, also inside a shadow root. */
        focused() {
          let el = document.activeElement ?? document.body;
          while (el.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
          return el;
        },
        /** What a control is called on the page. Never what somebody typed into it. */
        control(el) {
          const typed = globalThis.__atcRisk.takesText(el);
          const name = (typed ? this.label(el) || el.getAttribute("placeholder") : this.name(el)) || el.title;
          const row = globalThis.__atcRows.textOf(el, name);
          return { role: this.role(el) || el.tagName.toLowerCase(), name: this.clip(name), ...(row && { row: this.clip(row) }) };
        },
        clip(text) {
          return text.length > this.longestName ? `${text.slice(0, this.longestName)}…` : text;
        },
        act(op, allowed) {
          const picked = globalThis.__atcMatch.pick(this, op.target, op.label);
          if (!picked.element) return { ok: false, ...picked };
          const el = picked.element;
          if (this.disabled(el)) return { ok: false, error: "ELEMENT_DISABLED", message: `${op.label} is disabled`, matched: 1 };
          if (op.action === "type" && !this.takesTyping(el)) return { ok: false, error: "ACTION_FAILED", message: `${op.label} doesn't take text; use atc click, select or upload` };
          const held = globalThis.__atcRisk.hold(this, op, el, allowed);
          if (held) return held;
          const control = this.control(el); // Now, because the action may change the page.
          if (op.action === "click") el.click();
          if (op.action === "type") this.fill(el, op.value);
          if (op.action === "select") return { control, ...this.choose(el, op.value, op.label) };
          return { ok: true, matched: 1, control };
        },
        disabled(el) {
          return el.matches(":disabled") || el.getAttribute("aria-disabled") === "true";
        },
        /** Anything else would change what it is: a button gets another name, and a list another choice, without a question. */
        takesTyping(el) {
          return globalThis.__atcRisk.takesText(el) || /^(?:range|color)$/.test(el.type);
        },
        fill(el, value) {
          el.focus();
          el.value = value;
          el.dispatchEvent(new Event("input", { bubbles: true }));
          el.dispatchEvent(new Event("change", { bubbles: true }));
        },
        choose(el, value, label) {
          if (!el || el.tagName !== "SELECT") return { ok: false, error: "ACTION_FAILED", message: `${label} is not a <select>` };
          const option = this.option(el, value);
          if (!option) return { ok: false, error: "TARGET_NOT_FOUND", message: `${label} has no option matching the value`, matched: 0 };
          el.value = option.value;
          el.dispatchEvent(new Event("input", { bubbles: true }));
          el.dispatchEvent(new Event("change", { bubbles: true }));
          return { ok: true, matched: 1 };
        },
        option(el, value) {
          const options = [...(el.options ?? [])];
          return options.find((o) => o.label === value) || options.find((o) => o.value === value);
        },
        secret(el) {
          return globalThis.__atcSecrets.has(this, el);
        },
        unwatch() {
          return globalThis.__atcWatch.stop(this);
        },
        logs(kind, since) {
          return this.store[kind === "network" ? "network" : "console"].filter((entry) => entry.seq > since);
        },
      };
