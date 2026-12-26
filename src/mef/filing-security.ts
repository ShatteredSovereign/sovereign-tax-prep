/**
 * IRS Pub 1345 FilingSecurityInformation builder & public-IP / DeviceId / SystemTs validator.
 * - Rejects private/non-routable IPv4 and IPv6 addresses before packaging (prevents ReservedIPAddressCd = R).
 * - Supports 40-char (SHA-1) or 64-char (SHA-256, recommended Jan 2026+) uppercase hex DeviceId.
 * - Requires SystemTs with explicit timezone offset (e.g., -06:00 or Z); never emits deprecated IPDt/IPTm/IPTimezoneCd.
 * - Manual office-IP default (zero network calls); opt-in detect requires explicit caller opt-in and detector callback.
 */
import { isIP } from 'node:net';
import { hasHiddenCharacters } from '../compliance/documents/canonical.ts';
import { fail } from '../core/errors.ts';
import type { MefValidationIssue } from './types.ts';
import { xmlEl, xmlGroup, type XmlNode } from './xml-writer.ts';

const DEVICE_ID_UPPER_HEX_RE = /^(?:[A-F0-9]{40}|[A-F0-9]{64})$/;
const SYSTEM_TS_WITH_OFFSET_RE =
  /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]{1,6})?(?:Z|[+-](?:[01][0-9]|2[0-3]):[0-5][0-9])$/;
const VENDOR_CONTROL_RE = /^[A-Za-z0-9]{1,16}$/;
const VALID_DEVICE_TYPES: ReadonlySet<string> = new Set(['0', '1']);

/** Device type code per IRS MeF FilingSecurityInformation (0 or 1). */
export type MefDeviceTypeCd = '0' | '1';

/** Filing security snapshot (AtSubmissionCreationGrp / AtSubmissionFilingGrp). */
export interface FilingSecuritySnapshot {
  readonly ipAddress: string;
  readonly deviceId: string;
  readonly deviceTypeCd: MefDeviceTypeCd;
  readonly systemTs: string;
}

/** Complete FilingSecurityInformation input for Form 1040 / 4868 ReturnHeader. */
export interface FilingSecurityInput {
  readonly atSubmissionCreation: FilingSecuritySnapshot;
  readonly atSubmissionFiling?: FilingSecuritySnapshot;
  readonly vendorControlNum?: string;
}

/** Office IP resolution mode: manual default (zero network) or strictly opt-in detect. */
export type OfficeIpMode = 'manual' | 'opt-in-detect';

/** Options for resolving the ERO/office public IP address. */
export interface ResolveOfficeIpOptions {
  readonly mode?: OfficeIpMode;
  readonly manualOfficeIp?: string;
  /** Caller-supplied async detector invoked ONLY when mode === 'opt-in-detect'. */
  readonly detectPublicIp?: () => Promise<string>;
}

/** Resolved office IP provenance record. */
export interface ResolvedOfficeIp {
  readonly ip: string;
  readonly ipVersion: 4 | 6;
  readonly source: 'manual-office-ip' | 'opt-in-detected-public-ip';
  readonly networkCalled: boolean;
}

const RESERVED_IPV4_CIDRS: readonly (readonly [number, number])[] = [
  [0x00000000, 0xff000000], // 0.0.0.0/8
  [0x0a000000, 0xff000000], // 10.0.0.0/8
  [0x64400000, 0xffc00000], // 100.64.0.0/10 CGNAT
  [0x7f000000, 0xff000000], // 127.0.0.0/8 loopback
  [0xa9fe0000, 0xffff0000], // 169.254.0.0/16 link-local
  [0xac100000, 0xfff00000], // 172.16.0.0/12
  [0xc0000000, 0xffffff00], // 192.0.0.0/24
  [0xc0000200, 0xffffff00], // 192.0.2.0/24 TEST-NET-1
  [0xc0a80000, 0xffff0000], // 192.168.0.0/16
  [0xc6120000, 0xfffe0000], // 198.18.0.0/15 benchmark
  [0xc6336400, 0xffffff00], // 198.51.100.0/24 TEST-NET-2
  [0xcb007100, 0xffffff00], // 203.0.113.0/24 TEST-NET-3
  [0xe0000000, 0xe0000000], // 224.0.0.0/3 multicast + reserved
];

const IPV4_OCTET_COUNT = 4;
const MAX_IPV4_OCTET = 255;
const BITS_PER_OCTET = 8;
const BITS_PER_HEX_GROUP = 16;
const HEX_GROUP_MASK = 0xffff;
const IPV6_GROUP_COUNT = 8;

function parseIpv4Uint32(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== IPV4_OCTET_COUNT) return null;
  let value = 0;
  for (const part of parts) {
    if (!/^[0-9]{1,3}$/.test(part)) return null;
    const octet = Number(part);
    if (octet > MAX_IPV4_OCTET) return null;
    value = ((value << BITS_PER_OCTET) | octet) >>> 0;
  }
  return value;
}

function isPrivateOrReservedIpv4(ip: string): boolean {
  const addr = parseIpv4Uint32(ip);
  if (addr === null) return true;
  return RESERVED_IPV4_CIDRS.some(([net, mask]) => ((addr & mask) >>> 0) === net);
}

function replaceIpv4TailInIpv6(lower: string): string | null {
  const lastColon = lower.lastIndexOf(':');
  const addr = parseIpv4Uint32(lower.slice(lastColon + 1));
  if (addr === null) return null;
  const hi = ((addr >>> BITS_PER_HEX_GROUP) & HEX_GROUP_MASK).toString(BITS_PER_HEX_GROUP);
  const lo = (addr & HEX_GROUP_MASK).toString(BITS_PER_HEX_GROUP);
  return `${lower.slice(0, lastColon)}:${hi}:${lo}`;
}

function parseHexGroups(rawGroups: readonly string[]): readonly number[] | null {
  const groups = rawGroups.map((g) => (/^[0-9a-f]{1,4}$/.test(g) ? Number.parseInt(g, BITS_PER_HEX_GROUP) : -1));
  return groups.some((n) => n < 0) ? null : groups;
}

function expandIpv6Groups(ip: string): readonly number[] | null {
  const normalized = ip.includes('.') ? replaceIpv4TailInIpv6(ip.toLowerCase()) : ip.toLowerCase();
  if (normalized === null) return null;
  const halves = normalized.split('::');
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(':') : [];
  const right = halves[1] ? halves[1].split(':') : [];
  const missing = IPV6_GROUP_COUNT - (left.length + right.length);
  if (halves.length === 1 ? missing !== 0 : missing < 1) return null;
  return parseHexGroups([...left, ...Array<string>(missing).fill('0'), ...right]);
}

const RESERVED_IPV6_CHECKS: readonly ((g: readonly number[]) => boolean)[] = [
  (g) => g.slice(0, 7).every((x) => x === 0) && ((g[7] ?? 0) <= 1), // :: and ::1
  (g) => ((g[0] ?? 0) & 0xfe00) === 0xfc00, // fc00::/7
  (g) => ((g[0] ?? 0) & 0xffc0) === 0xfe80, // fe80::/10
  (g) => ((g[0] ?? 0) & 0xff00) === 0xff00, // ff00::/8
  (g) => g[0] === 0x2001 && g[1] === 0x0db8, // 2001:db8::/32
  (g) => {
    const isMapped = g.slice(0, 5).every((x) => x === 0) && g[5] === 0xffff;
    if (!isMapped) return false;
    const hi = g[6] ?? 0;
    const lo = g[7] ?? 0;
    return isPrivateOrReservedIpv4(`${hi >> 8}.${hi & 0xff}.${lo >> 8}.${lo & 0xff}`);
  },
];

function isPrivateOrReservedIpv6(ip: string): boolean {
  const g = expandIpv6Groups(ip);
  if (!g) return true;
  return RESERVED_IPV6_CHECKS.some((check) => check(g));
}

/** Check whether an IP string is a valid, public/routable IPv4 or IPv6 address (Pub 1345). */
export function isPublicRoutableIp(ip: string): boolean {
  if (ip.length === 0 || ip !== ip.trim() || hasHiddenCharacters(ip) || ip.includes('%') || /\s/.test(ip)) {
    return false;
  }
  const version = isIP(ip);
  if (version === 4) return !isPrivateOrReservedIpv4(ip);
  if (version === 6) return !isPrivateOrReservedIpv6(ip);
  return false;
}

const DEVICE_ID_SHA1_LEN = 40;
const DEVICE_ID_SHA256_LEN = 64;

/** Validate an IRS Pub 1345 DeviceId (40 or 64 uppercase hex chars; SHA-256 recommended). */
export function isValidPub1345DeviceId(deviceId: string): boolean {
  const len = deviceId.length;
  if (len !== DEVICE_ID_SHA1_LEN && len !== DEVICE_ID_SHA256_LEN) return false;
  return DEVICE_ID_UPPER_HEX_RE.test(deviceId);
}

/** Validate an IRS MeF SystemTs timestamp (must include an explicit timezone offset or Z). */
export function isValidSystemTimestamp(ts: string): boolean {
  return SYSTEM_TS_WITH_OFFSET_RE.test(ts) && !Number.isNaN(Date.parse(ts));
}

/**
 * Resolve the office public IP address:
 * - Default ('manual'): uses ERO-entered manualOfficeIp with ZERO network calls.
 * - Opt-in ('opt-in-detect'): invokes caller-provided detectPublicIp() and validates public routability.
 */
export async function resolveOfficeIp(options: ResolveOfficeIpOptions): Promise<ResolvedOfficeIp> {
  const mode: OfficeIpMode = options.mode ?? 'manual';
  if (mode === 'manual') {
    const ip = options.manualOfficeIp?.trim() ?? '';
    if (!isPublicRoutableIp(ip)) {
      fail('INVALID_INPUT', 'Manual office IP must be a valid public/routable IPv4 or IPv6 address (Pub 1345).');
    }
    return { ip, ipVersion: isIP(ip) as 4 | 6, source: 'manual-office-ip', networkCalled: false };
  }
  if (!options.detectPublicIp) {
    fail('INVALID_INPUT', 'Opt-in office IP detection requires an explicit detectPublicIp callback.');
  }
  const detected = (await options.detectPublicIp()).trim();
  if (!isPublicRoutableIp(detected)) {
    fail('INVALID_INPUT', `Detected IP "${detected}" is not a valid public/routable IPv4 or IPv6 address.`);
  }
  return { ip: detected, ipVersion: isIP(detected) as 4 | 6, source: 'opt-in-detected-public-ip', networkCalled: true };
}

function validateSnapshot(
  snap: FilingSecuritySnapshot,
  prefix: string,
  issues: MefValidationIssue[],
): void {
  if (!isPublicRoutableIp(snap.ipAddress)) {
    issues.push({
      severity: 'error',
      ruleCode: 'MEF-SEC-IP-001',
      field: `${prefix}.ipAddress`,
      message: 'IP address must be a valid public/routable IPv4 or IPv6 address (private/reserved IPs trigger IRS ReservedIPAddressCd=R).',
    });
  }
  if (!isValidPub1345DeviceId(snap.deviceId)) {
    issues.push({
      severity: 'error',
      ruleCode: 'MEF-SEC-DEV-001',
      field: `${prefix}.deviceId`,
      message: 'DeviceId must be 40 (SHA-1) or 64 (SHA-256) uppercase hex characters per Pub 1345.',
    });
  }
  if (!VALID_DEVICE_TYPES.has(snap.deviceTypeCd)) {
    issues.push({
      severity: 'error',
      ruleCode: 'MEF-SEC-DEV-002',
      field: `${prefix}.deviceTypeCd`,
      message: 'DeviceTypeCd must be "0" or "1".',
    });
  }
  if (!isValidSystemTimestamp(snap.systemTs)) {
    issues.push({
      severity: 'error',
      ruleCode: 'MEF-SEC-TS-001',
      field: `${prefix}.systemTs`,
      message: 'SystemTs must be an ISO-8601 timestamp with explicit timezone offset (e.g. -06:00 or Z).',
    });
  }
}

/** Validate FilingSecurityInformation per Pub 1345. */
export function validateFilingSecurity(input: FilingSecurityInput, issues: MefValidationIssue[]): void {
  validateSnapshot(input.atSubmissionCreation, 'filingSecurity.atSubmissionCreation', issues);
  if (input.atSubmissionFiling) {
    validateSnapshot(input.atSubmissionFiling, 'filingSecurity.atSubmissionFiling', issues);
  }
  if (input.vendorControlNum !== undefined && !VENDOR_CONTROL_RE.test(input.vendorControlNum)) {
    issues.push({
      severity: 'error',
      ruleCode: 'MEF-SEC-VCN-001',
      field: 'filingSecurity.vendorControlNum',
      message: 'VendorControlNum must be 1–16 alphanumeric characters.',
    });
  }
}

function buildSnapshotNode(tag: string, snap: FilingSecuritySnapshot): XmlNode | null {
  const ipTag = isIP(snap.ipAddress) === 6 ? 'IPv6AddressTxt' : 'IPv4AddressTxt';
  return xmlGroup(tag, [
    xmlGroup('IPAddress', [xmlEl(ipTag, snap.ipAddress)]),
    xmlEl('DeviceId', snap.deviceId),
    xmlEl('DeviceTypeCd', snap.deviceTypeCd),
    xmlEl('SystemTs', snap.systemTs),
  ]);
}

/** Build the FilingSecurityInformation XML node (desktop professional profile: no online-only browser fields). */
export function buildFilingSecurityNode(input: FilingSecurityInput): XmlNode | null {
  return xmlGroup('FilingSecurityInformation', [
    buildSnapshotNode('AtSubmissionCreationGrp', input.atSubmissionCreation),
    input.atSubmissionFiling ? buildSnapshotNode('AtSubmissionFilingGrp', input.atSubmissionFiling) : null,
    xmlEl('VendorControlNum', input.vendorControlNum),
  ]);
}
