import { defineConfig } from "vite";
import { fileURLToPath } from "node:url";

export default defineConfig({
  resolve: { alias: { "@studio/i18n": fileURLToPath(new URL("./src/i18n", import.meta.url)) } },
});
