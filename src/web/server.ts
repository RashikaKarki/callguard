/**
 * CallGuard's web page: a small Lunnoa app on http://localhost:3000.
 *
 * The browser talks only to this server. This server talks to Lunnoa only
 * through @lunnoa/client, so the same page works against the MOCK or a real
 * Lunnoa server (LUNNOA_URL, LUNNOA_API_KEY, LUNNOA_REVIEWER_TOKEN).
 * Lunnoa keys never reach the browser.
 */

import { readFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { LunnoaApiError, LunnoaClient } from "@lunnoa/client";
import { CALLS, callById } from "../calls.ts";
import { type Deployed, deploy, followCall } from "../callguard.ts";
import { RULES } from "../rules.ts";

export interface WebOptions {
  lunnoaUrl: string;
  apiKey: string;
  reviewerToken: string;
  isMock: boolean;
}

const PAGE = readFileSync(new URL("./page.html", import.meta.url), "utf8");

export async function startWeb(options: WebOptions, port = 3000) {
  const runner = new LunnoaClient({ baseUrl: options.lunnoaUrl, apiKey: options.apiKey });
  const reviewer = new LunnoaClient({ baseUrl: options.lunnoaUrl, accessToken: options.reviewerToken });
  let deployed: Promise<Deployed> | undefined;
  const ids = () => (deployed ??= deploy(runner));

  const json = (res: ServerResponse, status: number, body: unknown) => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
  };

  const readBody = async (req: IncomingMessage) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    return raw ? JSON.parse(raw) : {};
  };

  const lunnoaError = (e: unknown) =>
    e instanceof LunnoaApiError
      ? { status: e.status, message: (e.body as { message?: string })?.message ?? e.message }
      : { status: 500, message: (e as Error).message };

  async function handle(req: IncomingMessage, res: ServerResponse) {
    const url = new URL(req.url ?? "/", "http://localhost");
    try {
      if (req.method === "GET" && url.pathname === "/") {
        res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        return res.end(PAGE);
      }
      if (req.method === "GET" && url.pathname === "/api/setup") {
        return json(res, 200, {
          lunnoaUrl: options.lunnoaUrl,
          isMock: options.isMock,
          rules: RULES,
          calls: CALLS,
        });
      }
      if (req.method === "GET" && url.pathname === "/api/replay") {
        const call = callById(url.searchParams.get("call") ?? "");
        if (!call) return json(res, 404, { message: "unknown call" });
        res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
        const send = (event: string, data: unknown) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
        try {
          await followCall(runner, await ids(), call, (line) => send("line", line));
          send("done", { callId: call.id });
        } catch (e) {
          send("failed", lunnoaError(e));
        }
        return res.end();
      }
      if (req.method === "GET" && url.pathname === "/api/inbox") {
        const status = url.searchParams.get("status") === "done" ? "done" : "pending";
        return json(res, 200, await reviewer.requests.inbox({ status }));
      }
      if (req.method === "GET" && url.pathname === "/api/attestation") {
        return json(res, 200, await reviewer.requests.attestation(url.searchParams.get("id") ?? ""));
      }
      if (req.method === "POST" && url.pathname === "/api/respond") {
        const { requestId, decision, comment, as } = await readBody(req);
        if (decision !== "approved" && decision !== "rejected") return json(res, 400, { message: "bad decision" });
        const client = as === "runner" ? runner : reviewer;
        return json(res, 200, await client.requests.respond(requestId, { decision, comment: comment || undefined }));
      }
      json(res, 404, { message: "not found" });
    } catch (e) {
      const err = lunnoaError(e);
      json(res, err.status, err);
    }
  }

  const server = createServer((req, res) => void handle(req, res));
  await new Promise<void>((done) => server.listen(port, "127.0.0.1", done));
  const actual = (server.address() as AddressInfo).port;
  return {
    url: `http://localhost:${actual}`,
    close: () => new Promise<void>((done) => server.close(() => done())),
  };
}
