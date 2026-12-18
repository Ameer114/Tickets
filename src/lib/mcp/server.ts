import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { getMcpServerName } from "@/lib/oauth/config";
import type { McpContext } from "./context";
import { registerAllMcpTools } from "./registry";

export function createMcpServerForContext(ctx: McpContext): McpServer {
  const server = new McpServer(
    {
      name: getMcpServerName(),
      version: "1.0.0",
    },
    {
      capabilities: {
        tools: {
          listChanged: false,
        },
      },
    }
  );

  registerAllMcpTools(server, ctx);
  return server;
}
