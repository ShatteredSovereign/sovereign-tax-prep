/**
 * Map working papers into Form 1040 and business-engine inputs.
 */
import { sumForm4797OrdinaryCents } from '../federal/form-4797.ts';
import { individualAssets, reviewSelfEmployed } from './individual-summary.ts';
import { wageInput } from './wage-edits.ts';
import { currentYearSales } from './business-assets.ts';
import { investmentIncome } from './investment-income.ts';
import type { Form1040Input } from '../federal/types.ts';
import type { ReturnWorkspace } from './types.ts';

export { mergedLots, hasDigitalAssetActivity } from './investment-income.ts';
export { workspaceToBusinessInput } from './business-input.ts';
export { reviewSelfEmployed };

/** Build Form 1040 engine input from the working return. */
export function workspaceToForm1040Input(workspace: ReturnWorkspace): Form1040Input {
  const assets = individualAssets(workspace);
  const papers = workspace.individual;
  return {
    taxYear: workspace.taxYear,
    filingStatus: papers.filingStatus,
    filingMode: papers.filingMode,
    taxpayer: papers.taxpayer,
    ...(papers.spouse !== undefined ? { spouse: papers.spouse } : {}),
    w2s: papers.w2s.map(wageInput),
    ...investmentIncome(workspace),
    forms1099Nec: papers.forms1099Nec,
    ...(papers.scheduleA ? { scheduleA: papers.scheduleA } : {}),
    ...reviewSelfEmployed(workspace, assets).adjustments,
    scheduleC: papers.scheduleC,
    scheduleEProperties: papers.scheduleEProperties,
    scheduleK1s: papers.scheduleK1s?.map(k => ({
      ...k, taxExemptInterestCents: (k.taxExemptInterestCents ?? 0) + k.exemptInterestDividendsCents,
    })),
    ...(papers.form8582 !== undefined ? { form8582: papers.form8582 } : {
      form8582: { priorYearSuspendedLossCents: papers.passiveActivityLossCarryforwardCents },
    }),
    ...(assets.length > 0 ? { fixedAssets: assets } : {}),
    estimatedTaxPaymentsCents: papers.estimatedTaxPaymentsCents,
    form4797OrdinaryGainLossCents: sumForm4797OrdinaryCents(currentYearSales(workspace)),
    priorYearSaly: {
      shortTermCapitalLossCarryforwardCents: papers.shortTermCapitalLossCarryforwardCents,
      longTermCapitalLossCarryforwardCents: papers.longTermCapitalLossCarryforwardCents,
      qbiLossCarryforwardCents: papers.qbiLossCarryforwardCents,
      passiveActivityLossCarryforwardCents: papers.passiveActivityLossCarryforwardCents,
    },
  };
}
