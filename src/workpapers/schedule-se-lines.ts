/** Regular Schedule SE wage cap and tax detail, directly from the federal calculation. */
import { coveredWages } from '../federal/wages.ts';
import type { Form1040Input, Form1040Result } from '../federal/types.ts';
import {
  BOX_ESTIMATE, BOX_ROLLUP, BOX_SKIPPED, rollupSource, src, type LineBoxSpec,
} from './government-form-box-core.ts';
import type { GovernmentFormBox } from './types.ts';

type Review = NonNullable<Form1040Result['wageReview']>;

/** Use one label for each line on the IRS layout and in its workpaper. */
export const SE_TAX_LINES = [
  ['6', 'Net earnings subject to self-employment tax'],
  ['7', 'Maximum earnings subject to Social Security tax'],
  ['8a', 'Social Security wages and tips from W-2 Boxes 3 and 7'],
  ['8d', 'Total covered wages and tips'],
  ['9', 'Remaining Social Security wage base'],
  ['10', 'Social Security tax on the smaller of lines 6 and 9'],
  ['11', 'Medicare tax on line 6'],
  ['12', 'Self-employment tax. Add lines 10 and 11'],
  ['13', 'Deduction for one-half of self-employment tax'],
] as const;

type Line = typeof SE_TAX_LINES[number][0];

function ssSources(input: Form1040Input) {
  return (input.w2s ?? []).map((w, index) => {
    const hint = w.socialSecurityWagesFromBox1 ? 'Box 1 estimate including tips' : 'Boxes 3 and 7';
    return {
      ...src('w2-' + String(index), 'w2', w.employerName + ' · ' + hint, hint),
      contributionCents: coveredWages(w),
    };
  });
}

function taxLineFlags(line: Line, review: Review): number {
  if (!review.netSeEarningsCents) return BOX_SKIPPED;
  const exhausted = review.wagesAndTipsCents >= review.wageBaseCents;
  if (exhausted && ['8d', '9', '10'].includes(line)) return BOX_SKIPPED;
  if (review.socialSecurityNote && !['6', '7', '11'].includes(line)) return BOX_ESTIMATE;
  return BOX_ROLLUP;
}

/** Regular method with no church wages, railroad compensation, Form 4137 or Form 8919. */
export function seTaxSpecs(result: Form1040Result, input: Form1040Input): LineBoxSpec[] {
  const review = result.wageReview;
  if (!review) return [];
  const amounts = {
    '6': review.netSeEarningsCents, '7': review.wageBaseCents,
    '8a': review.wagesAndTipsCents, '8d': review.wagesAndTipsCents,
    '9': Math.max(0, review.wageBaseCents - review.wagesAndTipsCents),
    '10': review.socialSecurityTaxCents, '11': review.medicareTaxCents,
    '12': result.selfEmploymentTaxCents, '13': result.deductibleHalfSeTaxCents,
  };
  return SE_TAX_LINES.map(([line, label]) => {
    const sources = line === '8a' ? ssSources(input) : rollupSource('schSE-' + line, label, 'Line ' + line);
    return [['schSE', line], [label, 'Schedule SE Line ' + line], amounts[line], sources, taxLineFlags(line, review)];
  });
}

/** Explain excluded lines and attach the same wage warning to the form and its drill-down. */
export function reviewSeLine(box: GovernmentFormBox, result: Form1040Result): GovernmentFormBox {
  const review = result.wageReview;
  if (box.formId !== 'schSE' || !review) return box;
  if (box.notApplicable) {
    const reason = review.netSeEarningsCents ? 'Line 8a reached the wage base. Continue to line 11.' :
      'Earnings are below the regular Schedule SE threshold. Check church employment separately.';
    return { ...box, irsCitation: reason };
  }
  return box.estimate ? { ...box, provisionalReason: review.socialSecurityNote } : box;
}
