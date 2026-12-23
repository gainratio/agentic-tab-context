# Browser store assets

- `agentic-tab-context-0.5.2.zip` — deterministic Manifest V3 archive built from
  `extension/` via `npm run pack:store` (with the local development `key` stripped).
  **Prepared, not submitted**; the live Chrome Web Store listing is still `0.5.1`
  from 2026-11-20.
- `screenshot-1.png` — 1280×800, required Chrome Web Store size. Built from the real
  extension UI and the product's own wording; no invented screenshots.
- Listing copy and permission justifications: [`../CHROMEWEBSTORE.md`](../CHROMEWEBSTORE.md).
- Step-by-step upload checklist: [`SUBMISSION.md`](./SUBMISSION.md).

The published Chrome Web Store ID (`bdjnjipgnacnpgomkcbabgabejmjkllb`) is allowed by default
when running `atc setup`; set `ATC_EXTENSION_IDS=<id>` only for additional custom/forked builds.
