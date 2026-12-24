import "server-only";
import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import { dynamicTool, jsonSchema, type ToolSet } from "ai";
import type { Diner } from "@/server/domain/identity/access";
import { createTwiggyServer } from "@/server/mcp/endpoint";
import type { Approval } from "./approval";

/**
 * Connects Genie to the same MCP server that Claude or Cursor would use, for one verified person.
 * It runs in the same process, so there is no network hop and no extra token to keep safe.
 */
export async function connectTools(diner: Diner, approval: Approval | null): Promise<{ tools: ToolSet; close: () => Promise<void> }> {
  const [ours, theirs] = InMemoryTransport.createLinkedPair();
  const server = createTwiggyServer(diner);
  const client = new Client({ name: "genie", version: "1.0.0" });
  await server.connect(theirs);
  await client.connect(ours);

  const call = async (name: string, args: Record<string, unknown>) => {
    const result = await client.callTool({ name, arguments: args });
    if (!result.isError) return result.structuredContent as Record<string, unknown>;
    // Refusals are answers, not crashes: the model has to read the reason and tell the person.
    const [text] = result.content as { text: string }[];
    return JSON.parse(text!.text) as Record<string, unknown>;
  };

  const tools: ToolSet = {};
  for (const { name, description, inputSchema } of (await client.listTools()).tools) {
    if (name === "place_order") continue;
    tools[name] = dynamicTool({ description, inputSchema: jsonSchema(inputSchema as Parameters<typeof jsonSchema>[0]), execute: (args) => call(name, args as Record<string, unknown>) });
  }

  // Without a yes, the tool doesn't exist. With one, it takes no arguments: the id is the one the
  // person was shown, so the model can't choose another.
  if (approval) {
    const { confirmationId, highValue } = approval;
    tools.place_order = dynamicTool({
      description: "Places the order the user has just approved.",
      inputSchema: jsonSchema({ type: "object", properties: {}, additionalProperties: false }),
      execute: async () => {
        const output = await call("place_order", { confirmation_id: confirmationId, confirm_high_value: highValue });
        const askAgain = (output.error as { code?: string } | undefined)?.code === "HIGH_VALUE_NOT_CONFIRMED";
        return askAgain ? { ...output, asked_again_for: confirmationId } : output;
      },
    });
  }
  return {
    tools,
    close: async () => {
      await client.close();
      await server.close();
    },
  };
}
