/** Reconcile Schedule E by activity before aggregating. Keep unassigned losses outside any named activity. */
import { sumCents } from '../core/money.ts';
import { rentalShare } from '../federal/rental-assets.ts';
import type { Form1040Input, Form1040Result, ScheduleEPropertyInput, ScheduleK1Input } from '../federal/types.ts';
import { rentalEvidence } from '../return-workspace/rental-expenses.ts';

type Pal = Form1040Result['form8582'];
type Evidence = ReturnType<typeof rentalEvidence>;

function depreciationByAddress(input: Form1040Input) {
  const totals = new Map<string, number>();
  for (const asset of input.fixedAssets ?? []) {
    if (asset.activity !== 'schedule-e' || !asset.propertyId) continue;
    const current = totals.get(asset.propertyId) ?? 0;
    totals.set(asset.propertyId, sumCents([current, asset.macrsDepreciationCents, asset.bonusDepreciationCents, asset.section179Cents]));
  }
  return totals;
}

function adjustmentsByAddress(pal: Pal) {
  const totals = new Map<string, number>();
  for (const row of pal?.rentalAllocations ?? []) {
    // A property can have several groups. Former activity releases are already removed from row.priorCents.
    const current = totals.get(row.propertyAddress) ?? 0;
    totals.set(row.propertyAddress, sumCents([current, row.suspendedCents, -row.priorCents, -row.formerReleaseCents]));
  }
  return totals;
}

function interest(evidence: Evidence): number | undefined {
  const vehicle = evidence.lines.get('13a');
  const other = evidence.lines.get('13b');
  if (vehicle === undefined || other === undefined) return evidence.lines.get('13');
  return sumCents([vehicle, other]);
}

function evidenceFields(property: ScheduleEPropertyInput, evidence: Evidence, reported: boolean) {
  const issues = [...evidence.issues];
  if (!reported) issues.push('Review line 18. Link a depreciable asset or enter the depreciation amount, including a confirmed zero.');
  return {
    name: property.propertyAddress, address: evidence.address,
    type: evidence.propertyType, description: evidence.typeDescription, qjv: evidence.qjv,
    rentalDays: evidence.rentalDays, personalDays: evidence.personalDays,
    issues, items: evidence.otherItems,
    pending: property.participationReviewPending === true,
  };
}

function depreciationReported(evidence: Evidence, registered: number | undefined, manual: number) {
  return registered !== undefined || evidence.manualDepreciationCents !== undefined || manual !== 0;
}

function reportedCosts(evidence: Evidence, expenses: number) {
  if (expenses !== 0) return true;
  return evidence.lines.size !== 0 && [...evidence.lines.values()].every(value => value !== undefined);
}

function propertyDetail(p: ScheduleEPropertyInput, evidence: Evidence, registered: number | undefined, adjustment: number) {
  const manual = rentalShare(p.manualDepreciationCents ?? 0, p);
  const depreciation = sumCents([registered ?? 0, manual]);
  // expensesCents includes allocated manual depreciation. Register entries have already been allocated.
  const expenses = sumCents([p.expensesCents, registered ?? 0]);
  const net = sumCents([p.rentsReceivedCents, -expenses]);
  const loss = sumCents([Math.min(0, net), adjustment]);
  const reported = depreciationReported(evidence, registered, manual);
  const lines = new Map(evidence.lines);
  lines.set('3', evidence.rentsCents);
  lines.set('13', interest(evidence));
  lines.set('18', reported ? depreciation : undefined);
  lines.set('20', expenses);
  lines.set('21', net);
  lines.set('22', net < 0 || loss !== 0 ? loss : undefined);
  return {
    fields: evidenceFields(p, evidence, reported), lines, complete: evidence.complete && reported, costsEntered: reportedCosts(evidence, expenses),
    rents: p.rentsReceivedCents, depreciation, expenses, net, loss, income: Math.max(0, net),
  };
}

function properties(input: Form1040Input, pal: Pal) {
  const register = depreciationByAddress(input);
  const adjustments = adjustmentsByAddress(pal);
  return (input.scheduleEProperties ?? []).map(p => propertyDetail(
    p, rentalEvidence(p, input.taxYear), register.get(p.propertyAddress), adjustments.get(p.propertyAddress) ?? 0,
  ));
}

function shareholderBasis(k: ScheduleK1Input) {
  if (k.entityType !== '1120-S') return false;
  const amounts = [k.ordinaryBusinessIncomeCents, k.netRentalIncomeCents, k.shortTermGainCents, k.longTermGainCents];
  return amounts.some(value => (value ?? 0) < 0) || (k.shareholderDistribution?.distributionCents ?? 0) > 0;
}

function issuerFields(k: ScheduleK1Input, index: number, rental: boolean) {
  return {
    name: k.entityName, entityType: k.entityType, basis: shareholderBasis(k),
    masked: k.entityEin ? '••-•••' + k.entityEin.slice(-4) : undefined,
    suffix: (rental ? 'R' : 'K') + String(index + 1), rental,
  };
}

function column(trust: boolean, passive: boolean, loss: boolean) {
  const columns = trust ? ['c', 'd', 'e', 'f'] as const : ['g', 'h', 'i', 'k'] as const;
  if (passive) return loss ? columns[0] : columns[1];
  return loss ? columns[2] : columns[3];
}

function issuerActivity(k: ScheduleK1Input, index: number, rental: boolean, held: ReadonlyMap<string, number>) {
  const fields = issuerFields(k, index, rental);
  const raw = rental ? k.netRentalIncomeCents ?? 0 : k.ordinaryBusinessIncomeCents;
  const passive = rental ? k.rentalPassiveActivity ?? k.passiveActivity : k.passiveActivity;
  const reported = rental ? k.rentalReported : k.ordinaryReported;
  const suspended = held.get(fields.suffix) ?? 0;
  const trust = k.entityType === '1041';
  return {
    fields, index, trust, reported: reported === true || raw !== 0,
    column: column(trust, passive === true, raw < 0), raw, suspended, allowed: sumCents([raw, suspended]),
  };
}

function issuers(input: Form1040Input, pal: Pal) {
  const held = new Map<string, number>();
  for (const row of pal?.k1Allocations ?? []) {
    held.set((row.rental ? 'R' : 'K') + String(row.issuerIndex + 1), row.suspendedCents);
  }
  return (input.scheduleK1s ?? []).flatMap((k, i) => {
    const ordinary = issuerActivity(k, i, false, held);
    const rental = issuerActivity(k, i, true, held);
    return rental.reported ? [ordinary, rental] : [ordinary];
  });
}

/** One projection serves the numeric grid, masked identifying cells and independent return reconciliation. */
export function scheduleEActivity(input: Form1040Input, result: Form1040Result) {
  const pal = result.form8582;
  const rentals = properties(input, pal);
  const rows = issuers(input, pal);
  const business = rows.filter(row => !row.trust);
  const trusts = rows.filter(row => row.trust);
  const unattributed = pal?.unlinkedAdjustmentCents ?? 0;
  const rentalNet = sumCents(rentals.flatMap(p => [p.income, p.loss]));
  const businessNet = sumCents(business.map(r => r.allowed));
  const trustNet = sumCents(trusts.map(r => r.allowed));
  const calculated = sumCents([rentalNet, businessNet, trustNet, unattributed]);
  const pendingRentals = rentals.some(p => p.fields.pending || !p.complete);
  const entered = rentals.some(p => p.costsEntered || p.lines.get('3') !== undefined) || rows.some(r => r.reported);
  return { rentals, business, trusts, unattributed, rentalNet, businessNet, trustNet, calculated, pendingRentals, entered };
}

/** Only display-safe metadata accompanies monetary boxes. No raw tax IDs or internal matching keys. */
export function scheduleEDisplay(input: Form1040Input, result: Form1040Result) {
  const activity = scheduleEActivity(input, result);
  return {
    properties: activity.rentals.map(p => p.fields),
    businesses: activity.business.map(b => b.fields),
    trusts: activity.trusts.map(t => t.fields),
    required: input.scheduleEQuestions?.required1099, filed: input.scheduleEQuestions?.filed1099,
    unattributed: activity.unattributed,
    mismatch: activity.calculated !== result.scheduleENetIncomeCents,
  };
}

/** Read-only computed activity detail. Maps exist only during the calculation. */
export type ScheduleEActivity = ReturnType<typeof scheduleEActivity>;
