import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { minify } from 'terser';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const { name, version, config } = JSON.parse(await readFile(resolve(projectRoot, 'package.json'), 'utf8'));
const outputDir = resolve(projectRoot, config?.outDir ?? 'dist');
const packageDir = resolve(projectRoot, 'dist');
const source = await readFile(resolve(projectRoot, 'src/lrc-player.js'), 'utf8');
const types = await readFile(resolve(projectRoot, 'src/lrc-player.d.ts'));
const banner = `/**\n * ${name} v${version}\n * Dependency-free synchronized lyrics player\n * License: Apache-2.0\n */\n`;

// Terser treats the static Shadow DOM template as a string, including indentation.
const compactSource = source.replace(/const template = `[^`]*`;/, template =>
  template.replace(/\r?\n[ \t]*/g, ' '));
const { code } = await minify(compactSource, {
  module: true,
  ecma: 2022,
  compress: { passes: 2 },
  // Only underscored implementation details may be renamed on the element.
  mangle: { properties: { regex: /^_[a-z]/ } },
  format: { comments: false, preamble: '/*! ' + name + ' v' + version + ' | Apache-2.0 */' }
});
if (!code) throw new Error('Terser did not produce a JavaScript bundle.');
const minified = code + '\n';
const originalSize = Buffer.byteLength(banner + source);
const minifiedSize = Buffer.byteLength(minified);
console.log('JavaScript: ' + originalSize + ' -> ' + minifiedSize + ' bytes ('
  + ((1 - minifiedSize / originalSize) * 100).toFixed(1) + '% smaller)');

// The demo and npm exports use the package-local copy. Leave other bundles intact.
for (const directory of new Set([outputDir, packageDir])) {
  await mkdir(directory, { recursive: true });
  await writeFile(resolve(directory, 'lrc-player.js'), banner + source, 'utf8');
  await writeFile(resolve(directory, 'lrc-player.min.js'), minified, 'utf8');
  await writeFile(resolve(directory, 'lrc-player.d.ts'), types);
  console.log(`Built ${directory} (lrc-player.js, lrc-player.min.js, lrc-player.d.ts)`);
}
