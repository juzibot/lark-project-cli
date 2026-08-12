#!/usr/bin/env node

import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { getMissingConfigKeys, isConfigComplete } from '../utils/config-path';
import { getApiClient } from '../services/api-client';
import { createMcpServer } from './server';

async function main(): Promise<void> {
  if (!isConfigComplete()) {
    throw new Error(`MCP 配置不完整，缺少: ${getMissingConfigKeys().join(', ')}`);
  }

  const client = getApiClient();
  await client.initTypeKeyMapping();
  const server = createMcpServer(client);
  await server.connect(new StdioServerTransport());
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
});
