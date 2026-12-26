/**
 * Shared types for engagement letters, IRC section 7216 consents, and GLBA privacy notices.
 */

/** Output formats. PDF is a print-ready US Letter PDF; text is clean printable plain text. */
export type OutputFormat = 'markdown' | 'html' | 'text' | 'pdf';

/** Taxpayer category; Form 1040 series triggers Rev. Proc. 2013-14 mandatory language. */
export type TaxpayerKind = 'form1040' | 'entity' | 'fiduciary' | 'exempt';

/** Engagement letter family. */
export type EngagementKind = 'individual-1040' | 'business-entity' | 'cas-payroll';

/** Supported AI provider identifiers. */
export type ProviderId = 'openai' | 'anthropic' | 'xai' | 'gemini' | 'openrouter' | 'ollama-local';

/** Firm identity and privacy posture used across generated documents. */
export interface FirmProfile {
  readonly firmId: string;
  readonly firmName: string;
  readonly firmAddress?: string;
  readonly firmEmail: string;
  readonly firmPhone?: string;
  /** True when the firm shares nonpublic personal information beyond GLBA sections 313.14/313.15 exceptions. */
  readonly sharesBeyondExceptions: boolean;
  readonly enabledCloudProviders?: readonly ProviderId[];
}

/** Client identity for engagement letters. */
export interface EngagementClient {
  readonly clientId: string;
  readonly clientName: string;
  readonly spouseName?: string;
  readonly entityName?: string;
  readonly entityType?: string;
  readonly authorizedSignerName?: string;
  readonly authorizedSignerTitle?: string;
  readonly clientAddress?: string;
}

/** Optional pass-through AI/API cost disclosure (FM-C7: estimates must be labeled estimates). */
export interface ApiCostPassthrough {
  readonly enabled: boolean;
  readonly estimate?: string;
  readonly basis: 'estimated' | 'provider-reported';
}

/** Input for engagement letter generation. */
export interface EngagementLetterInput {
  readonly kind: EngagementKind;
  readonly firm: FirmProfile;
  readonly client: EngagementClient;
  readonly signerName: string;
  readonly signerTitle: string;
  readonly engagementDate: string;
  readonly taxYear: number;
  readonly stateReturns: readonly string[];
  readonly feeStructure: string;
  readonly retainerAmount?: string;
  readonly paymentTerms: string;
  readonly documentDueDate?: string;
  readonly retentionYears: number;
  readonly portalName: string;
  readonly formVariant?: string;
  readonly periodDescription?: string;
  readonly bookkeepingScope?: string;
  readonly payrollScope?: string;
  readonly thirdPartyUse?: string;
  readonly scope?: {
    readonly includeFbar?: boolean;
    readonly includeBoi?: boolean;
    readonly includeEstimates?: boolean;
    readonly includeRepresentation?: boolean;
    readonly bookkeeping?: boolean;
    readonly payroll?: boolean;
    readonly forms?: ReadonlyArray<'scheduleC' | '1120' | '1120S' | '1065'>;
  };
  readonly cloudAiEnabled: boolean;
  readonly apiCostPassthrough?: ApiCostPassthrough;
}

/** Consent kind: disclosure to a third party, or use by the preparer. */
export type ConsentKind = 'disclose' | 'use';

/** Picks Rev. Proc. 2013-14 section 5.04(1)(a) vs (b) for disclosure consents. */
export type DisclosureContext = 'other' | 'preparation-or-auxiliary';

/** Mandatory-language variant recorded with a consent. */
export type MandatoryVariant = '5.04(1)(a)' | '5.04(1)(b)' | '5.04(1)(c)';

/** One separately selectable disclosure or use within a single consent document. */
export interface ConsentSelection {
  readonly itemId: string;
  readonly label: string;
}

/** Input for section 7216 consent generation. */
export interface Consent7216Input {
  readonly kind: ConsentKind;
  readonly disclosureContext?: DisclosureContext;
  readonly taxpayerKind: TaxpayerKind;
  readonly firm: FirmProfile;
  readonly clientId: string;
  readonly taxpayerName: string;
  readonly spouseName?: string;
  readonly authorizedSignerTitle?: string;
  readonly taxYears: readonly number[];
  readonly recipients: readonly string[];
  readonly informationDescription?: string;
  readonly purposeDescription?: string;
  readonly purposeCode: string;
  readonly entireReturn: boolean;
  readonly includesUnmaskedSsn: boolean;
  readonly offshorePossible: boolean;
  /** Firm attestation that the section 301.7216-3(b)(4)(ii) adequate safeguard exception is met. */
  readonly offshoreSafeguardAttested?: boolean;
  readonly durationEndDate?: string;
  readonly medium: 'paper' | 'electronic';
  readonly cloudAi?: boolean;
  readonly selections?: readonly ConsentSelection[];
  /** Must be false/absent: conditioning preparation services on a non-essential consent is refused. */
  readonly conditionedOnPreparationServices?: boolean;
}

/** Input for GLBA privacy notice generation. */
export interface GlbaNoticeInput {
  readonly firm: FirmProfile;
  readonly noticeYear: number;
  readonly annual: boolean;
  readonly cloudAiUsed: boolean;
}

/** A generated compliance document. */
export interface GeneratedDocument {
  readonly documentId: string;
  readonly templateId: string;
  readonly templateVersion: string;
  readonly format: OutputFormat;
  readonly content: string | Uint8Array;
  /** Canonical Markdown source text the other formats are derived from. */
  readonly canonicalText: string;
  readonly canonicalTextSha256: string;
  readonly mandatoryBlocksSha256?: readonly string[];
  readonly mandatoryVariant?: MandatoryVariant;
  readonly warnings: readonly string[];
}
