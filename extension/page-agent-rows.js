/**
 * Which row a control belongs to. Tables, lists and articles say so themselves. Where a page builds
 * its rows from plain boxes, a row is the box whose neighbours have words and controls of their own.
 */
globalThis.__atcRows = {
  ROWS: "tr,li,article,[role=row],[role=listitem],[role=article],[role=option],[role=treeitem]",
  BLOCKS: "section,form,fieldset,details,dialog,[role=region],[role=form],[role=group],[role=dialog],[role=alertdialog]",
  CONTROLS: "a[href],button,input,select,textarea,[role=button],[role=link]",
  /** Words on these belong to a control and say nothing about the row. */
  NOT_ROW_WORDS: "button,input,select,textarea,[role=button],script,style,template,noscript",

  /** The row around an element, or nothing where the page doesn't show where one row ends. */
  of(el) {
    let listed = false;
    for (let node = el; node && node !== document.body; node = node.parentElement ?? node.getRootNode().host) {
      if (node.matches(this.ROWS)) return node;
      const peers = this.peers(node);
      if (peers.some((peer) => peer.querySelector(this.CONTROLS))) return node;
      listed ||= peers.length > 0;
      if (node.matches(this.BLOCKS)) return listed ? undefined : node;
    }
    return undefined;
  },
  /** Neighbours of the same kind that have words of their own. */
  peers(node) {
    const neighbours = [...(node.parentNode?.children ?? [])];
    return neighbours.filter((other) => other !== node && other.tagName === node.tagName && !this.words(other).next().done);
  },
  *words(node) {
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const text = walker.currentNode.data.trim();
      if (text !== "" && !walker.currentNode.parentElement.closest(this.NOT_ROW_WORDS)) yield text;
    }
  },
  /** What tells this control's row from the others, such as "Red shirt". Empty outside a row. */
  textOf(el) {
    const row = this.of(el);
    return row === undefined ? "" : [...this.words(row)].join(" ").replace(/\s+/g, " ");
  },
};
