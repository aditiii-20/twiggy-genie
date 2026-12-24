import { handleMcp } from "@/server/mcp/endpoint";

/** Streamable HTTP. No call needs longer, so a stuck one can't hold a server for minutes. */
export const maxDuration = 30;

export { handleMcp as POST, handleMcp as GET, handleMcp as DELETE };
