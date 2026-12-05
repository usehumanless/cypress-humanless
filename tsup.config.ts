import { defineConfig } from "tsup";

export default defineConfig({
  entry: { index: "src/index.ts", plugin: "src/plugin.ts", support: "src/support.ts" },
  format: ["esm", "cjs"],
  dts: true,
  target: "node18",
  external: ["humanless", "cypress"],
  sourcemap: false,
  clean: true,
});
