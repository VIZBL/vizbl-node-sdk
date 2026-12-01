import { createRequire } from 'node:module';

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

import { createDefaultVizblClientFactory, type VizblMcpClientFactory } from './client';
import { registerVizblTools } from './tools';

const require = createRequire(import.meta.url);
const packageJson = require('../package.json') as { version?: string };

export interface CreateVizblMcpServerOptions {
  getClient?: VizblMcpClientFactory;
}

export function createVizblMcpServer(
  options: CreateVizblMcpServerOptions = {},
): McpServer {
  const server = new McpServer({
    name: 'vizbl',
    version: packageJson.version ?? '0.0.0',
  });

  registerVizblTools(server, options.getClient ?? createDefaultVizblClientFactory());

  return server;
}
