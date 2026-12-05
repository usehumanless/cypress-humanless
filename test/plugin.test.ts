import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FakeApi } from "./fake-api.js";
import { createHumanlessTasks, setupHumanless } from "../src/plugin.js";

let api: FakeApi;
const tasks = () => createHumanlessTasks({ apiKey: api.key, baseUrl: "http://api.test", fetch: api.fetch });

beforeEach(() => {
  api = new FakeApi();
});

describe("setupHumanless", () => {
  it("registers the five tasks with on('task')", () => {
    const registered: Record<string, unknown> = {};
    setupHumanless((event, t) => {
      expect(event).toBe("task");
      Object.assign(registered, t);
    }, { env: {} }, { apiKey: "x" });
    expect(Object.keys(registered).sort()).toEqual(
      ["humanless:cleanup", "humanless:create", "humanless:delete", "humanless:totp", "humanless:wait"],
    );
  });

  it("reads the key from Cypress env when the process env has none", async () => {
    const saved = process.env.HUMANLESS_API_KEY;
    delete process.env.HUMANLESS_API_KEY;
    const t = createHumanlessTasks({ baseUrl: "http://api.test", fetch: api.fetch }, { HUMANLESS_API_KEY: api.key });
    expect((await t["humanless:create"](null)).email).toContain("@");
    if (saved) process.env.HUMANLESS_API_KEY = saved;
  });

  it("explains how to set the key when none is configured (only when a task runs)", async () => {
    const saved = process.env.HUMANLESS_API_KEY;
    delete process.env.HUMANLESS_API_KEY;
    const t = createHumanlessTasks({ fetch: api.fetch });
    await expect(t["humanless:create"](null)).rejects.toThrow(/HUMANLESS_API_KEY/);
    if (saved) process.env.HUMANLESS_API_KEY = saved;
  });
});

describe("tasks", () => {
  let file: string;
  beforeEach(() => {
    file = join(mkdtempSync(join(tmpdir(), "cy-hl-")), "ids");
    process.env.HUMANLESS_CLEANUP_FILE = file;
  });
  afterEach(() => {
    delete process.env.HUMANLESS_CLEANUP_FILE;
  });

  it("create maps options and returns a JSON inbox; ids go to the cleanup file", async () => {
    const t = tasks();
    const inbox = await t["humanless:create"]({ channels: ["email", "totp"], ttlSeconds: 600, domain: "inbox.usehumanless.com" });
    expect(inbox).toMatchObject({ email: expect.stringContaining("@"), totpSecret: "JBSWY3DPEHPK3PXP", channels: ["email", "totp"] });
    expect(api.calls[0]!.body).toEqual({ channels: ["email", "totp"], ttl_seconds: 600, domain: "inbox.usehumanless.com" });
    expect(readFileSync(file, "utf8")).toBe(`${inbox.id}\n`);
  });

  it("wait returns the code, the link or the whole message, and passes timeout/since", async () => {
    const t = tasks();
    const { id } = await t["humanless:create"](null);
    api.deliver(id, { code: "482913" });
    api.deliver(id, { url: "http://localhost:3000/magic" });
    api.deliver(id, { subject: "Hi" });
    expect(await t["humanless:wait"]({ id, kind: "code", timeout: 5 })).toBe("482913");
    expect(await t["humanless:wait"]({ id, kind: "link", timeout: 5 })).toBe("http://localhost:3000/magic");
    expect(await t["humanless:wait"]({ id, kind: "message", timeout: 5 })).toMatchObject({ subject: "Hi" });
    const since = Date.now() - 60_000;
    api.deliver(id, { code: "111111" });
    await t["humanless:wait"]({ id, kind: "code", timeout: 5, since });
    expect(api.calls.at(-1)!.query.since).toBe(String(since));
  });

  it("wait times out with a clear error", async () => {
    const t = tasks();
    const { id } = await t["humanless:create"](null);
    await expect(t["humanless:wait"]({ id, kind: "code", timeout: 0.01 })).rejects.toThrow(/timeout/);
  });

  it("totp uses the identity secret and skips a code about to expire", async () => {
    const t = tasks();
    const { id } = await t["humanless:create"]({ channels: ["email", "totp"] });
    api.totpQueue.push({ code: "000001", seconds_remaining: 1 }, { code: "000002", seconds_remaining: 30 });
    expect(await t["humanless:totp"]({ id })).toBe("000002");
    api.totpQueue.push({ code: "000003", seconds_remaining: 1 });
    expect(await t["humanless:totp"]({ id, fresh: false })).toBe("000003");
  });

  it("totp without the totp channel and without a secret explains both options", async () => {
    const t = tasks();
    const { id } = await t["humanless:create"](null);
    await expect(t["humanless:totp"]({ id })).rejects.toThrow(/"totp" channel.*\{ secret \}/s);
  });

  it("totp with a setup key enrolls it once, then reads codes from it", async () => {
    const t = tasks();
    const { id } = await t["humanless:create"](null);
    expect(await t["humanless:totp"]({ id, secret: "jbsw y3dp ehpk 3pxp" })).toBe("111111"); // enrollment's current code
    expect(await t["humanless:totp"]({ id, secret: "jbsw y3dp ehpk 3pxp" })).toBe("222222");
    expect(api.calls.filter((c) => c.method === "POST" && c.path.endsWith("/authenticators"))).toHaveLength(1);
    expect([...api.authenticators.values()][0]!.body).toMatchObject({ secret: "JBSWY3DPEHPK3PXP" });
    await t["humanless:totp"]({ id, secret: "otpauth://totp/Acme:me?secret=ABC&issuer=Acme" });
    expect([...api.authenticators.values()][1]!.body).toMatchObject({ otpauth_uri: "otpauth://totp/Acme:me?secret=ABC&issuer=Acme" });
  });

  it("cleanup deletes every inbox not yet deleted, and only once", async () => {
    const t = tasks();
    const a = await t["humanless:create"](null);
    const b = await t["humanless:create"](null);
    const c = await t["humanless:create"](null);
    expect(await t["humanless:delete"](c.id)).toBeNull();
    expect(await t["humanless:cleanup"]()).toBe(2);
    expect(await t["humanless:cleanup"]()).toBe(0);
    expect([a, b, c].every((i) => api.identities.get(i.id)!.status === "deleted")).toBe(true);
    expect(api.calls.filter((x) => x.method === "DELETE")).toHaveLength(3);
  });
});
