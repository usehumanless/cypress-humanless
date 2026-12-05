/**
 * Browser side of cypress-humanless. Import it once in cypress/support/e2e.ts:
 *
 *   import "cypress-humanless/support";
 *
 * Adds cy.humanlessInbox(), cy.humanlessCode(inbox), cy.humanlessLink(inbox), cy.humanlessMessage(inbox),
 * cy.humanlessTotp(inbox) and cy.humanlessDelete(inbox), and deletes every inbox a spec created in a root `after` hook.
 * All API calls run on the Node side (cy.task), registered by setupHumanless() from "cypress-humanless/plugin".
 */
/// <reference types="cypress" />
import {
  DEFAULT_WAIT_SECONDS,
  TASK_MARGIN_MS,
  type HumanlessInbox,
  type HumanlessMessage,
  type InboxOptions,
  type TotpCommandOptions,
  type WaitCommandOptions,
  type WaitKind,
} from "./types.js";

export type { HumanlessInbox, HumanlessMessage, InboxOptions, TotpCommandOptions, WaitCommandOptions } from "./types.js";

type InboxRef = HumanlessInbox | string;

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Cypress {
    interface Chainable {
      /** Creates a disposable email inbox (deleted after the spec). Yields `{ id, email, totpSecret, ... }`. */
      humanlessInbox(options?: InboxOptions): Chainable<HumanlessInbox>;
      /** Waits (on the Node side, default 60 s) for the next email with an OTP code. Yields the code, e.g. "482913". */
      humanlessCode(inbox: InboxRef, options?: WaitCommandOptions): Chainable<string>;
      /** Waits for the next email with a magic link. Yields the URL. */
      humanlessLink(inbox: InboxRef, options?: WaitCommandOptions): Chainable<string>;
      /** Waits for the next message of any type. Yields the parsed message. */
      humanlessMessage(inbox: InboxRef, options?: WaitCommandOptions): Chainable<HumanlessMessage>;
      /**
       * Yields a current TOTP code: from the setup key / otpauth URI your app shows (`{ secret }`, enrolled once per inbox),
       * or from the inbox's own TOTP secret (create it with `channels: ["email", "totp"]`).
       */
      humanlessTotp(inbox: InboxRef, options?: TotpCommandOptions): Chainable<string>;
      /** Deletes an inbox now (it is deleted after the spec anyway). */
      humanlessDelete(inbox: InboxRef): Chainable<null>;
    }
  }
}

const idOf = (inbox: InboxRef): string => {
  const id = typeof inbox === "string" ? inbox : inbox?.id;
  if (!id) throw new Error("cypress-humanless: pass the inbox yielded by cy.humanlessInbox() (or its id)");
  return id;
};

const NAMES: Record<WaitKind, string> = { code: "humanlessCode", link: "humanlessLink", message: "humanlessMessage" };

function waitFor<T>(kind: WaitKind, inbox: InboxRef, o: WaitCommandOptions = {}): Cypress.Chainable<T> {
  const id = idOf(inbox);
  const timeout = o.timeout ?? DEFAULT_WAIT_SECONDS;
  const log = o.log === false ? undefined : Cypress.log({ name: NAMES[kind], message: typeof inbox === "string" ? inbox : inbox.email, autoEnd: false });
  return cy
    .task("humanless:wait", { id, kind, timeout, ...(o.since !== undefined ? { since: o.since } : {}) }, { log: false, timeout: timeout * 1000 + TASK_MARGIN_MS })
    .then((value) => {
      log?.set({ consoleProps: () => ({ inbox: id, yielded: value }) }).end();
      return value as T;
    }) as unknown as Cypress.Chainable<T>;
}

Cypress.Commands.add("humanlessInbox", (options: InboxOptions = {}) => {
  const log = Cypress.log({ name: "humanlessInbox", message: "", autoEnd: false });
  return cy.task("humanless:create", options, { log: false }).then((inbox) => {
    const i = inbox as HumanlessInbox;
    log.set({ message: i.email ?? i.id, consoleProps: () => ({ yielded: i }) }).end();
    return i;
  });
});

Cypress.Commands.add("humanlessCode", (inbox: InboxRef, o?: WaitCommandOptions) => waitFor<string>("code", inbox, o));
Cypress.Commands.add("humanlessLink", (inbox: InboxRef, o?: WaitCommandOptions) => waitFor<string>("link", inbox, o));
Cypress.Commands.add("humanlessMessage", (inbox: InboxRef, o?: WaitCommandOptions) => waitFor<HumanlessMessage>("message", inbox, o));

Cypress.Commands.add("humanlessTotp", (inbox: InboxRef, o: TotpCommandOptions = {}) => {
  const id = idOf(inbox);
  if (o.log !== false) Cypress.log({ name: "humanlessTotp", message: o.secret ? "enrolled authenticator" : "identity secret" });
  // Up to one 30 s TOTP period may be waited out on the Node side.
  return cy.task("humanless:totp", { id, secret: o.secret, fresh: o.fresh ?? true }, { log: false, timeout: TASK_MARGIN_MS + 10_000 });
});

Cypress.Commands.add("humanlessDelete", (inbox: InboxRef) => cy.task("humanless:delete", idOf(inbox), { log: false }));

// Delete every inbox this spec created, pass or fail.
after(() => {
  cy.task("humanless:cleanup", null, { log: false });
});
