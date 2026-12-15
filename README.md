# cypress-humanless

**Cypress commands for [Humanless](https://usehumanless.com/?utm_source=gh-cypress-humanless&utm_medium=readme): a disposable email inbox per test that returns the parsed OTP code or magic link, plus TOTP codes for authenticator 2FA. Every inbox is deleted after the spec.**

```js
cy.humanlessInbox().then((inbox) => {
  cy.visit("/signup");
  cy.get("#email").type(inbox.email);
  cy.contains("Send code").click();
  cy.humanlessCode(inbox).then((code) => cy.get("#code").type(code));
});
```

> For your own apps, or apps you have permission to test. Never use Humanless to bypass verification on third-party services or to create accounts in bulk.

## Install

```bash
npm i -D cypress-humanless
export HUMANLESS_API_KEY=hl_live_...   # https://api.usehumanless.com/app
```

No key yet? A free 1-hour sandbox key (no account) works with the [Acme demo app](https://api.usehumanless.com/demo/acme):
`curl -s -X POST https://api.usehumanless.com/v1/sandbox/keys`.

**cypress.config.ts**

```ts
import { defineConfig } from "cypress";
import { setupHumanless } from "cypress-humanless/plugin";

export default defineConfig({
  e2e: {
    setupNodeEvents(on, config) {
      setupHumanless(on, config);
      return config;
    },
  },
});
```

**cypress/support/e2e.ts**

```ts
import "cypress-humanless/support";
```

That's all. The key is read on the Node side from `HUMANLESS_API_KEY` (or Cypress env `HUMANLESS_API_KEY`), so it never has to reach the browser.

## Commands

| Command | Yields |
| --- | --- |
| `cy.humanlessInbox(options?)` | `{ id, email, totpSecret, channels, expiresAt }`. Options: `channels` (default `["email"]`, add `"totp"` for an identity TOTP secret), `domain`, `ttlSeconds`. |
| `cy.humanlessCode(inbox, options?)` | The OTP code of the next email that has one, e.g. `"482913"`. |
| `cy.humanlessLink(inbox, options?)` | The magic link URL of the next email that has one. |
| `cy.humanlessMessage(inbox, options?)` | The next message of any type: `{ type, code, url, subject, sender, received_at, raw_snippet }`. |
| `cy.humanlessTotp(inbox, { secret? })` | A current TOTP code. With `secret` (the setup key, `otpauth://` URI or QR data URL your app shows), that authenticator is enrolled once and its codes are returned; without it, the inbox's own TOTP secret is used. Codes with 3 s or less left are skipped (`fresh: false` turns that off). |
| `cy.humanlessDelete(inbox)` | Deletes the inbox now. |

Wait options: `timeout` in seconds (default 60), `since` (Unix ms; default: the next message not returned yet), `log`.

### Long waits do not hit Cypress timeouts

Every wait runs in Node behind `cy.task`, as one push-based long poll against the API. The command gives `cy.task` a timeout 30 s longer than the wait, so `defaultCommandTimeout` and `taskTimeout` never cut it short, and a missing email fails with a clear `timeout: No matching message arrived within 60s`. Need longer? `cy.humanlessCode(inbox, { timeout: 180 })`.

### Cleanup

`cypress-humanless/support` adds a root `after` hook that deletes every inbox the spec created, pass or fail. Inboxes also expire on their own (default 1 hour). To also clean up at the end of the run from your own handler:

```ts
setupNodeEvents(on, config) {
  const humanless = setupHumanless(on, config);
  on("after:run", () => humanless["humanless:cleanup"]());
  return config;
}
```

(The plugin does not register `after:spec` / `after:run` itself, so it never replaces your own handlers for those events.)

## Authenticator 2FA

```js
it("turns on 2FA", () => {
  cy.humanlessInbox().then((inbox) => {
    // ...sign up with inbox.email and open the 2FA setup page...
    cy.get("#setup-key")
      .invoke("text")
      .then((setupKey) => cy.humanlessTotp(inbox, { secret: setupKey.trim() }))
      .then((code) => cy.get("#totp").type(code));
    cy.contains("Turn on 2FA").click();
  });
});
```

A complete example that signs up to the sandbox demo app is in [cypress/e2e/acme.cy.ts](cypress/e2e/acme.cy.ts):

```bash
export HUMANLESS_API_KEY=$(curl -s -X POST https://api.usehumanless.com/v1/sandbox/keys | jq -r .key)
npm run cy:live
```

## CI

With the [`usehumanless/setup-humanless`](https://github.com/usehumanless/setup-humanless) GitHub Action, the key is checked once and exported, and every inbox the plugin creates is also recorded in `$HUMANLESS_CLEANUP_FILE`, so the action's post step deletes it even if the run is cancelled.

```yaml
- uses: usehumanless/setup-humanless@v1
  with:
    api-key: ${{ secrets.HUMANLESS_API_KEY }}
- uses: cypress-io/github-action@v6
```

Email and TOTP work directly in `cypress-humanless`; dedicated US SMS numbers ($5/number/30 days + $0.10/SMS PAYG, or Builder $49/month) are live via the `humanless` SDK inside `cy.task`.

## How it compares

Humanless focuses on the verification step: parsed OTP codes and magic links from one wait call, TOTP (including importing an existing authenticator), and dedicated US SMS numbers. It's free for 25 email/TOTP identities a month.

- Need sending, email previews or deliverability? MailSlurp or Mailosaur fit better. See [Humanless vs MailSlurp](https://usehumanless.com/compare/mailslurp-alternative?utm_source=gh-cypress-humanless&utm_medium=readme) and [Humanless vs Mailosaur](https://usehumanless.com/compare/mailosaur-alternative?utm_source=gh-cypress-humanless&utm_medium=readme).
- Only capturing your own app's mail locally? Mailpit is free.
- All tools side by side: https://usehumanless.com/compare/email-testing-tools?utm_source=gh-cypress-humanless&utm_medium=readme

Docs: https://usehumanless.com/docs?utm_source=gh-cypress-humanless&utm_medium=readme · Playwright: [`@usehumanless/playwright`](https://www.npmjs.com/package/@usehumanless/playwright) · License: MIT
