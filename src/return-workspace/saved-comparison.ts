/** Join computed lines from one client's explicitly linked year. Never copy a return face or raw documents. */
import { form1040QbiDeductionLine, form1040SeniorDeductionLine } from '../federal/schedules-credits.ts';
import { alignedTaxPrior } from '../workpapers/additional-tax-lines.ts';
import { pyVarianceFlags } from '../workpapers/py-compare.ts';
import { withPriorRows } from '../workpapers/prior-rows.ts';
import type { GovernmentFormBox as Box } from '../workpapers/types.ts';
import { buildLiveGovernmentFormWorkstation } from './live-workstation.ts';
import { readSavedYear } from './store.ts';
import { priorScheduleE } from './schedule-e-prior.ts';
import type { ReturnWorkspace } from './types.ts';

type Sheet = ReturnType<typeof buildLiveGovernmentFormWorkstation>;
type Owner = ReturnWorkspace['business']['owners'][number];
const OWNER_FORMS = new Set(['f1065K1', 'f1120sK1', 'f7203', 'partnerBasis']);
const BALANCES = new Set(['f1065L', 'f1120sL']);

function sameOwner(owner: Owner, other: Owner): boolean {
  const name = owner.name.trim().toLowerCase();
  return !!name && name === other.name.trim().toLowerCase() && owner.tin === other.tin;
}

function ownerIndex(current: ReturnWorkspace, prior: ReturnWorkspace): number | null {
  const business = current.business;
  const owner = business.owners[business.selectedOwner ?? 0];
  if (!owner || business.owners.filter(row => sameOwner(owner, row)).length !== 1) return null;
  const matches = prior.business.owners.flatMap((row, index) => sameOwner(owner, row) ? [index] : []);
  return matches.length === 1 ? matches[0] ?? null : null;
}

// Tax editions can swap line numbers or reuse one for a different purpose.
function concept(box: Box, year: ReturnWorkspace['taxYear']): string {
  if (box.formId === '1040') {
    if (box.line === '26' || box.line === '36') return box.boxId;
    if (box.line === form1040QbiDeductionLine(year)) return '1040:qbi';
    if (box.line === form1040SeniorDeductionLine(year)) return '1040:additional';
  }
  return box.boxId + '|' + box.label;
}

function comparisonFlags(box: Box, prior: Box) {
  if (box.unsupported || box.notApplicable) return [];
  if (box.formId === 'schE' && (box.estimate || prior.estimate)) return [];
  return pyVarianceFlags(prior.columns.finalCents, box.columns.finalCents);
}

function matchedBox(box: Box, prior: Box | undefined): Box {
  // Schedule L's left column is its own opening balance, even when the prior closing differs.
  if (!prior || prior.unsupported || prior.notApplicable || BALANCES.has(box.formId)) return box;
  const pyCents = prior.columns.finalCents;
  return { ...box, priorEstimate: prior.estimate, columns: { ...box.columns, pyCents }, pyFlags: comparisonFlags(box, prior) };
}

function priorStatus(row: Box | undefined) {
  if (!row) return { amount: null };
  const amount = row.unsupported || row.notApplicable ? null : row.columns.finalCents;
  return { line: row.line, amount, skipped: row.notApplicable, unsupported: row.unsupported, pending: row.pending, estimate: row.estimate };
}

function compareSheets(now: Sheet, before: Sheet, current: ReturnWorkspace, link: { ownerLinked: boolean; saved: ReturnWorkspace }) {
  const { saved, ownerLinked } = link;
  const priorYear = saved.taxYear;
  const scheduleE = priorScheduleE(current.individual, saved.individual, before.boxes);
  const prior = new Map(before.boxes.filter(b => ownerLinked || !OWNER_FORMS.has(b.formId))
    .map(b => [concept(b, priorYear), b]));
  const aligned = alignedTaxPrior(Object.fromEntries(before.boxes.map(b => [b.boxId, b])), current.taxYear);
  const lines = now.boxes.map(b => {
    if (b.formId === 'schE') return scheduleE(b.line);
    return ['sch2', 'f8959', 'schA', 'f4797'].includes(b.formId) ? aligned[b.boxId] : prior.get(concept(b, current.taxYear));
  });
  const boxes = now.boxes.map((box, index) => matchedBox(box, lines[index]));
  // Prior totals belong to the line, not to the first of several current payers.
  const comparison = Object.fromEntries(boxes.map((box, index) => [box.boxId, priorStatus(lines[index])]));
  const workpapers = withPriorRows(now.workpapers, boxes, lines, priorYear);
  return { ...now, boxes, workpapers, comparison, ownerLinked, comparisonWarning: '' };
}

function selectedPrior(current: ReturnWorkspace, saved: ReturnWorkspace) {
  const index = ownerIndex(current, saved);
  const prior = index === null ? saved : { ...saved, business: { ...saved.business, selectedOwner: index } };
  return { before: buildLiveGovernmentFormWorkstation(prior), ownerLinked: index !== null };
}

/** Resolve the prior snapshot locally. An unreadable link must not hide or replace the active year's work. */
export function savedYearWorkstation(dataDir: string, current: ReturnWorkspace) {
  const now = buildLiveGovernmentFormWorkstation(current);
  const year = current.taxYear - 1;
  const unavailable = (comparisonWarning: string) => ({ ...now, comparisonWarning, comparison: undefined, ownerLinked: false });
  if (!current.savedYears?.some(link => link.taxYear === year)) {
    return unavailable('No saved ' + String(year) + ' return is linked to this client.');
  }
  try {
    const saved = readSavedYear(dataDir, current, year);
    const { before, ownerLinked } = selectedPrior(current, saved);
    if (!before.boxes.length || !saved.live) return unavailable('The prior return needs review before comparison.');
    return compareSheets(now, before, current, { saved, ownerLinked });
  } catch (error: unknown) {
    if (!(error instanceof Error)) throw error;
    return unavailable('Cannot verify the saved ' + String(year) + ' return. Check the saved year before comparing.');
  }
}
