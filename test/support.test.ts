import { beforeAll, describe, expect, it } from "vitest";
import { DEFAULT_WAIT_SECONDS, TASK_MARGIN_MS } from "../src/types.js";

// A minimal stand-in for the Cypress runtime: records commands, task calls and root hooks.
type Fn = (...a: any[]) => any;
const commands: Record<string, Fn> = {};
const taskCalls: { name: string; arg: unknown; opts: Record<string, unknown> }[] = [];
const hooks: Fn[] = [];
let taskResult: unknown = null;

const chain = (v: unknown) => ({ then: (f: Fn) => chain(f(v)), value: v });
const g = globalThis as Record<string, unknown>;
g.Cypress = {
  Commands: { add: (name: string, fn: Fn) => (commands[name] = fn) },
  log: () => ({ set() { return this; }, end() { return this; } }),
};
g.cy = { task: (name: string, arg: unknown, opts: Record<string, unknown>) => (taskCalls.push({ name, arg, opts }), chain(taskResult)) };
g.after = (fn: Fn) => hooks.push(fn);

beforeAll(async () => {
  await import("../src/support.js");
});

const last = () => taskCalls.at(-1)!;
const inbox = { id: "id-1", email: "a@inbox.usehumanless.com", totpSecret: null, channels: ["email"], expiresAt: "" };

describe("support commands", () => {
  it("registers every command and a root after hook", () => {
    expect(Object.keys(commands).sort()).toEqual(
      ["humanlessCode", "humanlessDelete", "humanlessInbox", "humanlessLink", "humanlessMessage", "humanlessTotp"],
    );
    expect(hooks).toHaveLength(1);
    hooks[0]!();
    expect(last()).toMatchObject({ name: "humanless:cleanup", arg: null });
  });

  it("humanlessInbox creates through the Node task and yields the inbox", () => {
    taskResult = inbox;
    expect(commands.humanlessInbox!({ channels: ["email", "totp"] }).value).toEqual(inbox);
    expect(last()).toMatchObject({ name: "humanless:create", arg: { channels: ["email", "totp"] } });
  });

  it("humanlessCode runs the wait in Node with a task timeout above the wait", () => {
    taskResult = "482913";
    expect(commands.humanlessCode!(inbox).value).toBe("482913");
    expect(last()).toMatchObject({ name: "humanless:wait", arg: { id: "id-1", kind: "code", timeout: DEFAULT_WAIT_SECONDS } });
    expect(last().opts.timeout).toBe(DEFAULT_WAIT_SECONDS * 1000 + TASK_MARGIN_MS);

    commands.humanlessCode!("id-2", { timeout: 300, since: 123 });
    expect(last().arg).toEqual({ id: "id-2", kind: "code", timeout: 300, since: 123 });
    expect(last().opts.timeout).toBe(300_000 + TASK_MARGIN_MS);
  });

  it("humanlessLink / humanlessMessage pick their kind", () => {
    commands.humanlessLink!(inbox);
    expect((last().arg as { kind: string }).kind).toBe("link");
    commands.humanlessMessage!(inbox, { log: false });
    expect((last().arg as { kind: string }).kind).toBe("message");
  });

  it("humanlessTotp passes the setup key and freshness", () => {
    commands.humanlessTotp!(inbox, { secret: "JBSWY3DPEHPK3PXP" });
    expect(last()).toMatchObject({ name: "humanless:totp", arg: { id: "id-1", secret: "JBSWY3DPEHPK3PXP", fresh: true } });
    commands.humanlessTotp!(inbox, { fresh: false });
    expect(last().arg).toMatchObject({ fresh: false });
  });

  it("humanlessDelete deletes by id; a missing inbox is a clear error", () => {
    commands.humanlessDelete!(inbox);
    expect(last()).toMatchObject({ name: "humanless:delete", arg: "id-1" });
    expect(() => commands.humanlessCode!(undefined)).toThrow(/cy\.humanlessInbox/);
  });
});
