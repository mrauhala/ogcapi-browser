// The URL an image response is shown from, in Data and on the map.
//
// A blob: URL belongs to the app's origin, and opened as a page (its address pasted into a new tab) it's a document
// there, with none of the app's Content-Security-Policy. An SVG's or HTML's script would run in it, beside the
// credentials saved for each API. So only raster types get one, with the type taken from this list, never the server's
// own string: as a page, those are a picture and nothing else. Any other image, SVG included, is a data: URL, whose
// origin is opaque wherever it's opened.
const RASTER_TYPES = new Map([
  ['image/png', 'image/png'],
  ['image/jpeg', 'image/jpeg'],
  ['image/jpg', 'image/jpeg'],
  ['image/webp', 'image/webp'],
  ['image/gif', 'image/gif'],
  ['image/avif', 'image/avif'],
  ['image/bmp', 'image/bmp'],
]);

// A media type a data: URL can carry as it is: anything else is said to be just bytes
const IMAGE_TYPE = /^image\/[a-z0-9][a-z0-9!#$&^_.+-]*$/;

// In pieces, since a call takes only so many arguments
const CHUNK = 0x8000;

function base64Of(bytes: Uint8Array): string {
  let binary = '';
  for (let at = 0; at < bytes.length; at += CHUNK) binary += String.fromCharCode(...bytes.subarray(at, at + CHUNK));
  return btoa(binary);
}

export function imageUrlOf(body: ArrayBuffer, contentType: string): string {
  const type = contentType.split(';')[0].trim().toLowerCase();
  const raster = RASTER_TYPES.get(type);
  if (raster) return URL.createObjectURL(new Blob([body], { type: raster }));
  return `data:${IMAGE_TYPE.test(type) ? type : 'application/octet-stream'};base64,${base64Of(new Uint8Array(body))}`;
}

// Lets go of what imageUrlOf made: a data: URL holds nothing to release
export function releaseImageUrl(url: string): void {
  if (url.startsWith('blob:')) URL.revokeObjectURL(url);
}
