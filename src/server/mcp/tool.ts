import "server-only";
import type { McpServer, StandardSchemaWithJSON, ToolAnnotations } from "@modelcontextprotocol/server";
import { z } from "zod";
import { getDb, type Database } from "@/server/db/client";
import { DomainError } from "@/server/domain/errors";
import type { Diner } from "@/server/domain/identity/access";
import { log } from "@/server/observability/log";

export interface ToolContext {
  db: Database;
  /** From the verified token. There is no other way for a tool to learn who is asking. */
  diner: Diner;
  now: Date;
}

interface ToolDefinition<Input extends z.ZodObject, Output extends z.ZodObject> {
  name: string;
  title: string;
  description: string;
  input: Input;
  output: Output;
  annotations: ToolAnnotations;
  run: (args: z.output<Input>, context: ToolContext) => Promise<unknown>;
}

const snake = (key: string) => key.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);

/** Our services speak camelCase. The brief, the dataset and the tool names use snake_case. */
function toWire(value: unknown): unknown {
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(toWire);
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).flatMap(([k, v]) => (v === undefined ? [] : [[snake(k), toWire(v)]])));
}

/**
 * Errors are JSON text with a stable code. They aren't sent as structured content, because that
 * must match the tool's output schema and some clients reject the whole reply if it doesn't.
 */
const failure = (code: string, message: string, details?: unknown) => ({
  isError: true as const,
  content: [{ type: "text" as const, text: JSON.stringify({ error: { code, message, ...(details === undefined ? {} : { details: toWire(details) }) } }) }],
});

/** Lists the real schema, but lets our own check below give the answer, so every error has one shape. */
function listedOnly(schema: z.ZodObject): StandardSchemaWithJSON<unknown, unknown> {
  const { version, vendor, jsonSchema } = schema["~standard"] as StandardSchemaWithJSON["~standard"];
  return { "~standard": { version, vendor, jsonSchema, validate: (value) => ({ value }) } };
}

/** Models often send null for an option they don't use. */
const withoutNulls = (args: unknown) =>
  typeof args === "object" && args !== null && !Array.isArray(args) ? Object.fromEntries(Object.entries(args).filter(([, v]) => v !== null)) : args;

export type RegisterTool = (server: McpServer, diner: Diner) => void;

/** Everything the tools have in common: validation, time, errors, output checks and logging. */
export function defineTool<Input extends z.ZodObject, Output extends z.ZodObject>(tool: ToolDefinition<Input, Output>): RegisterTool {
  const { name, title, description, input, output, annotations } = tool;

  const call = async (raw: unknown, diner: Diner) => {
    const args = input.safeParse(withoutNulls(raw ?? {}));
    if (!args.success) {
      const problems = args.error.issues.map((i) => ({ field: i.path.join(".") || undefined, problem: i.message }));
      return { code: "INVALID_INPUT", result: failure("INVALID_INPUT", "Some arguments are not valid.", problems) };
    }
    try {
      const value = await tool.run(args.data, { db: getDb(), diner, now: new Date() });
      // Only fields in the output schema leave the server. Anything else is dropped here.
      const structuredContent = output.parse(toWire(value)) as Record<string, unknown>;
      return { code: "OK", result: { structuredContent, content: [{ type: "text" as const, text: JSON.stringify(structuredContent) }] } };
    } catch (error) {
      if (error instanceof DomainError) return { code: error.code, result: failure(error.code, error.message, error.details) };
      // The SDK would send this error's own message to the client, so it must never get that far.
      log("error", "mcp.unhandled", { tool: name, error });
      return { code: "INTERNAL", result: failure("INTERNAL", "Twiggy couldn't do that just now. Try the same call again in a moment.") };
    }
  };

  return (server, diner) => {
    server.registerTool(name, { title, description, inputSchema: listedOnly(input), outputSchema: output, annotations }, async (raw: unknown) => {
      const startedAt = performance.now();
      const { code, result } = await call(raw, diner);
      log("info", "mcp.tool", { tool: name, code, ms: Math.round(performance.now() - startedAt) });
      return result;
    });
  };
}
