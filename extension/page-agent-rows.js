/**
 * Which row something belongs to. Tables, lists and articles say so themselves. Where a page builds
 * its rows from plain boxes, a row is a box with neighbours that look like it and hold a control as
 * well. Where the page doesn't make that clear there is no row: a guess could work the wrong one.
 */
globalThis.__atcRows = {
  ROWS: "tr,li,article,[role=row],[role=listitem],[role=article],[role=option],[role=treeitem]",
  CELLS: "td,th,[role=cell],[role=gridcell],[role=rowheader],[role=columnheader]",
  BLOCKS: "section,form,fieldset,details,dialog,[role=region],[role=form],[role=group],[role=dialog],[role=alertdialog]",
  /** Only these speak for everything in their block. Any other text in it may be about one part. */
  TITLES: "h1,h2,h3,h4,h5,h6,legend,summary,[role=heading]",
  CONTROLS: "a[href],button,input,select,textarea,[role=button],[role=link]",
  /** Words on these belong to a control and say nothing about the row. */
  NOT_ROW_WORDS: "button,input,select,textarea,[role=button],script,style,template,noscript",

  /** Of these elements, the ones in the row that shows `text`; or why there is no such row. */
  inside(agent, elements, text) {
    if (elements.length === 0) return { matches: [] };
    const holders = new Set(elements.flatMap((el) => [...this.up(el)]));
    const innermost = (el) => this.around(el, (box) => holders.has(box), el.closest(this.TITLES) !== null).next().value;
    const [row, ...more] = new Set(this.showing(agent, text).map(innermost).filter(Boolean));
    const shown = JSON.stringify(text);
    if (row === undefined) return { error: "TARGET_NOT_FOUND", matched: 0, message: `no row, card or titled section that atc can make out shows ${shown}; check the text, or leave out --within and pick with --nth` };
    if (more.length > 0) return { error: "AMBIGUOUS_TARGET", matched: more.length + 1, message: `${more.length + 1} rows show ${shown}; use more of the text in the row you mean` };
    return { matches: elements.filter((el) => [...this.up(el)].includes(row)) };
  },
  /** What tells this control's row from the others, such as "Red shirt": more than the control's own name. Empty outside a row. */
  textOf(el, name) {
    for (const row of this.around(el, (box) => box.querySelector(this.CONTROLS) !== null, true)) {
      const text = [...this.words(row)].join(" ").replace(/\s+/g, " ");
      if (text !== "" && text !== name) return text;
    }
    return "";
  },
  /** The rows around an element, the innermost first. `holds` says whether a neighbour proves one, `speaks` whether the element stands for its whole block. */
  *around(start, holds, speaks) {
    let listed = false;
    for (const node of this.up(start)) {
      const alike = this.alike(node);
      const row = node.matches(this.ROWS) || alike.some(holds);
      if (row) yield node;
      listed ||= alike.length > 0;
      if (!node.matches(this.BLOCKS)) continue;
      if (!row && speaks && !listed) yield node;
      return;
    }
  },
  /** The element and the boxes around it, also out of shadow roots. */
  *up(el) {
    for (let node = el; node && node !== document.body; node = node.parentElement ?? node.getRootNode().host) yield node;
  },
  /** Neighbours that look like this one and have words of their own. */
  alike(node) {
    if (node.matches(this.CELLS)) return [];
    const neighbours = [...(node.parentNode?.children ?? [])].filter((other) => other !== node && this.similar(node, other));
    return neighbours.filter((other) => !this.words(other).next().done);
  },
  /** Rows of one list share a class, or at least the kind of box. The columns of a row have classes of their own. */
  similar(one, other) {
    const shared = [...one.classList].some((name) => other.classList.contains(name));
    return shared || (one.tagName === other.tagName && (one.classList.length === 0 || other.classList.length === 0));
  },
  *words(node) {
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const text = walker.currentNode.data.trim();
      if (text !== "" && !walker.currentNode.parentElement.closest(this.NOT_ROW_WORDS)) yield text;
    }
  },

  /** The innermost visible elements that show this text as whole words. One that shows exactly this beats longer texts. */
  showing(agent, text) {
    const wanted = __atcWords.fold(text);
    const inner = (node) => {
      const deeper = [...node.children].filter((el) => this.contains(el, wanted));
      return deeper.length > 0 || node.nodeType !== Node.ELEMENT_NODE ? deeper.flatMap(inner) : [node];
    };
    const roots = [document, ...agent.elements().map((el) => el.shadowRoot).filter(Boolean)];
    const places = roots.flatMap(inner).filter((el) => agent.visible(el) && this.wholeWords(wanted).test(__atcWords.fold(this.rendered(el))));
    const exact = places.filter((el) => [this.rendered(el), ...this.words(el)].some((part) => __atcWords.fold(part) === wanted));
    return exact.length > 0 ? exact : places;
  },
  /** Whether the person can see these letters in an element, never mind the gaps between them. */
  contains(el, wanted) {
    const shows = (text) => __atcWords.fold(text).replaceAll(" ", "").includes(wanted.replaceAll(" ", ""));
    return wanted !== "" && shows(el.textContent) && getComputedStyle(el).display !== "none" && shows(this.rendered(el));
  },
  /** "red shirt" isn't in "infrared shirt", nor 1.2 in 1.2.1. Chinese, Japanese and Thai run words together, so there any place will do. */
  wholeWords(wanted) {
    const letter = "(?![\\p{sc=Han}\\p{sc=Hiragana}\\p{sc=Katakana}\\p{sc=Thai}])[\\p{L}\\p{M}\\p{N}]";
    const inside = `(?:(?<=${letter})(?=${letter})|(?<=\\p{N})(?=[.,]\\p{N})|(?<=\\p{N}[.,])(?=\\p{N}))`;
    const literal = wanted.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&");
    return new RegExp(`(?!${inside})${literal}(?!${inside})`, "u");
  },
  /** The text as the person sees it: without hidden parts, and with a gap between two cells. */
  rendered(el) {
    return el.innerText ?? el.textContent;
  },
};
