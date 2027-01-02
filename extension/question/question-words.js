/** The words of the question before a risky action: for the extension's own box, and for the browser's dialog in windows that atc opened. */
globalThis.ATCQuestionWords = {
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
  UNANSWERED: "No answer within a minute counts as no.",

  /** "Your assistant wants to click “Delete”", in parts. What comes from the website is a `{ page }` of its own. */
  title(question) {
    const name = this.quoted(question.control?.name);
    const parts = {
      click: () => ["click ", name],
      type: () => ["type into ", name],
      select: () => ["choose ", this.quoted(question.choice), " in ", name],
      press: () => [`press ${question.key === " " ? "Space" : question.key}`, ...(question.control ? [" on ", name] : [])],
      upload: () => ["give ", this.quoted(question.file), " to ", name],
      leave: () => (question.to === undefined ? [question.why === "form" ? "load this page again" : "leave this page"] : ["open ", { page: question.to }]),
    }[question.action]();
    return ["Your assistant wants to ", ...parts];
  },
  quoted(name) {
    return name ? { page: `“${name}”` } : "something without a name";
  },
  facts(question) {
    return { "In the row": question.control?.row, "On the page": question.title, Website: new URL(question.url).host };
  },
  /** All of it as plain text, for a dialog that can show nothing else. */
  text(question) {
    const title = this.title(question).map((part) => (part.page === undefined ? part : this.setApart(part.page))).join("");
    const facts = Object.entries(this.facts(question)).filter(([, value]) => value).map(([label, value]) => `${label}: ${this.setApart(value)}`);
    return [`Agentic Tab Context: ${title}`, facts.join("\n"), this.WHY[question.why], `OK allows it once. ${this.UNANSWERED}`].join("\n\n");
  },
  /** Text from the website stays in its place: it can't start a new line, or turn our words around. */
  setApart(text) {
    return `\u2068${text.replace(/[\p{Cc}\u2028\u2029\u202a-\u202e\u2066-\u2069]+/gu, " ")}\u2069`;
  },
};
