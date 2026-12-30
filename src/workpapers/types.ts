/**
 * 3-Tier Adaptive Government Form workpapers, cross-foot override columns,
 * Form 1116 reconciliation, payer templates, and Oil & Gas LOS types.
 * All money is integer US cents (FM-023, FM-029).
 */
import type { Cents } from '../core/money.ts';
import type { PreparerRole } from '../worksheets/types.ts';
import type { ReturnFace } from './return-face.ts';
import type { scheduleEDisplay } from './schedule-e-activity.ts';

/** Left-to-right workpaper columns: PY | Auto-Flow | Override | Delta | Final. */
export interface CrossFootColumns {
  readonly pyCents: Cents | null;
  readonly autoFlowCents: Cents;
  readonly overrideCents: Cents | null;
  readonly deltaCents: Cents;
  readonly finalCents: Cents;
}

/** Vertical footing of a workpaper grid. */
export interface CrossFootTotals {
  readonly pyCents: Cents;
  readonly autoFlowCents: Cents;
  readonly overrideCents: Cents;
  readonly deltaCents: Cents;
  readonly finalCents: Cents;
}

/** Adaptive drill-down destination for a government-form box. */
export type DrillDownKind = 'source' | 'workpaper';

/** Underlying source document identity. */
export interface SourceDocumentRef {
  readonly sourceId: string;
  readonly kind: SourceDocumentKind;
  readonly label: string;
  readonly pageHint: string;
  /** Amount from this source for the selected line, before return-level adjustments. */
  readonly contributionCents?: Cents;
}

/** Source document kinds the workstation can open. */
export type SourceDocumentKind =
  | 'w2'
  | '1099-int'
  | '1099-div'
  | '1099-b'
  | '1099-nec'
  | '1099-r'
  | 'k1'
  | 'k3'
  | 'los'
  | 'statement'
  | 'manual';

/** 3-tier drill-down decision for one government-form box. */
export interface DrillDownTarget {
  readonly kind: DrillDownKind;
  readonly workpaperId: string | null;
  readonly sources: readonly SourceDocumentRef[];
}

/** Government form identifier used by the workstation. */
export type GovernmentFormId =
  | '1040'
  | 'schA'
  | 'schB'
  | 'schC'
  | 'schD'
  | 'schE'
  | 'schF'
  | 'schSE'
  | 'sch1'
  | 'sch2'
  | 'sch3'
  | 'f1116'
  | 'f4562'
  | 'f4797'
  | 'f6251'
  | 'f8582'
  | 'f8949'
  | 'f8959'
  | 'f8960'
  | 'f8995A'
  | 'f1120s'
  | 'f1120sK'
  | 'f1120sL'
  | 'f1120sM1'
  | 'f1120sM2'
  | 'f1120sK1'
  | 'f1125e'
  | 'f7203'
  | 'f1065'
  | 'f1065K'
  | 'f1065L'
  | 'f1065M1'
  | 'f1065M2'
  | 'f1065K1'
  | 'partnerBasis'
  | 'f6781';

/** One numbered box on a government form. */
export interface GovernmentFormBox {
  readonly formId: GovernmentFormId;
  readonly boxId: string;
  readonly line: string;
  readonly label: string;
  readonly irsCitation: string;
  readonly columns: CrossFootColumns;
  readonly drillDown: DrillDownTarget;
  readonly reviewBadge: boolean;
  readonly pyFlags: readonly PyVarianceFlag[];
  /** No amount or workpaper is available for this official line. */
  readonly unsupported?: boolean;
  /** Explanation shown next to a provisional amount or a pending entry. */
  readonly provisionalReason?: string;
  /** Supply a short next step when an otherwise supported field lacks evidence. */
  readonly pending?: string;
  /** Only supported inputs are included in this subtotal. */
  readonly estimate?: true;
  readonly priorEstimate?: true;
  /** The instructions require a blank line for this return, even though the calculation is supported. */
  readonly notApplicable?: true;
}

/** Prior-year variance flag shown beside a government-form box. */
export type PyVarianceFlag = 'drop_to_zero' | 'yoy_variance' | 'new_this_year';

/** Workpaper row lifecycle. */
export type WorkpaperRowStatus = 'active' | 'archived' | 'deleted';

/** One Excel-like rollover workpaper row. */
export interface WorkpaperRow {
  readonly rowId: string;
  readonly sourceVersion?: number;
  readonly label: string;
  /** Optional source date for a manually entered workpaper line. */
  readonly entryDate?: string;
  readonly source: SourceDocumentRef | null;
  readonly columns: CrossFootColumns;
  readonly status: WorkpaperRowStatus;
  readonly origin: 'prior_year' | 'auto_flow' | 'manual';
}

/** Live glass-box workpaper for an aggregated or adjusted form line. */
export interface GlassBoxWorkpaper {
  readonly workpaperId: string;
  /** Reject edits made against an earlier source or review. */
  readonly revision?: string;
  readonly formId: GovernmentFormId;
  readonly line: string;
  readonly title: string;
  readonly rows: readonly WorkpaperRow[];
  readonly totals: CrossFootTotals;
  readonly footsVertically: boolean;
  readonly crossFoots: boolean;
}

/** Tagged override adjustment recorded for every manual entry or non-zero delta. */
export interface OverrideAdjustment {
  readonly adjustmentId: string;
  readonly workpaperId: string;
  readonly rowId: string;
  readonly formId: GovernmentFormId;
  readonly line: string;
  readonly actor: string;
  readonly seat: PreparerRole;
  readonly timestamp: string;
  readonly originalCents: Cents;
  readonly newCents: Cents;
  readonly deltaCents: Cents;
  readonly reasonMemo: string;
}

/** Audit event for add / archive / delete of workpaper rows. */
export interface WorkpaperAuditEvent {
  readonly eventId: string;
  readonly workpaperId: string;
  readonly rowId: string;
  readonly action: 'add' | 'archive' | 'delete' | 'override' | 'expired';
  /** Bind an automatic row decision to its original evidence, never its display index alone. */
  readonly sourceStamp?: string;
  readonly actor: string;
  readonly seat: PreparerRole | 'system';
  readonly timestamp: string;
  readonly detail: string;
}

/** Form 1116 FTC basket. */
export type FtcBasket = 'passive' | 'general' | 'branch' | '951A';

/** One Form 1116 source row before grouping. */
export interface Form1116SourceLine {
  readonly basket: FtcBasket;
  readonly countryCode: string;
  readonly sourceKind: '1099-DIV' | '1099-INT' | 'K-1' | 'K-3';
  readonly sourceId: string;
  readonly sourceLabel: string;
  readonly foreignGrossIncomeCents: Cents;
  readonly apportionedDeductionsCents: Cents;
  readonly foreignTaxPaidCents: Cents;
  readonly foreignTaxAccruedCents: Cents;
  readonly pyForeignTaxCents: Cents | null;
  readonly overrideForeignTaxCents: Cents | null;
}

/** 10-year FTC carryforward vintage. */
export interface FtcCarryforwardVintage {
  readonly originYear: number;
  readonly basket: FtcBasket;
  readonly unusedCents: Cents;
}

/** Unified Form 1116 reconciliation row. */
export interface Form1116TableRow {
  readonly rowId: string;
  readonly basket: FtcBasket;
  readonly countryCode: string;
  readonly sourceKind: Form1116SourceLine['sourceKind'];
  readonly sourceId: string;
  readonly sourceLabel: string;
  readonly foreignGrossIncomeCents: Cents;
  readonly apportionedDeductionsCents: Cents;
  readonly foreignTaxableIncomeCents: Cents;
  readonly foreignTaxPaidCents: Cents;
  readonly foreignTaxAccruedCents: Cents;
  readonly columns: CrossFootColumns;
  readonly carryforwardCents: Cents;
  readonly jumpSourceId: string;
}

/** Unified Form 1116 table plus limitation totals. */
export interface Form1116Reconciliation {
  readonly rows: readonly Form1116TableRow[];
  readonly totals: CrossFootTotals;
  readonly limitationByBasket: Readonly<Record<FtcBasket, Cents>>;
  readonly creditAllowedCents: Cents;
  readonly unusedCarryforwardCents: Cents;
  readonly remainingCarryforwards: readonly FtcCarryforwardVintage[];
}

/** Click-to-map field on a non-standard statement. */
export interface StatementFieldMapping {
  readonly fieldId: string;
  readonly tokenIndex: number;
  readonly tokenText: string;
  readonly taxField: string;
  readonly amountCents: Cents;
}

/** Reusable local payer template. */
export interface PayerTemplate {
  readonly templateId: string;
  readonly payerName: string;
  readonly statementKind: 'talent' | 'nil' | 'ip_royalty' | 'csv' | 'pdf' | 'custom';
  readonly mappings: readonly StatementFieldMapping[];
}

/** Oil & gas LOS interest type. */
export type OilGasInterestKind = 'royalty' | 'orri' | 'working';

/** Depletion method for royalty / working-interest properties. */
export type DepletionMethod = 'percentage' | 'cost';

/** One Oil & Gas Lease Operating Statement. */
export interface OilGasLosInput {
  readonly losId: string;
  readonly propertyName: string;
  readonly interestKind: OilGasInterestKind;
  readonly destination: 'schedule-e' | 'schedule-c' | 'k1';
  readonly grossRoyaltyOrWorkingCents: Cents;
  readonly leaseOperatingExpenseCents: Cents;
  readonly severanceTaxCents: Cents;
  readonly idcCents: Cents;
  readonly depreciationCents: Cents;
  readonly depletionMethod: DepletionMethod;
  readonly costBasisCents: Cents;
  readonly unitsSold: number;
  readonly remainingUnits: number;
  readonly pyNetCents: Cents | null;
}

/** Computed Oil & Gas LOS mapping onto Schedule C / E / K-1. */
export interface OilGasLosResult {
  readonly losId: string;
  readonly propertyName: string;
  readonly interestKind: OilGasInterestKind;
  readonly destination: OilGasLosInput['destination'];
  readonly grossCents: Cents;
  readonly expensesCents: Cents;
  readonly depletionCents: Cents;
  readonly netCents: Cents;
  readonly columns: CrossFootColumns;
}

/** Workstation snapshot served to the Government Form UI. */
export interface GovernmentFormWorkstation {
  readonly scheduleE?: ReturnType<typeof scheduleEDisplay>;
  readonly taxYear: number;
  readonly priorTaxYear: number;
  readonly forms: readonly GovernmentFormId[];
  readonly boxes: readonly GovernmentFormBox[];
  readonly workpapers: readonly GlassBoxWorkpaper[];
  readonly sources: readonly SourceDocumentView[];
  readonly form1116: Form1116Reconciliation;
  readonly oilGas: readonly OilGasLosResult[];
  readonly adjustments: readonly OverrideAdjustment[];
  readonly audit: readonly WorkpaperAuditEvent[];
  readonly reviewQueue: readonly OverrideAdjustment[];
  readonly payerTemplates: readonly PayerTemplate[];
  readonly showPyColumn: boolean;
  readonly returnFace: ReturnFace;
}

/** Renderable source document for drill-down. */
export interface SourceDocumentView {
  readonly sourceId: string;
  readonly kind: SourceDocumentKind;
  readonly title: string;
  readonly fields: readonly { readonly label: string; readonly value: string }[];
}
