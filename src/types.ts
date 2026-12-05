/** Types shared by the Node plugin and the browser-side commands. Everything here crosses cy.task, so it is plain JSON. */

export type InboxChannel = "email" | "totp";

/** What `cy.humanlessInbox()` yields. */
export interface HumanlessInbox {
  /** The identity id. */
  id: string;
  /** The inbox address (null only if created without the "email" channel). */
  email: string;
  /** The identity's own TOTP secret (base32), or null without the "totp" channel. */
  totpSecret: string | null;
  channels: string[];
  expiresAt: string;
}

export interface InboxOptions {
  /** Default ["email"]. Add "totp" to get an identity TOTP secret for `cy.humanlessTotp(inbox)`. */
  channels?: InboxChannel[];
  /** Email domain (a platform domain or one of your verified domains). */
  domain?: string;
  /** Lifetime in seconds (server default 3600). The plugin also deletes the inbox after the spec. */
  ttlSeconds?: number;
}

export interface WaitCommandOptions {
  /** Seconds to wait for the message (default 60). Runs on the Node side, so Cypress command timeouts don't apply. */
  timeout?: number;
  /** Unix ms: only messages received at/after this instant. Default: the next message not returned yet. */
  since?: number;
  /** Log the command in the Cypress command log (default true). */
  log?: boolean;
}

export interface TotpCommandOptions {
  /**
   * The setup key (base32), otpauth:// URI or QR image (data: URL) your app shows during 2FA setup. It is enrolled
   * once per inbox and codes come from it. Omit to use the identity's own TOTP secret (needs the "totp" channel).
   */
  secret?: string;
  /** Skip a code with 3 s or less left (default true). */
  fresh?: boolean;
  log?: boolean;
}

/** A message as returned by the Humanless API. */
export interface HumanlessMessage {
  type: "otp" | "magic_link" | "raw";
  code: string | null;
  url: string | null;
  channel: "email" | "sms";
  sender: string;
  subject: string | null;
  received_at: string;
  raw_snippet: string;
}

export type WaitKind = "code" | "link" | "message";

export interface WaitTaskArgs {
  id: string;
  kind: WaitKind;
  timeout: number;
  since?: number;
}

export interface TotpTaskArgs {
  id: string;
  secret?: string;
  fresh?: boolean;
}

/** Default wait in seconds. */
export const DEFAULT_WAIT_SECONDS = 60;
/** Extra time cy.task gets on top of the Node-side wait, so the Node side always times out first with a clear error. */
export const TASK_MARGIN_MS = 30_000;
