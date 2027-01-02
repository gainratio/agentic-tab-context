/**
 * Which actions wait for the person's yes. What the page's code says comes first, because it is the
 * same in every language; the words on the button come after. It is a safety net, not a guarantee:
 * a page can give a harmless name to a button that isn't harmless.
 */
globalThis.__atcRisk = {
  BUTTONS: "button,input[type=button],input[type=submit],input[type=reset],input[type=image],[role=button],[role=menuitem]",
  OTHER_CONTROLS: "a[href],label,summary,input,select,textarea,[role=link],[role=option],[role=tab],[role=checkbox],[role=radio],[role=switch]",
  /** These open, pick or show something and can be clicked back. */
  SWITCHES: "[role=tab],[role=checkbox],[role=radio],[role=switch],[aria-haspopup],[aria-expanded],[aria-pressed]",
  /** Boxes that open in front of a page. */
  BOXES: "dialog,[role=dialog],[role=alertdialog],[aria-modal=true]",
  /** A link, or a plain box, with more words than this is a headline and not a button. */
  LONGEST_LABEL: 8,
  DANGER_CLASS: /(?:^|[\s_-])(?:danger|destructive|delete|remove|trash)(?:$|[\s_-])/i,
  PAYMENT_PATH: /\/(?:checkout|payments?|pay)(?:\/|$)/i,
  /** Companies that take the payment themselves: any button on their pages can cost money. */
  PAYMENT_SITES: [
    "checkout.stripe.com", "buy.stripe.com", "billing.stripe.com", "js.stripe.com", "hooks.stripe.com", "paypal.com", "adyen.com", "braintreegateway.com",
    "squareup.com", "square.link", "klarna.com", "afterpay.com", "worldpay.com", "checkout.com", "authorize.net", "cybersource.com", "paddle.com",
    "shop.app", "shopifycs.com", "mollie.com", "sumup.com", "razorpay.com", "payu.com", "payu.in", "paytm.com", "phonepe.com", "mercadopago.com",
    "mercadopago.com.br", "mercadopago.com.ar", "mercadopago.com.mx", "pagseguro.uol.com.br", "przelewy24.pl", "yookassa.ru", "iyzipay.com", "alipay.com",
    "pay.weixin.qq.com", "tosspayments.com", "omise.co", "midtrans.com", "pay.google.com", "pay.amazon.com",
  ],

  /**
   * Hold a risky action: the question for the person, or nothing when it may go ahead. `allowed` is
   * the id of the question they said yes to. It counts once, and only while that question is still right.
   */
  hold(agent, op, el, allowed) {
    const question = this.question(agent, op, el);
    if (question === undefined) return undefined;
    const id = JSON.stringify(question);
    const approved = allowed === id && agent.asked.get(el) === id;
    if (approved) agent.asked.delete(el);
    else agent.asked.set(el, id);
    return approved ? undefined : { question: { ...question, id } };
  },
  question(agent, op, el) {
    const why = this.why(agent, op, el);
    return why && { action: op.op === "act" ? op.action : op.op, why, url: location.href, control: op.op === "leave" || el === document.body ? undefined : agent.control(el), ...this.details(op) };
  },
  details(op) {
    if (op.op === "leave") return { to: op.to };
    if (op.op === "press") return { key: op.key };
    if (op.op === "upload") return { file: op.files.map((file) => file.name).join(", ") };
    return op.action === "select" ? { choice: op.value } : {};
  },
  why(agent, op, el) {
    if (op.op === "leave") return op.sendsForm ? "form" : __atcWords.kindOfAddress(op.to) ?? (__atcActions.unsaved(agent).fields > 0 ? "unsaved" : undefined);
    if (op.op === "upload") return "upload";
    if (op.op === "press") return this.press(agent, op.key, el);
    if (op.action === "type") return agent.secret(el) ? "secret" : undefined;
    return op.action === "select" ? this.choice(agent.option(el, op.value)) : this.click(agent, el);
  },
  choice(option) {
    return option && (__atcWords.kindOf(option.label) ?? __atcWords.kindOfName(option.value));
  },
  click(agent, el) {
    const control = this.activated(el);
    if (this.takesText(control)) return undefined;
    if (control.matches("input[type=file]")) return "upload";
    const form = control.form ?? control.closest("form");
    const button = control.matches(this.BUTTONS) && !control.matches(this.SWITCHES);
    return this.request(control, form) ?? this.said(agent, control) ?? this.coded(control, button) ?? (button ? this.place(agent, control, form) : undefined);
  },
  /** The control that a click here really works: the button around an icon, the field behind a label. */
  activated(el) {
    const control = el.closest(`${this.BUTTONS},${this.OTHER_CONTROLS}`) ?? el;
    return control.tagName === "LABEL" && control.control ? control.control : control;
  },
  /** In a window that atc opened, the browser clicks in the middle of an element. This is the control that is there, or else the element. */
  hit(el) {
    const { left, right, top, bottom } = el.getClientRects()[0];
    const middle = (from, to, end) => (Math.max(from, 0) + Math.min(to, end)) / 2;
    const path = [...__atcRows.up(this.onTop(middle(left, right, innerWidth), middle(top, bottom, innerHeight)))];
    const control = path.slice(0, Math.max(path.indexOf(el), 0)).find((node) => node.matches(`${this.BUTTONS},${this.OTHER_CONTROLS}`));
    return control ? this.hit(control) : el;
  },
  /** What is on top at a point, also inside a shadow root. */
  onTop(x, y, root = document) {
    const el = root.elementFromPoint(x, y);
    const inside = el?.shadowRoot && el !== root.host ? this.onTop(x, y, el.shadowRoot) : null;
    return inside ?? el;
  },
  takesText(el) {
    if (el.isContentEditable || el.tagName === "TEXTAREA") return true;
    return el.tagName === "INPUT" && !/^(?:button|submit|reset|image|checkbox|radio|file|range|color)$/.test(el.type);
  },
  /** What the request itself does, whatever the button is called. */
  request(control, form) {
    const deletes = "[data-method=delete i],[data-turbo-method=delete i],[hx-delete],[data-hx-delete]";
    if (control.closest(deletes) || form?.querySelector("input[name=_method][value=delete i]")) return "delete";
    const address = control.hasAttribute("formaction") ? control.formAction : control.href;
    return typeof address === "string" ? __atcWords.kindOfAddress(address) : undefined;
  },
  said(agent, control) {
    const inside = [...control.querySelectorAll("[alt],[aria-label],[title]")].flatMap((node) => ["alt", "aria-label", "title"].map((name) => node.getAttribute(name)));
    const shown = [agent.name(control), agent.text(control), control.title, ...inside, ...agent.labelledBy(control), control.getRootNode().host?.textContent];
    const longest = control.matches(this.BUTTONS) ? Infinity : this.LONGEST_LABEL;
    return __atcWords.kindOf(shown.filter((text) => text && text.trim().split(/\s+/).length <= longest).join(" · "));
  },
  /** The names that the page's developers gave the control and its icon. */
  coded(control, button) {
    const icons = control.matches(`${this.BUTTONS},a`) ? [...control.querySelectorAll("[class],[data-icon]")] : [];
    const classes = [control, ...icons].map((node) => `${node.getAttribute("class")} ${node.getAttribute("data-icon")}`).join(" ");
    if (this.DANGER_CLASS.test(classes.replace(/([a-z\d])([A-Z])/g, "$1 $2"))) return "delete";
    const names = ["id", "name", "value", "data-testid", "data-test", "data-action"].map((name) => control.getAttribute(name) ?? "");
    return button ? names.map((name) => __atcWords.kindOfName(name)).find(Boolean) : undefined;
  },
  /** Where the button is: a page or form that takes money or secrets, or the site's own warning. */
  place(agent, control, form) {
    const fields = [...(form?.elements ?? [])];
    if (this.takesPayment(agent)) return "payment";
    if (fields.some((field) => agent.secret(field))) return "secret";
    if (this.siteWarns(agent, control)) return "warning";
    if (form && control.type === "reset") return fields.some((field) => __atcActions.fieldDirty(field)) ? "unsaved" : undefined;
    return form && ["submit", "image"].includes(control.type) && !this.searches(form, fields) ? "form" : undefined;
  },
  takesPayment(agent) {
    if (this.isPaymentSite(location.href) || this.PAYMENT_PATH.test(location.pathname)) return true;
    return agent.elements().some((el) => (/(?:^|\s)cc-/.test(el.getAttribute("autocomplete")) || this.isPaymentFrame(el)) && agent.visible(el));
  },
  isPaymentFrame(el) {
    return el.tagName === "IFRAME" && (/(?:^|[\s;])payment\b/.test(el.allow) || this.isPaymentSite(el.src));
  },
  isPaymentSite(url) {
    const host = /^https?:\/\/([^/:?#]+)/.exec(url)?.[1] ?? "";
    return this.PAYMENT_SITES.some((site) => host === site || host.endsWith(`.${site}`));
  },
  /** The site asks "are you sure?" before this button works, or this is the box that asks. */
  siteWarns(agent, control) {
    if (control.closest("[data-confirm],[data-turbo-confirm],[hx-confirm],[data-hx-confirm],[role=alertdialog]")) return true;
    const box = control.closest(this.BOXES);
    return box !== null && __atcWords.kindOf(agent.text(box)) !== undefined;
  },
  /** A search changes nothing: a form that says it is one, or a single text field that opens an address. */
  searches(form, fields) {
    if (form.closest("[role=search],search")) return true;
    const [only, ...more] = fields.filter((field) => !field.matches(`fieldset,output,input[type=hidden],${this.BUTTONS}`));
    if (only === undefined || more.length > 0) return false;
    return only.type === "search" || (only.type === "text" && form.getAttribute("method")?.toLowerCase() === "get");
  },
  /** A key acts on whatever has the focus. Without a field or a button there, the page itself may delete what is picked, or take Enter as a yes. */
  press(agent, key, el) {
    if (key === "Delete" || key === "Backspace") return this.takesText(el) ? undefined : "key";
    if (key !== "Enter" && key !== " ") return undefined;
    if (el.tagName === "IFRAME") return "key";
    if (this.takesText(el)) return key === "Enter" ? this.enter(agent, el) : undefined;
    if (!el.closest(`${this.BUTTONS},${this.OTHER_CONTROLS}`) && this.warningOpen(agent)) return "warning";
    return el === document.body ? undefined : this.click(agent, el);
  },
  warningOpen(agent) {
    return agent.elements().some((el) => el.matches(this.BOXES) && agent.visible(el) && this.siteWarns(agent, el));
  },
  /** Enter in a field works the form's first submit button, picks from an open list, or sends a message. */
  enter(agent, el) {
    if (el.matches("[aria-expanded=true]")) return undefined;
    if (!el.form) return el.closest("[role=search],search,[type=search],[role=searchbox]") ? undefined : "key";
    const fields = [...el.form.elements];
    const button = fields.find((field) => field.type === "submit");
    if (button) return this.click(agent, button);
    return this.searches(el.form, fields) ? undefined : "form";
  },
};
