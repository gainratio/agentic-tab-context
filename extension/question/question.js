/**
 * The box that asks the person before a risky action, in the popup and the side panel. The popup
 * also asks with it before it shares a sensitive site.
 * Names, rows and titles come from the website, so they are only ever set as text.
 */
globalThis.ATCQuestion = {
  /** The box can open under a click or a key that was meant for the page. Until then only "no" works. */
  ALLOW_AFTER_MS: 500,
  box: null,
  shown: null,
  allowTimer: undefined,

  /**
   * `alone` is for the popup: the box takes the place of the page there, and the popup gets as tall
   * as the box. `onAnswered` runs when the person has answered and nothing else waits.
   */
  start({ alone = false, onAnswered = () => undefined } = {}) {
    Object.assign(this, { alone, onAnswered });
    chrome.runtime.onMessage?.addListener((message) => {
      if (message?.type === "atc:question-changed") void this.refresh();
    });
    void this.refresh();
  },
  async refresh() {
    const question = await chrome.runtime.sendMessage({ type: "atc:question" }).catch(() => null);
    if (question?.id === this.shown?.id) return;
    this.close();
    this.shown = question?.id === undefined ? null : question;
    if (this.shown !== null) this.show(this.shown);
  },
  show(question) {
    const words = ATCQuestionWords;
    const box = { title: words.title(question), facts: words.facts(question), why: words.WHY[question.why], no: "Don't allow", yes: "Allow once", note: words.UNANSWERED };
    this.open(box, (allow) => void this.answer(allow));
  },
  /** The same words as in the side panel's own box. */
  shareSensitive(host, category, share) {
    const why = "Your assistant will be able to read it and act on it until you stop sharing. Only continue if you mean to share this tab.";
    this.open({ title: ["Share this sensitive tab?"], facts: { Website: host, Kind: category }, why, no: "Keep locked", yes: "Share sensitive tab", note: "" }, (yes) => {
      this.close();
      if (yes) share();
    });
  },
  /** One question with two answers. `done` hears true only from a real click on "yes", and false for everything else. */
  open({ title, facts, why, no, yes, note }, done) {
    this.close();
    const allow = this.button(yes, "allow", () => done(true));
    allow.disabled = true;
    const actions = this.element("div", "question-actions", this.button(no, "decline", () => done(false)), allow);
    this.box = this.element("dialog", "question", this.heading(title), this.facts(facts), this.element("p", "question-why", why), actions, this.element("p", "question-note", note));
    this.box.setAttribute("role", "alertdialog");
    this.box.setAttribute("aria-labelledby", "question-title");
    this.box.tabIndex = -1;
    this.box.addEventListener("cancel", () => done(false));
    this.reveal(allow);
  },
  reveal(allow) {
    document.body.append(this.box);
    document.body.classList.add("asking");
    if (this.alone) this.box.show(); // A modal box is no part of the page, and the popup would be 25 pixels tall.
    else this.box.showModal();
    this.box.focus();
    this.allowTimer = setTimeout(() => { allow.disabled = false; }, this.ALLOW_AFTER_MS);
  },
  close() {
    clearTimeout(this.allowTimer);
    this.box?.remove();
    this.box = null;
    document.body.classList.remove("asking");
  },
  heading(title) {
    const parts = title.map((part) => (part.page === undefined ? part : this.element("bdi", "", part.page)));
    const heading = this.element("h2", "question-title", ...parts);
    heading.id = "question-title";
    return heading;
  },
  facts(facts) {
    const known = Object.entries(facts).filter(([, value]) => value);
    return this.element("dl", "question-facts", ...known.flatMap(([label, value]) => [this.element("dt", "", label), this.element("dd", "", this.element("bdi", "", value))]));
  },
  button(text, className, onClick) {
    const button = this.element("button", className, text);
    button.type = "button";
    button.addEventListener("click", (event) => { if (event.isTrusted) onClick(); });
    return button;
  },
  async answer(allow) {
    await chrome.runtime.sendMessage({ type: "atc:answer", id: this.shown.id, allow });
    await this.refresh();
    if (this.shown === null) this.onAnswered();
  },
  element(tag, className, ...children) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    node.append(...children);
    return node;
  },
};
