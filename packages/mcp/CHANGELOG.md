# @vizbl/mcp

## 0.1.1

### Patch Changes

- ac263d9: Requests carry `X-Vizbl-Client` (`sdk_node/<version>`; `mcp_local/<version>` from `@vizbl/mcp`) so Vizbl can tell SDK and MCP traffic apart from plain HTTP clients. No personal data; `defaultHeaders` can override it.
- fa672af: Deprecated in favour of the Vizbl MCP server at `https://mcp.vizbl.com/mcp`: the README and the package description now point there.
- 7c048c9: Add the MIT license and point package metadata at the public GitHub repository (`VIZBL/vizbl-node-sdk`) and the developer docs.
- Updated dependencies [ac263d9]
- Updated dependencies [74ead66]
- Updated dependencies [7c048c9]
  - @vizbl/node@0.1.1

## 0.1.0

### Minor Changes

- 6927fa7: Add the local Vizbl MCP server package.

### Patch Changes

- Updated dependencies [6927fa7]
  - @vizbl/node@0.1.0
