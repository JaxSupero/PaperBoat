// Historical initial vendor download. Current checked-in paginator.js and epub.js
// additionally contain reviewed lifecycle/search/image fixes in vendor/provenance.json.
// EPUB fixes include fragment/query-safe manifest paths and SVG2 resource hrefs;
// SVG image href/xlink:href embeds packaged raster bytes so SVG-as-image and preview
// do not depend on nested Blob fetches. Upstream source hashes remain unchanged.
// Preserve these sources; this bootstrap is not a patch regenerator. Existing files are refused.
// Downloads only fixed upstream modules. Run with the IDE's Node.js.
import { mkdir, writeFile, readFile, access } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'entry/src/main/resources/rawfile/reader/vendor');
const sha = '78914aef4466eb960965702401634c2cb348e9b1';
const base = `https://raw.githubusercontent.com/johnfactotum/foliate-js/${sha}/`;
const modules = ['view.js', 'epub.js', 'epubcfi.js', 'progress.js', 'overlayer.js', 'text-walker.js', 'paginator.js', 'fixed-layout.js'];
await mkdir(path.join(out, 'foliate'), { recursive: true });
const provenance = { foliate: { commit: sha, repository: 'https://github.com/johnfactotum/foliate-js', files: [] }, fflate: { version: '0.8.2', repository: 'https://github.com/101arrowz/fflate', files: [] }, patches: ["paginator/fixed-layout iframe sandbox drops allow-scripts (Chromium/ArkWeb target)"] };
async function download(url, file, group, transform = x => x) {
  let error;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(25000) });
      if (!response.ok) throw new Error(`${response.status} ${url}`);
      const original = Buffer.from(await response.arrayBuffer());
      const data = transform(original.toString('utf8'));
      const dest = path.join(out, file);
      // Do not overwrite changes to existing vendored code silently.
      try { await access(dest); throw new Error(`Already exists: ${dest}; compare before updating`); } catch (e) { if (e.code !== 'ENOENT') throw e; }
      await writeFile(dest, data, 'utf8');
      group.files.push({ path: file, url, sourceSha256: createHash('sha256').update(original).digest('hex'), sha256: createHash('sha256').update(data).digest('hex') });
      console.log(`Vendored ${file} (${Buffer.byteLength(data)} bytes)`);
      return;
    } catch (e) { error = e; }
  }
  throw error;
}
for (const name of modules) await download(base + name, 'foliate/' + name, provenance.foliate, text => ['paginator.js', 'fixed-layout.js'].includes(name) ? text.replaceAll("'allow-same-origin allow-scripts'", "'allow-same-origin'") : text);
await download(base + 'LICENSE', 'foliate/LICENSE', provenance.foliate);
await download('https://cdn.jsdelivr.net/npm/fflate@0.8.2/esm/browser.js', 'fflate.js', provenance.fflate);
await download('https://cdn.jsdelivr.net/npm/fflate@0.8.2/LICENSE', 'fflate-LICENSE', provenance.fflate);
await writeFile(path.join(out, 'provenance.json'), JSON.stringify(provenance, null, 2) + '\n');
// Research reference is retained outside packaged assets. No Anx application code copied.
await mkdir(path.join(root, 'tools/vendor-reference'), { recursive: true });
for (const [label, url] of Object.entries({
  'anx-book.js': 'https://raw.githubusercontent.com/Anxcye/anx-reader/0c7fc1ad4551f7dbbeba6a6468f69d830957fa2a/assets/foliate-js/src/book.js',
  'anx-LICENSE': 'https://raw.githubusercontent.com/Anxcye/anx-reader/0c7fc1ad4551f7dbbeba6a6468f69d830957fa2a/LICENSE',
})) {
  const response = await fetch(url, { signal: AbortSignal.timeout(25000) });
  if (!response.ok) throw new Error(`${response.status} ${url}`);
  await writeFile(path.join(root, 'tools/vendor-reference', label), Buffer.from(await response.arrayBuffer()));
}
console.log('Pinned vendor download complete.');
