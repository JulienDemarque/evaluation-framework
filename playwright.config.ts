import { defineConfig } from "@playwright/test";
import { randomBytes } from "node:crypto";
const key = process.env.PILOT_TEST_KEY ?? randomBytes(32).toString("hex");
process.env.PILOT_TEST_KEY = key;
export default defineConfig({
  testDir: "./e2e",
  use: {
    baseURL: "http://127.0.0.1:3311",
    channel: process.env.CHROME_CHANNEL,
  },
  webServer: [
    {
      command: "npm exec -w @eval/api -- tsx src/server.ts",
      url: "http://127.0.0.1:4311/health",
      env: {
        PORT: "4311",
        TRACE_KEYS: JSON.stringify({ demo: key }),
        TRACE_DATABASE_URL: "",
        TRACE_DIR: "memory://",
      },
    },
    {
      command: "npm run dev -w @eval/web",
      url: "http://127.0.0.1:3311",
      env: { WEB_PORT: "3311", TRACE_API_PORT: "4311" },
    },
  ],
});
