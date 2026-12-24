import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { handleMcp } from "@/server/mcp/endpoint";
import { Client as Browser } from "./client";

/** The 2025 protocol, which most assistants still speak, and the 2026 one. */
export const PROTOCOLS = ["legacy", "auto"] as const;
export type Era = (typeof PROTOCOLS)[number];

const URL_ = "http://twiggy.test/mcp";
/** Sends a raw HTTP request to the endpoint. */
export const http = (init: RequestInit & { headers?: Record<string, string> } = {}) =>
  handleMcp(new Request(URL_, { method: "POST", ...init, headers: { host: "twiggy.test", "content-type": "application/json", accept: "application/json, text/event-stream", ...init.headers } }));

export const rpc = (method: string, params: object = {}, id: number | undefined = 1) => JSON.stringify({ jsonrpc: "2.0", ...(id === undefined ? {} : { id }), method, params });

export interface Answer {
  ok: boolean;
  // Tests read many different shapes; the client has already checked each against its schema.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  data: any;
  code: string;
  text: string;
}

/** The official MCP client, connected to our real endpoint. Only the network cable is missing. */
export async function connect(token: string, era: Era = "legacy") {
  const client = new Client({ name: "test", version: "1" }, { versionNegotiation: { mode: era } });
  const transport = new StreamableHTTPClientTransport(new URL(URL_), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
    fetch: async (url, init) => {
      const headers = new Headers(init?.headers);
      headers.set("host", "twiggy.test");
      return handleMcp(new Request(url, { ...init, headers }));
    },
  });
  await client.connect(transport);
  await client.listTools(); // the client now checks every answer against the tool's output schema
  const call = async (name: string, args?: object): Promise<Answer> => {
    const result = await client.callTool({ name, arguments: args as Record<string, unknown> });
    const [first] = result.content as { type: string; text: string }[];
    const text = first?.text ?? "";
    if (result.isError) return { ok: false, data: JSON.parse(text).error, code: JSON.parse(text).error.code, text };
    return { ok: true, data: result.structuredContent, code: "OK", text };
  };
  return { client, call };
}

export async function evalToken(profile: object = {}, headers: Record<string, string> = {}): Promise<string> {
  const { body } = await new Browser(headers).call("POST", "/api/eval/token", { diet: "nonveg", allergens: [], city: "Bengaluru", budget: 500, ...profile });
  return body.token;
}
export const user = async (profile: object = {}, era: Era = "legacy") => connect(await evalToken(profile), era);
