#!/usr/bin/env node
import { startStdioServer } from './stdio';

export async function main(): Promise<void> {
  await startStdioServer();
}

main().catch((error) => {
  const message = error instanceof Error ? error.stack ?? error.message : String(error);
  console.error(message);
  process.exitCode = 1;
});
