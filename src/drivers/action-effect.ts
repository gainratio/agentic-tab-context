export interface PageSignature {
  url: string;
  title: string;
  /** Optional cheap DOM/control-value signature. Absent when only location was observed. */
  dom?: string;
}

/**
 * Compare before/after page state. This is deliberately conservative:
 * same URL, title, and DOM signature means "no visible change", not proof that
 * nothing changed. A `dom_changed` result is a bounded verification, never a
 * guarantee about side effects outside the page.
 */
export type ObservedEffect = "url_changed" | "title_changed" | "dom_changed" | "no_visible_change";

export function actionEffect(before: PageSignature, after: PageSignature): ObservedEffect {
  if (before.url !== after.url) return "url_changed";
  if (before.title !== after.title) return "title_changed";
  if (before.dom !== undefined && after.dom !== undefined && before.dom !== after.dom) return "dom_changed";
  return "no_visible_change";
}
