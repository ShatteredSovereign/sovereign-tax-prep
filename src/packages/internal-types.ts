/**
 * Internal Firm Workpaper (Accountant Copy ONLY) & Government Paper-Filing Types.
 */
import type { Cents } from '../core/money.ts';

/** Internal workpaper index entry (Accountant Copy ONLY). */
export interface WorkpaperIndexEntry {
  readonly id: string;
  readonly title: string;
  readonly filename: string;
  readonly worksheetType: string;
  readonly attached: boolean;
}

/** Internal override audit entry (Accountant Copy ONLY). */
export interface OverrideAuditEntry {
  readonly form: string;
  readonly line: string;
  readonly computedCents: Cents;
  readonly overrideCents: Cents;
  readonly deltaCents: Cents;
  readonly reason: string;
  readonly preparer: string;
  readonly timestamp: string;
  readonly partnerSignedOff: boolean;
}

/** 3-tier review tickmark entry (Accountant Copy ONLY). */
export interface ReviewTickmarkEntry {
  readonly form: string;
  readonly line: string;
  readonly tier: 'preparer' | 'in-charge' | 'partner';
  readonly reviewer: string;
  readonly signedAt: string;
  readonly stale: boolean;
}

/** Cell-level review note entry (Accountant Copy ONLY). */
export interface CellReviewNoteEntry {
  readonly id: string;
  readonly form: string;
  readonly line: string;
  readonly author: string;
  readonly status: 'open' | 'addressed' | 'cleared';
  readonly note: string;
  readonly carryForwardToNextYear: boolean;
}

/** MeF acceptance receipt record (Accountant Copy ONLY). */
export interface MefAcceptanceReceipt {
  readonly submissionId: string;
  readonly status: 'accepted' | 'pending' | 'rejected' | 'not-transmitted';
  readonly acceptedAt: string | null;
  readonly efin: string;
}

/** Linked tax research memo reference (Accountant Copy ONLY). */
export interface ResearchMemoRef {
  readonly memoId: string;
  readonly title: string;
  readonly citation: string;
  readonly conclusionSummary: string;
}

/** Internal firm permanent-file artifacts (Accountant Copy ONLY). */
export interface InternalFirmWorkpapers {
  readonly workpaperIndex: readonly WorkpaperIndexEntry[];
  readonly overrides: readonly OverrideAuditEntry[];
  readonly tickmarks: readonly ReviewTickmarkEntry[];
  readonly reviewNotes: readonly CellReviewNoteEntry[];
  readonly mefReceipt: MefAcceptanceReceipt | null;
  readonly researchMemos: readonly ResearchMemoRef[];
}

/** Government paper-file required attachment item. */
export interface GovernmentAttachmentItem {
  readonly form: string;
  readonly description: string;
  readonly required: boolean;
  readonly condition: string;
}

/** Exact IRS or State paper-file mailing address slip. */
export interface GovernmentMailingSlip {
  readonly jurisdiction: string;
  readonly form: string;
  readonly withPayment: boolean;
  readonly recipientName: string;
  readonly addressLines: readonly string[];
  readonly dueDate: string;
}
