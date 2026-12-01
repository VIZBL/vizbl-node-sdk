import { Readable, Writable } from 'node:stream';

import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';

import { createVizblMcpServer, type CreateVizblMcpServerOptions } from './server';

export interface StartStdioServerOptions extends CreateVizblMcpServerOptions {
  stdin?: Readable;
  stdout?: Writable;
}

export async function startStdioServer(options: StartStdioServerOptions = {}) {
  const server = createVizblMcpServer(options);
  const transport = new StdioServerTransport(options.stdin, options.stdout);

  await server.connect(transport);

  return {
    close: () => server.close(),
    server,
  };
}
