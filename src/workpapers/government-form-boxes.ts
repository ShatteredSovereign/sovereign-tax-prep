/**
 * Government Form box catalog: 1040, schedules, and supplemental forms with PY flags and drill-down.
 */
import { build1040Boxes } from './government-form-1040-boxes.ts';
import { buildScheduleBoxes } from './government-form-schedule-boxes.ts';
import { buildSupplementalFormBoxes } from './government-form-supp-boxes.ts';
import type { WorkstationBoxInput } from './government-form-box-core.ts';
import type { GovernmentFormBox } from './types.ts';

export type { WorkstationBoxInput } from './government-form-box-core.ts';

/** Assemble the 1040, schedule, and supplemental form box catalog. */
export function buildWorkstationBoxes(input: WorkstationBoxInput): GovernmentFormBox[] {
  const pageBoxes = build1040Boxes(input.result, input.current, input.prior, input.adjustments);
  const scheduleBoxes = buildScheduleBoxes(input.result, input.current, input.prior, input.adjustments);
  const formBoxes = buildSupplementalFormBoxes(input);
  return [...pageBoxes, ...scheduleBoxes, ...formBoxes];
}

/** Count catalogued boxes for a single government form identifier. */
export function countBoxesForForm(boxes: readonly GovernmentFormBox[], formId: GovernmentFormBox['formId']): number {
  return boxes.filter((box) => box.formId === formId).length;
}
