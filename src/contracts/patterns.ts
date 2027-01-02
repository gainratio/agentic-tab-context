/** Validation patterns shared by the CLI and the daemon, so the two can never disagree. */
export const CONTEXT_ID_PATTERN = /^ctx_[0-9a-f]{4,}$/;

/** Profile names become directory names under ATC_HOME/profiles: no separators, no dots. */
export const PROFILE_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

/** The keys that `atc press` has, by the names that browsers use: " " is the space bar. What any other key does on a page can't be told beforehand. */
export const KEYS: readonly string[] = [
  "Enter", "Escape", "Tab", " ", "Backspace", "Delete", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown",
];

/** Shown for a window that has no saved profile. It can't be a name, so it can't be taken for one. */
export const TEMPORARY_PROFILE = "(temporary)";
