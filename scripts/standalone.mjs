import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const index = await readFile(join(dist, 'index.html'), 'utf8');
const script = /<script type="module" crossorigin src="(\.\/assets\/[^"]+\.js)"><\/script>/;
const style = /<link rel="stylesheet" crossorigin href="(\.\/assets\/[^"]+\.css)">/;
const jsAsset = index.match(script)?.[1];
const cssAsset = index.match(style)?.[1];
if (!jsAsset || !cssAsset) throw new Error('Expected a Vite build with one local script and stylesheet.');

const licensePaths = [
  'three/LICENSE', 'react/LICENSE', 'react-dom/LICENSE', 'scheduler/LICENSE', 'ajv/LICENSE', 'fast-uri/LICENSE',
  'fast-deep-equal/LICENSE', 'json-schema-traverse/LICENSE', 'require-from-string/license',
];
const [javascript, stylesheet, ...licenses] = await Promise.all([
  readFile(join(dist, jsAsset), 'utf8'),
  readFile(join(dist, cssAsset), 'utf8'),
  ...licensePaths.map(path => readFile(join(root, 'node_modules', path), 'utf8')),
]);
const credits=await readFile(join(root,'ATTRIBUTION.md'),'utf8');
const notices = credits+'\n'+licensePaths.map((path, index) => `${path}\n${licenses[index].trim()}`).join('\n\n');
await writeFile(join(dist,'NOTICE.txt'),notices);
const html = index
  .replace(script, () => `<script type="module">\n${javascript.replace(/<\/script/gi, '<\\/script')}\n</script>`)
  .replace(style, () => `<style>\n${stylesheet}\n</style>`)
  .replace('</html>', () => `<!-- Third-party notices\n${notices.replace(/-->/g, '—>')}\n-->\n</html>`);
await writeFile(join(dist, 'HIGHWAY-LAB.html'), html);
console.log('Portable build: dist/HIGHWAY-LAB.html');
