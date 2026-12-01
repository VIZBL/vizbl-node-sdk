# @vizbl/node

## 0.1.1

### Patch Changes

- ac263d9: Requests carry `X-Vizbl-Client` (`sdk_node/<version>`; `mcp_local/<version>` from `@vizbl/mcp`) so Vizbl can tell SDK and MCP traffic apart from plain HTTP clients. No personal data; `defaultHeaders` can override it.
- 74ead66: `ErrorResponseDto` gains `code`: the machine-readable error id the Developer API now returns with every error (e.g. `shopify.ERROR_ID_TOKEN_INVALID`, `http_error.<STATUS>` when there is no specific one).
- 7c048c9: Add the MIT license and point package metadata at the public GitHub repository (`VIZBL/vizbl-node-sdk`) and the developer docs.

## 0.1.0

### Minor Changes

- 6927fa7: Initial Vizbl Developer API Node.js SDK.
