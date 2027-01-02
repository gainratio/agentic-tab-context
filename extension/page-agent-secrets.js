/**
 * Which fields hold a password or a one-time code. What is in such a field stays on the page, also
 * while the page shows it in plain text. A field counts because of its type, its autocomplete value
 * or what it is called; once it counted it always does, whatever the page turns it into. It is a
 * safety net: a field in plain text that nothing names looks like any other.
 */
globalThis.__atcSecrets = {
  AUTOCOMPLETE: /(?:^|\s)(?:current-password|new-password|one-time-code|cc-)/i,
  /** A password in plain text is in one of these, never in a field for an email address or a search. */
  PLAIN: /^(?:text|tel|number|textarea)$/,
  /** What the page's code calls a field, or the custom element that it is a part of. */
  CODE_NAMES: ["id", "name", "type", "formcontrolname", "data-testid"],
  /** Words that only mean this in such a name. */
  IN_CODE: "pass|pw|pwd|psw|mdp|tan|secret",
  /** These count alone, not inside another word: "PIN", but not "shipping". */
  ALONE: "pin|otp|otc|totp|mfa|2fa|tfa|cvv|cvc|csc|sandi|(?<!palabra )clave",
  /** These count anywhere, because many languages join words. The languages are in the order of page-agent-words.js. */
  ANYWHERE: [
    "password|passwd|passphrase|passcode|(?:one time|verification|security|confirmation|authentication|authenticator|auth|log ?in|sign ?in|access|sms|two factor|backup|recovery) code",
    "passwort|kennwort|(?:bestätigungs|sicherheits|einmal|verifizierungs|authentifizierungs|zugangs|anmelde) ?code",
    "mot de passe|code (?:de vérification|de sécurité|de confirmation|de connexion|à usage unique|secret|d'accès)",
    "contraseña|contrasena|código de (?:verificación|seguridad|confirmación|acceso|un solo uso)",
    "senha|palavra passe|código de (?:verificação|segurança|confirmação|acesso|uso único)",
    "codice (?:di verifica|di sicurezza|di conferma|di accesso|monouso)",
    "wachtwoord|(?:verificatie|beveiligings|bevestigings|inlog|toegangs) ?code",
    "hasło|kod (?:weryfikacyjny|bezpieczeństwa|potwierdzający|jednorazowy|sms)",
    "парол|код (?:подтверждения|безопасности|проверки|доступа|из смс|из sms)",
    "код (?:підтвердження|безпеки|перевірки|доступу|з смс|з sms)",
    "şifre|parola(?! chiave)|(?:doğrulama|güvenlik|onay|giriş) kodu",
    "kata laluan|kode (?:verifikasi|keamanan|konfirmasi|akses)|kod (?:pengesahan|keselamatan)",
    "mật khẩu|mã (?:xác minh|xác nhận|xác thực|bảo mật)",
    "पासवर्ड|ओटीपी|(?:सत्यापन|सुरक्षा) कोड",
    "পাসওয়ার্ড|ওটিপি|(?:যাচাইকরণ|নিরাপত্তা) কোড",
    "كلمة (?:المرور|السر)|الرقم السري|رمز (?:التحقق|التأكيد|الأمان|الدخول)",
    "رمز عبور|گذرواژه|کلمه عبور|کد (?:تأیید|تایید|امنیتی)",
    "סיסמה|סיסמא|קוד (?:אימות|אבטחה|גישה)",
    "密码|密碼|口令|验证码|驗證碼|校验码|动态码|動態碼|安全码|安全碼",
    "パスワード|暗証番号|ワンタイム|(?:認証|確認|セキュリティ)コード",
    "비밀번호|패스워드|(?:인증|보안) ?(?:번호|코드)|일회용",
    "รหัสผ่าน|รหัสยืนยัน|รหัสความปลอดภัย",
  ],
  /** Short numbers that are called a code and are no secret. */
  OTHER_CODES: /zip|post|promo|coupon|discount|gift|voucher|referral|country|area|phone|dial|bank|sort|branch|store|product|item|tax/,
  LONGEST_CODE: 8,
  /** Words before one of these belong to another field, and a heading speaks for more than one. */
  OTHERS: "input,select,textarea,h1,h2,h3,h4,h5,h6,[role=heading]",
  /** More letters than this before a field are a text and not its name. */
  LONGEST_NAME: 60,

  has(agent, el) {
    if (!/^(?:INPUT|TEXTAREA)$/.test(el.tagName)) return false;
    const secret = this.dotted(el) || this.AUTOCOMPLETE.test(el.getAttribute("autocomplete")) || (this.PLAIN.test(el.type) && this.named(agent, el));
    if (secret) agent.secrets.add(el);
    return agent.secrets.has(el);
  },
  /** A selector can ask whether a field's `value` starts with an "a". Where the page keeps a secret in its code, that would spell it out. */
  refusal(agent, { selector = "" }) {
    if (!/value|\\/i.test(selector) || !agent.elements().some((el) => el.getAttribute("value") && agent.secret(el))) return undefined;
    return { error: "INVALID_ARGUMENT", message: 'this page holds a password or a code, and a selector with "value" or a backslash in it could be used to guess it; use --role, --label or another selector' };
  },
  /** The person sees dots, whatever is in there. */
  dotted(el) {
    return el.type === "password" || (getComputedStyle(el).webkitTextSecurity ?? "none") !== "none";
  },
  named(agent, el) {
    const inCode = [el, el.getRootNode().host].flatMap((owner) => this.CODE_NAMES.map((name) => owner?.getAttribute(name))).join(" ");
    const code = inCode.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[^\p{L}\p{N}]+/gu, " ").toLowerCase();
    const names = __atcWords.fold(`${code} ${this.said(agent, el)}`);
    return this.alone(this.IN_CODE, code) || this.alone(this.ALONE, names) || this.anywhere(names) || this.shortCode(el, names);
  },
  alone(words, text) {
    return new RegExp(`(?<![\\p{L}\\p{M}])(?:${words})(?![\\p{L}\\p{M}])`, "u").test(text);
  },
  anywhere(text) {
    this.pattern ??= new RegExp(__atcWords.fold(this.ANYWHERE.join("|")), "u");
    return this.pattern.test(text);
  },
  /** One box of a row that takes a digit each, or a field for a few characters that only says "code". */
  shortCode(el, names) {
    const digits = /^(?:numeric|decimal|tel)$/.test(el.inputMode) || /^(?:number|tel)$/.test(el.type);
    if (digits && el.maxLength === 1) return true;
    const few = el.maxLength > 0 && el.maxLength <= this.LONGEST_CODE;
    return (digits || few) && this.alone("code", names) && !this.OTHER_CODES.test(names);
  },
  /** What a person reads at the field: its label, or the words right before it, and the hint inside it. */
  said(agent, el) {
    const label = [agent.label(el), ...agent.labelledBy(el)].filter(Boolean).join(" ");
    return [label || this.wordsBefore(el), el.getAttribute("placeholder"), el.title].join(" ");
  },
  wordsBefore(el) {
    for (let node = el; node && node !== document.body; node = node.parentNode ?? node.host) {
      for (let before = node.previousSibling; before; before = before.previousSibling) {
        if (before.matches?.(this.OTHERS) || before.querySelector?.(this.OTHERS)) return "";
        const words = before.nodeType === Node.COMMENT_NODE ? "" : before.textContent.trim();
        if (words) return words.length > this.LONGEST_NAME ? "" : words;
      }
    }
    return "";
  },
};
