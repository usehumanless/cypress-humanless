import { defineConfig } from "cypress";
// In your project: import { setupHumanless } from "cypress-humanless/plugin";
import { setupHumanless } from "./src/plugin.js";

// The example spec signs up to the Humanless sandbox's "Acme" demo app. Run it with a sandbox key:
//   export HUMANLESS_API_KEY=$(curl -s -X POST https://api.usehumanless.com/v1/sandbox/keys | jq -r .key)
//   npm run cy:live
export default defineConfig({
  e2e: {
    baseUrl: process.env.HUMANLESS_BASE_URL ?? "https://api.usehumanless.com",
    supportFile: "cypress/support/e2e.ts",
    video: false,
    setupNodeEvents(on, config) {
      setupHumanless(on, config);
      return config;
    },
  },
});
