/**
 * Passwords and one-time codes stay on the page, also while the page shows them in plain text: when
 * atc reads it, in a screenshot, and before anything is typed into such a field.
 */
import { readFileSync } from "node:fs";
import { type Browser, type Page, chromium } from "playwright-core";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { actOp, pageExpression } from "../../src/drivers/page-agent.js";
import { resolveExecutable } from "../../src/drivers/playwright/executables.js";
import type { Atc } from "../helpers/cli.js";
import type { World } from "../helpers/extension-world.js";
import { type FixtureServer, startFixtureServer } from "../helpers/fixture-server.js";
import { type BothRoutes, ROUTES, openBothRoutes } from "../helpers/routes.js";

let fixtures: FixtureServer;
beforeAll(async () => { fixtures = await startFixtureServer(); });
afterAll(() => fixtures.close());

describe("a field that shows its text", () => {
  const TYPED = "tr0ub4dor";
  let browser: Browser;
  let page: Page;

  beforeAll(async () => {
    const executablePath = resolveExecutable("chromium", process.env.ATC_CHROMIUM_PATH);
    browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });
    page = await browser.newPage();
  });
  afterAll(() => browser.close());

  const field = (attributes = ""): string => `<input value="${TYPED}" ${attributes}>`;
  const read = async (html: string): Promise<string> => {
    await page.setContent(html);
    return (JSON.parse(await page.evaluate(pageExpression({ op: "inspect" }))) as { aria: string }).aria;
  };

  it.each([
    'autocomplete="current-password"', 'autocomplete="section-login one-time-code"', 'autocomplete="cc-csc"',
    'name="password"', 'id="user_pass"', 'name="loginPwd"', 'name="session[password]"', 'formcontrolname="password"', 'name="client_secret"',
    'id="otp-3"', 'name="totpPin"', 'name="app_2fa"', 'name="verificationCode"', 'id="sms_code"', 'name="cvc"',
    'name="code" inputmode="numeric"', 'name="code" maxlength="6"', 'aria-label="Enter the 6-digit code" type="tel"', 'aria-label="Digit 1 of 6" inputmode="numeric" maxlength="1"',
    'style="-webkit-text-security: disc"',
  ])("is a secret because of %s", async (attributes) => {
    const aria = await read(field(attributes));
    expect(aria).not.toContain(TYPED);
    expect(aria).toContain("[redacted]");
  });

  it.each([
    "Password", "Your PIN", "Verification code", "Passwort", "Sicherheitscode", "Mot de passe", "Code à usage unique", "Contraseña", "Clave", "Código de verificación",
    "Senha", "Codice di verifica", "Wachtwoord", "Verificatiecode", "Hasło", "Kod jednorazowy", "Пароль", "Код из СМС", "Код підтвердження", "ŞİFRE", "Doğrulama kodu",
    "Kata sandi", "Kode verifikasi", "Mật khẩu", "Mã xác nhận", "पासवर्ड", "ओटीपी", "পাসওয়ার্ড", "كلمة المرور", "رمز التحقق", "رمز عبور", "סיסמה", "קוד אימות",
    "密码", "驗證碼", "パスワード", "認証コード", "비밀번호", "인증번호", "รหัสผ่าน", "รหัสยืนยัน",
  ])("is a secret because it is called %s", async (label) => {
    expect(await read(field(`aria-label="${label}"`))).not.toContain(TYPED);
  });

  it.each([
    ["a label around it", `<label>Password ${field()}</label>`],
    ["a label that names it", `<label for="f">Password</label>${field('id="f"')}`],
    ["a label beside it that doesn't name it", `<label>Password <b>*</b></label><!-- a comment -->${field()}`],
    ["text in the box before it", `<div><div>Password</div><div>${field()}</div></div>`],
    ["the text it points to", `<h2 id="t">Password</h2><p>Eight letters or more</p>${field('aria-labelledby="t"')}`],
    ["a placeholder", field('placeholder="Password"')],
    ["a label beside it, whatever its placeholder says", `<label>Password</label>${field('placeholder="At least 8 characters"')}`],
    ["a label in a row with the button that hides it", `<div><label>Password</label><button>Hide</button></div>${field()}`],
    ["the element it is a part of", `<x-field type="password"><template shadowrootmode="open">${field()}</template></x-field>`],
    ["a label on a larger field", `<label>Passphrase <textarea>${TYPED}</textarea></label>`],
  ])("gets its name from %s", async (_what, html) => {
    expect(await read(html)).not.toContain(TYPED);
  });

  it.each([
    ["a ZIP code", field('name="zip_code" inputmode="numeric" maxlength="5"')],
    ["a promo code", field('aria-label="Promo code" inputmode="numeric"')],
    ["a country code", field('name="countryCode" type="tel"')],
    ["a passenger's passport", field('name="passport" aria-label="Passenger"')],
    ["words that only contain a short one", field('name="shipping" aria-label="Opinion"')],
    ["a keyword", field('aria-label="Palabra clave"')],
    ["an address below a sentence about passwords", `<p>Sign in with your email and your password.</p><div>Email</div>${field()}`],
    ["a field without a name, next to a password", `<label>Password</label><input type="password">${field()}`],
    ["the address on a page about a lost password", `<h1>Forgot your password?</h1>${field('placeholder="Email"')}`],
    ["an email field, whatever it is called", field('type="email" name="password_reset"')],
    ["a search", field('type="search" placeholder="Search passwords"')],
  ])("is no secret when it is %s", async (_what, html) => {
    expect(await read(html)).toContain(TYPED);
  });

  it("stays a secret after the page turns it into something else", async () => {
    await read(field('type="password"'));
    await page.evaluate(() => { document.querySelector("input")!.type = "text"; });
    expect(JSON.parse(await page.evaluate(pageExpression({ op: "inspect" })))).toMatchObject({ aria: '- textbox "" [redacted]' });
  });

  it("isn't there, so a selector may ask for a value", async () => {
    await page.setContent('<input type="radio" value="small"><input type="radio" value="large"><input type="password">');
    const large = actOp("click", { kind: "selector", selector: '[value="large"]' });
    expect(JSON.parse(await page.evaluate(pageExpression(large)))).toMatchObject({ ok: true, control: { role: "radio" } });
  });

  it("leaves the button that shows a password readable", async () => {
    expect(await read('<label><input type="checkbox"> Show password</label><button>Show password</button>')).toBe('- checkbox "Show password"\n- button "Show password"');
  });
});

describe("a sign-in page that shows its password", () => {
  const SECRETS = /shown-password|dotted-password|482913|shadow-password|dialog-password/;
  const COVERED = "#111111";
  const SHOWN = "#008000";
  /** The same page three times: itself, then inside a frame from another site, then in one from its own. */
  const LEFT = { page: 200, otherSite: 505, sameSite: 805 } as const;
  const TOP = { email: 35, password: 75, dots: 115, code: 155, shadow: 195, canvas: 235, dialog: 275 } as const;

  let other: FixtureServer;
  let routes: BothRoutes;
  let world: World;
  let url: string;

  beforeAll(async () => {
    other = await startFixtureServer();
    url = `${fixtures.baseUrl}/login.html?frame=${other.baseUrl}/login.html&frame=login.html`;
    routes = await openBothRoutes(url);
    world = routes.world;
  });
  afterAll(async () => {
    await routes?.close();
    await other?.close();
  });

  /** What the picture shows in the middle of each field. */
  async function picture(atc: Atc, ...flags: string[]): Promise<Record<string, Record<string, string>>> {
    const { json } = await atc("screenshot", ...flags);
    expect(json).toMatchObject({ ok: true });
    const colours = await world.context.pages()[0]!.evaluate(async ({ png, left, top }) => {
      const image = Object.assign(new Image(), { src: `data:image/png;base64,${png}` });
      await image.decode();
      const pen = Object.assign(document.createElement("canvas"), { width: image.width, height: image.height }).getContext("2d")!;
      pen.drawImage(image, 0, 0);
      const colour = (x: number, y: number): string => `#${[...pen.getImageData(x, y, 1, 1).data.slice(0, 3)].map((part) => part.toString(16).padStart(2, "0")).join("")}`;
      const column = (x: number): Record<string, string> => Object.fromEntries(Object.entries(top).map(([name, y]) => [name, colour(x, y)]));
      return Object.fromEntries(Object.entries(left).map(([name, x]) => [name, column(x)]));
    }, { png: readFileSync(String(json.path)).toString("base64"), left: LEFT, top: TOP });
    return colours as Record<string, Record<string, string>>;
  }

  describe.each(ROUTES)("in %s", (route) => {
    const atc: Atc = (...args) => routes.atc[route](...args);
    beforeEach(async () => { expect((await atc("goto", url)).json).toMatchObject({ ok: true }); });

    it("is read without its secrets", async () => {
      const aria = String((await atc("inspect")).json.aria);
      expect(aria).toContain('- textbox "Email": "ada@example.test"');
      expect(aria).toContain('- textbox "Password" [redacted]');
      expect(aria).not.toMatch(SECRETS);
    });

    it.each([
      ["its value", (start: string) => `[value^="${start}"]`],
      ["its value, written in another way", (start: string) => `[\\76 alue^="${start}"]`],
      ["the page around it", (start: string) => `body:has([value^="${start}"])`],
      ["something that isn't CSS", (start: string) => `//input[@*[starts-with(., "${start}")]]`],
      ["something else behind some CSS", (start: string) => `body >> xpath=//input[@*[starts-with(., "${start}")]]`],
    ])("doesn't give a secret away, letter by letter, to a selector that asks for %s", async (_what, asking) => {
      const [right, wrong] = [await atc("click", "--selector", asking("dotted-p")), await atc("click", "--selector", asking("x"))];
      expect(right.json.ok).toBe(false);
      expect(right.json.error).toBe(wrong.json.error);
    });

    it("has all of its secrets covered in a screenshot, and everything that atc can't look into", async () => {
      const own = { email: SHOWN, password: COVERED, dots: COVERED, code: COVERED, shadow: COVERED, canvas: COVERED, dialog: COVERED };
      const unreadable = Object.fromEntries(Object.keys(TOP).map((name) => [name, COVERED]));
      expect(await picture(atc)).toEqual({ page: own, otherSite: unreadable, sameSite: own });
    });

    it("keeps passwords and codes in plain text covered with --no-redact as well", async () => {
      const column = { email: SHOWN, password: COVERED, dots: SHOWN, code: COVERED, shadow: COVERED, canvas: SHOWN, dialog: COVERED };
      expect(await picture(atc, "--no-redact")).toEqual({ page: column, otherSite: column, sameSite: column });
    });
  });

  it("gives a picture of the browser's own page when the site can't be reached", async () => {
    const gone = await startFixtureServer();
    await gone.close();
    await world.atc("goto", gone.baseUrl);
    expect((await world.atc("screenshot")).json).toMatchObject({ ok: true });
  });

  it("isn't typed into before the person says yes", async () => {
    await world.atc("goto", url);
    const typing = world.atc("type", "--label", "Password", "--value", "something-else");
    const box = await world.person.asked();
    expect(await box.text()).toContain("This uses a password or a code.");
    await box.click("Don't allow");
    expect((await typing).json).toMatchObject({ ok: false, error: "NOT_APPROVED" });
  });
});
