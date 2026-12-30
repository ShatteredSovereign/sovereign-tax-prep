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

/** Keep guaranteed service payments out of the passive activity pool, even for a passive owner. */
function buildFlowThroughK1Inputs(entity: LinkedEntityProfile, owner: LinkedOwnerProfile, k1: ProFormaOwnerK1): ScheduleK1Input[] {
  const passiveActivity = !owner.isActiveMaterialParticipant;
  const guaranteed = k1.guaranteedPaymentsCents;
  const ordinary = k1.netOrdinaryAfter179Cents;
  const activity: ScheduleK1Input = {
    entityName: entity.entityName,
    entityEin: entity.entityEin ?? DEFAULT_ENTITY_EIN,
    entityType: entity.entityType,
    passiveActivity,
    ordinaryBusinessIncomeCents: ordinary,
    qbiEligibleCents: clampMinZero(ordinary),
    selfEmploymentEarningsCents: 0,
  };
  if (entity.entityType !== '1065') return [activity];
  if (!passiveActivity) return [{
    ...activity,
    ordinaryBusinessIncomeCents: assertCents(ordinary + guaranteed, 'ordinaryFor1040'),
    selfEmploymentEarningsCents: assertCents(guaranteed + clampMinZero(ordinary), 'k1SeEarnings'),
  }];
  if (guaranteed === 0) return [activity];
  return [activity, {
    ...activity, passiveActivity: false, ordinaryBusinessIncomeCents: guaranteed,
    qbiEligibleCents: 0, selfEmploymentEarningsCents: guaranteed,
  }];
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
  const k1Entries = buildFlowThroughK1Inputs(entity, owner, k1);
  const ltcgEntry = buildLtcg1099B(entity, k1);
  return {
    ...base,
    taxYear: entity.taxYear,
    w2s: officerW2 ? [...(base.w2s ?? []), officerW2] : base.w2s,
    scheduleK1s: [...(base.scheduleK1s ?? []), ...k1Entries],
    forms1099B: ltcgEntry ? [...(base.forms1099B ?? []), ltcgEntry] : base.forms1099B,
  };
}
