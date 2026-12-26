import { test } from "node:test";
import assert from "node:assert/strict";
import { LunnoaClient, defineRequest, defineWorkflow } from "@lunnoa/client";

test("the Lunnoa SDK loads", () => {
  assert.equal(typeof LunnoaClient, "function");
  assert.equal(typeof defineWorkflow, "function");
  assert.equal(typeof defineRequest.approval, "function");
});
