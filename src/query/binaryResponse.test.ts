import { resolveObjectURL } from 'node:buffer';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildBinaryResponse,
  decodeResponseText,
  describeBinaryFormat,
  downloadFilename,
  filenameFromDisposition,
  isBinaryMediaType,
  isBinaryResponse,
  isRenderableImageType,
  sniffBinaryFormat,
} from './binaryResponse';
import { releaseImageUrl } from './imageUrl';

const NETCDF_CLASSIC = new Uint8Array([0x43, 0x44, 0x46, 0x01, 0x00, 0x00, 0x00, 0x00, 0xff, 0xfe]);
const HDF5_START = new Uint8Array([0x89, 0x48, 0x44, 0x46, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
const GRIB2_START = new Uint8Array([0x47, 0x52, 0x49, 0x42, 0x00, 0x00, 0x00, 0x02, 0x00, 0x00]);
const GRIB1_START = new Uint8Array([0x47, 0x52, 0x49, 0x42, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00]);
const TIFF_LE = new Uint8Array([0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00]);
const TIFF_BE = new Uint8Array([0x4d, 0x4d, 0x00, 0x2a, 0x00, 0x00, 0x00, 0x08]);
const BIGTIFF_LE = new Uint8Array([0x49, 0x49, 0x2b, 0x00, 0x08, 0x00, 0x00, 0x00]);
const ZIP_START = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x00, 0x00]);
const GZIP_START = new Uint8Array([0x1f, 0x8b, 0x08, 0x00, 0x00, 0x00, 0x00, 0x00]);
const PDF_START = new TextEncoder().encode('%PDF-1.7\n');
const SQLITE_START = new Uint8Array([...new TextEncoder().encode('SQLite format 3'), 0x00]);
const PARQUET_START = new TextEncoder().encode('PAR1xxxx');
const FGB_START = new Uint8Array([0x66, 0x67, 0x62, 0x03, 0x66, 0x67, 0x62, 0x00]);

const buf = (bytes: Uint8Array): ArrayBuffer => bytes.slice().buffer;
const textBuf = (text: string): ArrayBuffer => buf(new TextEncoder().encode(text));

const made: string[] = [];
const track = (url: string) => {
  made.push(url);
  return url;
};

afterEach(() => {
  made.splice(0).forEach(releaseImageUrl);
  vi.restoreAllMocks();
});

describe('routing a response by its media type', () => {
  it.each([
    'image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/gif', 'image/avif', 'image/bmp',
    'image/svg+xml; charset=utf-8', 'image/x-icon', 'image/vnd.microsoft.icon', 'image/apng', 'image/jxl',
  ])('keeps %s on the inline image path', type => {
    expect(isRenderableImageType(type)).toBe(true);
    expect(isBinaryResponse(type, buf(TIFF_LE), 200)).toBe(false);
  });

  it.each([
    'image/tiff', 'image/tiff; application=geotiff', 'image/geotiff', 'image/jp2', 'application/x-netcdf', 'application/json', '',
  ])('does not try to preview %s as an image', type => {
    expect(isRenderableImageType(type)).toBe(false);
  });

  it.each([
    'application/x-netcdf', 'application/netcdf', 'application/x-netcdf4', 'application/grib', 'application/x-grib',
    'application/grib2', 'application/x-grib2', 'application/bufr', 'image/tiff', 'image/tiff; application=geotiff',
    'image/geotiff', 'application/octet-stream', 'application/geopackage+sqlite3', 'application/vnd.apache.parquet',
    'application/flatgeobuf', 'application/zip', 'application/gzip', 'application/pdf', 'audio/mpeg', 'video/mp4', 'font/woff2',
  ])('downloads %s, also with case and parameters', type => {
    expect(isBinaryMediaType(type)).toBe(true);
    expect(isBinaryResponse(` ${type.toUpperCase()}; charset=binary`, buf(NETCDF_CLASSIC), 200)).toBe(true);
  });

  it.each([
    'application/json', 'application/vnd.cov+json', 'application/prs.coverage+json', 'application/geo+json',
    'application/xml', 'text/plain', 'text/csv; charset=utf-8', 'text/html', 'image/png', 'image/jpeg', 'image/svg+xml', '',
  ])('leaves %s off the binary media-type list', type => {
    expect(isBinaryMediaType(type)).toBe(false);
    expect(isBinaryResponse(type, textBuf('GRIB data unavailable'), 200)).toBe(false);
  });
});

describe('sniffBinaryFormat', () => {
  it('recognizes common geospatial and meteorological file signatures', () => {
    expect(sniffBinaryFormat(NETCDF_CLASSIC)).toEqual({ label: 'NetCDF', extension: 'nc' });
    expect(sniffBinaryFormat(HDF5_START)).toEqual({ label: 'HDF5', extension: 'h5' });
    expect(sniffBinaryFormat(GRIB2_START)).toEqual({ label: 'GRIB2', extension: 'grib2' });
    expect(sniffBinaryFormat(GRIB1_START)).toEqual({ label: 'GRIB', extension: 'grib' });
    expect(sniffBinaryFormat(TIFF_LE)).toEqual({ label: 'TIFF', extension: 'tif' });
    expect(sniffBinaryFormat(TIFF_BE)).toEqual({ label: 'TIFF', extension: 'tif' });
    expect(sniffBinaryFormat(BIGTIFF_LE)).toEqual({ label: 'TIFF', extension: 'tif' });
    expect(sniffBinaryFormat(ZIP_START)).toEqual({ label: 'ZIP', extension: 'zip' });
    expect(sniffBinaryFormat(GZIP_START)).toEqual({ label: 'gzip', extension: 'gz' });
    expect(sniffBinaryFormat(PDF_START)).toEqual({ label: 'PDF', extension: 'pdf' });
    expect(sniffBinaryFormat(SQLITE_START)).toEqual({ label: 'SQLite', extension: 'sqlite' });
    expect(sniffBinaryFormat(PARQUET_START)).toEqual({ label: 'Parquet', extension: 'parquet' });
    expect(sniffBinaryFormat(FGB_START)).toEqual({ label: 'FlatGeobuf', extension: 'fgb' });
    expect(sniffBinaryFormat(new TextEncoder().encode('{"type":"Coverage"}'))).toBeNull();
  });
});

describe('isBinaryResponse', () => {
  it('detects binary responses for NetCDF, GRIB2, GeoTIFF and octet-stream', () => {
    expect(isBinaryResponse('application/x-netcdf', buf(NETCDF_CLASSIC), 200)).toBe(true);
    expect(isBinaryResponse('application/netcdf', buf(HDF5_START), 200)).toBe(true);
    expect(isBinaryResponse('application/grib', buf(GRIB2_START), 200)).toBe(true);
    expect(isBinaryResponse('image/tiff; application=geotiff', buf(TIFF_LE), 200)).toBe(true);
    expect(isBinaryResponse('image/x-geotiff', buf(TIFF_LE), 200)).toBe(true);
    expect(isBinaryResponse('application/x-geotiff', buf(TIFF_BE), 200)).toBe(true);
    expect(isBinaryResponse('application/octet-stream', buf(new Uint8Array([1, 2, 3])), 200)).toBe(true);
  });

  it('keeps text, JSON, CoverageJSON, XML, and renderable images unchanged', () => {
    expect(isBinaryResponse('application/json', textBuf('{"ok":true}'), 200)).toBe(false);
    expect(isBinaryResponse('application/vnd.cov+json', textBuf('{"type":"Coverage"}'), 200)).toBe(false);
    expect(isBinaryResponse('text/plain; charset=utf-8', textBuf('hello'), 200)).toBe(false);
    expect(isBinaryResponse('application/xml', textBuf('<root/>'), 200)).toBe(false);
    expect(isBinaryResponse('image/png', buf(new Uint8Array([0x89, 0x50, 0x4e, 0x47])), 200)).toBe(false);
    expect(isBinaryResponse('image/svg+xml', textBuf('<svg/>'), 200)).toBe(false);
  });

  it.each([
    ['application/octet-stream', '{"type":"Coverage"}'],
    ['image/tiff', '{"code":"BadRequest","description":"Invalid bbox"}'],
  ])('keeps successful JSON served as %s on the text path', (type, text) => {
    expect(isBinaryResponse(type, textBuf(text), 200)).toBe(false);
  });

  it.each(['', 'application/octet-stream'])('keeps a Latin-1 error readable with Content-Type %s', type => {
    const message = 'Ungültiger Parameter: bbox';
    const body = buf(Uint8Array.from(message, char => char.charCodeAt(0)));
    expect(isBinaryResponse(type, body, 400)).toBe(false);
    expect(decodeResponseText(type, body)).toBe(message);
    expect(isBinaryResponse(type, buf(new Uint8Array([255, 254, 253])), 400)).toBe(true);
  });

  it('recognizes a PDF even when its sampled bytes are all text', () => {
    expect(isBinaryResponse('application/pdf', buf(PDF_START), 200)).toBe(true);
  });

  it('lets readable or empty error bodies served with a binary media type fall back to text', () => {
    expect(isBinaryResponse('application/octet-stream', textBuf('{"code":"BadRequest","description":"Invalid bbox"}'), 400)).toBe(false);
    expect(isBinaryResponse('application/x-netcdf', textBuf('Internal server error'), 500)).toBe(false);
    // Empty 4xx/5xx error body should show "no body", not a downloadable 0-byte binary file
    expect(isBinaryResponse('application/octet-stream', new ArrayBuffer(0), 404)).toBe(false);
    expect(isBinaryResponse('application/x-netcdf', new ArrayBuffer(0), 500)).toBe(false);
    // Genuine binary bytes on an error status stay binary
    expect(isBinaryResponse('application/octet-stream', buf(NETCDF_CLASSIC), 500)).toBe(true);
  });

  it.each(['GRIB temperature', 'BUFR station report', 'PAR1,temperature\n1,2'])('keeps untyped text beginning with %s readable', text => {
    expect(isBinaryResponse('', textBuf(text), 200)).toBe(false);
    expect(isBinaryResponse('', textBuf(text), 500)).toBe(false);
  });

  it('offers no download for an empty response, including a successful one', () => {
    for (const status of [200, 204, 205, 304, 400, 500]) {
      expect(isBinaryResponse('image/tiff', new ArrayBuffer(0), status)).toBe(false);
    }
  });

  it('handles UTF-8 multi-byte characters straddling the 8192-byte sniff boundary without false positives', () => {
    // 8191 ASCII bytes + 3-byte UTF-8 character (€ = E2 82 AC) across bytes 8191..8193
    const longUtf8 = `${'a'.repeat(8191)}€ ok`;
    expect(isBinaryResponse('', textBuf(longUtf8), 200)).toBe(false);
    expect(isBinaryResponse('application/octet-stream', textBuf(longUtf8), 400)).toBe(false);
  });

  it('detects binary payloads even when Content-Type is missing, without affecting plain text or 204', () => {
    expect(isBinaryResponse('', buf(NETCDF_CLASSIC), 200)).toBe(true);
    expect(isBinaryResponse('', buf(GRIB2_START), 200)).toBe(true);
    expect(isBinaryResponse('', textBuf('plain text response'), 200)).toBe(false);
    expect(isBinaryResponse('application/x-netcdf', new ArrayBuffer(0), 204)).toBe(false);
  });
});

describe('describeBinaryFormat', () => {
  it('refines NetCDF-4, GRIB2, and GeoTIFF labels from media type parameters, bytes, and URL', () => {
    expect(describeBinaryFormat('application/x-netcdf', NETCDF_CLASSIC, 'https://example.test/cube')).toEqual({ format: 'NetCDF', extension: 'nc' });
    expect(describeBinaryFormat('application/x-netcdf', HDF5_START, 'https://example.test/cube')).toEqual({ format: 'NetCDF-4', extension: 'nc' });
    expect(describeBinaryFormat('application/grib', GRIB2_START, 'https://example.test/cube')).toEqual({ format: 'GRIB2', extension: 'grib2' });
    expect(describeBinaryFormat('application/grib', GRIB1_START, 'https://example.test/cube')).toEqual({ format: 'GRIB', extension: 'grib' });
    // Non-GRIB magic under application/grib should not be overwritten as another format
    expect(describeBinaryFormat('application/grib', ZIP_START, 'https://example.test/cube')).toEqual({ format: 'GRIB', extension: 'grib2' });
    expect(describeBinaryFormat('image/tiff; application=geotiff', TIFF_LE, 'https://example.test/items/1')).toEqual({ format: 'GeoTIFF', extension: 'tif' });
    expect(describeBinaryFormat('image/tiff', TIFF_LE, 'https://example.test/cube?f=GeoTIFF')).toEqual({ format: 'GeoTIFF', extension: 'tif' });
    expect(describeBinaryFormat('image/tiff', TIFF_LE, 'https://example.test/map?f=NotGeoTIFF#?f=GeoTIFF').format).toBe('TIFF');
    expect(describeBinaryFormat('image/tiff', TIFF_LE, 'https://example.test/map')).toEqual({ format: 'TIFF', extension: 'tif' });
    expect(describeBinaryFormat('application/octet-stream', GRIB2_START, 'https://example.test/cube')).toEqual({ format: 'GRIB2', extension: 'grib2' });
    expect(describeBinaryFormat('application/octet-stream', new Uint8Array([0, 1, 2, 3]), 'https://example.test/cube')).toEqual({ format: null, extension: 'bin' });
  });
});

describe('filenameFromDisposition', () => {
  it('parses quoted, unquoted, and RFC 5987 UTF-8 filenames', () => {
    expect(filenameFromDisposition('attachment; filename="forecast-2026.nc"')).toBe('forecast-2026.nc');
    expect(filenameFromDisposition('attachment; filename=grid.grib2')).toBe('grid.grib2');
    expect(filenameFromDisposition("attachment; filename=\"fallback.nc\"; filename*=UTF-8''met%20office%20cube.nc")).toBe('met office cube.nc');
    expect(filenameFromDisposition('attachment; filename*="UTF-8\'\'quoted-cube.nc"')).toBe('quoted-cube.nc');
    // Invalid percent-encoding in filename* falls back to plain filename=
    expect(filenameFromDisposition("attachment; filename=\"safe.nc\"; filename*=UTF-8''%E0%A4%A")).toBe('safe.nc');
  });

  it('strips directory paths and rejects unsafe names', () => {
    expect(filenameFromDisposition('attachment; filename="../../etc/passwd.nc"')).toBe('passwd.nc');
    expect(filenameFromDisposition('attachment; filename="C:\\temp\\tile.tif"')).toBe('tile.tif');
    expect(filenameFromDisposition('attachment; filename="C:\\\\temp\\\\tile.tif"')).toBe('tile.tif');
    expect(filenameFromDisposition('attachment; filename=".. foo.nc . "')).toBe('foo.nc');
    expect(filenameFromDisposition('attachment; filename=".."')).toBeNull();
    expect(filenameFromDisposition('inline')).toBeNull();
    expect(filenameFromDisposition(null)).toBeNull();
  });
});

describe('downloadFilename', () => {
  it('prefers Content-Disposition when exposed', () => {
    expect(downloadFilename({
      url: 'https://example.test/edr/collections/global-10km/cube',
      headers: [{ name: 'content-disposition', value: 'attachment; filename="mo-cube.nc"' }],
      extension: 'nc',
    })).toBe('mo-cube.nc');
  });

  it.each([
    ['forecast', 'forecast.nc'], ['forecast.nc4', 'forecast.nc4'], ['forecast.txt', 'forecast.nc'],
    ['forecast.exe', 'forecast.nc'], ['CON.nc', 'weather-cube.nc'], ['NUL', 'weather-cube.nc'],
    ['CON .txt', 'weather-cube.nc'], ['LPT².tif', 'weather-cube.nc'],
  ])('suggests a usable NetCDF filename when sent %s', (name, expected) => {
    expect(downloadFilename({
      url: 'https://example.test/collections/weather/cube',
      headers: [{ name: 'Content-Disposition', value: `attachment; filename="${name}"` }], extension: 'nc',
    })).toBe(expected);
  });

  it('keeps the suffix within the filename limit even for a long UTF-8 name', () => {
    const filename = downloadFilename({
      url: 'https://example.test/', extension: 'tif',
      headers: [{ name: 'content-disposition', value: `attachment; filename="${'🌡'.repeat(100)}.tif"` }],
    });
    expect(filename).toMatch(/^🌡+\.tif$/u);
    expect(new TextEncoder().encode(filename).length).toBeLessThanOrEqual(255);
  });

  it('builds sensible names for EDR cube, items, and file URLs', () => {
    for (const id of ['station.A', 'station.B', 'tile.v2']) {
      expect(downloadFilename({
        url: `https://example.test/collections/weather/items/${id}`, headers: [], extension: 'tif',
      })).toBe(`weather-${id}.tif`);
    }

    expect(downloadFilename({
      url: 'https://example.test/edr/collections/global-10km/cube?bbox=-2,50,2,52',
      headers: [],
      extension: 'nc',
    })).toBe('global-10km-cube.nc');

    expect(downloadFilename({
      url: 'https://example.test/edr/collections/global-10km/items/item-42',
      headers: [],
      extension: 'tif',
    })).toBe('global-10km-item-42.tif');

    expect(downloadFilename({
      url: 'https://example.test/files/surface-temp.grib2',
      headers: [],
      extension: 'grib2',
    })).toBe('surface-temp.grib2');

    expect(downloadFilename({
      url: 'https://example.test/',
      headers: [],
      extension: 'bin',
    })).toBe('response.bin');
  });
});

describe('buildBinaryResponse', () => {
  it('creates an application/octet-stream blob URL holding the exact bytes and releases it cleanly', async () => {
    const built = buildBinaryResponse({
      body: buf(NETCDF_CLASSIC),
      contentType: 'application/x-netcdf',
      headers: [{ name: 'content-type', value: 'application/x-netcdf' }],
      url: 'https://example.test/edr/collections/global-10km/cube',
    });
    track(built.url);

    expect(built.url.startsWith('blob:')).toBe(true);
    expect(built.filename).toBe('global-10km-cube.nc');
    expect(built.format).toBe('NetCDF');
    expect(resolveObjectURL(built.url)!.size).toBe(NETCDF_CLASSIC.byteLength);

    const blob = resolveObjectURL(built.url)!;
    expect(blob.type).toBe('application/octet-stream');
    expect([...new Uint8Array(await blob.arrayBuffer())]).toEqual([...NETCDF_CLASSIC]);

    releaseImageUrl(built.url);
    expect(resolveObjectURL(built.url)).toBeUndefined();
  });

  it('leaves non-blob URLs untouched in releaseImageUrl', () => {
    const revoked = vi.spyOn(URL, 'revokeObjectURL');
    releaseImageUrl('data:application/octet-stream;base64,AA==');
    expect(revoked).not.toHaveBeenCalled();
  });

  it('always uses application/octet-stream on the blob regardless of server media type', () => {
    const url = track(buildBinaryResponse({ body: buf(TIFF_LE), contentType: 'image/tiff', headers: [], url: 'https://example.test/map' }).url);
    expect(resolveObjectURL(url)!.type).toBe('application/octet-stream');
  });
});
