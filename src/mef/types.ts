/**
 * Phase 1 IRS Software Developer MeF XML Types & Transmitter Adapter Interface.
 */
import type { TaxYear } from '../tax-packs/types.ts';

/** Type `MefSoftwareConfig`. */
export interface MefSoftwareConfig {
  readonly softwareId: string; // 8-digit IRS Software ID
  readonly softwareVersion: string;
  readonly etin: string; // 5-digit ETIN
  readonly efin: string; // 6-digit EFIN (firm or transmitter)
  readonly mode: 'ATS' | 'PRODUCTION';
}

/** Type `MefValidationIssue`. */
export interface MefValidationIssue {
  readonly severity: 'error' | 'warning';
  readonly ruleCode: string;
  readonly field: string;
  readonly message: string;
}

/** Type `MefGenerationResult`. */
export interface MefGenerationResult {
  readonly valid: boolean;
  readonly taxYear: TaxYear;
  readonly returnType: '1040' | '1120-S' | '1065' | '1120';
  readonly xml: string;
  readonly sha256: string;
  readonly issues: readonly MefValidationIssue[];
}

/** Type `MefTransmissionReceipt`. */
export interface MefTransmissionReceipt {
  readonly submissionId: string;
  readonly transmitterName: string;
  readonly acceptedByGatewayAt: string;
  readonly status: 'queued' | 'transmitted' | 'rejected';
  readonly message: string;
}

/**
 * Pluggable Phase 1 Transmitter Adapter:
 * Routes locally generated MeF XML to a CPA firm's own EFIN/transmitter or a licensed 3rd-party MeF gateway.
 * Zero taxpayer PII ever touches Infinite Systems LLC servers.
 */
export interface MefTransmitterAdapter {
  readonly transmitterName: string;
  readonly transmit: (envelope: MefGenerationResult) => Promise<MefTransmissionReceipt>;
}
