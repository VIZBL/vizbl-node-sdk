# Vizbl MCP (deprecated)

`@vizbl/mcp` is deprecated. Connect your AI assistant to the Vizbl MCP server
instead: it is hosted by Vizbl and has the full, current set of tools.

| | |
| --- | --- |
| Server URL | `https://mcp.vizbl.com/mcp` |
| Transport | Streamable HTTP |
| Authorization | OAuth 2.0 with dynamic client registration |

Claude Code:

```sh
claude mcp add --transport http vizbl https://mcp.vizbl.com/mcp
```

Clients that only run local (stdio) MCP servers can reach it through
[`mcp-remote`](https://www.npmjs.com/package/mcp-remote):

```json
{
  "mcpServers": {
    "vizbl": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "https://mcp.vizbl.com/mcp"]
    }
  }
}
```

- Setup for every client: [developer.vizbl.com/docs/mcp](https://developer.vizbl.com/docs/mcp)
- Tools: [developer.vizbl.com/docs/mcp/tools](https://developer.vizbl.com/docs/mcp/tools)

To call the Vizbl Developer API from your own code or CI, use the
[`@vizbl/node`](https://www.npmjs.com/package/@vizbl/node) SDK.

## Support

- Questions and discussion: [Vizbl Discord](https://discord.gg/vz3T4vBr89)
- Support requests: [support.vizbl.com](https://support.vizbl.com/support/form/createTicket/MQ%253D%253D)
- Bugs and feature requests: [GitHub issues](https://github.com/VIZBL/vizbl-node-sdk/issues)

## License

[MIT](LICENSE)
