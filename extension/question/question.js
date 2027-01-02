/**
 * The box that asks the person before a risky action. The popup and the side panel both load it.
 * Names, rows and titles come from the website, so they are only ever set as text.
 */
globalThis.ATCQuestion = {
  /** The box can open under a click or a key that was meant for the page. Until then only "no" works. */
  ALLOW_AFTER_MS: 500,
  WHY: {
    delete: "This can remove something for good.",
    pay: "This can cost money.",
    payment: "This page takes payments, so this can cost money.",
    send: "This can send, publish or agree to something in your name.",
    account: "This can change your account or your sign-in.",
    form: "This sends a form.",
    secret: "This uses a password or a code.",
    upload: "The website gets a copy of the file.",
    unsaved: "Something typed on the page isn't saved and would be lost.",
    warning: "The website itself asks for a confirmation here.",
    key: "It isn't clear what this key does here.",
  },
  box: null,
  shown: null,
  allowTimer: undefined,

  /** `onAnswered` runs when the person has answered and nothing else waits. */
  start(onAnswered = () => undefined) {
    this.onAnswered = onAnswered;
    chrome.runtime.onMessage?.addListener((message) => {
      if (message?.type === "atc:question-changed") void this.refresh();
    });
    void this.refresh();
  },
  async refresh() {
    const question = await chrome.runtime.sendMessage({ type: "atc:question" }).catch(() => null);
    if (question?.id === this.shown?.id) return;
    this.box?.remove();
    this.shown = question?.id === undefined ? null : question;
    document.body.classList.toggle("asking", this.shown !== null);
    if (this.shown !== null) this.show(this.shown);
  },
  show(question) {
    const allow = this.button("Allow once", "allow", true);
    this.box = this.element("dialog", "question", this.title(question), this.facts(question), this.element("p", "question-why", this.WHY[question.why]),
      this.element("div", "question-actions", this.button("Don't allow", "decline", false), allow),
      this.element("p", "question-note", "No answer within a minute counts as no."));
    this.box.setAttribute("role", "alertdialog");
    this.box.setAttribute("aria-labelledby", "question-title");
    this.box.tabIndex = -1;
    this.box.addEventListener("cancel", () => this.answer(false));
    document.body.append(this.box);
    this.box.showModal();
    this.box.focus();
    clearTimeout(this.allowTimer);
    this.allowTimer = setTimeout(() => { allow.disabled = false; }, this.ALLOW_AFTER_MS);
  },
  /** "Your assistant wants to click “Delete”". */
  title(question) {
    const name = this.quoted(question.control?.name);
    const parts = {
      click: () => ["click ", name],
      type: () => ["type into ", name],
      select: () => ["choose ", this.quoted(question.choice), " in ", name],
      press: () => [`press ${question.key === " " ? "Space" : question.key} on `, name],
      upload: () => ["give ", this.quoted(question.file), " to ", name],
      leave: () => (question.to === undefined ? ["leave this page"] : ["open ", this.element("bdi", "", question.to)]),
    }[question.action]();
    const heading = this.element("h2", "question-title", "Your assistant wants to ", ...parts);
    heading.id = "question-title";
    return heading;
  },
  quoted(name) {
    return name ? this.element("bdi", "", `“${name}”`) : "something without a name";
  },
  facts(question) {
    const facts = { "In the row": question.control?.row, "On the page": question.title, Website: new URL(question.url).host };
    const known = Object.entries(facts).filter(([, value]) => value);
    return this.element("dl", "question-facts", ...known.flatMap(([label, value]) => [this.element("dt", "", label), this.element("dd", "", this.element("bdi", "", value))]));
  },
  button(text, className, allow) {
    const button = this.element("button", className, text);
    button.type = "button";
    button.disabled = allow;
    button.addEventListener("click", (event) => { if (event.isTrusted) this.answer(allow); });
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
