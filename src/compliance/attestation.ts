/**
 * Pre-Export / Pre-Filing Verification Attestation & IRC § 7216 Cloud BYOK Warning Guardrail.
 */
import { createHash } from 'node:crypto';
import { fail } from '../core/errors.ts';
import { TERMS_VERSION, computeTermsHash } from './terms.ts';

/** Constant `PRE_FILING_STATEMENT`. */
export const PRE_FILING_STATEMENT =
  'I have reviewed and verified every line, figure, election, and schedule in this tax return and accept sole responsibility before any export, e-sign, or filing.';

/** Type `PreFilingAttestation`. */
export interface PreFilingAttestation {
  readonly schemaVersion: '1.0.0';
  readonly verifiedBy: string;
  readonly role: 'taxpayer' | 'cpa-preparer' | 'reviewer';
  readonly targetAction: 'export' | 'mef-xml' | 'paper-file' | 'esign';
  readonly returnHash: string;
  readonly attestedAt: string;
  readonly termsVersion: string;
  readonly termsHash: string;
  readonly statement: string;
  readonly attestationHash: string;
}

/** Type `CreateAttestationInput`. */
export interface CreateAttestationInput {
  readonly verifiedBy: string;
  readonly role: 'taxpayer' | 'cpa-preparer' | 'reviewer';
  readonly targetAction: 'export' | 'mef-xml' | 'paper-file' | 'esign';
  readonly returnHash: string;
  readonly acknowledged: boolean;
}

/** Type `Irc7216WarningResult`. */
export interface Irc7216WarningResult {
  readonly requiresWarning: boolean;
  readonly severity: 'none' | 'high';
  readonly statutoryRef: 'IRC § 7216 / 26 CFR § 301.7216-1';
  readonly endpointKind: 'disabled' | 'local-loopback' | 'cloud-byok';
  readonly message: string;
}

function hashAttestation(base: Omit<PreFilingAttestation, 'attestationHash'>): string {
  return createHash('sha256').update(JSON.stringify(base), 'utf8').digest('hex');
}

/** Operation `createPreFilingAttestation`. */
export function createPreFilingAttestation(input: CreateAttestationInput): PreFilingAttestation {
  if (!input.acknowledged) {
    fail('ATTESTATION_REQUIRED', 'Pre-export/pre-filing review attestation checkbox must be checked.');
  }
  const verifiedBy = input.verifiedBy.trim();
  if (verifiedBy.length === 0) {
    fail('INVALID_INPUT', 'verifiedBy is required for pre-filing attestation.');
  }
  const base: Omit<PreFilingAttestation, 'attestationHash'> = {
    schemaVersion: '1.0.0',
    verifiedBy,
    role: input.role,
    targetAction: input.targetAction,
    returnHash: input.returnHash,
    attestedAt: new Date().toISOString(),
    termsVersion: TERMS_VERSION,
    termsHash: computeTermsHash(),
    statement: PRE_FILING_STATEMENT,
  };
  return { ...base, attestationHash: hashAttestation(base) };
}

/** Operation `verifyPreFilingAttestation`. */
export function verifyPreFilingAttestation(attestation: PreFilingAttestation): boolean {
  const { attestationHash, ...base } = attestation;
  return hashAttestation(base) === attestationHash;
}

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

/** Operation `evaluateIrc7216Warning`. */
export function evaluateIrc7216Warning(endpointUrl: string | null | undefined): Irc7216WarningResult {
  const trimmed = (endpointUrl ?? '').trim();
  if (trimmed.length === 0) {
    return {
      requiresWarning: false,
      severity: 'none',
      statutoryRef: 'IRC § 7216 / 26 CFR § 301.7216-1',
      endpointKind: 'disabled',
      message: 'No external AI endpoint configured. All tax return data stays strictly local.',
    };
  }
  let hostname = '';
  try {
    hostname = new URL(trimmed).hostname.toLowerCase();
  } catch {
    fail('INVALID_INPUT', `Invalid AI endpoint URL: ${trimmed}`);
  }
  if (LOOPBACK_HOSTS.has(hostname)) {
    return {
      requiresWarning: false,
      severity: 'none',
      statutoryRef: 'IRC § 7216 / 26 CFR § 301.7216-1',
      endpointKind: 'local-loopback',
      message: 'Local loopback AI endpoint detected; no tax return information leaves this machine.',
    };
  }
  return {
    requiresWarning: true,
    severity: 'high',
    statutoryRef: 'IRC § 7216 / 26 CFR § 301.7216-1',
    endpointKind: 'cloud-byok',
    message:
      'WARNING (IRC § 7216): Sending tax return information to a third-party cloud BYOK AI endpoint constitutes a disclosure under IRC § 7216 and 26 CFR § 301.7216-1. Paid preparers must obtain written taxpayer consent before transmitting any tax return data outside local loopback.',
  };
}
