/** Review only changes tied to the exact loss-year activity and a verified opening. */
import { fail } from '../core/errors.ts';
import { formatUsd, sumCents } from '../core/money.ts';
import { openingBaseline } from './opening-baseline.ts';
import type { ReturnWorkspace } from './types.ts';

type Rental = ReturnWorkspace['individual']['scheduleEProperties'][number];

function balances(p: Rental) {
  return {
    priorActiveRentalLossCents: p.priorActiveRentalLossCents || undefined,
    priorOtherRentalLossCents: p.priorOtherRentalLossCents || undefined,
  };
}

function total(p: Rental): number {
  return sumCents([p.priorActiveRentalLossCents ?? 0, p.priorOtherRentalLossCents ?? 0]);
}

function opening(ws: ReturnWorkspace, properties: readonly Rental[], amount: number) {
  return {
    scheduleEProperties: properties, passiveActivityLossCarryforwardCents: amount,
    form8582: { ...ws.individual.form8582, priorYearSuspendedLossCents: amount },
  };
}

function matches(fresh: ReturnWorkspace, saved: ReturnWorkspace, rows: readonly Rental[]) {
  const amount = saved.individual.passiveActivityLossCarryforwardCents;
  const individual = { ...fresh.individual, ...opening(fresh, rows, amount) };
  return openingBaseline({ ...fresh, individual }).otherBalances === saved.investmentOpening?.otherBalances;
}

/** Earlier versions kept active-origin amounts only and used the address to identify a property. */
function legacyOpening(prior: ReturnWorkspace, fresh: ReturnWorkspace, saved: ReturnWorkspace) {
  const original = fresh.individual.scheduleEProperties.map((p, i) => ({
    propertyAddress: p.propertyAddress, rentsReceivedCents: 0, expensesCents: 0,
    passiveActivity: p.passiveActivity,
    activeParticipation: p.priorActiveRentalLossCents ? false : prior.individual.scheduleEProperties[i]?.activeParticipation,
    priorActiveRentalLossCents: p.priorActiveRentalLossCents,
  }));
  if (!matches(fresh, saved, original)) return false;
  if (fresh.individual.passiveActivityLossCarryforwardCents !== saved.individual.passiveActivityLossCarryforwardCents) {
    fail('INVALID_INPUT', 'Compare both years before changing a legacy rental loss balance.');
  }
  return true;
}

function describe(changes: string[], current: Rental, revised: Rental) {
  function changed(label: string, from = 0, to = 0) {
    if (from === to) return;
    changes.push(current.propertyAddress + ' · ' + label + ' · ' + formatUsd(from) + ' to ' + formatUsd(to));
  }
  changed('Active participation in loss year', current.priorActiveRentalLossCents, revised.priorActiveRentalLossCents);
  changed('Other suspended rental loss', current.priorOtherRentalLossCents, revised.priorOtherRentalLossCents);
}

function matchLegacy(current: Rental, revised: Rental) {
  if ((current.rentalId && current.rentalId !== revised.rentalId) || current.priorActiveRentalLossCents !== revised.priorActiveRentalLossCents ||
      current.priorOtherRentalLossCents) {
    fail('INVALID_INPUT', 'Compare the saved property address and prior losses before updating the legacy rental opening.');
  }
  return { rentalId: revised.rentalId, participationReviewPending: true };
}

function keyed(rows: readonly Rental[], legacy: boolean) {
  const byKey = new Map(rows.map(p => [legacy ? p.propertyAddress : p.rentalId, p]));
  if (byKey.size !== rows.length || byKey.has(undefined)) {
    fail('INVALID_INPUT', 'Verify missing or duplicate rental links before changing the opening.');
  }
  return byKey;
}

function reconcile(saved: ReturnWorkspace, fresh: ReturnWorkspace, legacy: boolean) {
  const incoming = keyed(fresh.individual.scheduleEProperties, legacy);
  const changes: string[] = [];
  if (legacy) changes.push('The earlier opening kept only active amounts by property. Check the proposed allocation from the prior return and review current participation.');
  const rows = saved.individual.scheduleEProperties.map(property => {
    const key = legacy ? property.propertyAddress : property.rentalId;
    const revised = incoming.get(key);
    if (!revised) return property;
    incoming.delete(key);
    const link = legacy ? matchLegacy(property, revised) : {};
    describe(changes, property, revised);
    return { ...property, ...link, ...balances(revised) };
  });
  if (incoming.size) fail('INVALID_INPUT', 'Match the opening rental properties before applying suspended losses.');
  const amount = fresh.individual.passiveActivityLossCarryforwardCents;
  return { fields: opening(saved, rows, amount), changes };
}

/** Reconstruct the old digest by substituting only the carried amounts. Never overwrite current-year activity. */
export function rentalCorrection(prior: ReturnWorkspace, saved: ReturnWorkspace, fresh: ReturnWorkspace) {
  const proposed = fresh.individual.scheduleEProperties;
  if (!proposed.length || !saved.investmentOpening) return;
  if (legacyOpening(prior, fresh, saved)) return reconcile(saved, fresh, true);
  const savedRows = keyed(saved.individual.scheduleEProperties, false);
  const original = proposed.map(p => {
    const previous = savedRows.get(p.rentalId);
    if (!previous) fail('INVALID_INPUT', 'Match each property to the preceding year before refreshing rental losses.');
    return { ...p, ...balances(previous) };
  });
  if (!matches(fresh, saved, original)) return;
  const change = sumCents([sumCents(proposed.map(total)), -sumCents(original.map(total))]);
  if (change !== fresh.individual.passiveActivityLossCarryforwardCents - saved.individual.passiveActivityLossCarryforwardCents) {
    fail('INVALID_INPUT', 'Review the source of the unassigned balance on Form 8582 before applying prior rental losses.');
  }
  return reconcile(saved, fresh, false);
}
