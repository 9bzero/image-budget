// Generated fixture buffers: valid headers, no real image data needed
// because image-budget only parses headers.
import { Buffer } from 'node:buffer';

const be32 = (n) => Buffer.from([(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);
const le16 = (n) => Buffer.from([n & 255, (n >> 8) & 255]);
const be16 = (n) => Buffer.from([(n >> 8) & 255, n & 255]);

export function png(width, height, padTo = 0) {
  const ihdr = Buffer.concat([
    be32(13), Buffer.from('IHDR'), be32(width), be32(height),
    Buffer.from([8, 2, 0, 0, 0]), be32(0), // bit depth, colour type, crc (unchecked)
  ]);
  const buf = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), ihdr]);
  return padTo > buf.length ? Buffer.concat([buf, Buffer.alloc(padTo - buf.length)]) : buf;
}

export function gif(width, height, { animated = false } = {}) {
  const head = Buffer.concat([
    Buffer.from('GIF89a'), le16(width), le16(height), Buffer.from([0x70, 0, 0]),
  ]);
  return animated
    ? Buffer.concat([head, Buffer.from('NETSCAPE2.0'), Buffer.from([0x3b])])
    : Buffer.concat([head, Buffer.from([0x3b])]);
}

function jpegSegment(marker, payload) {
  return Buffer.concat([Buffer.from([0xff, marker]), be16(payload.length + 2), payload]);
}

export function jpeg(width, height, { progressive = false, orientation = null } = {}) {
  const parts = [Buffer.from([0xff, 0xd8])]; // SOI
  parts.push(jpegSegment(0xe0, Buffer.from('JFIF\0\x01\x01\0\0\x01\0\x01\0\0')));
  if (orientation) {
    // TIFF little-endian, one IFD entry: Orientation (0x0112), SHORT, 1.
    const tiff = Buffer.concat([
      Buffer.from('II'), le16(42), Buffer.from([8, 0, 0, 0]),
      le16(1),
      le16(0x0112), le16(3), Buffer.from([1, 0, 0, 0]), le16(orientation), le16(0),
      Buffer.from([0, 0, 0, 0]),
    ]);
    parts.push(jpegSegment(0xe1, Buffer.concat([Buffer.from('Exif\0\0'), tiff])));
  }
  const sof = Buffer.concat([
    Buffer.from([8]), be16(height), be16(width), Buffer.from([3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]),
  ]);
  parts.push(jpegSegment(progressive ? 0xc2 : 0xc0, sof));
  parts.push(Buffer.from([0xff, 0xd9]));
  return Buffer.concat(parts);
}

export function webpLossy(width, height) {
  const payload = Buffer.concat([
    Buffer.from([0, 0, 0]), Buffer.from([0x9d, 0x01, 0x2a]), le16(width), le16(height),
  ]);
  return riffWebp('VP8 ', payload);
}

export function webpLossless(width, height) {
  const bits = (width - 1) | ((height - 1) << 14);
  const payload = Buffer.concat([
    Buffer.from([0x2f]),
    Buffer.from([bits & 255, (bits >> 8) & 255, (bits >> 16) & 255, (bits >> 24) & 255]),
  ]);
  return riffWebp('VP8L', payload);
}

export function webpExtended(width, height, { animated = false } = {}) {
  const payload = Buffer.from([
    animated ? 0x02 : 0, 0, 0, 0,
    (width - 1) & 255, ((width - 1) >> 8) & 255, ((width - 1) >> 16) & 255,
    (height - 1) & 255, ((height - 1) >> 8) & 255, ((height - 1) >> 16) & 255,
  ]);
  return riffWebp('VP8X', payload);
}

function riffWebp(chunk, payload) {
  const size = 4 + 8 + payload.length;
  return Buffer.concat([
    Buffer.from('RIFF'), Buffer.from([size & 255, (size >> 8) & 255, 0, 0]),
    Buffer.from('WEBP'), Buffer.from(chunk),
    Buffer.from([payload.length & 255, 0, 0, 0]), payload,
  ]);
}

export function svg(attrs) {
  return Buffer.from(`<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg" ${attrs}></svg>`);
}

export function avif(width, height, brand = 'avif') {
  const ftyp = Buffer.concat([
    be32(24), Buffer.from('ftyp'), Buffer.from(brand), be32(0), Buffer.from('mif1'), Buffer.from(brand),
  ]);
  const ispe = Buffer.concat([be32(20), Buffer.from('ispe'), be32(0), be32(width), be32(height)]);
  return Buffer.concat([ftyp, ispe]);
}

export function bmp(width, height) {
  const buf = Buffer.alloc(54);
  buf.write('BM', 0);
  buf.writeUInt32LE(40, 14); // BITMAPINFOHEADER
  buf.writeInt32LE(width, 18);
  buf.writeInt32LE(height, 22);
  return buf;
}

export function pad(buffer, totalSize) {
  return buffer.length >= totalSize
    ? buffer
    : Buffer.concat([buffer, Buffer.alloc(totalSize - buffer.length)]);
}
