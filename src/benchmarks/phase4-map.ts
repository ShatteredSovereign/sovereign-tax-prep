/**
 * Map the Phase 4 synthetic packet onto Form 1040, Form 1116, Schedule C/E/F, and QBI activities.
 */
import { dollars } from '../core/money.ts';
import { computeOilGasLos, scheduleCOilGasNetCents, scheduleEOilGasNetCents } from '../workpapers/oil-gas.ts';
import { computeScheduleF } from '../federal/schedule-f.ts';
import type { Form1040Input } from '../federal/types.ts';
import { buildPhase4Source } from './phase4-source.ts';
import { oilGasAmtPreferenceCents } from './phase4-oil-gas.ts';
import { buildPhase4PayerTemplates, mapPhase4Statements } from './phase4-statements.ts';
import { buildForm1040Input, yearAmounts } from './phase4-input.ts';
import { div1116Lines, k3Lines, qbiActivities, scheduleCFromPacket } from './phase4-map-forms.ts';
import type { Phase4MappedReturn } from './phase4-types.ts';

/** Map a prior-year or current-year Phase 4 packet onto engine inputs. */
export function mapPhase4Return(priorYear: boolean, priorSaly?: Form1040Input['priorYearSaly']): Phase4MappedReturn {
  const source = buildPhase4Source(priorYear);
  const oilGasResults = source.oilGasLos.map(computeOilGasLos);
  const payerTemplates = buildPhase4PayerTemplates(source.statements);
  const statementTotals = mapPhase4Statements(source.statements, payerTemplates);
  const scheduleC = scheduleCFromPacket(source.forms1099, oilGasResults, statementTotals);
  const amounts = yearAmounts(priorYear);
  const scheduleF = computeScheduleF({
    farmName: 'Calcasieu Rice Farm', principalProduct: 'Rice',
    grossFarmIncomeCents: dollars(amounts.farmGross), totalFarmExpensesCents: dollars(amounts.farmExp),
  });
  const preferenceCents = source.k1s.reduce((acc, k1) => acc + k1.footnotes.amtAdjustmentCents + k1.footnotes.idc263cCents, 0)
    + oilGasAmtPreferenceCents(source.oilGasLos);
  const form1040 = buildForm1040Input({
    source, oilGasResults, scheduleC, scheduleF, amounts, preferenceCents, priorSaly,
  });
  return {
    source, form1040, form1116Lines: [...div1116Lines(source.forms1099), ...k3Lines(source.k1s)],
    oilGasResults, payerTemplates, scheduleF, qbiActivities: qbiActivities(source.k1s, scheduleC), amtPreferenceCents: preferenceCents,
  };
}

/** Oil & gas Schedule C / E nets used by tie-out checks. */
export function phase4OilGasNets(mapped: Phase4MappedReturn): {
  readonly scheduleCCents: number;
  readonly scheduleECents: number;
} {
  return {
    scheduleCCents: scheduleCOilGasNetCents(mapped.oilGasResults),
    scheduleECents: scheduleEOilGasNetCents(mapped.oilGasResults),
  };
}
