/**
 * Start the MOCK Lunnoa server and CallGuard's web page together: npm run app
 *
 *   CallGuard page:  http://localhost:3000
 *   MOCK Lunnoa:     http://127.0.0.1:4010  (read-only view of what it holds)
 *
 * To use a real Lunnoa server instead, set LUNNOA_URL, LUNNOA_API_KEY and
 * LUNNOA_REVIEWER_TOKEN; the mock is then not started.
 */

import { createMockLunnoa } from "../mock/server.ts";
import { startWeb } from "../src/web/server.ts";

const real = process.env.LUNNOA_URL;
if (real && (!process.env.LUNNOA_API_KEY || !process.env.LUNNOA_REVIEWER_TOKEN)) {
  console.error("With LUNNOA_URL set, also set LUNNOA_API_KEY and LUNNOA_REVIEWER_TOKEN.");
  process.exit(1);
}
let lunnoaUrl = real ?? "";
if (!real) {
  ({ url: lunnoaUrl } = await createMockLunnoa().listen(Number(process.env.MOCK_PORT ?? 4010)));
}

const web = await startWeb(
  {
    lunnoaUrl,
    apiKey: process.env.LUNNOA_API_KEY ?? "lna_mock_runner",
    reviewerToken: process.env.LUNNOA_REVIEWER_TOKEN ?? "mock-reviewer-alex",
    isMock: !real,
  },
  Number(process.env.PORT ?? 3000),
);

console.log(`
  CallGuard:   ${web.url}
  Lunnoa:      ${lunnoaUrl}${real ? "" : "   <- MOCK, not real Lunnoa (open it to see what it holds)"}

  Open ${web.url}, pick a call, press Replay, then review the unsure lines.
  Ctrl-C to stop.
`);
