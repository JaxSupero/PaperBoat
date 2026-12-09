import assert from 'node:assert/strict';
import { makeZipLoader } from '../entry/src/main/resources/rawfile/reader/zip-loader.js';
import { zipSync, strToU8 } from '../entry/src/main/resources/rawfile/reader/vendor/fflate.js';
const container = '<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/book.opf"/></rootfiles></container>';
const image = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]);
const zip = zipSync({ 'META-INF/container.xml': strToU8(container), 'OEBPS/book.opf': strToU8('<package/>'), 'OEBPS/image.png': image, 'OEBPS/chapter.xhtml': strToU8('<html><body>' + '真实解压测试。'.repeat(500) + '</body></html>') }, { level: 6 });
const loader = makeZipLoader(zip);
assert.equal(await loader.loadText('META-INF/container.xml'), container);
assert.deepEqual(new Uint8Array(await (await loader.loadBlob('OEBPS/image.png')).arrayBuffer()), image);
assert.ok((await loader.loadText('OEBPS/chapter.xhtml')).includes('真实解压测试。'.repeat(500)));
assert.equal(await loader.loadText('missing'), null);
assert.throws(() => makeZipLoader(new Uint8Array([1, 2, 3])), /为空|100 MB/);
assert.throws(() => makeZipLoader(zipSync({ 'book.txt': strToU8('not epub') })), /container/);
assert.throws(() => makeZipLoader(zipSync({ 'META-INF/container.xml': strToU8(container), '../outside': image })), /不安全/);
const corrupted = zip.slice(0, zip.length - 20);
assert.throws(() => makeZipLoader(corrupted));
// Real broken archives may claim enormous sizes before decoding any entry.
const oversized = zip.slice();
for (let i = 0; i < oversized.length - 28; i++) {
  if (oversized[i] === 0x50 && oversized[i + 1] === 0x4b && oversized[i + 2] === 1 && oversized[i + 3] === 2) {
    new DataView(oversized.buffer).setUint32(i + 24, 40 * 1024 * 1024, true); break;
  }
}
assert.throws(() => makeZipLoader(oversized), /安全大小/);
console.log('PASS: 9 EPUB ZIP checks (deflate XML, binary image, long text, missing resource, invalid input, missing container, traversal, truncation, declared expansion limit)');
