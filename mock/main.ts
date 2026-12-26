/** Run the MOCK Lunnoa server on its own: npm run mock */

import { createMockLunnoa } from "./server.ts";

const port = Number(process.env.MOCK_PORT ?? 4010);
const { url } = await createMockLunnoa().listen(port);

console.log(`
  ================================================================
  MOCK Lunnoa server at ${url}
  This is NOT Lunnoa. It fakes only what CallGuard uses, and the
  compliance-judge agent's answers are hand-written, not AI.
  ================================================================

  In another terminal:
    export LUNNOA_URL=${url}
    export LUNNOA_API_KEY=lna_mock_runner        # starts runs
    export LUNNOA_REVIEWER_TOKEN=mock-reviewer   # a compliance person
    npm run callguard -- replay call-02
`);
