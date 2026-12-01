import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';

import type { ImportModelOptions, WaitForImportOptions } from '@vizbl/node';

import type { VizblMcpClientFactory } from './client';

const waitOptionsSchema = z
  .object({
    maxWaitMs: z
      .number()
      .int()
      .positive()
      .describe('Maximum time to wait for the import job, in milliseconds.')
      .optional(),
    pollIntervalMs: z
      .number()
      .int()
      .positive()
      .describe('Polling interval for import job status checks, in milliseconds.')
      .optional(),
  })
  .strict();

const variantSchema = z
  .object({
    file: z
      .string()
      .min(1)
      .describe('Local path to a 3D model file for this variant.'),
    fileName: z
      .string()
      .min(1)
      .describe('Optional file name override for this variant.')
      .optional(),
    fileType: z
      .string()
      .min(1)
      .describe('Optional MIME type override for this variant.')
      .optional(),
    name: z
      .string()
      .min(1)
      .describe('Display name for this model variant.')
      .optional(),
  })
  .strict();

// No ai_generate here on purpose: the Anthropic Connectors Directory rejects
// connectors that generate images via AI models, so the MCP surface never
// requests AI preview generation. VizblClient.importModel still accepts it.
export const importModelInputSchema = z
  .object({
    category: z
      .string()
      .min(1)
      .describe('Optional Vizbl category id for the imported object.')
      .optional(),
    description: z
      .string()
      .describe('Optional public description for the imported object.')
      .optional(),
    file: z
      .string()
      .min(1)
      .describe(
        'Local path to a single 3D model file. Use either file or variants, not both.',
      )
      .optional(),
    idempotencyKey: z
      .string()
      .min(1)
      .describe('Optional idempotency key for safe retries of the same import request.')
      .optional(),
    mechanic: z
      .enum(['all', 'floor', 'wall', 'ceiling'])
      .describe('Placement mechanic for the imported object.')
      .optional(),
    name: z
      .string()
      .min(1)
      .describe('Public name for the imported object. Defaults to the first file name.')
      .optional(),
    tags: z
      .array(z.string().min(1))
      .describe('Optional public tags for the imported object.')
      .optional(),
    uploadConcurrency: z
      .number()
      .int()
      .positive()
      .describe('Maximum number of variant files to upload in parallel. Defaults to 2.')
      .optional(),
    variants: z
      .array(variantSchema)
      .min(1)
      .describe(
        'Ordered model variants for multi-variant imports. The first variant is the main/default variant. Use either variants or file, not both.',
      )
      .optional(),
    wait: z
      .union([z.boolean(), waitOptionsSchema])
      .describe(
        'Whether to wait for import completion. Defaults to true. Pass false to return the queued job immediately.',
      )
      .optional(),
  })
  .strict()
  .refine((data) => Boolean(data.file) !== Boolean(data.variants), {
    message: 'Provide either file or variants, not both and not neither.',
  });

export const getImportInputSchema = z
  .object({
    jobId: z.string().min(1).describe('Import job id returned by vizbl_import_model.'),
  })
  .strict();

export const waitImportInputSchema = z
  .object({
    jobId: z.string().min(1).describe('Import job id returned by vizbl_import_model.'),
    maxWaitMs: z
      .number()
      .int()
      .positive()
      .describe('Maximum time to wait for the import job, in milliseconds.')
      .optional(),
    pollIntervalMs: z
      .number()
      .int()
      .positive()
      .describe('Polling interval for import job status checks, in milliseconds.')
      .optional(),
  })
  .strict();

export const deleteObjectInputSchema = z
  .object({
    tinuuid: z
      .string()
      .min(1)
      .describe('Public Vizbl object tinuuid to delete.'),
  })
  .strict();

export type ImportModelInput = z.infer<typeof importModelInputSchema>;
export type GetImportInput = z.infer<typeof getImportInputSchema>;
export type WaitImportInput = z.infer<typeof waitImportInputSchema>;
export type DeleteObjectInput = z.infer<typeof deleteObjectInputSchema>;

export function createVizblToolHandlers(getClient: VizblMcpClientFactory) {
  return {
    deleteObject: async (input: DeleteObjectInput): Promise<CallToolResult> => {
      const result = await getClient().objects.delete(input.tinuuid);
      return toToolResult(result);
    },
    getImport: async (input: GetImportInput): Promise<CallToolResult> => {
      const result = await getClient().objects.imports.get(input.jobId);
      return toToolResult(result);
    },
    importModel: async (input: ImportModelInput): Promise<CallToolResult> => {
      const result = await getClient().objects.importModel(toImportModelOptions(input));
      return toToolResult(result);
    },
    waitImport: async (input: WaitImportInput): Promise<CallToolResult> => {
      const { jobId, ...options } = input;
      const result = await getClient().objects.imports.wait(jobId, normalizeWaitOptions(options));
      return toToolResult(result);
    },
  };
}

export function registerVizblTools(
  server: McpServer,
  getClient: VizblMcpClientFactory,
): void {
  const handlers = createVizblToolHandlers(getClient);

  server.registerTool(
    'vizbl_import_model',
    {
      annotations: {
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
        readOnlyHint: false,
      },
      description:
        'Use when the user wants to upload/import/create a Vizbl 3D model from local files. Pass file for one model or variants for ordered multi-variant/material imports. Waits for completion by default and returns tinuuid and url when succeeded.',
      inputSchema: importModelInputSchema,
      title: 'Import Vizbl model',
    },
    handlers.importModel,
  );

  server.registerTool(
    'vizbl_get_import',
    {
      annotations: {
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
        readOnlyHint: true,
      },
      description:
        'Use when the user has an import job id and wants the current status, stage, warnings, error, tinuuid, or url without waiting.',
      inputSchema: getImportInputSchema,
      title: 'Get Vizbl import',
    },
    handlers.getImport,
  );

  server.registerTool(
    'vizbl_wait_import',
    {
      annotations: {
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
        readOnlyHint: true,
      },
      description:
        'Use when the user has an import job id and wants to wait until the Vizbl import succeeds, fails, or times out.',
      inputSchema: waitImportInputSchema,
      title: 'Wait for Vizbl import',
    },
    handlers.waitImport,
  );

  server.registerTool(
    'vizbl_delete_object',
    {
      annotations: {
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: true,
        readOnlyHint: false,
      },
      description:
        'Use when the user wants to delete/remove an existing Vizbl object by its public tinuuid.',
      inputSchema: deleteObjectInputSchema,
      title: 'Delete Vizbl object',
    },
    handlers.deleteObject,
  );
}

function toImportModelOptions(input: ImportModelInput): ImportModelOptions {
  const { file, variants, wait, ...rest } = input;

  return {
    ...rest,
    ...(file ? { file } : {}),
    ...(variants ? { variants } : {}),
    wait: wait ?? true,
  };
}

function normalizeWaitOptions(options: WaitForImportOptions): WaitForImportOptions | undefined {
  return options.maxWaitMs || options.pollIntervalMs ? options : undefined;
}

function toToolResult(value: unknown): CallToolResult {
  return {
    content: [
      {
        text: JSON.stringify(value ?? null, null, 2),
        type: 'text',
      },
    ],
    structuredContent: isRecord(value) ? value : { result: value ?? null },
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
