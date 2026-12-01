import Vizbl from '@vizbl/node';

async function main() {
  const file = process.argv[2];

  if (!file) {
    throw new Error('Usage: pnpm tsx examples/import-model.ts ./model.glb');
  }

  const vizbl = new Vizbl();
  const result = await vizbl.objects.importModel({
    file,
    name: 'SDK import example',
    wait: true,
  });

  console.log(result);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

