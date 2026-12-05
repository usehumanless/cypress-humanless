/** cypress-humanless: the Node plugin. Browser commands: import "cypress-humanless/support" in cypress/support/e2e.ts. */
export { setupHumanless, createHumanlessTasks, type SetupHumanlessOptions, type HumanlessTasks } from "./plugin.js";
export { setupHumanless as default } from "./plugin.js";
export type { HumanlessInbox, HumanlessMessage, InboxOptions, WaitCommandOptions, TotpCommandOptions } from "./types.js";
