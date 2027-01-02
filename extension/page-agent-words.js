/**
 * What a button's words say it does. A person should decide about these four kinds: `delete`, `pay`,
 * `send` and `account`. The languages are those of Chrome's largest markets. No list is complete,
 * so page-agent-risk.js looks at the page's code as well.
 */
globalThis.__atcWords = {
  /**
   * Languages that put spaces between words, so only a whole word or phrase counts. One line each:
   * English, German, French, Spanish, Portuguese, Italian, Dutch, Polish, Russian, Ukrainian,
   * Turkish, Indonesian and Malay, Vietnamese, Hindi, Bengali, Arabic, Persian, Hebrew.
   */
  spaced: {
    delete: [
      "delete|remove|destroy|discard|drop|erase|purge|wipe|uninstall|terminate|empty trash|empty bin|clear all",
      "löschen|entfernen|verwerfen|leeren|deinstallieren",
      "supprimer|effacer|retirer|enlever|vider|désinstaller",
      "eliminar|borrar|suprimir|quitar|vaciar|descartar|desinstalar",
      "excluir|apagar|remover|deletar|esvaziar",
      "elimina|eliminare|cancella|cancellare|rimuovi|rimuovere|svuota|scarta",
      "verwijderen|verwijder|wissen|weggooien|leegmaken",
      "usuń|skasuj|wyczyść|opróżnij|odinstaluj",
      "удалить|стереть|очистить|убрать",
      "видалити|стерти|очистити|прибрати",
      "sil|kaldır|temizle|boşalt",
      "hapus|padam|buang|kosongkan",
      "xóa|xoá|gỡ|gỡ bỏ|loại bỏ",
      "हटाएं|हटाएँ|मिटाएं|मिटाएँ|डिलीट|निकालें",
      "মুছুন|মুছে ফেলুন|ডিলিট|সরান",
      "حذف|الحذف|احذف|إزالة|مسح",
      "پاک کردن|پاک کن|حذف کردن",
      "מחק|מחיקה|למחוק|הסר|הסרה",
    ],
    pay: [
      "pay|purchase|buy|checkout|check out|place order|place your order|order now|complete order|book now|donate|bid|transfer|withdraw|top up",
      "bezahlen|zahlen|kaufen|bestellen|überweisen|spenden|buchen|zur kasse",
      "payer|acheter|commander|passer la commande|faire un don|réserver|virer",
      "pagar|comprar|realizar pedido|hacer pedido|tramitar pedido|finalizar compra|transferir|donar|reservar",
      "finalizar pedido|fazer pedido|concluir compra|doar",
      "paga|pagare|acquista|acquistare|compra|ordina|trasferisci|dona|prenota",
      "betalen|betaal|kopen|koop|bestelling plaatsen|plaats bestelling|afrekenen|overmaken|doneren|reserveren",
      "zapłać|płacę|kup|kupuję|zamów|zamawiam|złóż zamówienie|przelej|wpłać|zarezerwuj",
      "оплатить|заплатить|купить|оформить заказ|заказать|перевести деньги|пожертвовать|забронировать",
      "оплатити|сплатити|купити|оформити замовлення|замовити|переказати|забронювати",
      "öde|ödeme yap|satın al|sipariş ver|siparişi tamamla|havale et|bağış yap|rezervasyon yap",
      "bayar|beli|pesan sekarang|buat pesanan|donasi",
      "thanh toán|mua|mua ngay|đặt hàng|chuyển khoản|chuyển tiền|quyên góp|đặt chỗ",
      "भुगतान करें|पेमेंट करें|खरीदें|ऑर्डर करें|दान करें|पैसे भेजें",
      "পেমেন্ট করুন|পরিশোধ করুন|কিনুন|অর্ডার করুন|টাকা পাঠান",
      "دفع|الدفع|ادفع|شراء|اشتر|اشتري|اطلب الآن|إتمام الطلب|إتمام الشراء|تحويل|تبرع|احجز",
      "پرداخت|خرید|ثبت سفارش|انتقال وجه",
      "שלם|לתשלום|לשלם|קנה|לקנות|לקנייה|בצע הזמנה|העבר|תרום",
    ],
    send: [
      "send|submit|publish|post|invite|approve|confirm|accept|agree|authorize|authorise|merge|deploy",
      "senden|absenden|abschicken|verschicken|einreichen|veröffentlichen|posten|einladen|bestätigen|akzeptieren|zustimmen|genehmigen|freigeben|annehmen",
      "envoyer|soumettre|publier|poster|inviter|confirmer|valider|accepter|approuver|autoriser",
      "enviar|publicar|invitar|confirmar|aceptar|aprobar|autorizar",
      "postar|convidar|aceitar|aprovar",
      "invia|inviare|pubblica|invita|conferma|accetta|approva|autorizza",
      "verzenden|versturen|verstuur|indienen|publiceren|bericht plaatsen|uitnodigen|bevestigen|bevestig|accepteren|goedkeuren|akkoord",
      "wyślij|prześlij|opublikuj|zaproś|potwierdź|potwierdzam|zatwierdź|akceptuj|akceptuję|zaakceptuj",
      "отправить|опубликовать|разместить|пригласить|подтвердить|принять|одобрить",
      "надіслати|відправити|опублікувати|запросити|підтвердити|прийняти|схвалити",
      "gönder|yayınla|davet et|onayla|onaylıyorum|kabul et|kabul ediyorum",
      "kirim|hantar|terbitkan|publikasikan|posting|undang|konfirmasi|sahkan|setujui|terima(?! kasih)",
      "gửi|đăng(?! nhập| ký| kí| xuất)|xuất bản|xác nhận|chấp nhận|phê duyệt|đồng ý",
      "भेजें|सबमिट करें|जमा करें|प्रकाशित करें|पोस्ट करें|आमंत्रित करें|पुष्टि करें|स्वीकार करें",
      "পাঠান|জমা দিন|প্রকাশ করুন|পোস্ট করুন|আমন্ত্রণ জানান|নিশ্চিত করুন|গ্রহণ করুন",
      "إرسال|ارسال|أرسل|نشر|انشر|دعوة|تأكيد|قبول|موافقة|تقديم",
      "فرستادن|انتشار|دعوت|تأیید|تایید|پذیرش|ثبت",
      "שלח|שליחה|לשלוח|פרסם|פרסום|הזמן|אשר|אישור|קבל",
    ],
    account: [
      "log out|logout|sign out|signout|log off|unsubscribe|subscribe|deactivate|revoke|reset|disable|turn off|archive|change password|update password|close account|cancel (?:subscription|membership|plan|order|booking|account)",
      "abmelden|ausloggen|kündigen|abbestellen|abonnieren|deaktivieren|widerrufen|zurücksetzen|stornieren|archivieren|passwort ändern",
      "se déconnecter|déconnexion|se désabonner|se désinscrire|s'abonner|désactiver|révoquer|réinitialiser|résilier|archiver|annuler (?:l'abonnement|la commande|la réservation)",
      "cerrar sesión|salir|cancelar (?:suscripción|la suscripción|pedido|reserva)|darse de baja|suscribirse|desactivar|revocar|restablecer|anular|archivar",
      "sair|terminar sessão|encerrar sessão|cancelar (?:assinatura|inscrição|a assinatura)|assinar|desativar|revogar|redefinir|arquivar",
      "esci|disconnetti|annulla (?:abbonamento|ordine|prenotazione)|disiscriviti|abbonati|disattiva|revoca|reimposta|disdici|archivia",
      "uitloggen|afmelden|opzeggen|abonneren|deactiveren|intrekken|resetten|archiveren",
      "wyloguj|wyloguj się|wypisz się|subskrybuj|anuluj (?:subskrypcję|zamówienie|rezerwację)|zrezygnuj|dezaktywuj|odwołaj|zresetuj|archiwizuj",
      "выйти|отписаться|подписаться|отменить (?:подписку|заказ|бронирование)|деактивировать|отозвать|сбросить|отключить|архивировать",
      "вийти|відписатися|підписатися|скасувати (?:підписку|замовлення|бронювання)|деактивувати|відкликати|скинути|вимкнути|архівувати",
      "çıkış yap|çıkış|oturumu kapat|abonelikten çık|abone ol|(?:aboneliği|siparişi|üyeliği) iptal et|devre dışı bırak|sıfırla|arşivle",
      "keluar|berhenti berlangganan|berlangganan|nonaktifkan|cabut|atur ulang|batalkan (?:pesanan|langganan)|arsipkan",
      "đăng xuất|hủy đăng ký|huỷ đăng ký|hủy đơn|hủy đơn hàng|vô hiệu hóa|thu hồi|đặt lại|lưu trữ",
      "लॉग आउट|लॉग आउट करें|साइन आउट|सदस्यता रद्द करें|सदस्यता लें|निष्क्रिय करें|रीसेट करें",
      "লগ আউট|লগআউট|সাইন আউট|সদস্যতা বাতিল করুন|নিষ্ক্রিয় করুন|রিসেট করুন",
      "تسجيل الخروج|خروج|إلغاء الاشتراك|إلغاء الطلب|اشتراك|تعطيل|إعادة تعيين",
      "لغو اشتراک|غیرفعال کردن|بازنشانی",
      "התנתק|התנתקות|יציאה|בטל מנוי|ביטול מנוי|השבת|איפוס",
    ],
  },
  /** Chinese, Japanese, Korean and Thai run words together, so a word counts anywhere in the text. */
  joined: {
    delete: ["(?<!已)(?:删除|刪除|移除)|清空|卸载", "削除(?!済)|消去|取り消す", "삭제(?!된|됨)|제거|비우기", "ลบ"],
    pay: [
      "支付(?!方式|宝|寶)|付款(?!方式)|(?<!已)(?:购买|購買)(?!记录|紀錄)|下单|下單|结账|結帳|结算|转账|轉帳|捐款",
      "支払う|支払いを|支払い手続|購入する|購入手続|を購入|購入を確定|注文する|注文を確定|決済する|振り込む|寄付する|予約する",
      "결제(?! ?(?:내역|수단|방법|정보))|구매하기|구매 확정|주문하기|송금|이체하기|예약하기|후원하기",
      "ชำระเงิน|จ่ายเงิน|สั่งซื้อ|ซื้อเลย|ซื้อสินค้า|โอนเงิน|บริจาค|จองเลย",
    ],
    send: [
      "(?<!已)(?:发送|發送|发布|發布|發佈)|提交(?!记录|紀錄)|邀请|邀請|确认|確認|同意|接受|批准",
      "送信(?!済|元|履歴)|投稿する|^投稿$|公開する|^公開$|招待する|同意する|承認する|確定する|申し込む",
      "(?<!내)보내기|전송|게시하기|^게시$|제출|초대하기|승인|동의|수락",
      "(?<!จัด)ส่ง(?!ออก|ฟรี)|โพสต์|เผยแพร่|เชิญ|ยืนยัน|ยอมรับ|อนุมัติ",
    ],
    account: [
      "退出登录|登出|注销|註銷|取消(?:订阅|訂閱|订单|訂單)|订阅|訂閱|停用|重置|撤销|撤銷|归档",
      "ログアウト|退会|解約|登録解除|購読解除|配信停止|無効にする|リセット|(?:注文|予約)をキャンセル|アーカイブする",
      "로그아웃|탈퇴|구독 취소|구독하기|해지|비활성화|초기화|(?:주문|예약) 취소",
      "ออกจากระบบ|ยกเลิก(?:การสมัคร|คำสั่งซื้อ|การจอง)|ปิดใช้งาน|รีเซ็ต|ติดตาม",
    ],
  },
  /** The names developers give such buttons are English on almost every site: `deleteRow`, `btn-pay`. */
  coded: {
    delete: "delete|remove|destroy|erase|purge|wipe|trash",
    pay: "pay|payment|checkout|purchase|buy|donate|transfer|withdraw",
    send: "send|submit|publish|invite|approve|confirm",
    account: "log ?out|sign ?out|unsubscribe|deactivate|revoke|reset",
  },
  /** One part of an address that does its work the moment it is opened: `/posts/5/delete`, `?do=logout`. */
  address: {
    delete: "delete|remove|destroy|erase|purge|trash",
    send: "approve|confirm|accept|reject|publish|invite",
    account: "log[-_]?out|sign[-_]?out|unsubscribe|deactivate|revoke|cancel|disable",
  },

  /** Letters that look different but read the same are made the same: capitals, hidden hyphens, Turkish ı. */
  fold(text) {
    return String(text).normalize("NFKC").toLowerCase()
      .replace(/[\u00ad\u0307\u200b-\u200d\u2060\ufeff]/g, "")
      .replaceAll("ı", "i").replaceAll("’", "'").replace(/[\s-]+/g, " ").trim();
  },
  /** The kind of thing that words on a button say, or nothing. */
  kindOf(text) {
    const said = this.fold(text);
    return Object.keys(this.spaced).find((kind) => this.pattern(kind).test(said));
  },
  pattern(kind) {
    const letter = "[\\p{L}\\p{M}\\p{N}]";
    const spaced = this.fold(this.spaced[kind].join("|"));
    return new RegExp(`(?<!${letter})(?:${spaced})(?!${letter})|${this.fold(this.joined[kind].join("|"))}`, "u");
  },
  /** The same for a name in the page's code. */
  kindOfName(name) {
    const words = String(name).replace(/([a-z\d])([A-Z])/g, "$1 $2").toLowerCase().replace(/[^a-z]+/g, " ");
    return Object.keys(this.coded).find((kind) => new RegExp(`\\b(?:${this.coded[kind]})\\b`).test(words));
  },
  /** The same for a web address. */
  kindOfAddress(url) {
    const path = /^https?:\/\/[^/?#]+([^#]*)/.exec(url)?.[1] ?? "";
    const parts = path.replace(/([a-z])([A-Z])/g, "$1_$2").toLowerCase();
    return Object.keys(this.address).find((kind) => new RegExp(`[/?&=](?:${this.address[kind]})(?=$|[/?&=_.])`).test(parts));
  },
};
