import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

import { describe, expect, it, vi } from 'vitest';

import Vizbl, { VizblApiError } from '../src';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    headers: { 'Content-Type': 'application/json' },
    status,
  });
}

describe('Vizbl client', () => {
  it('throws when no API key is provided', () => {
    const previous = process.env['VIZBL_API_KEY'];
    delete process.env['VIZBL_API_KEY'];

    expect(() => new Vizbl()).toThrow(VizblApiError);
    expect(() => new Vizbl()).toThrow('VIZBL_API_KEY');

    if (previous) {
      process.env['VIZBL_API_KEY'] = previous;
    }
  });

  it('uses env API key by default', () => {
    const previous = process.env['VIZBL_API_KEY'];
    process.env['VIZBL_API_KEY'] = 'env_key';

    const client = new Vizbl();

    expect(client.apiKey).toBe('env_key');

    if (previous) {
      process.env['VIZBL_API_KEY'] = previous;
    } else {
      delete process.env['VIZBL_API_KEY'];
    }
  });

  it('does not expose the API key through JSON.stringify or property enumeration', () => {
    const client = new Vizbl({ apiKey: 'super_secret_key' });

    expect(JSON.stringify(client)).not.toContain('super_secret_key');
    expect(Object.keys(client)).not.toContain('apiKey');
    expect(client.apiKey).toBe('super_secret_key');
  });

  it('sends auth, base URL, and SDK user agent for raw methods', async () => {
    let request: Request | undefined;

    const fetchMock: typeof fetch = async (input, init) => {
      request = input instanceof Request ? input : new Request(input, init);
      return jsonResponse({
        status: 'deleted',
        tinuuid: 'tin_123',
      });
    };

    const client = new Vizbl({
      apiKey: 'test_key',
      baseURL: 'https://api.example.com',
      fetch: fetchMock,
    });

    await expect(client.objects.delete('tin_123')).resolves.toEqual({
      status: 'deleted',
      tinuuid: 'tin_123',
    });

    expect(request?.url).toBe('https://api.example.com/developer-api/objects/tin_123');
    expect(request?.headers.get('Authorization')).toBe('Bearer test_key');
    expect(request?.headers.get('User-Agent')).toMatch(/^vizbl-node\//);
    expect(request?.headers.get('X-Vizbl-Client')).toMatch(/^sdk_node\/\d+\.\d+\.\d+$/);
  });

  it('defaultHeaders can override X-Vizbl-Client (a wrapper such as @vizbl/mcp)', async () => {
    let request: Request | undefined;
    const fetchMock: typeof fetch = async (input, init) => {
      request = input instanceof Request ? input : new Request(input, init);
      return new Response(JSON.stringify({ status: 'deleted', tinuuid: 'tin_1' }), { status: 200, headers: { 'content-type': 'application/json' } });
    };
    const client = new Vizbl({ apiKey: 'test_key', baseURL: 'https://api.example.com', fetch: fetchMock, defaultHeaders: { 'X-Vizbl-Client': 'mcp_local/0.1.0' } });
    await client.objects.delete('tin_1');
    expect(request?.headers.get('X-Vizbl-Client')).toBe('mcp_local/0.1.0');
  });

  it('imports a model file with presign upload, job creation, and polling', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'vizbl-sdk-'));
    const filePath = join(dir, 'chair.glb');
    const apiRequests: Array<{ url: string; body?: unknown }> = [];
    const uploadRequests: FormData[] = [];
    let getJobCalls = 0;

    await writeFile(filePath, new Uint8Array([1, 2, 3, 4]));

    const fetchMock: typeof fetch = async (input, init) => {
      const request = input instanceof Request ? input : new Request(input, init);
      const url = new URL(request.url);

      if (url.hostname === 'storage.example.com') {
        uploadRequests.push(await request.formData());
        return new Response(null, { status: 204 });
      }

      const body = request.method === 'GET' ? undefined : await request.clone().json();
      apiRequests.push({ body, url: request.url });

      if (url.pathname === '/developer-api/uploads/presign') {
        return jsonResponse({
          expiresAt: '2026-01-01T01:00:00.000Z',
          maxSizeBytes: 4,
          uploadFields: {
            'Content-Type': 'model/gltf-binary',
            key: 'developer-api/source-uploads/user/upload-id/chair.glb',
            policy: 'policy',
          },
          uploadId: 'upload-id',
          uploadMethod: 'POST',
          uploadUrl: 'https://storage.example.com/upload',
        });
      }

      if (url.pathname === '/developer-api/objects/imports' && request.method === 'POST') {
        return jsonResponse({
          createdAt: '2026-01-01T00:00:00.000Z',
          jobId: 'job-id',
          retryAfterMs: 1,
          status: 'queued',
          updatedAt: '2026-01-01T00:00:00.000Z',
        });
      }

      if (url.pathname === '/developer-api/objects/imports/job-id' && request.method === 'GET') {
        getJobCalls += 1;

        if (getJobCalls === 1) {
          return jsonResponse({
            createdAt: '2026-01-01T00:00:00.000Z',
            jobId: 'job-id',
            retryAfterMs: 1,
            stage: 'creating_object',
            status: 'processing',
            updatedAt: '2026-01-01T00:00:01.000Z',
          });
        }

        return jsonResponse({
          createdAt: '2026-01-01T00:00:00.000Z',
          jobId: 'job-id',
          status: 'succeeded',
          tinuuid: 'tin_123',
          updatedAt: '2026-01-01T00:00:02.000Z',
          url: 'https://go.vizbl.com/tin_123',
        });
      }

      return jsonResponse({ error: ['Unexpected request'], status: 500 }, 500);
    };

    try {
      const client = new Vizbl({
        apiKey: 'test_key',
        baseURL: 'https://api.example.com',
        fetch: fetchMock,
      });

      const result = await client.objects.importModel({
        file: filePath,
        idempotencyKey: 'import-key',
        name: 'Chair',
        wait: { pollIntervalMs: 1, maxWaitMs: 1_000 },
      });

      expect(result).toMatchObject({
        jobId: 'job-id',
        status: 'succeeded',
        tinuuid: 'tin_123',
        url: 'https://go.vizbl.com/tin_123',
      });
      expect(apiRequests[0]?.body).toEqual({
        fileName: 'chair.glb',
        fileSize: 4,
        fileType: 'model/gltf-binary',
        type: 'model_source',
      });
      expect(apiRequests[1]?.body).toEqual({
        name: 'Chair',
        variants: [{ name: 'Chair', uploadId: 'upload-id' }],
      });
      expect(uploadRequests[0]?.get('key')).toBe(
        'developer-api/source-uploads/user/upload-id/chair.glb',
      );
      expect(uploadRequests[0]?.get('file')).toBeInstanceOf(File);
    } finally {
      await rm(dir, { force: true, recursive: true });
    }
  });

  it('limits concurrent variant uploads', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'vizbl-sdk-'));
    const firstPath = join(dir, 'chair-oak.glb');
    const secondPath = join(dir, 'chair-walnut.glb');
    const importBodies: unknown[] = [];
    let activeUploads = 0;
    let maxActiveUploads = 0;

    await writeFile(firstPath, new Uint8Array([1]));
    await writeFile(secondPath, new Uint8Array([2]));

    const fetchMock: typeof fetch = async (input, init) => {
      const request = input instanceof Request ? input : new Request(input, init);
      const url = new URL(request.url);

      if (url.hostname === 'storage.example.com') {
        activeUploads += 1;
        maxActiveUploads = Math.max(maxActiveUploads, activeUploads);
        await new Promise((resolve) => setTimeout(resolve, 5));
        activeUploads -= 1;
        return new Response(null, { status: 204 });
      }

      if (url.pathname === '/developer-api/uploads/presign') {
        const body = await request.clone().json() as { fileName: string };

        return jsonResponse({
          expiresAt: '2026-01-01T01:00:00.000Z',
          maxSizeBytes: 1,
          uploadFields: {
            key: `developer-api/source-uploads/user/${body.fileName}`,
          },
          uploadId: `upload-${body.fileName}`,
          uploadMethod: 'POST',
          uploadUrl: `https://storage.example.com/${body.fileName}`,
        });
      }

      if (url.pathname === '/developer-api/objects/imports' && request.method === 'POST') {
        importBodies.push(await request.clone().json());

        return jsonResponse({
          createdAt: '2026-01-01T00:00:00.000Z',
          jobId: 'job-id',
          status: 'queued',
          updatedAt: '2026-01-01T00:00:00.000Z',
        });
      }

      return jsonResponse({ error: ['Unexpected request'], status: 500 }, 500);
    };

    try {
      const client = new Vizbl({
        apiKey: 'test_key',
        baseURL: 'https://api.example.com',
        fetch: fetchMock,
      });

      await client.objects.importModel({
        name: 'Chair',
        uploadConcurrency: 1,
        variants: [
          { file: firstPath, name: 'Oak' },
          { file: secondPath, name: 'Walnut' },
        ],
      });

      expect(maxActiveUploads).toBe(1);
      expect(importBodies[0]).toEqual({
        name: 'Chair',
        variants: [
          { name: 'Oak', uploadId: 'upload-chair-oak.glb' },
          { name: 'Walnut', uploadId: 'upload-chair-walnut.glb' },
        ],
      });
    } finally {
      await rm(dir, { force: true, recursive: true });
    }
  });

  it('fails requests after timeoutMs', async () => {
    vi.useFakeTimers();

    try {
      const fetchMock: typeof fetch = async (_input, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(init.signal?.reason);
          });
        });

      const client = new Vizbl({
        apiKey: 'test_key',
        baseURL: 'https://api.example.com',
        fetch: fetchMock,
        timeoutMs: 10,
      });

      const assertion = expect(client.objects.delete('tin_123')).rejects.toThrow(
        'Vizbl request timed out',
      );

      await vi.advanceTimersByTimeAsync(10);
      await assertion;
    } finally {
      vi.useRealTimers();
    }
  });

  it('wraps local file read failures in VizblApiError', async () => {
    const client = new Vizbl({
      apiKey: 'test_key',
      baseURL: 'https://api.example.com',
      fetch: async () => {
        throw new Error('fetch should not be called');
      },
    });

    await expect(
      client.objects.importModel({ file: '/nonexistent/chair.glb', name: 'Chair' }),
    ).rejects.toMatchObject({
      name: 'VizblApiError',
      code: 'model_file_read_failed',
    });
  });

  it('wraps direct upload network failures in VizblApiError', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'vizbl-sdk-'));
    const filePath = join(dir, 'chair.glb');
    await writeFile(filePath, new Uint8Array([1, 2, 3, 4]));

    const fetchMock: typeof fetch = async (input, init) => {
      const request = input instanceof Request ? input : new Request(input, init);
      const url = new URL(request.url);

      if (url.hostname === 'storage.example.com') {
        throw new TypeError('network error');
      }

      return jsonResponse({
        expiresAt: '2026-01-01T01:00:00.000Z',
        maxSizeBytes: 4,
        uploadFields: { key: 'k' },
        uploadId: 'upload-id',
        uploadMethod: 'POST',
        uploadUrl: 'https://storage.example.com/upload',
      });
    };

    try {
      const client = new Vizbl({
        apiKey: 'test_key',
        baseURL: 'https://api.example.com',
        fetch: fetchMock,
      });

      await expect(
        client.objects.importModel({ file: filePath, name: 'Chair' }),
      ).rejects.toMatchObject({
        name: 'VizblApiError',
        code: 'upload_failed',
      });
    } finally {
      await rm(dir, { force: true, recursive: true });
    }
  });
});
