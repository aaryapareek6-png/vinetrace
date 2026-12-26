/**
 * How a photo or report kept on this device can be read again before sending:
 * 'inline': it is all in the address (web). 'page': only while the browser page
 * that made it is open. 'disk': a file on the phone. 'gone': an address from
 * another device or version, which this one can never read.
 */
export function fileKind(uri: string, web: boolean): 'inline' | 'page' | 'disk' | 'gone' {
  if (uri.startsWith('data:')) return 'inline';
  if (web) return uri.startsWith('blob:') ? 'page' : 'gone';
  return /^(file:|content:|\/)/.test(uri) ? 'disk' : 'gone';
}
