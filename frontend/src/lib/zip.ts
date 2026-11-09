const crcTable = Uint32Array.from({ length: 256 }, (_, index) => {
  let crc = index;
  for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  return crc;
});

async function checksum(blob: Blob, signal: AbortSignal) {
  let crc = 0xffffffff;
  for (let offset = 0; offset < blob.size; offset += 256 * 1024) {
    signal.throwIfAborted();
    const bytes = new Uint8Array(await blob.slice(offset, offset + 256 * 1024).arrayBuffer());
    for (const byte of bytes) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 255];
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function zipPhotoName(index: number, prefix = "") {
  const safePrefix = prefix.trim().replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 40);
  return safePrefix
    ? `${safePrefix}_${String(index).padStart(3, "0")}_clean.jpg`
    : `kontak-${String(index).padStart(2, "0")}.jpg`;
}

export async function zipJpegs(files: { index: number; blob: Blob }[], signal: AbortSignal, prefix = "") {
  const parts: BlobPart[] = [];
  const directory: ArrayBuffer[] = [];
  let offset = 0;
  let directorySize = 0;
  const encoder = new TextEncoder();
  for (const { index, blob } of files) {
    const name = encoder.encode(zipPhotoName(index, prefix));
    const crc = await checksum(blob, signal);
    const header = new ArrayBuffer(30 + name.length);
    const local = new DataView(header);
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(12, 33, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, blob.size, true);
    local.setUint32(22, blob.size, true);
    local.setUint16(26, name.length, true);
    new Uint8Array(header).set(name, 30);

    const entry = new ArrayBuffer(46 + name.length);
    const central = new DataView(entry);
    central.setUint32(0, 0x02014b50, true);
    central.setUint16(4, 20, true);
    central.setUint16(6, 20, true);
    central.setUint16(14, 33, true);
    central.setUint32(16, crc, true);
    central.setUint32(20, blob.size, true);
    central.setUint32(24, blob.size, true);
    central.setUint16(28, name.length, true);
    central.setUint32(42, offset, true);
    new Uint8Array(entry).set(name, 46);
    directory.push(entry);
    directorySize += entry.byteLength;
    parts.push(header, blob);
    offset += header.byteLength + blob.size;
  }
  signal.throwIfAborted();
  const end = new ArrayBuffer(22);
  const eocd = new DataView(end);
  eocd.setUint32(0, 0x06054b50, true);
  eocd.setUint16(8, files.length, true);
  eocd.setUint16(10, files.length, true);
  eocd.setUint32(12, directorySize, true);
  eocd.setUint32(16, offset, true);
  return new Blob([...parts, ...directory, end], { type: "application/zip" });
}
