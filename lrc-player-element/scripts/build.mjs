import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Script } from 'node:vm';
import { build } from 'esbuild';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const { name, version, config } = JSON.parse(await readFile(resolve(projectRoot, 'package.json'), 'utf8'));
const outputDir = resolve(projectRoot, config?.outDir ?? 'dist');
const packageDir = resolve(projectRoot, 'dist');
const source = await readFile(resolve(projectRoot, 'src/lrc-player.js'), 'utf8');
const types = await readFile(resolve(projectRoot, 'src/lrc-player.d.ts'));
const banner = `/**\n * ${name} v${version}\n * Dependency-free synchronized lyrics player\n * License: Apache-2.0\n */\n`;

// Compact the static template without modifying the readable ESM build.
const compactSource = source.replace(/const template = `[^`]*`;/, template =>
  template.replace(/\r?\n[ \t]*/g, ' '));
async function bundle(format) {
  const result = await build({
    stdin: {
      contents: compactSource,
      sourcefile: 'lrc-player.js',
      resolveDir: resolve(projectRoot, 'src')
    },
    bundle: true,
    write: false,
    platform: 'browser',
    format,
    target: 'es2022',
    charset: 'utf8',
    minify: true,
    mangleProps: /^_[a-z]/,
    banner: { js: `/*! ${name} v${version} | ${format} | Apache-2.0 */` }
  });
  return result.outputFiles[0].text;
}

// The classic script registers <lrc-player> by side effect, without a window global.
const [classic, esm] = await Promise.all([bundle('iife'), bundle('esm')]);
// Catch stray import/export syntax before replacing either copy of the classic script.
new Script(classic, { filename: 'lrc-player.min.js' });
const files = {
  'lrc-player.js': banner + source,
  'lrc-player.min.js': classic,
  'lrc-player.esm.min.js': esm,
  'lrc-player.d.ts': types
};

// The demo and npm exports use the package-local copy. Leave other bundles intact.
for (const directory of new Set([outputDir, packageDir])) {
  await mkdir(directory, { recursive: true });
  for (const [file, contents] of Object.entries(files)) {
    await writeFile(resolve(directory, file), contents);
  }
  console.log(`Built ${directory} (${Object.keys(files).join(', ')})`);
}
