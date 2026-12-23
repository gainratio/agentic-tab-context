/** Frame and action-risk contracts kept separate from the core type table. */
import type { Target } from "./types.js";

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

/** Risk class for one requested action, derived from the live page by the driver. */
export interface ActionRisk {
  risk: "read" | "input" | "commit";
  summary: string;
}

export interface ActionRiskRequest {
  action: "click" | "type" | "select" | "press" | "upload" | "navigate";
  target?: Target;
  label?: string;
  key?: string;
  url?: string;
}
