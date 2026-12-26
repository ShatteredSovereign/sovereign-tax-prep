/**
 * Glass-Box Tax Calculation Worksheets, Governed Overrides, Override Reports,
 * and Zero-PII Override Support Package types.
 */
import type { Cents } from '../core/money.ts';
import type { TaxDiagnostic } from '../federal/types.ts';
import type { TaxYear } from '../tax-packs/types.ts';

/** Role of the preparer entering or reviewing a governed override. */
export type PreparerRole = 'staff' | 'senior' | 'manager' | 'partner' | 'owner';

/** Partner review lifecycle state for a governed override. */
export type OverrideReviewStatus = 'pending_partner_review' | 'approved' | 'reverted';

/** Clickable jump-to-source reference for a worksheet row. */
export interface WorksheetSourceRef {
  readonly label: string;
  readonly refType: 'input' | 'worksheet' | 'carryover' | 'gl' | 'tax-pack';
  readonly targetId?: string;
}

/** Single ordered row inside a Glass-Box Calculation Worksheet. */
export interface WorksheetRow {
  readonly rowId: string;
  readonly cellRef: string;
  readonly label: string;
  readonly sourceRef: WorksheetSourceRef;
  readonly formula: string;
  readonly excelFormula?: string;
  readonly computedCents: Cents;
}

/** Governed override record attached to a calculated worksheet total. */
export interface GovernedOverride {
  readonly overrideId: string;
  readonly worksheetId: string;
  readonly formName: string;
  readonly lineNumber: string;
  readonly lineLabel: string;
  readonly valueCents: Cents;
  readonly computedAtOverrideCents: Cents;
  readonly deltaCents: Cents;
  readonly reason: string;
  readonly ircCitation: string;
  readonly preparer: string;
  readonly preparerRole: PreparerRole;
  readonly workstation: string;
  readonly timestamp: string;
  readonly reviewStatus: OverrideReviewStatus;
  readonly reviewedBy?: string;
  readonly reviewedAt?: string;
}

/** Input payload for creating or updating a governed override. */
export interface OverrideInput {
  readonly worksheetId: string;
  readonly valueCents: Cents;
  readonly reason: string;
  readonly ircCitation?: string;
  readonly preparer: string;
  readonly preparerRole: PreparerRole;
  readonly workstation?: string;
  readonly timestamp?: string;
  readonly autoApproveIfPartner?: boolean;
}

/** Live Glass-Box Calculation Worksheet for a single calculated return line. */
export interface CalculationWorksheet {
  readonly worksheetId: string;
  readonly formName: string;
  readonly lineNumber: string;
  readonly lineLabel: string;
  readonly ircCitation: string;
  readonly dependsOn: readonly string[];
  readonly flowsTo?: readonly string[];
  readonly rows: readonly WorksheetRow[];
  readonly totalExcelFormula?: string;
  readonly computedTotalCents: Cents;
  readonly override: GovernedOverride | null;
  readonly finalReturnTotalCents: Cents;
}

/** One line in the ProSystem-style Partner Override Report. */
export interface OverrideReportEntry {
  readonly overrideId: string;
  readonly worksheetId: string;
  readonly formName: string;
  readonly lineNumber: string;
  readonly lineLabel: string;
  readonly computedTotalCents: Cents;
  readonly overrideValueCents: Cents;
  readonly deltaCents: Cents;
  readonly reason: string;
  readonly ircCitation: string;
  readonly preparer: string;
  readonly preparerRole: PreparerRole;
  readonly workstation: string;
  readonly timestamp: string;
  readonly reviewStatus: OverrideReviewStatus;
  readonly reviewedBy?: string;
  readonly reviewedAt?: string;
  readonly active: boolean;
}

/** Complete Partner Override Audit & Pre-File Diagnostic Report. */
export interface OverrideReport {
  readonly generatedAt: string;
  readonly totalOverrides: number;
  readonly activeOverrides: number;
  readonly pendingPartnerReviewCount: number;
  readonly approvedCount: number;
  readonly revertedCount: number;
  readonly entries: readonly OverrideReportEntry[];
  readonly preFileDiagnostics: readonly TaxDiagnostic[];
}

/** Complete Glass-Box Worksheet Bundle for a federal (+ optional state) or business return. */
export interface WorksheetBundle {
  readonly returnType: '1040' | '1120-S' | '1065' | '1120';
  readonly taxYear: TaxYear;
  readonly taxPackVersion: string;
  readonly worksheets: readonly CalculationWorksheet[];
  readonly worksheetMap: ReadonlyMap<string, CalculationWorksheet>;
  readonly overrideHistory: readonly GovernedOverride[];
  readonly overrideReport: OverrideReport;
  readonly preFileDiagnostics: readonly TaxDiagnostic[];
}

/** Zero-PII support header for opt-in diagnostic emails. */
export interface ZeroPiiSupportHeader {
  readonly app: string;
  readonly version: string;
  readonly buildSha: string;
  readonly taxPackVersion: string;
  readonly osPlatform: string;
  readonly nodeVersion: string;
}

/** Scrubbed, zero-PII diagnostic entry for a single overridden line. */
export interface ScrubbedOverrideDiagnostic {
  readonly worksheetId: string;
  readonly formName: string;
  readonly lineNumber: string;
  readonly lineLabel: string;
  readonly ircCitation: string;
  readonly formula: string;
  readonly computedTotalUsd: string;
  readonly overrideValueUsd: string;
  readonly deltaUsd: string;
  readonly redactedReason: string;
  readonly reviewStatus: OverrideReviewStatus;
}

/** Opt-in, zero-PII Override Support Package with copy text and mailto link. */
export interface OverrideSupportPackage {
  readonly header: ZeroPiiSupportHeader;
  readonly overrides: readonly ScrubbedOverrideDiagnostic[];
  readonly text: string;
  readonly mailtoUrl: string;
}
