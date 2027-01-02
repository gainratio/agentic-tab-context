/** Frame contracts kept separate from the core type table. */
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
