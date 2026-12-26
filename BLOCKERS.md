# Blockers

Problems I ran into while building CallGuard with Lunnoa's public SDK, [`@lunnoa/client`](https://github.com/lunnoa-automate/lunnoa_client) 4.0.0, and its docs. Each one says what I wanted, what I found, how I worked around it, and what I'd suggest.

I don't have a Lunnoa server, so none of this has been checked on a live server.

| # | In one line |
|---|---|
| 1 | Workflow files can't loop, or run branches in parallel and join them again. |
| 2 | There's no way to make an agent always answer in a fixed shape. |

---

## 1. Workflow files can't loop, or join parallel branches

CallGuard has to check every line of a call, one after another. I wanted one workflow that loops over the lines.

**What I found.**

- **Loops.** The [Flow Control docs](https://docs.lunnoa.com/guides/workflows/flow-control) list loop steps such as **For Each** in the visual builder, but don't give their step names. Those names can only be looked up on a running server, so I couldn't write a loop into a workflow file.
- **Parallel branches.** While looking for a loop, I also noticed that a workflow can split into parallel paths, but a workflow file can't join them back together. The [Define locally](https://docs.lunnoa.com/guides/develop/client/define) page says: "The TypeScript steps shape cannot merge paths back together." That's only possible in the visual builder or the more complex "graph" file format.

**Compared with other tools.** Google's Agent Development Kit has ready-made building blocks for exactly these patterns: run agents [in order](https://google.github.io/adk-docs/agents/workflow-agents/sequential-agents/) (SequentialAgent), [at the same time](https://google.github.io/adk-docs/agents/workflow-agents/parallel-agents/) (ParallelAgent), or [in a loop](https://google.github.io/adk-docs/agents/workflow-agents/loop-agents/) (LoopAgent). Lunnoa has the same ideas in its builder (steps, parallel paths with **Merge Paths**, and **For Each**), plus sub-agents. Two of the three just aren't available when you write a workflow as a file.

**My workaround.** A short script goes through the call and starts one workflow run per line ([`src/callguard.ts`](src/callguard.ts)). Each line then gets its own run history and its own approval in Lunnoa.

**Suggested fix.** Document the loop step names, and let the steps file format join parallel paths, so the same patterns can be kept as files in git.

---

## 2. No fixed answer shape for agents

I wanted the judge agent to always answer in the same shape: which rule, breach or not, how confident, and the exact words. I couldn't find a setting for that in the [agent file format](https://docs.lunnoa.com/guides/develop/client/agents/file) or the agent schema.

**Why it matters.** If the agent answers in a different shape, or not in JSON at all, the workflow can't read its answer. For compliance, a broken answer must never let a line through.

**My workaround.** The agent's instructions ask for one JSON object. [`src/judge.ts`](src/judge.ts) checks every reply: a reply that isn't valid JSON, names an unknown rule, or quotes words that aren't in the line is treated as unsure, so the line goes to a person instead of passing.

**Suggested fix.** An "answer shape" setting for agents, a JSON schema the reply must follow, like other agent frameworks offer.
