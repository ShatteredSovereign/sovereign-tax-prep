/**
 * Zero-dependency deterministic MeF Submission ZIP packager & inspector (IRS Pub 4164 §2.8.2 & §2.8.5).
 * Produces standard stored (method 0) PKZIP archives with exact directory paths:
 *   manifest/manifest.xml
 *   xml/submission.xml
 *   attachment/<name>.pdf (optional)
 *   irs/xml/submission.xml (optional, for linked state returns)
 * Enforces entry count caps, byte caps (FM-009, FM-029), safe attachment names (FM-008),
 * and byte-0 XML declaration checks (Pub 5830 §1.3).
 */
import { createHash } from 'node:crypto';
import { fail } from '../core/errors.ts';
import { parseSubmissionId } from './submission-id.ts';
import { XML_DECLARATION } from './xml-writer.ts';

const MAX_ATTACHMENTS = 50;
const MAX_TOTAL_ZIP_BYTES = 25 * 1024 * 1024;
const SAFE_PDF_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,120}\.pdf$/;
const LOCAL_FILE_SIG = 0x04034b50;
const CENTRAL_DIR_SIG = 0x02014b50;
const EOCD_SIG = 0x06054b50;
const CRC32_TABLE_SIZE = 256;
const CRC32_BITS = 8;
const ZIP_VERSION_20 = 20;
const ZIP_LOCAL_HDR_LEN = 30;
const ZIP_CENTRAL_HDR_LEN = 46;
const ZIP_EOCD_LEN = 22;
const OFF_LOCAL_VER = 4;
const OFF_LOCAL_METHOD = 8;
const OFF_LOCAL_CRC = 14;
const OFF_LOCAL_COMP = 18;
const OFF_LOCAL_UNCOMP = 22;
const OFF_LOCAL_NAMELEN = 26;
const OFF_LOCAL_EXTRALEN = 28;
const OFF_CD_VER_MADE = 4;
const OFF_CD_VER_NEED = 6;
const OFF_CD_METHOD = 10;
const OFF_CD_CRC = 16;
const OFF_CD_COMP = 20;
const OFF_CD_UNCOMP = 24;
const OFF_CD_NAMELEN = 28;
const OFF_CD_OFFSET = 42;
const OFF_EOCD_DISK_CNT = 8;
const OFF_EOCD_TOTAL_CNT = 10;
const OFF_EOCD_CD_SIZE = 12;
const OFF_EOCD_CD_OFF = 16;

/** Binary PDF attachment included in attachment/<fileName>. */
export interface MefBinaryAttachment {
  readonly fileName: string;
  readonly bytes: Uint8Array;
  readonly description?: string;
}

/** Input for creating a federal or state MeF submission ZIP package. */
export interface MefZipPackageInput {
  readonly submissionId: string;
  readonly manifestXml: string;
  readonly submissionXml: string;
  readonly attachments?: readonly MefBinaryAttachment[];
  /** Optional federal submission XML copy for linked state submissions (irs/xml/submission.xml). */
  readonly linkedIrsSubmissionXml?: string;
}

/** Packaged MeF ZIP result with deterministic SHA-256 digest. */
export interface MefZipPackageResult {
  readonly fileName: string;
  readonly submissionId: string;
  readonly entries: readonly string[];
  readonly bytes: Uint8Array;
  readonly sha256: string;
}

/** Inspected ZIP entry metadata. */
export interface InspectedZipEntry {
  readonly name: string;
  readonly size: number;
  readonly crc32: number;
  readonly crcValid: boolean;
  readonly bytes: Uint8Array;
}

/** Result of inspecting a MeF submission ZIP archive. */
export interface InspectedMefZip {
  readonly valid: boolean;
  readonly entries: readonly InspectedZipEntry[];
  readonly errors: readonly string[];
}

const CRC32_TABLE: Uint32Array = (() => {
  const table = new Uint32Array(CRC32_TABLE_SIZE);
  for (let i = 0; i < CRC32_TABLE_SIZE; i += 1) {
    let c = i;
    for (let j = 0; j < CRC32_BITS; j += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

/** Compute standard IEEE 802.3 CRC-32 checksum. */
export function computeCrc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc = (CRC32_TABLE[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function assertXmlByteZero(label: string, xml: string): Uint8Array {
  if (!xml.startsWith(XML_DECLARATION)) {
    fail('INVALID_INPUT', `${label} must begin at byte 0 with ${XML_DECLARATION}.`);
  }
  return new TextEncoder().encode(xml);
}

function appendAttachments(
  attachments: readonly MefBinaryAttachment[],
  list: { name: string; data: Uint8Array }[],
): void {
  if (attachments.length > MAX_ATTACHMENTS) {
    fail('INVALID_INPUT', `Attachment count (${attachments.length}) exceeds cap (${MAX_ATTACHMENTS}).`);
  }
  const seen = new Set<string>();
  for (const att of attachments) {
    if (!SAFE_PDF_NAME_RE.test(att.fileName) || att.fileName.includes('..')) {
      fail('UNSAFE_PATH', `Unsafe attachment file name: "${att.fileName}".`);
    }
    const path = `attachment/${att.fileName}`;
    if (seen.has(path)) fail('INVALID_INPUT', `Duplicate attachment file name: "${att.fileName}".`);
    seen.add(path);
    list.push({ name: path, data: att.bytes });
  }
}

function buildEntryList(input: MefZipPackageInput): readonly { name: string; data: Uint8Array }[] {
  if (!parseSubmissionId(input.submissionId)) {
    fail('INVALID_INPUT', `Invalid SubmissionId for ZIP package: "${input.submissionId}".`);
  }
  const list: { name: string; data: Uint8Array }[] = [
    { name: 'manifest/manifest.xml', data: assertXmlByteZero('manifest/manifest.xml', input.manifestXml) },
    { name: 'xml/submission.xml', data: assertXmlByteZero('xml/submission.xml', input.submissionXml) },
  ];
  appendAttachments(input.attachments ?? [], list);
  if (input.linkedIrsSubmissionXml !== undefined) {
    list.push({
      name: 'irs/xml/submission.xml',
      data: assertXmlByteZero('irs/xml/submission.xml', input.linkedIrsSubmissionXml),
    });
  }
  const totalBytes = list.reduce((sum, e) => sum + e.data.byteLength, 0);
  if (!Number.isFinite(totalBytes) || totalBytes > MAX_TOTAL_ZIP_BYTES) {
    fail('INVALID_INPUT', `Total ZIP payload (${totalBytes} bytes) exceeds cap (${MAX_TOTAL_ZIP_BYTES}).`);
  }
  return list;
}

function writeLocalHeader(nameBytes: Uint8Array, dataLen: number, crc: number): Uint8Array {
  const buf = new Uint8Array(ZIP_LOCAL_HDR_LEN + nameBytes.byteLength);
  const view = new DataView(buf.buffer);
  view.setUint32(0, LOCAL_FILE_SIG, true);
  view.setUint16(OFF_LOCAL_VER, ZIP_VERSION_20, true);
  view.setUint16(OFF_LOCAL_METHOD, 0, true);
  view.setUint32(OFF_LOCAL_CRC, crc, true);
  view.setUint32(OFF_LOCAL_COMP, dataLen, true);
  view.setUint32(OFF_LOCAL_UNCOMP, dataLen, true);
  view.setUint16(OFF_LOCAL_NAMELEN, nameBytes.byteLength, true);
  buf.set(nameBytes, ZIP_LOCAL_HDR_LEN);
  return buf;
}

function writeCentralHeader(nameBytes: Uint8Array, dataLen: number, crc: number, offset: number): Uint8Array {
  const buf = new Uint8Array(ZIP_CENTRAL_HDR_LEN + nameBytes.byteLength);
  const view = new DataView(buf.buffer);
  view.setUint32(0, CENTRAL_DIR_SIG, true);
  view.setUint16(OFF_CD_VER_MADE, ZIP_VERSION_20, true);
  view.setUint16(OFF_CD_VER_NEED, ZIP_VERSION_20, true);
  view.setUint16(OFF_CD_METHOD, 0, true);
  view.setUint32(OFF_CD_CRC, crc, true);
  view.setUint32(OFF_CD_COMP, dataLen, true);
  view.setUint32(OFF_CD_UNCOMP, dataLen, true);
  view.setUint16(OFF_CD_NAMELEN, nameBytes.byteLength, true);
  view.setUint32(OFF_CD_OFFSET, offset, true);
  buf.set(nameBytes, ZIP_CENTRAL_HDR_LEN);
  return buf;
}

function writeEocd(entryCount: number, cdSize: number, cdOffset: number): Uint8Array {
  const buf = new Uint8Array(ZIP_EOCD_LEN);
  const view = new DataView(buf.buffer);
  view.setUint32(0, EOCD_SIG, true);
  view.setUint16(OFF_EOCD_DISK_CNT, entryCount, true);
  view.setUint16(OFF_EOCD_TOTAL_CNT, entryCount, true);
  view.setUint32(OFF_EOCD_CD_SIZE, cdSize, true);
  view.setUint32(OFF_EOCD_CD_OFF, cdOffset, true);
  return buf;
}

function concatChunks(chunks: readonly Uint8Array[]): Uint8Array {
  const total = chunks.reduce((s, c) => s + c.byteLength, 0);
  const out = new Uint8Array(total);
  let pos = 0;
  for (const chunk of chunks) {
    out.set(chunk, pos);
    pos += chunk.byteLength;
  }
  return out;
}

/** Package a deterministic federal or state MeF submission ZIP archive. */
export function buildMefSubmissionZip(input: MefZipPackageInput): MefZipPackageResult {
  const entries = buildEntryList(input);
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    const crc = computeCrc32(entry.data);
    const localHdr = writeLocalHeader(nameBytes, entry.data.byteLength, crc);
    const centralHdr = writeCentralHeader(nameBytes, entry.data.byteLength, crc, offset);
    localParts.push(localHdr, entry.data);
    centralParts.push(centralHdr);
    offset += localHdr.byteLength + entry.data.byteLength;
  }

  const cdSize = centralParts.reduce((s, c) => s + c.byteLength, 0);
  const eocd = writeEocd(entries.length, cdSize, offset);
  const bytes = concatChunks([...localParts, ...centralParts, eocd]);
  const sha256 = createHash('sha256').update(bytes).digest('hex');

  return {
    fileName: `${input.submissionId}.zip`,
    submissionId: input.submissionId,
    entries: entries.map((e) => e.name),
    bytes,
    sha256,
  };
}

function validateZipRequiredEntries(entries: readonly InspectedZipEntry[], errors: string[]): void {
  const byName = new Map(entries.map((e) => [e.name, e]));
  for (const required of ['manifest/manifest.xml', 'xml/submission.xml']) {
    const entry = byName.get(required);
    if (!entry) {
      errors.push(`Missing required ZIP entry: ${required}`);
      continue;
    }
    const text = new TextDecoder().decode(entry.bytes);
    if (!text.startsWith(XML_DECLARATION)) {
      errors.push(`ZIP entry ${required} does not begin at byte 0 with ${XML_DECLARATION}.`);
    }
  }
}

function readOneZipEntry(
  bytes: Uint8Array,
  view: DataView,
  pos: number,
): { readonly entry?: InspectedZipEntry; readonly nextPos: number; readonly error?: string } {
  if (pos + ZIP_LOCAL_HDR_LEN > bytes.byteLength) return { nextPos: bytes.byteLength, error: 'Truncated ZIP local file header.' };
  const crc = view.getUint32(pos + OFF_LOCAL_CRC, true);
  const size = view.getUint32(pos + OFF_LOCAL_COMP, true);
  const nameLen = view.getUint16(pos + OFF_LOCAL_NAMELEN, true);
  const extraLen = view.getUint16(pos + OFF_LOCAL_EXTRALEN, true);
  const dataStart = pos + ZIP_LOCAL_HDR_LEN + nameLen + extraLen;
  if (dataStart + size > bytes.byteLength) return { nextPos: bytes.byteLength, error: 'Truncated ZIP entry payload.' };
  const name = new TextDecoder().decode(bytes.subarray(pos + ZIP_LOCAL_HDR_LEN, pos + ZIP_LOCAL_HDR_LEN + nameLen));
  const entryBytes = bytes.subarray(dataStart, dataStart + size);
  const crcValid = computeCrc32(entryBytes) === crc;
  return {
    entry: { name, size, crc32: crc, crcValid, bytes: entryBytes },
    nextPos: dataStart + size,
    ...(crcValid ? {} : { error: `CRC32 mismatch on entry ${name}.` }),
  };
}

/** Inspect and validate a stored MeF submission ZIP archive (entries, CRC32, directory layout, XML declaration). */
export function inspectMefSubmissionZip(bytes: Uint8Array): InspectedMefZip {
  if (bytes.byteLength < ZIP_EOCD_LEN || bytes.byteLength > MAX_TOTAL_ZIP_BYTES) {
    return { valid: false, entries: [], errors: ['ZIP archive size is invalid or exceeds safety cap.'] };
  }
  const errors: string[] = [];
  const entries: InspectedZipEntry[] = [];
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let pos = 0;

  while (pos + 4 <= bytes.byteLength && view.getUint32(pos, true) === LOCAL_FILE_SIG) {
    const step = readOneZipEntry(bytes, view, pos);
    if (step.error) errors.push(step.error);
    if (!step.entry) break;
    entries.push(step.entry);
    pos = step.nextPos;
  }

  validateZipRequiredEntries(entries, errors);
  return { valid: errors.length === 0, entries, errors };
}
