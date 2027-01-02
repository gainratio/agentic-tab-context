/** Finds the one element a command means. Two possible matches are an answer, never a guess. */
globalThis.__atcMatch = {
  KINDS: ["role", "label", "text", "placeholder", "testid", "selector"],
  /** A kind or a field of a target that only a newer atc can have sent. */
  unknownIn({ kind, ...fields }) {
    if (!this.KINDS.includes(kind)) return String(kind);
    const known = [kind, "nth", "within", ...(kind === "role" ? ["name"] : [])];
    return Object.keys(fields).find((field) => !known.includes(field));
  },
  candidates(agent, target) {
    const refusal = globalThis.__atcSecrets.refusal(agent, target);
    if (refusal) return refusal;
    const matches = this.byKind(agent, target, agent.elements());
    return target.within === undefined ? { matches } : globalThis.__atcRows.inside(agent, matches, target.within);
  },
  byKind(agent, target, all) {
    if (target.kind === "selector") return all.filter((el) => el.matches(target.selector));
    if (target.kind === "role") return this.byRole(agent, target, all);
    if (target.kind === "label") return all.filter((el) => /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName) && agent.label(el) === target.label);
    if (target.kind === "text") return all.filter((el) => agent.text(el) === target.text);
    const attribute = target.kind === "placeholder" ? "placeholder" : "data-testid";
    return all.filter((el) => el.getAttribute(attribute) === target[target.kind]);
  },
  byRole(agent, target, all) {
    const byRole = all.filter((el) => agent.role(el) === target.role);
    if (target.name === undefined) return byRole;
    const exact = byRole.filter((el) => agent.name(el) === target.name);
    return exact.length > 0 ? exact : this.nameFallback(agent, byRole, target.name);
  },
  nameFallback(agent, byRole, wanted) {
    const needle = this.normalizeName(wanted);
    if (needle.length < 6) return [];
    return byRole.filter((el) => this.normalizeName(agent.name(el)).includes(needle));
  },
  normalizeName(value) {
    return String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, "");
  },
  pick(agent, target, label) {
    const { matches: all, ...refusal } = this.candidates(agent, target);
    if (all === undefined) return refusal;
    const matches = all.filter((el) => agent.visible(el));
    const count = matches.length;
    if (count === 0 && all.length > 0) return { error: "ELEMENT_HIDDEN", message: `${all.length} matching element(s) are hidden`, matched: all.length };
    if (count === 0) return { error: "TARGET_NOT_FOUND", message: `no visible element matches ${label}`, matched: 0 };
    if (target.nth === undefined && count > 1) {
      return { error: "AMBIGUOUS_TARGET", message: `${count} visible elements match ${label}; pass --nth N (0-based)`, matched: count };
    }
    const index = target.nth ?? 0;
    if (index >= count) return { error: "TARGET_NOT_FOUND", message: `nth=${index} is out of range (${count} matched)`, matched: count };
    return { element: matches[index] };
  },
};
