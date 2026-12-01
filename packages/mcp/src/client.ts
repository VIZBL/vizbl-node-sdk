import Vizbl, {
  VizblApiError,
  type ClientOptions,
  type ImportModelOptions,
  type WaitForImportOptions,
} from '@vizbl/node';
import packageJson from '../package.json';

export interface VizblMcpClient {
  objects: {
    delete: (tinuuid: string) => Promise<unknown>;
    importModel: (options: ImportModelOptions) => Promise<unknown>;
    imports: {
      get: (jobId: string) => Promise<unknown>;
      wait: (jobId: string, options?: WaitForImportOptions) => Promise<unknown>;
    };
  };
}

export type VizblMcpClientFactory = () => VizblMcpClient;

export function createVizblClientFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): VizblMcpClient {
  const apiKey = env['VIZBL_API_KEY'];

  if (!apiKey) {
    throw new VizblApiError(
      'VIZBL_API_KEY is required. Set it in your MCP server environment before calling Vizbl tools.',
      { statusCode: 401, code: 'missing_api_key' },
    );
  }

  return new Vizbl({
    apiKey,
    baseURL: env['VIZBL_BASE_URL'] || undefined,
    timeoutMs: parseOptionalPositiveInteger(env['VIZBL_TIMEOUT_MS'], 'VIZBL_TIMEOUT_MS'),
    // Vizbl counts this local MCP server's traffic apart from direct SDK use
    defaultHeaders: { 'X-Vizbl-Client': `mcp_local/${packageJson.version}` },
  } satisfies ClientOptions);
}

export function createDefaultVizblClientFactory(
  env: NodeJS.ProcessEnv = process.env,
): VizblMcpClientFactory {
  let client: VizblMcpClient | undefined;

  return () => {
    client ??= createVizblClientFromEnv(env);
    return client;
  };
}

function parseOptionalPositiveInteger(value: string | undefined, envName: string): number | undefined {
  if (!value) {
    return undefined;
  }

  const parsed = Number(value);

  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new VizblApiError(`${envName} must be a positive integer in milliseconds.`, {
      code: 'invalid_env_config',
    });
  }

  return parsed;
}
