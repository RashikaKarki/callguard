/**
 * MOCK Lunnoa server.
 *
 * This is NOT Lunnoa. It is a small stand-in so CallGuard can be run and
 * tested without a Lunnoa server. It implements only the endpoints CallGuard
 * calls through @lunnoa/client 4.0.0, with shapes taken from:
 *   - Lunnoa's public OpenAPI spec (mock/spec/openapi.public.json), for routes in the spec;
 *   - the SDK's own types (RequestsResource), for /api/requests/*, which the spec does not include.
 * Request bodies for routes in the spec are checked against the spec.
 *
 * What it fakes, and how real Lunnoa may differ:
 *   - The compliance-judge agent answers with hand-written replies (canned-judge.ts), not an AI model.
 *   - It runs only the actions CallGuard uses, and only the way the docs describe them.
 *   - Users are just bearer tokens. The token that starts a run is "the requester".
 * Every response carries the header `x-lunnoa-mock: true`.
 */

import { createHash, randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { cannedReply } from "./canned-judge.ts";
import { inSpec, requestBodyErrors, responseBodyErrors } from "./spec.ts";
import { renderView } from "./view.ts";


interface WireStep {
  key?: string;
  name?: string;
  appId: string;
  actionId: string;
  input?: Record<string, unknown>;
  paths?: { label: string; when?: { field: string; condition: string; value?: string }[][]; steps: WireStep[] }[];
}

interface Workflow {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  trigger?: { triggerId: string; inputs?: { id: string; required?: boolean }[] };
  steps: WireStep[];
}

interface PathStep {
  nodeId: string;
  label: string;
  appId: string;
  actionId: string;
  status: "SUCCESS" | "FAILED" | "NEEDS_INPUT";
  startTime: string;
  endTime?: string;
  approvalStatus?: "pending" | "approved" | "rejected";
}

interface Execution {
  id: string;
  executionNumber: number;
  workflowId: string;
  startedBy: string;
  status: "RUNNING" | "SUCCESS" | "FAILED" | "NEEDS_INPUT";
  statusMessage: string | null;
  createdAt: string;
  stoppedAt: string | null;
  inputs: Record<string, unknown>;
  outputs: Record<string, unknown>;
  executionPath: PathStep[];
}

interface Decision {
  decision: "approved" | "rejected";
  comment?: string;
  decidedBy: string;
  decidedAt: string;
  requestHash: string;
}

interface MockRequest {
  requestId: string;
  executionId: string;
  nodeId: string;
  title: string;
  status: "pending" | "approved" | "rejected";
  createdAt: string;
  updatedAt: string;
  expiresAt: string | null;
  requestedBy: string;
  requiredCount: number;
  roleIds: string[];
  requesterMayNotApprove: boolean;
  snapshot: { v: 1; requestedAt: string; description?: string; details: { label: string; value: string }[] };
  requestHash: string;
  decisions: Decision[];
  /** What to run after the decision: the step's Approved / Rejected paths. */
  paths: NonNullable<WireStep["paths"]>;
}

export interface MockState {
  agents: Map<string, { id: string; slug: string; name: string; instructions: string; model?: string }>;
  workflows: Map<string, Workflow>;
  tasks: Map<string, { id: string; agentId: string; name: string; createdBy: string }>;
  executions: Map<string, Execution>;
  requests: Map<string, MockRequest>;
  log: string[];
}

const now = () => new Date().toISOString();
const sha256 = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}


const REF = /^=\{\{step:([^,}]+)((?:,[^,}]+)*)\}\}$/;

function resolve(value: unknown, ex: Execution): unknown {
  if (typeof value === "string") {
    const m = value.match(REF);
    if (!m) return value;
    const [key, ...path] = [m[1]!, ...(m[2] ? m[2].slice(1).split(",") : [])];
    let v: unknown = key === "trigger" ? ex.inputs : ex.outputs[key];
    for (const p of path) v = (v as Record<string, unknown> | undefined)?.[p];
    return v ?? "";
  }
  if (Array.isArray(value)) return value.map((v) => resolve(v, ex));
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, resolve(v, ex)]));
  }
  return value;
}

/** Conditional Paths, as documented: groups OR-ed, conditions AND-ed, every matching path runs. */
function conditionHolds(actual: unknown, condition: string, expected = ""): boolean {
  const a = String(actual);
  const numeric = a.trim() !== "" && !Number.isNaN(Number(a)) && !Number.isNaN(Number(expected));
  const cmp = numeric ? Number(a) - Number(expected) : a.localeCompare(expected);
  switch (condition) {
    case "equals":
      return a === expected;
    case "does_not_equal":
      return a !== expected;
    case "is_greater_than":
      return cmp > 0;
    case "is_greater_than_or_equal_to":
      return cmp >= 0;
    case "is_less_than":
      return cmp < 0;
    case "is_less_than_or_equal_to":
      return cmp <= 0;
    default:
      throw new HttpError(501, `MOCK: condition "${condition}" is not implemented in the mock`);
  }
}

function makeEngine(state: MockState) {
  function record(ex: Execution, step: WireStep, status: PathStep["status"]): PathStep {
    const entry: PathStep = {
      nodeId: step.key ?? randomUUID(),
      label: step.name ?? step.actionId,
      appId: step.appId,
      actionId: step.actionId,
      status,
      startTime: now(),
      ...(status === "NEEDS_INPUT" ? {} : { endTime: now() }),
    };
    ex.executionPath.push(entry);
    return entry;
  }

  /** Run steps in order. Returns false if the run paused for a Request. */
  function runSteps(ex: Execution, steps: WireStep[]): boolean {
    for (const step of steps) {
      const input = (resolve(step.input ?? {}, ex) ?? {}) as Record<string, unknown>;
      switch (step.actionId) {
        case "text_action_concatenate": {
          const texts = Array.isArray(input.texts) ? input.texts : [];
          ex.outputs[step.key ?? ""] = { result: texts.map(String).join("") };
          record(ex, step, "SUCCESS");
          break;
        }
        case "flow-control_action_conditional-paths": {
          record(ex, step, "SUCCESS");
          for (const path of step.paths ?? []) {
            const match =
              !path.when || path.when.some((g) => g.every((c) => conditionHolds(resolve(c.field, ex), c.condition, c.value)));
            if (match && !runSteps(ex, path.steps)) return false;
          }
          return true;
        }
        case "flow-control_action_request": {
          if (input.type !== "approval") throw new HttpError(501, "MOCK: only approval Requests are implemented");
          const entry = record(ex, step, "NEEDS_INPUT");
          entry.approvalStatus = "pending";
          const details = Object.entries((input.details as Record<string, unknown>) ?? {}).map(([label, value]) => ({
            label,
            value: String(value),
          }));
          const snapshot = {
            v: 1 as const,
            requestedAt: now(),
            description: input.instructions as string | undefined,
            details,
          };
          const hours = Number(input.expiryHours);
          const req: MockRequest = {
            requestId: randomUUID(),
            executionId: ex.id,
            nodeId: entry.nodeId,
            title: String(input.title),
            status: "pending",
            createdAt: now(),
            updatedAt: now(),
            expiresAt: hours > 0 ? new Date(Date.now() + hours * 3_600_000).toISOString() : null,
            requestedBy: ex.startedBy,
            requiredCount: Number(input.requiredCount ?? 1),
            roleIds: (input.roleIds as string[]) ?? [],
            requesterMayNotApprove: input.requesterMayNotApprove !== "false",
            snapshot,
            requestHash: sha256(snapshot),
            decisions: [],
            paths: step.paths ?? [],
          };
          state.requests.set(req.requestId, req);
          ex.status = "NEEDS_INPUT";
          ex.statusMessage = `Waiting for request ${req.requestId}`;
          state.log.push(`request ${req.requestId} opened for execution ${ex.id}`);
          return false;
        }
        default:
          record(ex, step, "FAILED");
          throw new HttpError(501, `MOCK: action "${step.actionId}" is not implemented in the mock`);
      }
    }
    return true;
  }

  function finish(ex: Execution, completed: boolean) {
    if (completed) {
      ex.status = "SUCCESS";
      ex.statusMessage = null;
      ex.stoppedAt = now();
    }
  }

  function execute(workflow: Workflow, inputs: Record<string, unknown>, startedBy: string): Execution {
    for (const field of workflow.trigger?.inputs ?? []) {
      if (field.required && (inputs[field.id] === undefined || inputs[field.id] === "")) {
        throw new HttpError(400, `MOCK: required input "${field.id}" is missing`);
      }
    }
    const ex: Execution = {
      id: randomUUID(),
      executionNumber: state.executions.size + 1,
      workflowId: workflow.id,
      startedBy,
      status: "RUNNING",
      statusMessage: null,
      createdAt: now(),
      stoppedAt: null,
      inputs,
      outputs: {},
      executionPath: [],
    };
    state.executions.set(ex.id, ex);
    try {
      finish(ex, runSteps(ex, workflow.steps));
    } catch (e) {
      ex.status = "FAILED";
      ex.statusMessage = (e as Error).message;
      ex.stoppedAt = now();
    }
    return ex;
  }

  function decide(req: MockRequest, decision: Decision["decision"], comment: string | undefined, by: string) {
    if (req.status !== "pending") throw new HttpError(409, `MOCK: request is already ${req.status}`);
    if (req.requesterMayNotApprove && by === req.requestedBy) {
      throw new HttpError(403, "MOCK: the person who started the run may not decide it (four-eyes)");
    }
    req.decisions.push({ decision, comment, decidedBy: by, decidedAt: now(), requestHash: req.requestHash });
    req.status = decision;
    req.updatedAt = now();
    const ex = state.executions.get(req.executionId)!;
    const node = ex.executionPath.find((s) => s.nodeId === req.nodeId)!;
    node.status = "SUCCESS";
    node.endTime = now();
    node.approvalStatus = decision;
    ex.outputs[req.nodeId] = { status: decision, approved: decision === "approved", comment: comment ?? "" };
    ex.status = "RUNNING";
    const path = req.paths.find((p) => p.label === (decision === "approved" ? "Approved" : "Rejected"));
    finish(ex, runSteps(ex, path?.steps ?? []));
    state.log.push(`request ${req.requestId} ${decision} by ${by}`);
  }

  return { execute, decide };
}


type Handler = (ctx: {
  params: Record<string, string>;
  query: URLSearchParams;
  body: any;
  caller: string;
}) => { status?: number; body: unknown };

interface Route {
  method: "GET" | "POST";
  path: string;
  /** false for routes the SDK calls that are missing from Lunnoa's public spec. */
  inPublicSpec: boolean;
  handler: Handler;
}

function requestItem(req: MockRequest, caller: string, workflow?: Workflow) {
  return {
    requestId: req.requestId,
    type: "approval",
    source: "workflow",
    executionId: req.executionId,
    nodeId: req.nodeId,
    title: req.title,
    status: req.status,
    expiresAt: req.expiresAt ?? undefined,
    createdAt: req.createdAt,
    updatedAt: req.updatedAt,
    canDecide: req.status === "pending" && !(req.requesterMayNotApprove && caller === req.requestedBy),
    workflow: workflow ? { id: workflow.id, name: workflow.name } : undefined,
    requiredCount: req.requiredCount,
    receivedApprovals: req.decisions.filter((d) => d.decision === "approved").length,
    isRequester: caller === req.requestedBy,
    excludeRequester: req.requesterMayNotApprove,
    request: req.snapshot,
    myDecision: req.decisions.find((d) => d.decidedBy === caller),
  };
}

export interface MockOptions {
  /** Also check every response against Lunnoa's spec (used by the tests). */
  checkResponses?: boolean;
}

export function createMockLunnoa(options: MockOptions = {}) {
  const state: MockState = {
    agents: new Map(),
    workflows: new Map(),
    tasks: new Map(),
    executions: new Map(),
    requests: new Map(),
    log: [],
  };
  const engine = makeEngine(state);
  const get = <T>(map: Map<string, T>, id: string, what: string): T => {
    const v = map.get(id);
    if (!v) throw new HttpError(404, `MOCK: ${what} ${id} not found`);
    return v;
  };
  const workflowOf = (req: MockRequest) => state.workflows.get(state.executions.get(req.executionId)?.workflowId ?? "");

  const routes: Route[] = [
    {
      method: "POST",
      path: "/api/workflows/upsert",
      inPublicSpec: true,
      handler: ({ body }) => {
        const existing = [...state.workflows.values()].find((w) => w.slug === body.slug);
        const wf: Workflow = {
          id: existing?.id ?? randomUUID(),
          slug: body.slug,
          name: body.name,
          description: body.description ?? null,
          trigger: body.trigger,
          steps: body.steps,
        };
        state.workflows.set(wf.id, wf);
        return { body: { id: wf.id, name: wf.name, slug: wf.slug, description: wf.description, codeSource: "synced", revision: sha256(body), definition: body } };
      },
    },
    {
      method: "POST",
      path: "/api/agents/upsert",
      inPublicSpec: true,
      handler: ({ body }) => {
        const existing = [...state.agents.values()].find((a) => a.slug === body.slug);
        const agent = { id: existing?.id ?? randomUUID(), slug: body.slug, name: body.name, instructions: body.instructions, model: body.model };
        state.agents.set(agent.id, agent);
        return {
          body: {
            id: agent.id,
            name: agent.name,
            slug: agent.slug,
            instructions: agent.instructions,
            FK_aiConnectionId: null,
            codeSource: "synced",
            revision: sha256(body),
            definition: body,
          },
        };
      },
    },
    {
      method: "POST",
      path: "/api/agents/{agentId}/tasks",
      inPublicSpec: true,
      handler: ({ params, body, caller }) => {
        get(state.agents, params.agentId!, "agent");
        const task = { id: randomUUID(), agentId: params.agentId!, name: body.name, createdBy: caller };
        state.tasks.set(task.id, task);
        return { status: 201, body: { id: task.id, name: task.name, isStreaming: false, lastActivityAt: null, createdAt: now() } };
      },
    },
    {
      method: "POST",
      path: "/api/agents/{agentId}/tasks/{taskId}/message",
      inPublicSpec: true,
      handler: ({ params, body }) => {
        get(state.tasks, params.taskId!, "task");
        const last = body.messages?.at(-1);
        const text: string = (last?.parts ?? []).map((p: { text?: string }) => p.text ?? "").join("\n");
        const line = text.match(/^RATE THIS LINE[^\n]*\n"(.*)"$/m)?.[1] ?? "";
        return { body: cannedReply(line) };
      },
    },
    {
      method: "POST",
      path: "/api/executions/workflows/{workflowId}/execute",
      inPublicSpec: true,
      handler: ({ params, body, caller }) => {
        const wf = get(state.workflows, params.workflowId!, "workflow");
        const ex = engine.execute(wf, body.inputData ?? {}, caller);
        return { status: 201, body: { id: ex.id } };
      },
    },
    {
      method: "GET",
      path: "/api/executions/{executionId}",
      inPublicSpec: true,
      handler: ({ params, query }) => {
        const ex = get(state.executions, params.executionId!, "execution");
        const full: Record<string, unknown> = {
          id: ex.id,
            executionNumber: ex.executionNumber,
            status: ex.status,
            statusMessage: ex.statusMessage,
            createdAt: ex.createdAt,
            startedAt: ex.createdAt,
            stoppedAt: ex.stoppedAt,
            output: ex.outputs,
            executionPath: ex.executionPath,
        };
        const wanted = query.get("expansion")?.split(",");
        const body = wanted ? Object.fromEntries(Object.entries(full).filter(([k]) => k === "id" || wanted.includes(k))) : full;
        return { body };
      },
    },
    {
      method: "GET",
      path: "/api/requests/inbox",
      inPublicSpec: false,
      handler: ({ query, caller }) => {
        const wanted = query.get("status") ?? "pending";
        const items = [...state.requests.values()]
          .filter((r) => (wanted === "pending" ? r.status === "pending" : r.status !== "pending"))
          .map((r) => requestItem(r, caller, workflowOf(r)));
        return { body: { items } };
      },
    },
    {
      method: "GET",
      path: "/api/requests/{requestId}",
      inPublicSpec: false,
      handler: ({ params, caller }) => {
        const req = get(state.requests, params.requestId!, "request");
        return { body: requestItem(req, caller, workflowOf(req)) };
      },
    },
    {
      method: "POST",
      path: "/api/requests/{requestId}/respond",
      inPublicSpec: false,
      handler: ({ params, body, caller }) => {
        const req = get(state.requests, params.requestId!, "request");
        if (body?.decision !== "approved" && body?.decision !== "rejected") {
          throw new HttpError(400, "MOCK: an approval needs decision approved or rejected");
        }
        engine.decide(req, body.decision, body.comment, caller);
        return {
          body: {
            executionId: req.executionId,
            nodeId: req.nodeId,
            requestId: req.requestId,
            terminal: true,
            canDecide: false,
            approval: { status: req.status },
          },
        };
      },
    },
    {
      method: "GET",
      path: "/api/requests/{requestId}/attestation",
      inPublicSpec: false,
      handler: ({ params }) => {
        const req = get(state.requests, params.requestId!, "request");
        return {
          body: {
            kind: "approval-attestation",
            requestId: req.requestId,
            workspaceId: "mock-workspace",
            executionId: req.executionId,
            nodeId: req.nodeId,
            title: req.title,
            status: req.status,
            requiredCount: req.requiredCount,
            createdAt: req.createdAt,
            updatedAt: req.updatedAt,
            expiresAt: req.expiresAt,
            policy: { roleIds: req.roleIds, requiredCount: req.requiredCount, requesterMayNotApprove: req.requesterMayNotApprove },
            request: req.snapshot,
            requestHash: req.requestHash,
            requestedByWorkspaceUserId: req.requestedBy,
            source: "workflow",
            decisions: req.decisions,
          },
        };
      },
    },
  ];

  function match(method: string, pathname: string) {
    for (const route of routes) {
      if (route.method !== method) continue;
      const names: string[] = [];
      const pattern = new RegExp(
        "^" + route.path.replace(/\{(\w+)\}/g, (_, n) => (names.push(n), "([^/]+)")) + "$",
      );
      const m = pathname.match(pattern);
      if (m) return { route, params: Object.fromEntries(names.map((n, i) => [n, decodeURIComponent(m[i + 1]!)])) };
    }
    return undefined;
  }

  async function handle(req: IncomingMessage, res: ServerResponse) {
    const send = (status: number, body: unknown) => {
      res.writeHead(status, { "content-type": "application/json", "x-lunnoa-mock": "true" });
      res.end(JSON.stringify(body));
    };
    try {
      const url = new URL(req.url ?? "/", "http://mock");
      if (req.method === "GET" && url.pathname === "/") {
        res.writeHead(200, { "content-type": "text/html; charset=utf-8", "x-lunnoa-mock": "true" });
        res.end(renderView(state));
        return;
      }
      const auth = req.headers.authorization ?? "";
      if (!auth.startsWith("Bearer ") || auth.length <= 7) throw new HttpError(401, "MOCK: missing bearer token");
      const found = match(req.method ?? "GET", url.pathname);
      if (!found) throw new HttpError(404, `MOCK: ${req.method} ${url.pathname} is not implemented in the mock`);

      let raw = "";
      for await (const chunk of req) raw += chunk;
      const body = raw ? JSON.parse(raw) : undefined;
      if (found.route.inPublicSpec) {
        const errors = requestBodyErrors(found.route.method, found.route.path, body);
        if (errors.length) throw new HttpError(400, `MOCK: body does not match Lunnoa's spec: ${errors.join("; ")}`);
      }
      const out = found.route.handler({ params: found.params, query: url.searchParams, body, caller: auth.slice(7) });
      const status = out.status ?? 200;
      if (options.checkResponses && found.route.inPublicSpec) {
        const errors = responseBodyErrors(found.route.method, found.route.path, status, out.body);
        if (errors.length) throw new HttpError(500, `MOCK bug: response does not match Lunnoa's spec: ${errors.join("; ")}`);
      }
      send(status, out.body);
    } catch (e) {
      const status = e instanceof HttpError ? e.status : 500;
      send(status, { statusCode: status, message: (e as Error).message });
    }
  }

  return {
    state,
    routes,
    /** Start listening; port 0 picks a free port. */
    listen(port = 0): Promise<{ url: string; server: Server; close: () => Promise<void> }> {
      const server = createServer((req, res) => void handle(req, res));
      return new Promise((resolveListen) => {
        server.listen(port, "127.0.0.1", () => {
          const { port: actual } = server.address() as AddressInfo;
          resolveListen({
            url: `http://127.0.0.1:${actual}`,
            server,
            close: () => new Promise<void>((done) => server.close(() => done())),
          });
        });
      });
    },
  };
}

export { inSpec };
