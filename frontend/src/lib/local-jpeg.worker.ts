import type { Field, Group, Inspection, MetadataCategory, VerifiedPhoto } from "./types";

const maxBytes = 20 * 1024 * 1024;
const maxPixels = 40_000_000;
const decoder = new TextDecoder();
const coding = new Set([0xc0, 0xc1, 0xc2, 0xc4, 0xda, 0xdb, 0xdd]);
const errors = new Set(["local_format", "local_orientation", "local_icc", "upload_limit", "pixel_limit", "verification_failed"]);
type Segment = { marker: number; start: number; end: number; data: Uint8Array<ArrayBuffer> };

function reject(code = "local_format"): never {
  throw new Error(code);
}

function segments(bytes: Uint8Array<ArrayBuffer>) {
  if (bytes[0] !== 255 || bytes[1] !== 216) reject();
  const result: Segment[] = [];
  const view = new DataView(bytes.buffer);
  let offset = 2;
  while (offset < bytes.length) {
    const start = offset;
    if (bytes[offset++] !== 255) reject();
    while (bytes[offset] === 255) offset++;
    const marker = bytes[offset++];
    if (marker === 0xd9) {
      if (!result.some(segment => segment.marker === 0xda)) reject();
      return result;
    }
    if (!coding.has(marker) && !(marker >= 0xe0 && marker <= 0xef) && marker !== 0xfe) reject();
    if (offset + 2 > bytes.length) reject();
    const length = view.getUint16(offset);
    let end = offset + length;
    if (length < 2 || end > bytes.length) reject();
    const data = bytes.subarray(offset + 2, end);
    if (marker === 0xda) {
      while (end < bytes.length) {
        if (bytes[end++] !== 255) continue;
        const next = bytes[end];
        if (next === 0 || (next >= 0xd0 && next <= 0xd7)) { end++; continue; }
        end--;
        break;
      }
    }
    result.push({ marker, start, end, data });
    offset = end;
  }
  return reject();
}

function field(key: string, value: Field["value"], tag = key): Field {
  return { key, label: key, explanation: "", value, raw: { [tag]: value } };
}

function exif(data: Uint8Array<ArrayBuffer>, found: Set<MetadataCategory>, fields: Field[]) {
  const tiff = new DataView(data.buffer, data.byteOffset + 6, data.length - 6);
  const little = tiff.getUint16(0) === 0x4949;
  if ((!little && tiff.getUint16(0) !== 0x4d4d) || tiff.getUint16(2, little) !== 42) reject("local_orientation");
  const ifd = tiff.getUint32(4, little);
  if (ifd < 8) reject("local_orientation");
  const count = tiff.getUint16(ifd, little);
  const names: Record<number, [string, string]> = {
    271: ["make", "IFD0:Make"], 272: ["model", "IFD0:Model"], 315: ["artist", "IFD0:Artist"],
    42033: ["serial", "ExifIFD:BodySerialNumber"],
  };
  const visited = new Set<number>();
  function readDirectory(start: number, entries: number, main: boolean) {
    if (start < 8 || start + 2 + entries * 12 + 4 > tiff.byteLength || visited.has(start)) reject("local_orientation");
    visited.add(start);
    let orientationSeen = false;
    for (let index = 0; index < entries; index++) {
      const entry = start + 2 + index * 12;
      const tag = tiff.getUint16(entry, little);
      const type = tiff.getUint16(entry + 2, little);
      const size = tiff.getUint32(entry + 4, little);
      if (main && tag === 274) {
        if (orientationSeen || type !== 3 || size !== 1 || tiff.getUint16(entry + 8, little) !== 1) reject("local_orientation");
        orientationSeen = true;
      }
      if (main && tag === 34853 && type === 4 && size === 1) {
        const pointer = tiff.getUint32(entry + 8, little);
        const entries = tiff.getUint16(pointer, little);
        if (pointer < 8 || pointer + 2 + entries * 12 + 4 > tiff.byteLength) reject("local_orientation");
        if (entries) found.add("gps");
        for (let i = 0; i < entries; i++) {
          const entry = pointer + 2 + i * 12;
          const id = tiff.getUint16(entry, little);
          const count = tiff.getUint32(entry + 4, little);
          const offset = tiff.getUint32(entry + 8, little);
          if ([2, 4, 6, 20, 22].includes(id) && tiff.getUint16(entry + 2, little) === 5 &&
              count === (id === 6 ? 1 : 3) && offset >= 8 && offset + count * 8 <= tiff.byteLength &&
              Array.from({ length: count }, (_, index) => tiff.getUint32(offset + index * 8 + 4, little)).every(Boolean)) {
            found.add("location");
            fields.push(field("GPS:GPSInfo", true));
            break;
          }
        }
      }
      if (main && tag === 34665 && type === 4 && size === 1) {
        const pointer = tiff.getUint32(entry + 8, little);
        readDirectory(pointer, tiff.getUint16(pointer, little), false);
      }
      if (tag === 37510 && size) found.add("comments");
      if (names[tag] && type === 2 && size > 0 && size <= 4096) {
        const at = size <= 4 ? entry + 8 : tiff.getUint32(entry + 8, little);
        if (at + size > tiff.byteLength) reject("local_orientation");
        const value = decoder.decode(new Uint8Array(tiff.buffer, tiff.byteOffset + at, size)).split("\0")[0].trim();
        if (value) fields.push(field(names[tag][0], value, names[tag][1]));
      }
    }
  }
  readDirectory(ifd, count, true);
  const next = tiff.getUint32(ifd + 2 + count * 12, little);
  if (next) {
    const count = tiff.getUint16(next, little);
    if (next < 8 || next + 2 + count * 12 + 4 > tiff.byteLength) reject("local_orientation");
    let offset = 0, length = 0;
    for (let i = 0; i < count; i++) {
      const entry = next + 2 + i * 12;
      if (tiff.getUint16(entry + 2, little) !== 4 || tiff.getUint32(entry + 4, little) !== 1) continue;
      if (tiff.getUint16(entry, little) === 513) offset = tiff.getUint32(entry + 8, little);
      if (tiff.getUint16(entry, little) === 514) length = tiff.getUint32(entry + 8, little);
    }
    if (offset && length >= 2 && offset + length <= tiff.byteLength && tiff.getUint16(offset) === 0xffd8) found.add("thumbnails");
  }
}

function analyze(bytes: Uint8Array<ArrayBuffer>) {
  const parts = segments(bytes);
  const frames = parts.filter(segment => segment.marker >= 0xc0 && segment.marker <= 0xc2);
  if (frames.length !== 1) reject();
  const frame = frames[0].data;
  const height = frame[1] * 256 + frame[2];
  const width = frame[3] * 256 + frame[4];
  const channels = frame[5];
  if (frame.length !== 6 + channels * 3 || frame[0] !== 8 || ![1, 3].includes(channels) || !(height > 0 && width > 0)) reject();
  if (height * width > maxPixels) reject("pixel_limit");
  const found = new Set<MetadataCategory>();
  const unknown = new Set<MetadataCategory>(["iptc", "thumbnails", "comments"]);
  const fields: Field[] = [];
  const retained: Uint8Array<ArrayBuffer>[] = [];
  const codestream: Uint8Array<ArrayBuffer>[] = [];
  const icc = new Map<number, Uint8Array<ArrayBuffer>>();
  let iccCount = 0;
  for (const part of parts) {
    const { marker, data, start, end } = part;
    const prefix = decoder.decode(data.subarray(0, 35));
    if (coding.has(marker)) {
      const coded = bytes.subarray(start, end);
      retained.push(coded);
      codestream.push(coded);
    } else if (marker === 0xe0 && prefix.startsWith("JFIF\0")) {
      if (data.length < 14) reject();
      if (data[12] || data[13]) found.add("thumbnails");
      retained.push(Uint8Array.of(255, 224, 0, 16, ...data.subarray(0, 7), 0, 0, 1, 0, 1, 0, 0));
    } else if (marker === 0xee && prefix.startsWith("Adobe") && data.length === 12) {
      retained.push(Uint8Array.of(255, 238, 0, 14, 65, 100, 111, 98, 101, 0, 100, 0, 0, 0, 0, data[11]));
    } else if (marker === 0xe2 && prefix.startsWith("ICC_PROFILE\0")) {
      const index = data[12], count = data[13];
      if (!index || index > count || (iccCount && count !== iccCount) || icc.has(index) || data.length <= 14) reject("local_icc");
      iccCount = count;
      icc.set(index, data.subarray(14));
      retained.push(bytes.subarray(start, end));
    } else if (marker === 0xe1 && prefix.startsWith("Exif\0\0")) {
      if (found.has("exif")) reject("local_orientation");
      found.add("exif");
      unknown.add("gps");
      unknown.add("location");
      try { exif(data, found, fields); } catch { reject("local_orientation"); }
    } else if (marker === 0xe1) {
      reject("local_orientation");
    } else if (marker === 0xe2 && prefix.startsWith("MPF\0")) {
      reject();
    } else if (marker === 0xfe) {
      found.add("comments");
    } else if (marker === 0xe0 && prefix.startsWith("JFXX\0")) {
      found.add("thumbnails");
    } else if (marker === 0xed) {
      unknown.add("location");
    }
  }
  if (iccCount) {
    const first = icc.get(1);
    const size = [...icc.values()].reduce((sum, chunk) => sum + chunk.length, 0);
    if (!first || first.length < 128 || icc.size !== iccCount ||
        new DataView(first.buffer, first.byteOffset).getUint32(0) !== size ||
        decoder.decode(first.subarray(36, 40)) !== "acsp" ||
        decoder.decode(first.subarray(16, 20)) !== (channels === 3 ? "RGB " : "GRAY")) reject("local_icc");
    const profile = new Uint8Array(size);
    let offset = 0;
    for (let index = 1; index <= iccCount; index++) {
      const chunk = icc.get(index)!;
      profile.set(chunk, offset);
      offset += chunk.length;
    }
    if (size < 132) reject("local_icc");
    const view = new DataView(profile.buffer);
    const entries = view.getUint32(128);
    const tableEnd = 132 + entries * 12;
    if (tableEnd > size) reject("local_icc");
    for (let entry = 132; entry < tableEnd; entry += 12) {
      const start = view.getUint32(entry + 4), length = view.getUint32(entry + 8);
      if (start < tableEnd || length < 8 || start + length > size) reject("local_icc");
    }
    found.add("icc");
  }
  return { width, height, channels, found, unknown, fields, retained, icc, codestream };
}

async function decode(blob: Blob, width: number, height: number) {
  const image = await createImageBitmap(blob);
  const matches = image.width === width && image.height === height;
  image.close();
  if (!matches) reject("local_orientation");
}

async function run(file: File, clean: boolean): Promise<Inspection | VerifiedPhoto> {
  if (file.size > maxBytes) reject("upload_limit");
  const before = analyze(new Uint8Array(await file.arrayBuffer()));
  await decode(file.slice(0, file.size, "image/jpeg"), before.width, before.height);
  const { width, height, found, unknown } = before;
  if (!clean) {
    const groups: Group[] = [
      { id: "image", label: "", fields: [field("format", "JPEG"), field("width", width), field("height", height),
        field("mode", before.channels === 3 ? "RGB" : "L"), field("icc", found.has("icc") ? "Var" : "Yok")] },
      { id: "device", label: "", fields: before.fields.filter(item => item.key === "make" || item.key === "model") },
      { id: "location", label: "", fields: before.fields.filter(item => item.key === "GPS:GPSInfo") },
    ];
    return { size_bytes: file.size, metadata_status: "unverified", coordinates: null, groups,
      inventory: [...found], unreadable_categories: [...unknown],
      location_fields: before.fields.some(item => item.key === "GPS:GPSInfo") ? ["GPS:GPSInfo"] : [],
      other_metadata: before.fields.filter(item => item.key === "artist" || item.key === "serial") };
  }

  const blob = new Blob([Uint8Array.of(255, 216), ...before.retained, Uint8Array.of(255, 217)], { type: "image/jpeg" });
  const after = analyze(new Uint8Array(await blob.arrayBuffer()));
  await decode(blob, width, height);
  const identical = before.icc.size === after.icc.size && [...before.icc].every(([index, chunk]) => {
    const verified = after.icc.get(index);
    return verified?.length === chunk.length && chunk.every((byte, offset) => byte === verified[offset]);
  });
  const codingMatches = before.codestream.length === after.codestream.length && before.codestream.every((segment, index) => {
    const verified = after.codestream[index];
    return verified.length === segment.length && segment.every((byte, offset) => byte === verified[offset]);
  });
  if (!identical || !codingMatches || [...after.found].some(category => category !== "icc")) reject("verification_failed");
  const snapshot = { format: "JPEG" as const, width, height };
  const status = (key: MetadataCategory) => found.has(key) ? "removed" : unknown.has(key) ? "unverified" : "absent";
  return { blob, receipt: {
    policy: "all", before: { ...snapshot, size_bytes: file.size }, after: { ...snapshot, size_bytes: blob.size },
    orientation_corrected: false, reencoded: false,
    field_status: Object.fromEntries(before.fields.flatMap(item => Object.keys(item.raw).map(key => [key, "removed" as const]))),
    categories: { exif: status("exif"), xmp: status("xmp"), iptc: status("iptc"), gps: status("gps"),
      location: status("location"), comments: status("comments"), thumbnails: status("thumbnails"),
      icc: found.has("icc") ? "preserved" : "absent" },
  } };
}

self.onmessage = async (event: MessageEvent<{ file: File; clean: boolean }>) => {
  try { self.postMessage({ data: await run(event.data.file, event.data.clean) }); }
  catch (error) {
    self.postMessage({ error: error instanceof Error && errors.has(error.message) ? error.message : "local_format" });
  }
};
