/**
 * Exact-Cent Pro-Forma Schedule K-1 Allocation, 1040 Merge & Input Validation (FM-001, FM-014, FM-023, FM-029).
 * Uses deterministic largest-remainder allocation so sum(owner allocations) === entityTotal
 * to the exact penny, even on odd-penny amounts and negative losses.
 */
import { fail } from '../core/errors.ts';
import { assertCents, sumCents, type Cents } from '../core/money.ts';
import type {
  EntityFlowThroughInput,
  EntityTaxInputs,
  EntityWhatIfScenario,
  K1ReconciliationTotals,
  LinkedEntityProfile,
  LinkedOwnerProfile,
  ProFormaK1Batch,
  ProFormaOwnerK1,
  ResolvedEntityScenarioTotals,
} from './flow-through-types.ts';

const TOTAL_OWNERSHIP_BPS = 10_000;
const MAX_SCENARIOS = 6;
const MIN_MEDICARE_COUNT = 0;
const MAX_MEDICARE_COUNT = 2;

function assertBps(value: number, label: string): number {
  if (!Number.isFinite(value) || !Number.isSafeInteger(value) || value <= 0 || value > TOTAL_OWNERSHIP_BPS) {
    fail('INVALID_INPUT', label + ' must be an integer between 1 and 10,000 bps; received ' + String(value));
  }
  return value;
}

function assertNonNegCents(value: number | undefined, label: string): Cents {
  const v = assertCents(value ?? 0, label);
  if (v < 0) fail('INVALID_INPUT', label + ' must be >= 0 cents; received ' + String(v));
  return v;
}

function distributeLargestRemainder(absTotal: Cents, ownershipBpsList: readonly number[], sign: number): Cents[] {
  const parts = ownershipBpsList.map((bps, idx) => {
    const raw = absTotal * bps;
    return { idx, base: Math.floor(raw / TOTAL_OWNERSHIP_BPS), remainder: raw % TOTAL_OWNERSHIP_BPS };
  });
  const leftover = absTotal - parts.reduce((acc, p) => acc + p.base, 0);
  const ranked = [...parts].sort((a, b) => (b.remainder !== a.remainder ? b.remainder - a.remainder : a.idx - b.idx));
  const out = parts.map((p) => p.base);
  for (let i = 0; i < leftover; i++) {
    const target = ranked[i] as { readonly idx: number };
    out[target.idx] = (out[target.idx] as number) + 1;
  }
  return out.map((v) => (v === 0 ? 0 : sign * v));
}

/**
 * Allocate an integer-cent total across owners by basis points (summing to 10,000) using
 * deterministic largest-remainder rounding so sum(result) === totalCents to the exact penny.
 */
export function allocateExactCentsByBps(totalCents: Cents, ownershipBpsList: readonly number[]): Cents[] {
  const total = assertCents(totalCents, 'totalCents');
  if (ownershipBpsList.length === 0) fail('INVALID_INPUT', 'ownershipBpsList must not be empty');
  const bpsSum = ownershipBpsList.reduce((acc, b, i) => acc + assertBps(b, 'ownershipBps[' + String(i) + ']'), 0);
  if (bpsSum !== TOTAL_OWNERSHIP_BPS) {
    fail('INVALID_INPUT', 'Ownership basis points must sum strictly to 10,000; received ' + String(bpsSum));
  }
  if (total === 0) return ownershipBpsList.map(() => 0);
  return distributeLargestRemainder(Math.abs(total), ownershipBpsList, total < 0 ? -1 : 1);
}

function validateEntityInputs(base: EntityTaxInputs, prefix: string): void {
  assertCents(base.ordinaryBusinessIncomeCents, prefix + '.ordinaryBusinessIncomeCents');
  assertNonNegCents(base.section179Cents, prefix + '.section179Cents');
  assertCents(base.netLtcg1231Cents ?? 0, prefix + '.netLtcg1231Cents');
  assertNonNegCents(base.qbiW2WagesCents, prefix + '.qbiW2WagesCents');
  assertNonNegCents(base.qbiUbiaCents, prefix + '.qbiUbiaCents');
  assertNonNegCents(base.ptetElectionCents, prefix + '.ptetElectionCents');
  assertNonNegCents(base.saleProceedsCents, prefix + '.saleProceedsCents');
}

function validateOwner(owner: LinkedOwnerProfile, seenIds: Set<string>, index: number): number {
  const prefix = 'owners[' + String(index) + ']';
  if (!owner.ownerId.trim()) fail('INVALID_INPUT', prefix + '.ownerId must be non-empty');
  if (seenIds.has(owner.ownerId)) fail('INVALID_INPUT', 'Duplicate ownerId: ' + owner.ownerId);
  seenIds.add(owner.ownerId);
  const bps = assertBps(owner.ownershipBps, prefix + '.ownershipBps');
  assertNonNegCents(owner.officerSalaryCents, prefix + '.officerSalaryCents');
  assertNonNegCents(owner.guaranteedPaymentCents, prefix + '.guaranteedPaymentCents');
  const med = owner.medicareEnrolledCount ?? 0;
  if (!Number.isSafeInteger(med) || med < MIN_MEDICARE_COUNT || med > MAX_MEDICARE_COUNT) {
    fail('INVALID_INPUT', prefix + '.medicareEnrolledCount must be 0, 1, or 2');
  }
  return bps;
}

function validateScenarioCompOverrides(
  overrides: Readonly<Record<string, Cents>> | undefined,
  validOwnerIds: Set<string>,
): void {
  if (!overrides) return;
  for (const [ownerId, comp] of Object.entries(overrides)) {
    if (!validOwnerIds.has(ownerId)) {
      fail('INVALID_INPUT', 'ownerCompensationOverrides references unknown ownerId: ' + ownerId);
    }
    assertNonNegCents(comp, 'ownerCompensationOverrides.' + ownerId);
  }
}

function validateScenarios(scenarios: readonly EntityWhatIfScenario[], validOwnerIds: Set<string>): void {
  if (scenarios.length > MAX_SCENARIOS) {
    fail('INVALID_INPUT', 'At most ' + String(MAX_SCENARIOS) + ' business what-if scenarios are supported');
  }
  const seenScenarioIds = new Set<string>(['baseline']);
  for (const sc of scenarios) {
    if (!sc.id.trim() || seenScenarioIds.has(sc.id)) {
      fail('INVALID_INPUT', 'Duplicate or empty scenario id: ' + sc.id);
    }
    seenScenarioIds.add(sc.id);
    validateScenarioCompOverrides(sc.ownerCompensationOverrides, validOwnerIds);
  }
}

/** Fail-closed validation of linked entity, multi-owner roster, and What-If scenarios. */
export function validateFlowThroughInput(input: EntityFlowThroughInput): void {
  if (!input.entity.entityId.trim() || !input.entity.entityName.trim()) {
    fail('INVALID_INPUT', 'entity.entityId and entity.entityName must be non-empty');
  }
  validateEntityInputs(input.entity.baseline, 'entity.baseline');
  if (input.owners.length === 0) fail('INVALID_INPUT', 'At least one linked owner is required');
  const seenOwnerIds = new Set<string>();
  let totalBps = 0;
  for (let i = 0; i < input.owners.length; i++) {
    totalBps += validateOwner(input.owners[i] as LinkedOwnerProfile, seenOwnerIds, i);
  }
  if (totalBps !== TOTAL_OWNERSHIP_BPS) {
    fail('INVALID_INPUT', 'Owner ownershipBps must sum strictly to 10,000 (100.00%); received ' + String(totalBps));
  }
  validateScenarios(input.scenarios, seenOwnerIds);
}

function resolveMetric(base: Cents, override: Cents | undefined, delta: Cents | undefined, label: string): Cents {
  if (override !== undefined) return assertCents(override, label);
  if (delta !== undefined) return assertCents(base + assertCents(delta, label + 'Delta'), label);
  return base;
}

/** Resolve per-owner compensation map for a scenario (officer salary for 1120-S, guaranteed payments for 1065). */
export function resolveOwnerCompMap(
  entity: LinkedEntityProfile,
  owners: readonly LinkedOwnerProfile[],
  scenario?: EntityWhatIfScenario,
): ReadonlyMap<string, Cents> {
  const overrides = new Map<string, Cents>(
    scenario?.ownerCompensationOverrides ? Object.entries(scenario.ownerCompensationOverrides) : [],
  );
  const compMap = new Map<string, Cents>();
  for (const owner of owners) {
    const baseComp = entity.entityType === '1120-S'
      ? (owner.officerSalaryCents ?? 0)
      : (owner.guaranteedPaymentCents ?? 0);
    compMap.set(owner.ownerId, overrides.get(owner.ownerId) ?? baseComp);
  }
  return compMap;
}

function computeQbiW2Base(entity: LinkedEntityProfile, owners: readonly LinkedOwnerProfile[], totalOwnerComp: Cents): Cents {
  const baseW2 = entity.baseline.qbiW2WagesCents ?? 0;
  if (entity.entityType !== '1120-S') return baseW2;
  return baseW2 + (totalOwnerComp - sumCents(owners.map((o) => o.officerSalaryCents ?? 0)));
}

function resolveEntityTotals(
  entity: LinkedEntityProfile,
  owners: readonly LinkedOwnerProfile[],
  compMap: ReadonlyMap<string, Cents>,
  sc: EntityWhatIfScenario,
): ResolvedEntityScenarioTotals {
  const base = entity.baseline;
  const totalOwnerComp = sumCents(owners.map((o) => compMap.get(o.ownerId) ?? 0));
  const ordinary = resolveMetric(base.ordinaryBusinessIncomeCents, sc.ordinaryBusinessIncomeCents, sc.ordinaryBusinessIncomeDeltaCents, 'ordinaryBusinessIncomeCents');
  const sec179 = assertNonNegCents(resolveMetric(base.section179Cents ?? 0, sc.section179Cents, sc.section179DeltaCents, 'section179Cents'), 'section179Cents');
  const ltcg = resolveMetric(base.netLtcg1231Cents ?? 0, sc.netLtcg1231Cents, sc.netLtcg1231DeltaCents, 'netLtcg1231Cents');
  const qbiW2 = assertNonNegCents(resolveMetric(computeQbiW2Base(entity, owners, totalOwnerComp), sc.qbiW2WagesCents, sc.qbiW2WagesDeltaCents, 'qbiW2WagesCents'), 'qbiW2WagesCents');
  const qbiUbia = assertNonNegCents(resolveMetric(base.qbiUbiaCents ?? 0, sc.qbiUbiaCents, sc.qbiUbiaDeltaCents, 'qbiUbiaCents'), 'qbiUbiaCents');
  const ptet = assertNonNegCents(resolveMetric(base.ptetElectionCents ?? 0, sc.ptetElectionCents, undefined, 'ptetElectionCents'), 'ptetElectionCents');
  const saleProceeds = assertNonNegCents(resolveMetric(base.saleProceedsCents ?? 0, sc.saleProceedsCents, undefined, 'saleProceedsCents'), 'saleProceedsCents');
  return {
    ordinaryBusinessIncomeCents: ordinary,
    totalOwnerCompensationCents: totalOwnerComp,
    ptetElectionCents: ptet,
    entityBox1OrdinaryCents: assertCents(ordinary - totalOwnerComp - ptet, 'entityBox1OrdinaryCents'),
    section179Cents: sec179,
    netLtcg1231Cents: ltcg,
    qbiW2WagesCents: qbiW2,
    qbiUbiaCents: qbiUbia,
    saleProceedsCents: saleProceeds,
  };
}

interface AllocatedColumns {
  readonly box1: readonly Cents[];
  readonly sec179: readonly Cents[];
  readonly ltcg: readonly Cents[];
  readonly w2: readonly Cents[];
  readonly ubia: readonly Cents[];
  readonly ptet: readonly Cents[];
  readonly sale: readonly Cents[];
}

function buildOwnerK1Row(params: {
  readonly entity: LinkedEntityProfile;
  readonly owner: LinkedOwnerProfile;
  readonly comp: Cents;
  readonly cols: AllocatedColumns;
  readonly index: number;
}): ProFormaOwnerK1 {
  const { entity, owner, comp, cols, index } = params;
  const box1 = cols.box1[index] as Cents;
  const s179 = cols.sec179[index] as Cents;
  const isSCorp = entity.entityType === '1120-S';
  return {
    ownerId: owner.ownerId,
    ownerName: owner.ownerName,
    ownershipBps: owner.ownershipBps,
    entityType: entity.entityType,
    isActiveMaterialParticipant: owner.isActiveMaterialParticipant,
    box1OrdinaryIncomeCents: box1,
    section179Cents: s179,
    netOrdinaryAfter179Cents: assertCents(box1 - s179, 'netOrdinaryAfter179Cents'),
    officerSalaryCents: isSCorp ? comp : 0,
    guaranteedPaymentsCents: isSCorp ? 0 : comp,
    ltcg1231Cents: cols.ltcg[index] as Cents,
    qbiW2WagesCents: cols.w2[index] as Cents,
    qbiUbiaCents: cols.ubia[index] as Cents,
    ptetCreditCents: cols.ptet[index] as Cents,
    allocatedSaleProceedsCents: cols.sale[index] as Cents,
  };
}

function buildReconciliation(ownerK1s: readonly ProFormaOwnerK1[]): K1ReconciliationTotals {
  return {
    box1OrdinaryIncomeCents: sumCents(ownerK1s.map((k) => k.box1OrdinaryIncomeCents)),
    section179Cents: sumCents(ownerK1s.map((k) => k.section179Cents)),
    officerSalaryCents: sumCents(ownerK1s.map((k) => k.officerSalaryCents)),
    guaranteedPaymentsCents: sumCents(ownerK1s.map((k) => k.guaranteedPaymentsCents)),
    ltcg1231Cents: sumCents(ownerK1s.map((k) => k.ltcg1231Cents)),
    qbiW2WagesCents: sumCents(ownerK1s.map((k) => k.qbiW2WagesCents)),
    qbiUbiaCents: sumCents(ownerK1s.map((k) => k.qbiUbiaCents)),
    ptetCreditCents: sumCents(ownerK1s.map((k) => k.ptetCreditCents)),
    saleProceedsCents: sumCents(ownerK1s.map((k) => k.allocatedSaleProceedsCents)),
  };
}

const EMPTY_SCENARIO: EntityWhatIfScenario = { id: 'baseline', name: 'Baseline' };

/** Compute exact-cent pro-forma Schedule K-1s for every linked owner of a pass-through entity. */
export function computeProFormaK1s(
  entity: LinkedEntityProfile,
  owners: readonly LinkedOwnerProfile[],
  scenario?: EntityWhatIfScenario,
): ProFormaK1Batch {
  const compMap = resolveOwnerCompMap(entity, owners, scenario);
  const totals = resolveEntityTotals(entity, owners, compMap, scenario ?? EMPTY_SCENARIO);
  const bps = owners.map((o) => o.ownershipBps);
  const cols: AllocatedColumns = {
    box1: allocateExactCentsByBps(totals.entityBox1OrdinaryCents, bps),
    sec179: allocateExactCentsByBps(totals.section179Cents, bps),
    ltcg: allocateExactCentsByBps(totals.netLtcg1231Cents, bps),
    w2: allocateExactCentsByBps(totals.qbiW2WagesCents, bps),
    ubia: allocateExactCentsByBps(totals.qbiUbiaCents, bps),
    ptet: allocateExactCentsByBps(totals.ptetElectionCents, bps),
    sale: allocateExactCentsByBps(totals.saleProceedsCents, bps),
  };
  const ownerK1s = owners.map((owner, index) => buildOwnerK1Row({
    entity,
    owner,
    comp: compMap.get(owner.ownerId) ?? 0,
    cols,
    index,
  }));
  return { entityTotals: totals, ownerK1s, reconciliation: buildReconciliation(ownerK1s) };
}

