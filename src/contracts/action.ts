/** What a page shows, kept separate from the core type table. */

/** A control as the page names it, and the row it is in. */
export interface ControlView {
  role: string;
  name: string;
  row?: string;
}

export interface FrameView {
  url: string;
  title: string;
  supported: boolean;
  reason?: string;
}

export interface UnsupportedContent {
  kind: string;
  detail?: string;
}
