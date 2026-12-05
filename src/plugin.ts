/**
 * Node side of cypress-humanless. Register it in cypress.config.ts:
 *
 *   import { defineConfig } from "cypress";
 *   import { setupHumanless } from "cypress-humanless/plugin";
 *
 *   export default defineConfig({
 *     e2e: {
 *       setupNodeEvents(on, config) {
 *         setupHumanless(on, config);
 *         return config;
 *       },
 *     },
 *   });
 *
 * Every API call (including the long wait for an email) runs here, in Node, behind cy.task, so Cypress command
 * timeouts never cut a wait short and the API key never has to reach the browser.
 * For your own apps, or apps you have permission to test.
 */
import { appendFileSync } from "node:fs";
import { Humanless, type HumanlessOptions, type Message } from "humanless";
import {
  DEFAULT_WAIT_SECONDS,
  type HumanlessInbox,
  type InboxOptions,
  type TotpTaskArgs,
  type WaitTaskArgs,
} from "./types.js";

export type { HumanlessInbox, InboxOptions, WaitTaskArgs, TotpTaskArgs } from "./types.js";

export interface SetupHumanlessOptions {
  /** Default: process.env.HUMANLESS_API_KEY, then Cypress env HUMANLESS_API_KEY. */
  apiKey?: string;
  /** Default: process.env.HUMANLESS_BASE_URL or https://api.usehumanless.com. */
  baseUrl?: string;
  /** Custom fetch (tests, proxies). */
  fetch?: HumanlessOptions["fetch"];
}

/** The tasks registered with Cypress (exported for tests and for calling from your own Node code). */
export interface HumanlessTasks {
  "humanless:create": (opts: InboxOptions | null) => Promise<HumanlessInbox>;
  "humanless:wait": (args: WaitTaskArgs) => Promise<string | Message>;
  "humanless:totp": (args: TotpTaskArgs) => Promise<string>;
  "humanless:delete": (id: string) => Promise<null>;
  "humanless:cleanup": () => Promise<number>;
}

/** Minimal shape of Cypress's `on` (avoids a hard type dependency on cypress). */
type OnTask = (event: "task", tasks: Record<string, (arg: any) => unknown>) => void;

const TOTP_MIN_SECONDS = 3;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function fresh<T extends { code: string; seconds_remaining: number }>(read: () => Promise<T>, wantFresh: boolean): Promise<string> {
  const t = await read();
  if (!wantFresh || t.seconds_remaining > TOTP_MIN_SECONDS) return t.code;
  await sleep(t.seconds_remaining * 1000 + 250);
  return (await read()).code;
}

function enrollOptions(source: string) {
  const s = source.trim();
  if (/^otpauth:\/\//i.test(s)) return { otpauthUri: s };
  if (/^data:image\//i.test(s)) return { qrImage: s };
  return { secret: s.replace(/[\s-]/g, "").toUpperCase() };
}

/** Appends an identity id to $HUMANLESS_CLEANUP_FILE (set by usehumanless/setup-humanless) as a crash-proof backstop. */
function recordForCleanup(id: string): void {
  const file = process.env.HUMANLESS_CLEANUP_FILE;
  if (!file) return;
  try {
    appendFileSync(file, `${id}\n`);
  } catch {
    /* best effort */
  }
}

/** Builds the task handlers. `setupHumanless` registers them; tests call them directly. */
export function createHumanlessTasks(opts: SetupHumanlessOptions = {}, cypressEnv: Record<string, unknown> = {}): HumanlessTasks {
  let client: Humanless | undefined;
  const hl = () => {
    if (client) return client;
    const apiKey = opts.apiKey ?? process.env.HUMANLESS_API_KEY ?? (cypressEnv.HUMANLESS_API_KEY as string | undefined);
    if (!apiKey) {
      throw new Error(
        "cypress-humanless: set HUMANLESS_API_KEY in the environment that runs Cypress (or pass setupHumanless(on, config, { apiKey })). " +
          "Get a key at https://api.usehumanless.com/app, or a free 1-hour sandbox key: curl -s -X POST https://api.usehumanless.com/v1/sandbox/keys",
      );
    }
    client = new Humanless({ apiKey, baseUrl: opts.baseUrl, fetch: opts.fetch });
    return client;
  };
  const live = new Set<string>();
  const authenticators = new Map<string, string>(); // `${identityId}\n${source}` -> authenticator id
  const channelsOf = new Map<string, string[]>();

  return {
    async "humanless:create"(o) {
      const idn = await hl().createIdentity({
        channels: o?.channels ?? ["email"],
        ...(o?.domain ? { domain: o.domain } : {}),
        ...(o?.ttlSeconds ? { ttl_seconds: o.ttlSeconds } : {}),
      });
      live.add(idn.identity_id);
      channelsOf.set(idn.identity_id, idn.channels);
      recordForCleanup(idn.identity_id);
      return {
        id: idn.identity_id,
        email: idn.email as string,
        totpSecret: idn.totp_secret,
        channels: idn.channels,
        expiresAt: idn.expires_at,
      };
    },

    async "humanless:wait"({ id, kind, timeout, since }) {
      const w = { identityId: id, timeout: timeout ?? DEFAULT_WAIT_SECONDS, ...(since !== undefined ? { since } : {}) };
      if (kind === "code") return (await hl().waitForCode(w)).code;
      if (kind === "link") return (await hl().waitForLink(w)).url;
      return hl().waitForMessage(w);
    },

    async "humanless:totp"({ id, secret, fresh: wantFresh = true }) {
      if (!secret) {
        const ch = channelsOf.get(id);
        if (ch && !ch.includes("totp")) {
          throw new Error(
            'cypress-humanless: this inbox has no "totp" channel. Create it with cy.humanlessInbox({ channels: ["email", "totp"] }), ' +
              "or pass the setup key your app shows: cy.humanlessTotp(inbox, { secret }).",
          );
        }
        return fresh(() => hl().getTotp(id), wantFresh);
      }
      const key = `${id}\n${secret}`;
      let aid = authenticators.get(key);
      if (!aid) {
        const e = await hl().enrollAuthenticator(id, enrollOptions(secret));
        aid = e.authenticator_id;
        authenticators.set(key, aid);
        if (!wantFresh || e.seconds_remaining > TOTP_MIN_SECONDS) return e.current_code;
      }
      const a = aid;
      return fresh(() => hl().getAuthenticatorCode(id, a), wantFresh);
    },

    async "humanless:delete"(id) {
      live.delete(id);
      await hl().deleteIdentity(id).catch(() => {});
      return null;
    },

    async "humanless:cleanup"() {
      const ids = [...live];
      live.clear();
      if (ids.length === 0) return 0;
      await Promise.all(ids.map((id) => hl().deleteIdentity(id).catch(() => {})));
      return ids.length;
    },
  };
}

/**
 * Registers the cy.task handlers behind cy.humanlessInbox / humanlessCode / humanlessLink / humanlessTotp.
 * Returns the tasks, so you can call `tasks["humanless:cleanup"]()` from your own `after:run` handler.
 */
export function setupHumanless(
  on: OnTask,
  config: { env?: Record<string, unknown> } = {},
  opts: SetupHumanlessOptions = {},
): HumanlessTasks {
  const tasks = createHumanlessTasks(opts, config.env ?? {});
  on("task", tasks as unknown as Record<string, (arg: any) => unknown>);
  return tasks;
}

export default setupHumanless;
