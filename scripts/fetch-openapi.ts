import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

const DEFAULT_OPENAPI_URL = 'https://api.vizbl.com/developer-api/docs-json';
const outputPath = resolve('openapi/developer-api/openapi.json');
const openApiUrl =
  process.argv[2] ?? process.env['VIZBL_OPENAPI_URL'] ?? DEFAULT_OPENAPI_URL;

async function main() {
  const response = await fetch(openApiUrl);

  if (!response.ok) {
    throw new Error(
      `Failed to fetch OpenAPI schema from ${openApiUrl}: ${response.status} ${response.statusText}`,
    );
  }

  const schema = await response.json();

  // The backend prefixes info.title with the environment name (e.g.
  // "[PRODUCTION] Vizbl Developer API"); strip it so the committed schema
  // is environment-agnostic and the drift check only fires on real changes.
  if (typeof schema?.info?.title === 'string') {
    schema.info.title = schema.info.title.replace(/^\[[^\]]+\]\s*/, '');
  }

  await mkdir(dirname(outputPath), { recursive: true });
  await writeFile(outputPath, `${JSON.stringify(schema, null, 2)}\n`);

  console.log(`Fetched Vizbl Developer API OpenAPI schema from ${openApiUrl}`);
  console.log(`Wrote ${outputPath}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

