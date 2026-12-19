import { common } from '@kit.AbilityKit';

// A reserved name: every application resource is answered from this HAP.
// No server, DNS lookup, INTERNET permission, or universal file access is used.
export const READER_ORIGIN: string = 'https://reader.local.invalid';
export const READER_PAGE_URL: string = READER_ORIGIN + '/reader/index.html';
const ASSETS: string[] = [
  'index.html', 'bootstrap.js', 'reader.js', 'reader.css', 'security.js', 'text-book.js', 'zip-loader.js', 'search.js', 'tap-policy.mjs',
  'vendor/fflate.js', 'vendor/foliate/view.js', 'vendor/foliate/epub.js', 'vendor/foliate/epubcfi.js',
  'vendor/foliate/progress.js', 'vendor/foliate/overlayer.js', 'vendor/foliate/text-walker.js',
  'vendor/foliate/paginator.js', 'vendor/foliate/fixed-layout.js'
];

const SESSION_PAGE: RegExp = /^index\.html\?session=[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}(?![\s\S])/;

export function readerPageUrlForSession(sessionId: string): string {
  return READER_PAGE_URL + '?session=' + sessionId;
}

export function readerAssetPath(url: string): string {
  const prefix: string = READER_ORIGIN + '/reader/';
  if (!url.startsWith(prefix)) return '';
  const name: string = url.substring(prefix.length);
  if (SESSION_PAGE.test(name)) return 'reader/index.html';
  return ASSETS.includes(name) ? 'reader/' + name : '';
}

export function allowReaderNavigation(url: string): boolean {
  return readerAssetPath(url) === 'reader/index.html' || url === 'about:blank' || url.startsWith('blob:' + READER_ORIGIN + '/');
}

export function readerResourceResponse(url: string, method: string, context: common.UIAbilityContext | null): WebResourceResponse | null {
  // Publication resources are already sanitized Blob URLs; the browser owns them.
  if (url.startsWith('blob:' + READER_ORIGIN + '/') || url.startsWith('data:')) return null;
  const response: WebResourceResponse = new WebResourceResponse();
  response.setResponseEncoding('utf-8');
  response.setResponseHeader([
    { headerKey: 'Cache-Control', headerValue: 'no-store' },
    { headerKey: 'X-Content-Type-Options', headerValue: 'nosniff' }
  ]);
  const asset: string = method === 'GET' ? readerAssetPath(url) : '';
  if (asset.length === 0 || context === null) {
    response.setResponseData('Offline resource unavailable');
    response.setResponseMimeType('text/plain');
    response.setResponseCode(403);
    response.setReasonMessage('Forbidden');
  } else {
    try {
      const bytes: Uint8Array = context.resourceManager.getRawFileContentSync(asset);
      const buffer: ArrayBuffer = new ArrayBuffer(bytes.byteLength);
      new Uint8Array(buffer).set(bytes);
      response.setResponseData(buffer);
      response.setResponseMimeType(asset.endsWith('.html') ? 'text/html' : asset.endsWith('.css') ? 'text/css' : 'text/javascript');
      response.setResponseCode(200);
      response.setReasonMessage('OK');
    } catch (_) {
      response.setResponseData('Packaged reader resource missing');
      response.setResponseMimeType('text/plain');
      response.setResponseCode(404);
      response.setReasonMessage('Not Found');
    }
  }
  response.setResponseIsReady(true);
  return response;
}
