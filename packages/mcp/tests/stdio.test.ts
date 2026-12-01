import { PassThrough } from 'node:stream';

import { describe, expect, it } from 'vitest';

import { startStdioServer } from '../src';

describe('@vizbl/mcp stdio server', () => {
  it('starts without writing to stdout before MCP messages', async () => {
    const stdin = new PassThrough();
    const stdout = new PassThrough();
    const chunks: Buffer[] = [];

    stdout.on('data', (chunk: Buffer) => {
      chunks.push(chunk);
    });

    const running = await startStdioServer({
      getClient: () => {
        throw new Error('client should not be created during startup');
      },
      stdin,
      stdout,
    });

    await new Promise((resolve) => setTimeout(resolve, 25));
    await running.close();

    expect(Buffer.concat(chunks).toString('utf8')).toBe('');
  });
});
