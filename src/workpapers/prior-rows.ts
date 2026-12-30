/** Prior support is read-only. Never identify a matching payer from an array position in another year. */
import { sumCents } from '../core/money.ts';
import { crossFootColumns } from './crossfoot.ts';
import { refreshWorkpaperFooting } from './rollover.ts';
import type { GlassBoxWorkpaper, GovernmentFormBox, WorkpaperRow } from './types.ts';

function references(box: GovernmentFormBox, year: number): WorkpaperRow[] {
  const sources = box.drillDown.sources;
  const total = box.columns.finalCents;
  const measured = sources.length > 0 && sources.every(item => item.contributionCents !== undefined);
  const items = measured && sumCents(sources.map(item => item.contributionCents ?? 0)) === total
    ? sources : [{ label: 'Return total', contributionCents: total }];
  return items.map((item, position) => ({
    rowId: 'prior-' + String(year) + '-' + String(position + 1),
    label: String(year) + ' · ' + item.label, source: null, status: 'active', origin: 'prior_year',
    columns: crossFootColumns(item.contributionCents ?? null, 0, null),
  }));
}

function verifiedAmount(box?: GovernmentFormBox): box is GovernmentFormBox {
  return !!box && !box.unsupported && !box.notApplicable && !box.pending && !box.estimate;
}

/** The caller has matched the linked client, tax year, owner and conceptual line. */
export function withPriorRows(
  papers: readonly GlassBoxWorkpaper[], boxes: readonly GovernmentFormBox[],
  prior: readonly (GovernmentFormBox | undefined)[], year: number,
): GlassBoxWorkpaper[] {
  const eligible = new Map<string, GovernmentFormBox>();
  boxes.forEach((box, index) => {
    const old = prior[index];
    const id = box.drillDown.workpaperId;
    if (id && verifiedAmount(old)) eligible.set(id, old);
  });
  return papers.map(paper => {
    const old = eligible.get(paper.workpaperId);
    if (!old) return paper;
    return refreshWorkpaperFooting({ ...paper, rows: [...paper.rows, ...references(old, year)] });
  });
}
