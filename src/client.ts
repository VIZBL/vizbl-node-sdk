import { basename, extname } from 'node:path';
import { readFile, stat } from 'node:fs/promises';

import packageJson from '../package.json';
import {
  developerApiCreateObjectImport,
  developerApiDeleteObject,
  developerApiReadObjectImport,
  developerApiPresignUpload,
} from './generated/sdk.gen';
import { createClient, createConfig, type Client } from './generated/client';
import type {
  DeveloperApiCreateObjectImportResponse,
  DeveloperApiObjectDeleteResponseDtoOutput,
  DeveloperApiObjectImportJobResponseDtoOutput,
  DeveloperApiObjectImportRequestDto,
  DeveloperApiPresignUploadResponse,
  DeveloperApiUploadPresignRequestDto,
  DeveloperApiUploadPresignResponseDtoOutput,
} from './generated/types.gen';
import { parseApiError, VizblApiError, VizblImportError } from './errors';

/** Default Vizbl Developer API base URL used by the SDK. */
export const DEFAULT_BASE_URL = 'https://api.vizbl.com';

/** Default delay between import job polling requests. */
export const DEFAULT_POLL_INTERVAL_MS = 2_000;

/** Default maximum time to wait for an import job to finish. */
export const DEFAULT_MAX_WAIT_MS = 15 * 60_000;

/** Default maximum number of model variant files uploaded in parallel. */
export const DEFAULT_UPLOAD_CONCURRENCY = 2;

/** Options for creating a Vizbl SDK client. */
export interface ClientOptions {
  /**
   * Developer API secret key. If omitted, the SDK reads `VIZBL_API_KEY`
   * from the process environment.
   */
  apiKey?: string;

  /**
   * Developer API base URL. Defaults to `VIZBL_BASE_URL` from the process
   * environment, or `https://api.vizbl.com`.
   * Use this to point the SDK at staging or local Developer API deployments.
   */
  baseURL?: string;

  /** Additional headers sent with Developer API requests. */
  defaultHeaders?: Record<string, string>;

  /**
   * Custom Fetch API implementation. Useful for tests, proxies, tracing, or
   * runtimes that do not expose `globalThis.fetch`.
   */
  fetch?: typeof fetch;

  /**
   * Request timeout in milliseconds for Developer API calls and direct storage
   * uploads. Omit or pass a non-positive value to disable SDK timeout wrapping.
   */
  timeoutMs?: number;
}

/** Options for creating an import job through the low-level import API. */
export interface CreateImportOptions {
  /**
   * Optional idempotency key. Reuse the same key when retrying the same import
   * request so the API can safely return the original job instead of creating
   * duplicate work.
   */
  idempotencyKey?: string;

  /** Optional abort signal for cancelling the request. */
  signal?: AbortSignal;
}

/** Options for polling an import job until it reaches a terminal status. */
export interface WaitForImportOptions {
  /** Delay between polling requests in milliseconds. Defaults to 2000. */
  pollIntervalMs?: number;

  /** Maximum time to wait in milliseconds. Defaults to 15 minutes. */
  maxWaitMs?: number;

  /** Optional abort signal for cancelling the wait operation. */
  signal?: AbortSignal;
}

/** Import job response after the job has succeeded and published object data exists. */
export type SucceededImportJob = DeveloperApiObjectImportJobResponseDtoOutput & {
  status: 'succeeded';
  tinuuid: string;
  url: string;
};

/**
 * Model file input accepted by `objects.importModel`.
 *
 * A string is treated as a local filesystem path. In-memory inputs must provide
 * `fileName` either in the enclosing object or variant options so the SDK can
 * infer upload metadata.
 */
export type ModelFileInput =
  | string
  | Blob
  | ArrayBuffer
  | Uint8Array
  | {
      path?: string;
      data?: Blob | ArrayBuffer | Uint8Array;
      fileName?: string;
      fileType?: string;
    };

/** One source model variant for a multi-variant import. */
export interface ImportModelVariantInput {
  /** Local path or in-memory data for this variant's source model file. */
  file: ModelFileInput;

  /** Display name for the variant. Defaults to the file name without extension. */
  name?: string;

  /** File name override, required for in-memory file inputs. */
  fileName?: string;

  /** MIME type override. If omitted, the SDK infers it from `fileName`. */
  fileType?: string;
}

/** High-level model import options used by `objects.importModel`. */
export interface ImportModelOptions
  extends Omit<DeveloperApiObjectImportRequestDto, 'name' | 'variants'> {
  /**
   * Source model file for a single-variant import. Use either `file` or
   * `variants`, not both.
   */
  file?: ModelFileInput;

  /**
   * Ordered source model variants. The first variant is treated as the main
   * variant by the Developer API pipeline. Use either `variants` or `file`, not
   * both.
   */
  variants?: ImportModelVariantInput[];

  /** Public object name. Defaults to the first file name without extension. */
  name?: string;

  /** Optional idempotency key for safely retrying import job creation. */
  idempotencyKey?: string;

  /** Maximum number of variant files uploaded in parallel. Defaults to 2. */
  uploadConcurrency?: number;

  /**
   * Optional abort signal for cancelling file resolution, presign, upload, and
   * import job creation. When `wait` is used without its own `signal`, this
   * signal also cancels polling.
   */
  signal?: AbortSignal;

  /**
   * When `true`, waits for the import job to succeed or fail. When an object is
   * provided, it is used as polling options. Defaults to `false`.
   */
  wait?: boolean | WaitForImportOptions;
}

/** Upload-related low-level SDK methods. */
export interface VizblUploadsResource {
  /**
   * Create a presigned upload session for a source model file.
   *
   * Most applications should use `objects.importModel` instead, which handles
   * presign, direct upload, and import job creation.
   */
  presign(
    request: DeveloperApiUploadPresignRequestDto,
    options?: { signal?: AbortSignal },
  ): Promise<DeveloperApiPresignUploadResponse>;
}

/** Low-level import job methods. */
export interface VizblObjectImportsResource {
  /**
   * Create an import job from already uploaded source model variants.
   *
   * Use this when you need manual control over presign and direct file upload.
   * For the common local-file workflow, use `objects.importModel`.
   */
  create(
    request: DeveloperApiObjectImportRequestDto,
    options?: CreateImportOptions,
  ): Promise<DeveloperApiCreateObjectImportResponse>;

  /** Get the current status, stage, result, warnings, or error for an import job. */
  get(
    jobId: string,
    options?: { signal?: AbortSignal },
  ): Promise<DeveloperApiObjectImportJobResponseDtoOutput>;

  /**
   * Poll an import job until it succeeds, fails, times out, or is aborted.
   *
   * Returns a succeeded job with `tinuuid` and `url`, or throws
   * `VizblImportError` when the job fails or times out.
   */
  wait(jobId: string, options?: WaitForImportOptions): Promise<SucceededImportJob>;
}

/** Object-related SDK methods. */
export interface VizblObjectsResource {
  /**
   * Delete a published Vizbl object by public `tinuuid`.
   *
   * Resolves with `{ status: 'deleted', tinuuid }` when the object is removed.
   */
  delete(
    tinuuid: string,
    options?: { signal?: AbortSignal },
  ): Promise<DeveloperApiObjectDeleteResponseDtoOutput>;

  /**
   * Import one local model file or ordered model variants into Vizbl.
   *
   * This high-level helper performs presign, direct storage upload, import job
   * creation, and optional polling. Pass `wait: true` to receive the final
   * succeeded job with `tinuuid` and `url`.
   */
  importModel(options: ImportModelOptions): Promise<DeveloperApiObjectImportJobResponseDtoOutput>;

  /** Low-level import job operations. */
  imports: VizblObjectImportsResource;
}

type ResolvedModelFile = {
  blob: Blob;
  fileName: string;
  fileSize: number;
  fileType: string;
  defaultName: string;
};

/** Official Node.js SDK client for the Vizbl Developer API. */
export class Vizbl {
  #apiKey: string;
  #baseURL: string;
  #apiClient: Client;
  #directUploadFetch: typeof fetch;

  /** Developer API secret key used by this client. */
  public get apiKey(): string {
    return this.#apiKey;
  }

  /** Developer API base URL used by this client. */
  public get baseURL(): string {
    return this.#baseURL;
  }

  /** Upload-related low-level SDK methods. */
  public readonly uploads: VizblUploadsResource = {
    presign: (request, options) => this.presignUpload(request, options),
  };

  /** Object import, lookup, and deletion methods. */
  public readonly objects: VizblObjectsResource = {
    delete: (tinuuid, options) => this.deleteObject(tinuuid, options),
    importModel: (options) => this.importModel(options),
    imports: {
      create: (request, options) => this.createObjectImport(request, options),
      get: (jobId, options) => this.getObjectImport(jobId, options),
      wait: (jobId, options) => this.waitForImport(jobId, options),
    },
  };

  /**
   * Create a Vizbl SDK client.
   *
   * If `apiKey` is omitted, the SDK reads `VIZBL_API_KEY` from the process
   * environment.
   */
  constructor(options: ClientOptions = {}) {
    const apiKey = options.apiKey ?? process.env['VIZBL_API_KEY'];

    if (!apiKey) {
      throw new VizblApiError(
        "The VIZBL_API_KEY environment variable is missing or empty. Pass apiKey to new Vizbl({ apiKey: '...' }) or set VIZBL_API_KEY.",
        { statusCode: 401, code: 'missing_api_key' },
      );
    }

    this.#apiKey = apiKey;
    this.#baseURL = options.baseURL ?? process.env['VIZBL_BASE_URL'] ?? DEFAULT_BASE_URL;
    this.#directUploadFetch = createTimeoutFetch(options.fetch ?? globalThis.fetch, options.timeoutMs);
    this.#apiClient = createClient(
      createConfig({
        auth: this.#apiKey,
        baseUrl: this.#baseURL,
        fetch: this.#directUploadFetch,
        headers: {
          'User-Agent': `vizbl-node/${packageJson.version}`,
          // Lets Vizbl count SDK traffic separately from plain HTTP clients. A wrapper such as @vizbl/mcp
          // overrides it through defaultHeaders.
          'X-Vizbl-Client': `sdk_node/${packageJson.version}`,
          ...(options.defaultHeaders ?? {}),
        },
        throwOnError: true,
      }),
    );

    this.#apiClient.interceptors.error.use((error, response) => parseApiError(error, response));
  }

  /**
   * Create a presigned upload session for a source model file.
   *
   * Most applications should prefer `objects.importModel`.
   */
  async presignUpload(
    request: DeveloperApiUploadPresignRequestDto,
    options: { signal?: AbortSignal } = {},
  ): Promise<DeveloperApiPresignUploadResponse> {
    const result = await developerApiPresignUpload({
      body: request,
      client: this.#apiClient,
      signal: options.signal,
      throwOnError: true,
    });

    return assertPresignResponse(result.data);
  }

  /** Delete a published Vizbl object by public `tinuuid`. */
  async deleteObject(
    tinuuid: string,
    options: { signal?: AbortSignal } = {},
  ): Promise<DeveloperApiObjectDeleteResponseDtoOutput> {
    const result = await developerApiDeleteObject({
      client: this.#apiClient,
      path: { tinuuid },
      signal: options.signal,
      throwOnError: true,
    });

    return result.data;
  }

  /** Create an import job from already uploaded source model variants. */
  async createObjectImport(
    request: DeveloperApiObjectImportRequestDto,
    options: CreateImportOptions = {},
  ): Promise<DeveloperApiCreateObjectImportResponse> {
    const result = await developerApiCreateObjectImport({
      body: request,
      client: this.#apiClient,
      headers: options.idempotencyKey
        ? { 'x-idempotency-key': options.idempotencyKey }
        : undefined,
      signal: options.signal,
      throwOnError: true,
    });

    return assertCreatedImportJob(result.data);
  }

  /** Get the current status and result data for an import job. */
  async getObjectImport(
    jobId: string,
    options: { signal?: AbortSignal } = {},
  ): Promise<DeveloperApiObjectImportJobResponseDtoOutput> {
    const result = await developerApiReadObjectImport({
      client: this.#apiClient,
      path: { jobId },
      signal: options.signal,
      throwOnError: true,
    });

    return result.data;
  }

  /**
   * Poll an import job until it succeeds, fails, times out, or is aborted.
   *
   * Throws `VizblImportError` when the job fails, times out, or succeeds without
   * published object data.
   */
  async waitForImport(
    jobId: string,
    options: WaitForImportOptions = {},
  ): Promise<SucceededImportJob> {
    const startedAt = Date.now();
    const pollIntervalMs = options.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;
    const maxWaitMs = options.maxWaitMs ?? DEFAULT_MAX_WAIT_MS;

    while (true) {
      throwIfAborted(options.signal);

      const job = await this.getObjectImport(jobId, { signal: options.signal });

      if (job.status === 'succeeded') {
        if (!isSucceededImportJob(job)) {
          throw new VizblImportError('Import job succeeded without tinuuid or url.', {
            code: 'invalid_import_result',
            details: job,
          });
        }

        return job;
      }

      if (job.status === 'failed') {
        throw new VizblImportError(job.error?.message ?? 'Vizbl import job failed.', {
          code: job.error?.code,
          details: job,
        });
      }

      if (Date.now() - startedAt >= maxWaitMs) {
        throw new VizblImportError(`Timed out waiting for Vizbl import job ${jobId}.`, {
          code: 'import_wait_timeout',
          details: job,
        });
      }

      await sleep(job.retryAfterMs ?? pollIntervalMs, options.signal);
    }
  }

  /**
   * Import one local model file or ordered model variants into Vizbl.
   *
   * This high-level helper performs presign, direct storage upload, import job
   * creation, and optional polling.
   */
  async importModel(
    options: ImportModelOptions,
  ): Promise<DeveloperApiObjectImportJobResponseDtoOutput> {
    const variantsInput = normalizeImportVariants(options);
    const uploadConcurrency = normalizeConcurrency(
      options.uploadConcurrency ?? DEFAULT_UPLOAD_CONCURRENCY,
      variantsInput.length,
    );

    // Bound file resolution (disk reads / in-memory buffering) by the same
    // concurrency limit as uploads, so uploadConcurrency also caps resource
    // usage for the read phase, not just the network phase.
    const resolvedFiles = await mapWithConcurrency(variantsInput, uploadConcurrency, (variant) =>
      resolveModelFile(variant.file, variant),
    );

    const name = options.name ?? resolvedFiles[0]?.defaultName;

    if (!name) {
      throw new VizblApiError('Import model name is required.', {
        code: 'missing_import_name',
      });
    }

    const variants = await mapWithConcurrency(
      resolvedFiles,
      uploadConcurrency,
      async (file, index) => {
        const presign = await this.presignUpload(
          {
            type: 'model_source',
            fileName: file.fileName,
            fileSize: file.fileSize,
            fileType: file.fileType,
          },
          { signal: options.signal },
        );

        await this.uploadToPresignedPost(presign, file.blob, file.fileName, options.signal);

        return {
          uploadId: presign.uploadId,
          name: variantsInput[index]?.name ?? file.defaultName,
        };
      },
    );

    const job = await this.createObjectImport(
      {
        ai_generate: options.ai_generate,
        category: options.category,
        description: options.description,
        mechanic: options.mechanic,
        name,
        tags: options.tags,
        variants,
      },
      { idempotencyKey: options.idempotencyKey, signal: options.signal },
    );

    if (!options.wait) {
      return job;
    }

    const waitOptions = typeof options.wait === 'object' ? options.wait : undefined;

    return this.waitForImport(job.jobId, {
      signal: options.signal,
      ...waitOptions,
    });
  }

  private async uploadToPresignedPost(
    presign: DeveloperApiUploadPresignResponseDtoOutput,
    file: Blob,
    fileName: string,
    signal?: AbortSignal,
  ): Promise<void> {
    const formData = new FormData();

    for (const [key, value] of Object.entries(presign.uploadFields)) {
      formData.append(key, value);
    }

    formData.append('file', file, fileName);

    let response: Response;

    try {
      response = await this.#directUploadFetch(presign.uploadUrl, {
        body: formData,
        method: presign.uploadMethod,
        signal,
      });
    } catch (error) {
      // Preserve the caller's own abort signal semantics (matches
      // throwIfAborted/sleep elsewhere) instead of masking it as a generic
      // upload failure.
      if (signal?.aborted) {
        throw signal.reason ?? error;
      }

      throw new VizblApiError(
        `Failed to upload ${fileName} to Vizbl storage: ${error instanceof Error ? error.message : String(error)}`,
        {
          code: 'upload_failed',
          cause: error,
        },
      );
    }

    if (!response.ok) {
      throw new VizblApiError(
        `Failed to upload ${fileName} to Vizbl storage: ${response.status} ${response.statusText}`,
        {
          statusCode: response.status,
          response,
        },
      );
    }
  }
}

function isSucceededImportJob(
  job: DeveloperApiObjectImportJobResponseDtoOutput,
): job is SucceededImportJob {
  return job.status === 'succeeded' && Boolean(job.tinuuid) && Boolean(job.url);
}

function assertPresignResponse(
  data: DeveloperApiPresignUploadResponse,
): DeveloperApiPresignUploadResponse {
  if (!data.uploadUrl || !data.uploadFields || !data.uploadMethod || !data.uploadId) {
    throw new VizblApiError('Vizbl API returned an incomplete presign response.', {
      code: 'invalid_presign_response',
      details: data,
    });
  }

  return data;
}

function assertCreatedImportJob(
  data: DeveloperApiCreateObjectImportResponse,
): DeveloperApiCreateObjectImportResponse {
  if (!data.jobId) {
    throw new VizblApiError('Vizbl API returned an import job without a jobId.', {
      code: 'invalid_import_job_response',
      details: data,
    });
  }

  return data;
}

function normalizeImportVariants(options: ImportModelOptions): ImportModelVariantInput[] {
  if (options.file && options.variants) {
    throw new VizblApiError('Pass either file or variants, not both.', {
      code: 'ambiguous_import_files',
    });
  }

  if (options.file) {
    return [{ file: options.file, name: options.name }];
  }

  if (options.variants?.length) {
    return options.variants;
  }

  throw new VizblApiError('Import requires file or at least one variant.', {
    code: 'missing_import_file',
  });
}

async function resolveModelFile(
  input: ModelFileInput,
  variant: Pick<ImportModelVariantInput, 'fileName' | 'fileType'> = {},
): Promise<ResolvedModelFile> {
  if (typeof input === 'string') {
    return resolvePathModelFile(input, variant);
  }

  if (input instanceof Blob) {
    const fileName = requiredFileName(variant.fileName);
    const fileType = (variant.fileType ?? input.type) || inferFileType(fileName);
    // Re-wrap the blob when its declared type doesn't match the resolved
    // fileType, so the uploaded file part's content type always matches what
    // was sent to presignUpload. Blob#slice does not copy the underlying bytes.
    const blob = input.type === fileType ? input : input.slice(0, input.size, fileType);

    return {
      blob,
      defaultName: nameFromFileName(fileName),
      fileName,
      fileSize: input.size,
      fileType,
    };
  }

  if (input instanceof ArrayBuffer || ArrayBuffer.isView(input)) {
    const fileName = requiredFileName(variant.fileName);
    const bytes = input instanceof ArrayBuffer ? new Uint8Array(input) : new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
    const fileType = variant.fileType ?? inferFileType(fileName);
    const blob = new Blob([copyToArrayBuffer(bytes)], { type: fileType });

    return {
      blob,
      defaultName: nameFromFileName(fileName),
      fileName,
      fileSize: bytes.byteLength,
      fileType,
    };
  }

  if (input.path) {
    return resolvePathModelFile(input.path, {
      fileName: variant.fileName ?? input.fileName,
      fileType: variant.fileType ?? input.fileType,
    });
  }

  if (input.data) {
    return resolveModelFile(input.data, {
      fileName: variant.fileName ?? input.fileName,
      fileType: variant.fileType ?? input.fileType,
    });
  }

  throw new VizblApiError('Invalid model file input.', {
    code: 'invalid_model_file',
    details: input,
  });
}

async function resolvePathModelFile(
  path: string,
  options: Pick<ImportModelVariantInput, 'fileName' | 'fileType'>,
): Promise<ResolvedModelFile> {
  const fileName = options.fileName ?? basename(path);
  const fileType = options.fileType ?? inferFileType(fileName);

  let fileStats: Awaited<ReturnType<typeof stat>>;
  let data: Awaited<ReturnType<typeof readFile>>;

  try {
    [fileStats, data] = await Promise.all([stat(path), readFile(path)]);
  } catch (error) {
    throw new VizblApiError(
      `Failed to read model file at ${path}: ${error instanceof Error ? error.message : String(error)}`,
      {
        code: 'model_file_read_failed',
        cause: error,
      },
    );
  }

  return {
    // `data` (a Buffer) is already a Uint8Array; copyToArrayBuffer copies it
    // once into a fresh ArrayBuffer for the Blob.
    blob: new Blob([copyToArrayBuffer(data)], { type: fileType }),
    defaultName: nameFromFileName(fileName),
    fileName,
    fileSize: fileStats.size,
    fileType,
  };
}

function copyToArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function requiredFileName(fileName: string | undefined): string {
  if (!fileName) {
    throw new VizblApiError('fileName is required for in-memory model files.', {
      code: 'missing_file_name',
    });
  }

  return fileName;
}

function inferFileType(fileName: string): string {
  switch (extname(fileName).toLowerCase()) {
    case '.glb':
      return 'model/gltf-binary';
    case '.gltf':
      return 'model/gltf+json';
    case '.obj':
      return 'text/plain';
    case '.usdz':
      return 'model/vnd.usdz+zip';
    default:
      // No dedicated MIME type for .fbx or other unrecognized model formats.
      return 'application/octet-stream';
  }
}

function nameFromFileName(fileName: string): string {
  const extension = extname(fileName);
  return extension ? fileName.slice(0, -extension.length) : fileName;
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    throwIfAborted(signal);

    const onAbort = () => {
      clearTimeout(timeout);
      reject(signal?.reason ?? new Error('Operation aborted.'));
    };

    const timeout = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);

    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function mapWithConcurrency<T, R>(
  items: readonly T[],
  concurrency: number,
  mapper: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  const failures: unknown[] = [];
  let nextIndex = 0;

  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (nextIndex < items.length) {
      const index = nextIndex;
      nextIndex += 1;

      try {
        results[index] = await mapper(items[index], index);
      } catch (error) {
        failures.push(error);
      }
    }
  });

  await Promise.all(workers);

  if (failures.length === 1) {
    throw failures[0];
  }

  if (failures.length > 1) {
    throw new AggregateError(failures, `${failures.length} of ${items.length} operations failed.`);
  }

  return results;
}

function normalizeConcurrency(value: number, itemCount: number): number {
  if (!Number.isInteger(value) || value < 1) {
    throw new VizblApiError('uploadConcurrency must be a positive integer.', {
      code: 'invalid_upload_concurrency',
      details: { uploadConcurrency: value },
    });
  }

  return Math.min(value, Math.max(itemCount, 1));
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw signal.reason ?? new Error('Operation aborted.');
  }
}

function createTimeoutFetch(fetchImpl: typeof fetch, timeoutMs?: number): typeof fetch {
  if (!timeoutMs || timeoutMs <= 0) {
    return fetchImpl;
  }

  return async (input, init = {}) => {
    const controller = new AbortController();
    const originalSignal = init?.signal ?? (input instanceof Request ? input.signal : undefined);
    const timeout = setTimeout(() => {
      if (!controller.signal.aborted) {
        controller.abort(new Error('Vizbl request timed out.'));
      }
    }, timeoutMs);

    const abort = () => {
      if (!controller.signal.aborted) {
        controller.abort(originalSignal?.reason ?? new Error('Operation aborted.'));
      }
    };

    if (originalSignal?.aborted) {
      abort();
    } else {
      originalSignal?.addEventListener('abort', abort, { once: true });
    }

    try {
      return await fetchImpl(input, { ...init, signal: controller.signal });
    } finally {
      clearTimeout(timeout);
      originalSignal?.removeEventListener('abort', abort);
    }
  };
}

export default Vizbl;
