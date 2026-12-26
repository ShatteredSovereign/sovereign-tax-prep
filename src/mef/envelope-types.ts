/**
 * Types for the deterministic, injection-safe IRS MeF XML Envelope Scaffolder.
 */
import type { GateDecision, GateRequest } from '../compliance/consent/consent-gate.ts';
import type { Cents } from '../core/money.ts';
import type { MilestoneType, SignOffLedger, SignOffRecord } from '../signing/types.ts';
import type { TaxYear } from '../tax-packs/types.ts';
import type { MefSoftwareConfig, MefValidationIssue } from './types.ts';

/** Supported MeF XML schema versions. */
export type MefSchemaVersion = 'ty2024' | 'ty2025' | 'ty2026';

/** Return types supported by the MeF envelope scaffolder. */
export type MefEnvelopeReturnType = '1040' | '1120-S' | '1065' | '1120' | 'IT-540' | 'IT-540B';

/** Preparer firm metadata emitted in PreparerFirmGrp. */
export interface MefPreparerFirmInput {
  readonly firmEin: string;
  readonly firmName: string;
  readonly preparerName: string;
  readonly ptin: string;
}

/** Taxpayer / filer identity emitted in Filer. */
export interface MefFilerInput {
  readonly tin: string;
  readonly tinType: 'SSN' | 'EIN';
  readonly name: string;
  readonly addressLine1: string;
  readonly city: string;
  readonly state: string;
  readonly zip: string;
}

/** Numeric summary lines emitted inside ReturnData. */
export interface MefReturnSummaryInput {
  readonly adjustedGrossOrTotalIncomeCents: Cents;
  readonly taxableIncomeCents: Cents;
  readonly totalTaxCents: Cents;
  readonly totalPaymentsCents: Cents;
  readonly refundCents: Cents;
  readonly amountOwedCents: Cents;
  readonly laRatio?: number;
}

/** Optional firm cryptographic sign-off requirement for MeF envelope release. */
export interface MefSignOffGateInput {
  readonly required: boolean;
  readonly ledger?: SignOffLedger;
  readonly targetSha256: string;
  readonly allowedMilestones?: readonly MilestoneType[];
}

/** Optional IRC section 7216 consent gate context for MeF envelope release. */
export interface MefConsentGateInput {
  readonly dataDir: string;
  readonly request: GateRequest;
}

/** Input for building a deterministic IRS MeF XML envelope. */
export interface MefEnvelopeInput {
  readonly schemaVersion?: MefSchemaVersion;
  readonly taxYear: TaxYear;
  readonly returnType: MefEnvelopeReturnType;
  readonly software: MefSoftwareConfig;
  readonly originatorType: 'ERO' | 'OnlineFiler';
  readonly preparerFirm?: MefPreparerFirmInput;
  readonly filer: MefFilerInput;
  readonly summary: MefReturnSummaryInput;
  /** Deterministic 40-hex-char IRS Pub 4164 DeviceId. */
  readonly deviceId: string;
  /** Manual office IPv4 or IPv6 address (local-first default; zero external IP lookup). */
  readonly manualOfficeIp: string;
  /** Optional deterministic ISO-8601 ReturnTs; defaults to current UTC time if omitted. */
  readonly returnTimestamp?: string;
  readonly signOff?: MefSignOffGateInput;
  readonly consentGate?: MefConsentGateInput;
}

/** Output of building and validating an IRS MeF XML envelope. */
export interface MefEnvelopeResult {
  readonly valid: boolean;
  readonly schemaVersion: MefSchemaVersion;
  readonly returnVersion: string;
  readonly taxYear: TaxYear;
  readonly returnType: MefEnvelopeReturnType;
  readonly ipSource: 'manual-office-ip';
  readonly officeIp: string;
  readonly xml: string;
  readonly sha256: string;
  readonly verifiedSignOff?: SignOffRecord;
  readonly consentDecision?: GateDecision;
  readonly issues: readonly MefValidationIssue[];
}
