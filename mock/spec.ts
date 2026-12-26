/**
 * Lunnoa's public OpenAPI spec (copied in spec/, see spec/SOURCE.md), used by
 * the MOCK server to check request bodies and by tests to check responses.
 */

import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const Ajv = require("ajv").default;

export const SPEC = JSON.parse(readFileSync(new URL("./spec/openapi.public.json", import.meta.url), "utf8"));

const ajv = new Ajv({ allErrors: true, strict: false, validateFormats: false });
ajv.addSchema({ $id: "lunnoa-spec", components: SPEC.components });

type Method = "get" | "post" | "put" | "patch" | "delete";

/** Is `path` (a template such as /api/executions/{executionId}) in the spec for this method? */
export function inSpec(method: string, path: string): boolean {
  return Boolean(SPEC.paths[path]?.[method.toLowerCase() as Method]);
}

function schemaRef(schema: { $ref?: string } | undefined) {
  if (!schema) return undefined;
  return schema.$ref ? { $ref: `lunnoa-spec${schema.$ref}` } : schema;
}

const cache = new Map<string, ((data: unknown) => boolean) & { errors?: unknown }>();

function compile(key: string, schema: object | undefined) {
  if (!schema) return undefined;
  if (!cache.has(key)) cache.set(key, ajv.compile(schema));
  return cache.get(key)!;
}

/** Errors for a request body, or [] if it matches the spec (or the spec has no body schema). */
export function requestBodyErrors(method: string, path: string, body: unknown): string[] {
  const op = SPEC.paths[path]?.[method.toLowerCase() as Method];
  const schema = schemaRef(op?.requestBody?.content?.["application/json"]?.schema);
  const validate = compile(`req ${method} ${path}`, schema);
  if (!validate || validate(body)) return [];
  return (validate.errors as { instancePath: string; message: string }[]).map(
    (e) => `${e.instancePath || "body"} ${e.message}`,
  );
}

/** Errors for a response body against the spec's schema for that status code. */
export function responseBodyErrors(method: string, path: string, status: number, body: unknown): string[] {
  const op = SPEC.paths[path]?.[method.toLowerCase() as Method];
  const schema = schemaRef(op?.responses?.[String(status)]?.content?.["application/json"]?.schema);
  const validate = compile(`res ${method} ${path} ${status}`, schema);
  if (!validate || validate(body)) return [];
  return (validate.errors as { instancePath: string; message: string }[]).map(
    (e) => `${e.instancePath || "body"} ${e.message}`,
  );
}
