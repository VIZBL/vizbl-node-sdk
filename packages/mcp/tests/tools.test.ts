import { describe, expect, it, vi } from 'vitest';

import {
  createDefaultVizblClientFactory,
  createVizblToolHandlers,
  importModelInputSchema,
  type VizblMcpClient,
} from '../src';

function createClientMock(): VizblMcpClient {
  return {
    objects: {
      delete: vi.fn(async (tinuuid: string) => ({ status: 'deleted', tinuuid })),
      importModel: vi.fn(async (options) => ({
        jobId: 'job-id',
        options,
        status: 'queued',
      })),
      imports: {
        get: vi.fn(async (jobId: string) => ({ jobId, status: 'processing' })),
        wait: vi.fn(async (jobId: string, options) => ({
          jobId,
          options,
          status: 'succeeded',
          tinuuid: 'tin_123',
          url: 'https://go.vizbl.com/tin_123',
        })),
      },
    },
  };
}

describe('@vizbl/mcp tool handlers', () => {
  it('requires VIZBL_API_KEY with a clear error', () => {
    const getClient = createDefaultVizblClientFactory({});

    expect(getClient).toThrow('VIZBL_API_KEY is required');
  });

  it('passes a single file import to @vizbl/node with wait enabled by default', async () => {
    const client = createClientMock();
    const handlers = createVizblToolHandlers(() => client);

    const result = await handlers.importModel({
      file: './chair.glb',
      name: 'Chair',
    });

    expect(client.objects.importModel).toHaveBeenCalledWith({
      file: './chair.glb',
      name: 'Chair',
      wait: true,
    });
    expect(result.structuredContent).toMatchObject({
      jobId: 'job-id',
      status: 'queued',
    });
  });

  it('passes ordered variants to @vizbl/node unchanged', async () => {
    const client = createClientMock();
    const handlers = createVizblToolHandlers(() => client);

    await handlers.importModel({
      name: 'Chair',
      uploadConcurrency: 1,
      variants: [
        { file: './chair-oak.glb', name: 'Oak' },
        { file: './chair-walnut.glb', name: 'Walnut' },
      ],
      wait: false,
    });

    expect(client.objects.importModel).toHaveBeenCalledWith({
      name: 'Chair',
      uploadConcurrency: 1,
      variants: [
        { file: './chair-oak.glb', name: 'Oak' },
        { file: './chair-walnut.glb', name: 'Walnut' },
      ],
      wait: false,
    });
  });

  it('gets and waits for import jobs', async () => {
    const client = createClientMock();
    const handlers = createVizblToolHandlers(() => client);

    await handlers.getImport({ jobId: 'job-id' });
    await handlers.waitImport({
      jobId: 'job-id',
      maxWaitMs: 1000,
      pollIntervalMs: 10,
    });

    expect(client.objects.imports.get).toHaveBeenCalledWith('job-id');
    expect(client.objects.imports.wait).toHaveBeenCalledWith('job-id', {
      maxWaitMs: 1000,
      pollIntervalMs: 10,
    });
  });

  it('deletes objects by tinuuid', async () => {
    const client = createClientMock();
    const handlers = createVizblToolHandlers(() => client);

    await handlers.deleteObject({ tinuuid: 'tin_123' });

    expect(client.objects.delete).toHaveBeenCalledWith('tin_123');
  });

  it('rejects import input with both file and variants', () => {
    expect(
      importModelInputSchema.safeParse({
        file: './chair.glb',
        name: 'Chair',
        variants: [{ file: './chair-oak.glb' }],
      }).success,
    ).toBe(false);
  });

  it('rejects import input with neither file nor variants', () => {
    expect(importModelInputSchema.safeParse({ name: 'Chair' }).success).toBe(false);
  });
});
