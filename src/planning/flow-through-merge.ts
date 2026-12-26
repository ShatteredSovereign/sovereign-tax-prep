/**
 * Merge an owner's pro-forma Schedule K-1 into their personal Form 1040 baseline
 * without clobbering spouse W-2s, other personal K-1s, or personal deductions.
 */
import { assertCents, clampMinZero } from '../core/money.ts';
import type { Form1040Input, Form1099B, ScheduleK1Input, W2Input } from '../federal/types.ts';
import type { LinkedEntityProfile, LinkedOwnerProfile, ProFormaOwnerK1 } from './flow-through-types.ts';

const DEFAULT_ENTITY_EIN = '00-0000000';

function buildOfficerW2(entity: LinkedEntityProfile, owner: LinkedOwnerProfile, k1: ProFormaOwnerK1): W2Input | null {
  if (entity.entityType !== '1120-S' || k1.officerSalaryCents <= 0) return null;
  const stateCode = owner.stateCode ?? entity.stateCode;
  return {
    employerName: entity.entityName,
    employerEin: entity.entityEin ?? DEFAULT_ENTITY_EIN,
    wagesCents: k1.officerSalaryCents,
    federalWithheldCents: owner.officerSalaryFedWithholdingCents ?? 0,
    socialSecurityWagesCents: k1.officerSalaryCents,
    medicareWagesCents: k1.officerSalaryCents,
    ...(stateCode ? {
      stateCode,
      stateWagesCents: k1.officerSalaryCents,
      stateWithheldCents: owner.officerSalaryStateWithholdingCents ?? 0,
    } : {}),
  };
}

function buildFlowThroughK1Input(entity: LinkedEntityProfile, owner: LinkedOwnerProfile, k1: ProFormaOwnerK1): ScheduleK1Input {
  const ordinaryFor1040 = assertCents(k1.netOrdinaryAfter179Cents + k1.guaranteedPaymentsCents, 'ordinaryFor1040');
  const activePassThroughSe = owner.isActiveMaterialParticipant ? clampMinZero(k1.netOrdinaryAfter179Cents) : 0;
  const seEarnings = entity.entityType === '1065'
    ? assertCents(k1.guaranteedPaymentsCents + activePassThroughSe, 'k1SeEarnings')
    : 0;
  return {
    entityName: entity.entityName,
    entityEin: entity.entityEin ?? DEFAULT_ENTITY_EIN,
    entityType: entity.entityType,
    ordinaryBusinessIncomeCents: ordinaryFor1040,
    qbiEligibleCents: clampMinZero(k1.netOrdinaryAfter179Cents),
    selfEmploymentEarningsCents: seEarnings,
  };
}

function buildLtcg1099B(entity: LinkedEntityProfile, k1: ProFormaOwnerK1): Form1099B | null {
  if (k1.ltcg1231Cents === 0) return null;
  return {
    description: entity.entityName + ' Schedule K-1 §1231 / LTCG',
    dateAcquired: String(entity.taxYear - 2) + '-01-01',
    dateSold: String(entity.taxYear) + '-12-31',
    proceedsCents: k1.ltcg1231Cents > 0 ? k1.ltcg1231Cents : 0,
    costBasisCents: k1.ltcg1231Cents < 0 ? Math.abs(k1.ltcg1231Cents) : 0,
    term: 'long',
    basisReportedToIrs: true,
  };
}

/** Merge an owner's pro-forma K-1 into their personal Form1040Input without clobbering personal items. */
export function mergeK1IntoOwner1040(
  entity: LinkedEntityProfile,
  owner: LinkedOwnerProfile,
  k1: ProFormaOwnerK1,
): Form1040Input {
  const base = owner.individualBaseline;
  const officerW2 = buildOfficerW2(entity, owner, k1);
  const k1Entry = buildFlowThroughK1Input(entity, owner, k1);
  const ltcgEntry = buildLtcg1099B(entity, k1);
  return {
    ...base,
    taxYear: entity.taxYear,
    w2s: officerW2 ? [...(base.w2s ?? []), officerW2] : base.w2s,
    scheduleK1s: [...(base.scheduleK1s ?? []), k1Entry],
    forms1099B: ltcgEntry ? [...(base.forms1099B ?? []), ltcgEntry] : base.forms1099B,
  };
}
