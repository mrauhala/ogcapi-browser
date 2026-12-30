import type { ResponseHeader } from '../api/sendRequest';
import { headerOf } from './mapResponse';
import { paramOf } from './requestUrl';

export interface BinaryResponse {
  url: string;
  filename: string;
  format: string | null;
}

interface FormatSpec { label: string; extension: string }

// Media types a data service may send. Leave the other image types to the image preview.
const FORMATS: [string, string, string[]][] = [
  ['NetCDF', 'nc', ['application/x-netcdf', 'application/netcdf']],
  ['NetCDF-4', 'nc', ['application/x-netcdf4', 'application/netcdf4']],
  ['GRIB', 'grib2', ['application/grib', 'application/x-grib', 'application/wmo-grib', 'application/vnd.wmo.grib']],
  ['GRIB2', 'grib2', ['application/grib2', 'application/x-grib2']],
  ['BUFR', 'bufr', ['application/bufr', 'application/x-bufr', 'application/wmo-bufr']],
  ['TIFF', 'tif', ['image/tiff', 'image/tiff-fx', 'image/x-tiff']],
  ['GeoTIFF', 'tif', ['image/geotiff', 'image/x-geotiff', 'application/geotiff', 'application/x-geotiff']],
  ['JPEG 2000', 'jp2', ['image/jp2']],
  ['JPEG 2000', 'jpx', ['image/jpx']],
  ['HDF', 'hdf', ['application/x-hdf']],
  ['HDF5', 'h5', ['application/hdf5', 'application/x-hdf5']],
  ['GeoPackage', 'gpkg', ['application/geopackage+sqlite3']],
  ['SQLite', 'sqlite', ['application/vnd.sqlite3', 'application/x-sqlite3']],
  ['Parquet', 'parquet', ['application/vnd.apache.parquet', 'application/parquet', 'application/x-parquet']],
  ['FlatGeobuf', 'fgb', ['application/flatgeobuf']],
  ['Protocol Buffers', 'pbf', ['application/protobuf', 'application/x-protobuf']],
  ['Mapbox Vector Tile', 'mvt', ['application/vnd.mapbox-vector-tile']],
  ['ZIP', 'zip', ['application/zip', 'application/x-zip-compressed']],
  ['gzip', 'gz', ['application/gzip', 'application/x-gzip']],
  ['PDF', 'pdf', ['application/pdf']],
  ['', 'bin', ['application/octet-stream', 'application/binary', 'application/x-binary']],
];

const byType = new Map<string, FormatSpec>();
for (const [label, extension, types] of FORMATS) {
  for (const type of types) byType.set(type, { label, extension });
}
const typeOf = (header: string) => header.split(';')[0].trim().toLowerCase();

export function isRenderableImageType(contentType: string): boolean {
  const type = typeOf(contentType);
  return type.startsWith('image/') && !byType.has(type);
}

export function isBinaryMediaType(contentType: string): boolean {
  const type = typeOf(contentType);
  return byType.has(type) || /^(audio|video|font)\//.test(type);
}

// Sample untyped bodies and text sent with a binary type. Single-byte text can be mostly ASCII
// even when it is not valid UTF-8; streaming avoids rejecting a partial character at the sample boundary.
function looksLikeText(body: ArrayBuffer): boolean {
  const sample = new Uint8Array(body, 0, Math.min(body.byteLength, 8192));
  if (sample.some(byte => byte < 32 && byte !== 9 && byte !== 10 && byte !== 12 && byte !== 13)) return false;
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(sample, { stream: body.byteLength > sample.length });
    return true;
  } catch {
    return sample.filter(byte => byte < 128).length >= sample.length * 0.7;
  }
}

export function isBinaryResponse(contentType: string, body: ArrayBuffer, status: number): boolean {
  if (!body.byteLength || status === 204 || status === 205 || status === 304) return false;
  if (!typeOf(contentType)) return !looksLikeText(body);
  if (!isBinaryMediaType(contentType)) return false;
  // Mislabeled text still belongs in Raw and Checks, but a real file signature takes precedence.
  return !looksLikeText(body) || sniffBinaryFormat(new Uint8Array(body, 0, Math.min(body.byteLength, 16))) !== null;
}

// Decode text on the fallback path without losing accented characters in single-byte server messages.
// Keep the existing UTF-8 decoding for explicitly non-binary media types.
export function decodeResponseText(contentType: string, body: ArrayBuffer): string {
  if ((!typeOf(contentType) || isBinaryMediaType(contentType)) && looksLikeText(body)) {
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(body);
    } catch {
      return new TextDecoder('iso-8859-1').decode(body);
    }
  }
  return new TextDecoder('utf-8').decode(body);
}

// File signatures refine the name of a binary response. A word like GRIB alone doesn't make text a file.
export function sniffBinaryFormat(bytes: Uint8Array): FormatSpec | null {
  const head = String.fromCharCode(...bytes.subarray(0, 16));
  if (head.startsWith('CDF') && [1, 2, 5].includes(bytes[3])) return { label: 'NetCDF', extension: 'nc' };
  if (head.startsWith('\x89HDF\r\n\x1a\n')) return { label: 'HDF5', extension: 'h5' };
  if (head.startsWith('GRIB') && bytes[7] === 2) return { label: 'GRIB2', extension: 'grib2' };
  if (head.startsWith('GRIB') && bytes[7] === 1) return { label: 'GRIB', extension: 'grib' };
  if (head.startsWith('BUFR')) return { label: 'BUFR', extension: 'bufr' };
  if (['II*\0', 'MM\0*', 'II+\0', 'MM\0+'].includes(head.slice(0, 4))) return { label: 'TIFF', extension: 'tif' };
  if (head.startsWith('PK\x03\x04')) return { label: 'ZIP', extension: 'zip' };
  if (head.startsWith('\x1f\x8b')) return { label: 'gzip', extension: 'gz' };
  if (head.startsWith('%PDF-')) return { label: 'PDF', extension: 'pdf' };
  if (head.startsWith('SQLite format 3\0')) return { label: 'SQLite', extension: 'sqlite' };
  if (head.startsWith('PAR1')) return { label: 'Parquet', extension: 'parquet' };
  if (head.startsWith('fgb\x03')) return { label: 'FlatGeobuf', extension: 'fgb' };
  return null;
}

export function describeBinaryFormat(contentType: string, bytes: Uint8Array, url: string) {
  const declared = byType.get(typeOf(contentType));
  const file = sniffBinaryFormat(bytes);
  const kind = declared?.label ? declared : file;
  if (kind?.label === 'TIFF' && (/\bgeotiff\b/i.test(contentType) || paramOf(url, 'f')?.toLowerCase() === 'geotiff')) {
    return { format: 'GeoTIFF', extension: 'tif' };
  }
  if (kind?.label === 'NetCDF' && file?.label === 'HDF5') return { format: 'NetCDF-4', extension: 'nc' };
  if (kind?.label === 'GRIB' && (file?.label === 'GRIB' || file?.label === 'GRIB2')) {
    return { format: file.label, extension: file.extension };
  }
  return { format: kind?.label ?? null, extension: kind?.extension ?? 'bin' };
}

// Keep only the last path component. Drop leading dots, control characters and direction overrides.
function safeName(raw: string): string | null {
  const base = raw.split(/[\\/]/).pop() ?? '';
  const name = base.replace(/[\p{Cc}\u202a-\u202e\u2066-\u2069<>:"|?*]/gu, '-').replace(/^[\s.]+|[\s.]+$/g, '');
  if (!name || /^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])\s*(?:\.|$)/i.test(name)) return null;
  return name;
}

// Prefer the UTF-8 name in filename* (RFC 6266), falling back to filename if it doesn't decode.
export function filenameFromDisposition(header: string | null): string | null {
  if (!header) return null;
  const encoded = /(?:^|;)\s*filename\*\s*=\s*"?utf-8'[^']*'([^;\s"]+)/i.exec(header);
  if (encoded) {
    try {
      const name = safeName(decodeURIComponent(encoded[1]));
      if (name) return name;
    } catch {
      // Try the plain name below.
    }
  }
  const match = /(?:^|;)\s*filename\s*=\s*(?:"((?:\\.|[^"\\])*)"|([^;\s"]+))/i.exec(header);
  return match ? safeName(match[1]?.replace(/\\(["\\])/g, '$1') ?? match[2]) : null;
}

const aliases: Record<string, string[]> = {
  nc: ['nc4', 'netcdf'], tif: ['tiff'], grib: ['grb'], grib2: ['grb2', 'grb', 'grib'], h5: ['hdf5', 'nc', 'nc4'],
};

const fileExtensions = new Set(FORMATS.flatMap(([, ext]) => [ext, ...(aliases[ext] ?? [])]));
const suffixOf = (name: string) => /\.([a-z][a-z0-9]*)$/i.exec(name)?.[1];

function nameFromUrl(url: string): string | null {
  try {
    const path = new URL(url).pathname.split('/').filter(Boolean).map(decodeURIComponent);
    const last = path[path.length - 1];
    if (!last) return null;
    const index = path.lastIndexOf('collections');
    const collection = index >= 0 && index + 2 < path.length ? path[index + 1] : null;
    const file = fileExtensions.has(suffixOf(last)?.toLowerCase() ?? '');
    return safeName(collection && !file ? `${collection}-${last}` : last);
  } catch {
    return null;
  }
}

export function downloadFilename({ url, headers, extension }: { url: string; headers: ResponseHeader[]; extension: string }): string {
  const suggested = filenameFromDisposition(headerOf(headers, 'content-disposition'));
  const name = suggested ?? nameFromUrl(url) ?? 'response';
  const suffix = suffixOf(name);
  const ext = suffix?.toLowerCase();
  // A dot in an item ID (station.A) need not introduce a file extension.
  const known = ext && fileExtensions.has(ext);
  // Keep a compatible extension, but never let the server suggest an executable in place of a data file.
  const keep = ext && (ext === extension || aliases[extension]?.includes(ext) || (extension === 'bin' && known));
  const stem = suffix && (suggested || known) ? name.slice(0, -suffix.length - 1) : name;
  // At most 60 code points fit even when each takes four bytes on disk.
  const short = new TextEncoder().encode(stem).length > 240 ? Array.from(stem).slice(0, 60).join('') : stem;
  return `${short.replace(/[\s.]+$/g, '') || 'response'}.${keep ? suffix : extension}`;
}

export function buildBinaryResponse({ body, contentType, headers, url }: {
  body: ArrayBuffer; contentType: string; headers: ResponseHeader[]; url: string;
}): BinaryResponse {
  const { format, extension } = describeBinaryFormat(contentType, new Uint8Array(body), url);
  const filename = downloadFilename({ url, headers, extension });
  // A blob: URL belongs to the app's origin. Don't give it a server-supplied document type.
  return { filename, format, url: URL.createObjectURL(new Blob([body], { type: 'application/octet-stream' })) };
}
