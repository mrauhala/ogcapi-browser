import { resolveObjectURL } from 'node:buffer';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { imageUrlOf, releaseImageUrl } from './imageUrl';

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" onload="alert(1)"><rect width="20" height="20"/></svg>';
const PNG_START = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

const bodyOf = (bytes: number[] | Uint8Array): ArrayBuffer => new Uint8Array(bytes).buffer;
const textBody = (text: string): ArrayBuffer => bodyOf(new TextEncoder().encode(text));

// What a data: URL holds: its media type, and its bytes as base64
function readDataUrl(url: string): { type: string; bytes: Buffer } {
  expect(url.startsWith('data:')).toBe(true);
  const comma = url.indexOf(',');
  const head = url.slice('data:'.length, comma);
  expect(head.endsWith(';base64')).toBe(true);
  return { type: head.slice(0, -';base64'.length), bytes: Buffer.from(url.slice(comma + 1), 'base64') };
}

const made: string[] = [];
// Each blob: URL a test makes is revoked after it
const tracked = (body: ArrayBuffer, contentType: string): string => {
  const url = imageUrlOf(body, contentType);
  made.push(url);
  return url;
};

afterEach(() => {
  made.splice(0).forEach(url => url.startsWith('blob:') && URL.revokeObjectURL(url));
  vi.restoreAllMocks();
});

describe('imageUrlOf', () => {
  it.each([
    ['image/png', 'image/png'],
    ['image/jpeg', 'image/jpeg'],
    ['image/jpg', 'image/jpeg'],
    ['image/webp', 'image/webp'],
    ['image/gif', 'image/gif'],
    ['image/avif', 'image/avif'],
    ['image/bmp', 'image/bmp'],
  ])('gives %s a blob: URL of %s, holding the bytes as they came', async (served, type) => {
    const url = tracked(bodyOf(PNG_START), served);
    expect(url.startsWith('blob:')).toBe(true);
    const blob = resolveObjectURL(url)!;
    expect(blob.type).toBe(type);
    expect([...new Uint8Array(await blob.arrayBuffer())]).toEqual(PNG_START);
  });

  it('reads the type without its parameters, whatever its case and spacing', () => {
    expect(resolveObjectURL(tracked(bodyOf(PNG_START), ' IMAGE/PNG ; charset=binary'))!.type).toBe('image/png');
  });

  it('takes the blob’s type from its own list, so the bytes can’t choose it: an SVG sent as image/png stays a PNG', () => {
    const blob = resolveObjectURL(tracked(textBody(SVG), 'image/png'))!;
    expect(blob.type).toBe('image/png');
  });

  it('gives an SVG a data: URL of its type, holding the bytes as they came, and no blob', () => {
    const created = vi.spyOn(URL, 'createObjectURL');
    const url = imageUrlOf(textBody(SVG), 'image/svg+xml; charset=utf-8');
    expect(created).not.toHaveBeenCalled();
    const read = readDataUrl(url);
    expect(read.type).toBe('image/svg+xml');
    expect(read.bytes.toString('utf8')).toBe(SVG);
  });

  it('gives any other image type a data: URL too', () => {
    const created = vi.spyOn(URL, 'createObjectURL');
    expect(readDataUrl(imageUrlOf(bodyOf([1, 2, 3]), 'image/tiff')).type).toBe('image/tiff');
    expect(readDataUrl(imageUrlOf(bodyOf([1, 2, 3]), 'image/x-icon')).type).toBe('image/x-icon');
    expect(readDataUrl(imageUrlOf(bodyOf([1, 2, 3]), 'image/vnd.microsoft.icon')).type).toBe('image/vnd.microsoft.icon');
    expect(created).not.toHaveBeenCalled();
  });

  it('says only bytes for a type a data: URL can’t carry as it is', () => {
    for (const served of ['image/svg+xml,<svg onload=alert(1)>', 'image/', 'image/svg xml', 'image/svg+xml"', 'image/<svg>']) {
      const read = readDataUrl(imageUrlOf(textBody(SVG), served));
      expect(read.type, served).toBe('application/octet-stream');
      expect(read.bytes.toString('utf8')).toBe(SVG);
    }
  });

  it('says only bytes for a type that isn’t an image’s', () => {
    for (const served of ['text/html', 'x-image/svg+xml']) expect(readDataUrl(imageUrlOf(textBody(SVG), served)).type, served).toBe('application/octet-stream');
  });

  it('turns every byte value into base64, past the pieces it works in', () => {
    const bytes = new Uint8Array(0x8000 * 2 + 5).map((_, i) => (i * 7) % 256);
    const read = readDataUrl(imageUrlOf(bytes.buffer, 'image/svg+xml'));
    expect(read.bytes.equals(Buffer.from(bytes))).toBe(true);
  });

  it('an empty body is an empty data: URL', () => {
    expect(imageUrlOf(new ArrayBuffer(0), 'image/svg+xml')).toBe('data:image/svg+xml;base64,');
  });
});

describe('releaseImageUrl', () => {
  it('revokes a blob: URL', () => {
    const url = imageUrlOf(bodyOf(PNG_START), 'image/png');
    expect(resolveObjectURL(url)).toBeDefined();
    releaseImageUrl(url);
    expect(resolveObjectURL(url)).toBeUndefined();
  });

  it('leaves a data: URL alone, since it holds nothing', () => {
    const revoked = vi.spyOn(URL, 'revokeObjectURL');
    releaseImageUrl(imageUrlOf(textBody(SVG), 'image/svg+xml'));
    expect(revoked).not.toHaveBeenCalled();
  });
});
