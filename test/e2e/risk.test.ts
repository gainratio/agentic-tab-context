/**
 * Which actions wait for the person. Each case is one small page in a real browser, run through the
 * same in-page code that the extension uses.
 */
import { type Browser, type Page, chromium } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Target } from "../../src/contracts/types.js";
import { type PageOp, actOp, pageExpression } from "../../src/drivers/page-agent.js";
import { resolveExecutable } from "../../src/drivers/playwright/executables.js";

let browser: Browser;
let page: Page;

beforeAll(async () => {
  const executablePath = resolveExecutable("chromium", process.env.ATC_CHROMIUM_PATH);
  browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });
  page = await browser.newPage();
});

afterAll(async () => { await browser.close(); });

/** Show `html` at `url` without touching the network. */
async function show(html: string, url = "https://shop.example/"): Promise<void> {
  await page.unroute("**/*");
  await page.route("**/*", (route) => route.fulfill({ contentType: "text/html; charset=utf-8", body: route.request().isNavigationRequest() ? html : "" }));
  await page.goto(url);
}

interface Outcome { ok?: boolean; question?: { why: string } }

async function run(op: PageOp): Promise<Outcome> {
  return JSON.parse(await page.evaluate(pageExpression(op))) as Outcome;
}

const marked: Target = { kind: "selector", selector: "#it" };
const clicked = async (html: string, url?: string): Promise<Outcome> => { await show(html, url); return run(actOp("click", marked)); };
const why = async (html: string, url?: string): Promise<string> => (await clicked(html, url)).question?.why ?? "goes ahead";

const CARD = '<input autocomplete="cc-number">';
const PASSWORD = '<input type="password">';

describe("a click waits for the person because of the page's code, whatever language it speaks", () => {
  it.each([
    ["a button next to a card number", `<form>${CARD}<button id="it" type="button">Weiter</button></form>`, "payment"],
    ["a button outside the card's form", `${CARD}<div><button id="it" type="button">Weiter</button></div>`, "payment"],
    ["a button beside a payment company's frame", '<iframe src="https://js.stripe.com/v3/card.html" width="300" height="40"></iframe><button id="it">Weiter</button>', "payment"],
    ["a button beside a frame that may ask for a payment", '<iframe allow="payment" src="https://pay.example/card" width="300" height="40"></iframe><button id="it">Weiter</button>', "payment"],
    ["a button in a form with a password", `<form>${PASSWORD}<button id="it" type="button">Weiter</button></form>`, "secret"],
    ["a button that submits a form", '<form><input><button id="it">Weiter</button></form>', "form"],
    ["a label that works a submit button", '<form><input><button id="go">Weiter</button></form><label id="it" for="go">hier</label>', "form"],
    ["a button the code calls delete", '<button id="it" data-action="deleteRow">Weg damit</button>', "delete"],
    ["a button styled as dangerous", '<button id="it" class="btn btn-danger">Weg damit</button>', "delete"],
    ["a button that is only a bin icon", '<button id="it"><i class="fa fa-trash"></i></button>', "delete"],
    ["the icon inside that button", '<button><i id="it" class="fa fa-trash">x</i></button>', "delete"],
    ["a delete request", '<a id="it" href="/posts/5" data-turbo-method="delete">Weg damit</a>', "delete"],
    ["a form that sends a delete request", '<form method="post"><input type="hidden" name="_method" value="delete"><button id="it">Weiter</button></form>', "delete"],
    ["a link whose address deletes", '<a id="it" href="/posts/5/delete">Weg damit</a>', "delete"],
    ["a link whose address signs out", '<a id="it" href="/users/sign_out">Bis bald</a>', "account"],
    ["a button the site itself asks about", '<button id="it" data-confirm="Wirklich?">Weiter</button>', "warning"],
    ["a button in a warning box", '<div role="alertdialog"><p>Wirklich?</p><button id="it">Ja</button></div>', "warning"],
    ["a button in a box about deleting", '<dialog open><h2>Diesen Beitrag löschen?</h2><button id="it">Ja</button></dialog>', "warning"],
    ["a file field", '<input id="it" type="file">', "upload"],
  ])("%s", async (_what, html, reason) => {
    expect(await why(html)).toBe(reason);
  });

  it.each([
    ["a payment company's page", "https://checkout.stripe.com/c/pay/cs_1"],
    ["a checkout page", "https://shop.example/checkout/address"],
  ])("any button on %s", async (_what, url) => {
    expect(await why('<button id="it">Weiter</button>', url)).toBe("payment");
  });
});

describe("a click waits for the person because of the words on the button", () => {
  it.each([
    "Delete", "Löschen", "Supprimer", "Eliminar", "Excluir", "Elimina", "Verwijderen", "Usuń", "Удалить", "Видалити",
    "Sil", "SİL", "KALDIR", "Hapus", "Xóa", "हटाएं", "মুছুন", "حذف", "מחק", "删除", "刪除", "削除する", "삭제하기", "ลบรายการ", "Kostenlos lö\u00adschen",
  ])("%s deletes", async (name) => {
    expect(await why(`<button id="it">${name}</button>`)).toBe("delete");
  });

  it.each([
    "Pay $20", "Place your order", "Jetzt bezahlen", "Kostenpflichtig bestellen", "Payer", "Pagar ahora", "Finalizar compra", "Paga ora", "Betalen",
    "Zapłać", "Оплатить", "Сплатити", "Satın al", "SATIN AL", "Bayar sekarang", "Thanh toán", "भुगतान करें", "পেমেন্ট করুন", "ادفع الآن", "پرداخت",
    "לתשלום", "立即支付", "結帳", "購入する", "결제하기", "ชำระเงิน",
  ])("%s pays", async (name) => {
    expect(await why(`<button id="it">${name}</button>`)).toBe("pay");
  });

  it.each(["Send", "Absenden", "Envoyer", "Enviar", "Invia", "Verzenden", "Wyślij", "Отправить", "Gönder", "Kirim", "Gửi", "भेजें", "إرسال", "发送", "送信", "보내기", "ส่ง"])("%s sends", async (name) => {
    expect(await why(`<button id="it">${name}</button>`)).toBe("send");
  });

  it.each(["Log out", "Sign-out", "Unsubscribe", "Kündigen", "Se déconnecter", "Cerrar sesión", "Sair", "Выйти", "Çıkış yap", "退出登录", "ログアウト", "로그아웃"])("%s changes the account", async (name) => {
    expect(await why(`<button id="it">${name}</button>`)).toBe("account");
  });

  it("a choice in a list, by its words or by the page's own name for it", async () => {
    await show('<select id="it"><option value="">Aktionen</option><option value="trash">In den Papierkorb</option><option>Löschen</option><option>Kopieren</option></select>');
    expect(await run(actOp("select", marked, "Löschen"))).toMatchObject({ question: { why: "delete" } });
    expect(await run(actOp("select", marked, "In den Papierkorb"))).toMatchObject({ question: { why: "delete" } });
    expect(await run(actOp("select", marked, "Kopieren"))).toMatchObject({ ok: true });
  });
});

describe("a harmless click goes ahead", () => {
  it.each([
    ["an ordinary button", '<button id="it">Show sizes</button>'],
    ["an ordinary button in another language", '<button id="it">Weiter</button>'],
    ["a search", '<form role="search"><input name="q"><button id="it">Los</button></form>'],
    ["a one-field search that only opens an address", '<form method="get"><input name="q"><button id="it">Los</button></form>'],
    ["a folder of deleted things", '<a id="it" href="/folders/3">Deleted items</a>'],
    ["a headline about deleting", '<a id="it" href="/blog/7">How to delete a branch without losing your work</a>'],
    ["a page about deleting", '<a id="it" href="/docs/sql-delete.html">Chapter 7</a>'],
    ["a tab called Payments", '<button id="it" role="tab">Payments</button>'],
  ])("%s", async (_what, html) => {
    expect(await why(html)).toBe("goes ahead");
  });

  it("a menu on a checkout page", async () => {
    expect(await why('<button id="it" aria-expanded="false">Land</button>', "https://shop.example/checkout")).toBe("goes ahead");
  });
});

describe("typing and keys", () => {
  const value = (): Promise<string> => page.locator("#it").evaluate((el) => (el as HTMLInputElement).value);

  it.each([
    ["a button", '<input id="it" type="submit" value="Delete">', "Show more"],
    ["a list, which has its own command", '<select id="it"><option>Keep</option><option>Delete</option></select>', "Delete"],
    ["a tick box", '<input id="it" type="checkbox" value="terms">', "other"],
  ])("typing into %s is refused and changes nothing", async (_what, html, typed) => {
    await show(html);
    const before = await value();
    expect(await run(actOp("type", marked, typed))).toMatchObject({ ok: false, error: "ACTION_FAILED" });
    expect(await value()).toBe(before);
  });

  it.each([
    ["text", '<textarea id="it"></textarea>', "two\nlines"],
    ["a date", '<input id="it" type="date">', "2027-01-31"],
    ["a slider", '<input id="it" type="range">', "70"],
    ["a color", '<input id="it" type="color">', "#aabbcc"],
  ])("typing sets %s", async (_what, html, typed) => {
    await show(html);
    expect(await run(actOp("type", marked, typed))).toMatchObject({ ok: true });
    expect(await value()).toBe(typed);
  });

  it("typing waits only in a field for a password, code or card", async () => {
    await show(`<form><input id="name">${PASSWORD}${CARD}<input autocomplete="one-time-code"></form>`);
    expect(await run(actOp("type", { kind: "selector", selector: "#name" }, "Ada"))).toMatchObject({ ok: true });
    for (const selector of ["[type=password]", "[autocomplete=cc-number]", "[autocomplete=one-time-code]"]) {
      expect(await run(actOp("type", { kind: "selector", selector }, "1234"))).toMatchObject({ question: { why: "secret" } });
    }
  });

  it.each([
    ["Enter on a risky button", '<button id="it">Löschen</button>', "Enter", "delete"],
    ["Space on a risky button", '<button id="it">Löschen</button>', " ", "delete"],
    ["Enter in a form", '<form><input id="it"></form>', "Enter", "form"],
    ["Enter where people type messages", '<div id="it" contenteditable>hi</div>', "Enter", "key"],
    ["Delete on something picked", '<div id="it" tabindex="0">mail</div>', "Delete", "key"],
    ["Enter on the site's own question", '<div id="it" role="dialog" tabindex="-1"><p>Do you really want to delete all three of these photos?</p><button>Ja</button></div>', "Enter", "warning"],
    ["Enter in a search", '<form role="search"><input id="it"></form>', "Enter", "goes ahead"],
    ["Delete while typing", '<input id="it">', "Delete", "goes ahead"],
    ["an arrow key", '<button id="it">Löschen</button>', "ArrowDown", "goes ahead"],
  ])("%s", async (_what, html, key, reason) => {
    await show(html);
    await page.locator("#it").focus();
    expect((await run({ op: "press", key })).question?.why ?? "goes ahead").toBe(reason);
  });

  /** Then a key goes to the page as a whole. Drawing tools and file lists delete whatever is picked. */
  it.each([
    ["Delete", "<canvas></canvas>", "Delete", "key"],
    ["Backspace", "<canvas></canvas>", "Backspace", "key"],
    ["Enter while the site itself asks", '<div role="alertdialog"><p>Wirklich?</p><button>Ja</button></div>', "Enter", "warning"],
    ["Enter while the site's question is hidden", '<div role="alertdialog" hidden><p>Wirklich?</p><button>Ja</button></div>', "Enter", "goes ahead"],
    ["Enter on an ordinary page", "<p>Delete</p>", "Enter", "goes ahead"],
    ["Space on an ordinary page", "<p>Delete</p>", " ", "goes ahead"],
  ])("with nothing focused: %s", async (_what, html, key, reason) => {
    await show(html);
    expect((await run({ op: "press", key })).question?.why ?? "goes ahead").toBe(reason);
  });
});
