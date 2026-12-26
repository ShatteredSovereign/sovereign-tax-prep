import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  addChecklistItem,
  adjustForWeekendsAndHolidays,
  blockerCount,
  buildDeadlineBoard,
  createEngagement,
  daysBetween,
  generateExtensionDraft,
  markExtended,
  missingDocumentSummary,
  observedEmancipationDay,
  parseIsoDate,
  partnerReviewQueue,
  riskBuckets,
  setDocumentStatus,
  statutoryDeadline,
  transitionStage,
  type DeadlineEngagement,
} from '../src/index.ts';

describe('deadline calendar', () => {
  it('computes TY2025 federal and Louisiana deadlines without adjustment', () => {
    const f = statutoryDeadline('1040', 2025);
    assert.equal(f.originalDueDate, '2026-04-15');
    assert.equal(f.extendedDueDate, '2026-10-15');
    assert.equal(f.extensionForm, '4868');
    const p = statutoryDeadline('1065', 2025);
    assert.equal(p.originalDueDate, '2026-03-16');
    assert.equal(p.statutoryOriginalDueDate, '2026-03-15');
    assert.equal(p.extendedDueDate, '2026-09-15');
    const la = statutoryDeadline('IT-540', 2025);
    assert.equal(la.originalDueDate, '2026-05-15');
    assert.equal(la.extendedDueDate, '2026-11-16');
    assert.equal(la.jurisdiction, 'louisiana');
    assert.equal(statutoryDeadline('1120S', 2025).extensionForm, '7004');
    assert.equal(statutoryDeadline('IT-540B', 2025).extensionForm, 'R-2868');
    assert.equal(statutoryDeadline('1041', 2025).extensionForm, '7004');
    assert.equal(statutoryDeadline('1120', 2025).originalDueDate, '2026-04-15');
  });

  it('applies the DC Emancipation Day rule (TY2021 filed 2022, TY2022 filed 2023)', () => {
    assert.equal(statutoryDeadline('1040', 2021).originalDueDate, '2022-04-18');
    assert.equal(statutoryDeadline('1040', 2022).originalDueDate, '2023-04-18');
    assert.equal(observedEmancipationDay(2022), '2022-04-15');
    assert.equal(observedEmancipationDay(2023), '2023-04-17');
    assert.equal(observedEmancipationDay(2026), '2026-04-16');
  });

  it('rolls Saturdays and Sundays forward', () => {
    assert.deepEqual(adjustForWeekendsAndHolidays('2023-04-15').date, '2023-04-18');
    assert.equal(adjustForWeekendsAndHolidays('2027-03-15').date, '2027-03-15');
    assert.equal(adjustForWeekendsAndHolidays('2028-04-15').date, '2028-04-18');
    assert.equal(daysBetween('2026-04-15', '2026-04-10'), -5);
  });

  it('rejects invalid years, dates, and return types', () => {
    assert.throws(() => statutoryDeadline('1040', 1999));
    assert.throws(() => statutoryDeadline('1040', 2025.5));
    assert.throws(() => statutoryDeadline('990' as never, 2025));
    assert.throws(() => parseIsoDate('2026-02-30'));
    assert.throws(() => parseIsoDate('04/15/2026'));
    assert.throws(() => parseIsoDate(null as never));
  });
});

function eng(id: string, over: Partial<DeadlineEngagement> = {}): DeadlineEngagement {
  return {
    ...createEngagement({
      engagementId: id,
      clientId: 'c-' + id,
      clientName: 'Client ' + id,
      taxYear: 2025,
      returnType: '1040',
      signingPartnerId: 'partner-a',
      preparerId: 'prep-1',
      reviewerId: 'rev-1',
    }),
    ...over,
  };
}

function clearDocs(e: DeadlineEngagement): DeadlineEngagement {
  return e.checklist.reduce((acc, item) => setDocumentStatus(acc, item.itemId, 'received'), e);
}

describe('deadline board', () => {
  it('creates default checklist and counts blockers', () => {
    const e = eng('1');
    assert.equal(e.stage, 'intake');
    assert.deepEqual(e.checklist.map((c) => c.label), ['W-2', '1099-NEC', 'K-1', 'Bank Statements']);
    assert.equal(blockerCount(e), 4);
    const one = setDocumentStatus(e, e.checklist[0]!.itemId, 'received');
    assert.equal(blockerCount(one), 3);
    const waived = setDocumentStatus(one, one.checklist[1]!.itemId, 'waived');
    assert.equal(blockerCount(waived), 2);
    const custom = addChecklistItem(waived, 'Brokerage 1099-B');
    assert.equal(custom.checklist.length, 5);
    assert.equal(blockerCount(custom), 3);
    assert.throws(() => addChecklistItem(custom, 'Brokerage 1099-B'));
    assert.throws(() => setDocumentStatus(e, 'nope', 'received'));
    assert.throws(() => setDocumentStatus(e, e.checklist[0]!.itemId, 'lost' as never));
  });

  it('rejects bad identifiers and oversized checklists', () => {
    assert.throws(() => eng('   '));
    assert.throws(() => createEngagement({ ...eng('x'), engagementId: 5 as never }));
    assert.throws(() => createEngagement({ ...eng('x'), requestedDocuments: 'W-2' as never }));
    assert.throws(() => createEngagement({ ...eng('x'), requestedDocuments: Array.from({ length: 201 }, (_, i) => `d${i}`) }));
    const punct = createEngagement({ ...eng('x'), requestedDocuments: ['!!!'] });
    assert.equal(punct.checklist[0]!.itemId, 'item-1');
    let big = eng('big', { checklist: [] });
    for (let i = 0; i < 200; i += 1) big = addChecklistItem(big, `doc ${i}`);
    assert.throws(() => addChecklistItem(big, 'overflow'));
  });

  it('enforces workflow transitions and missing-document blockers', () => {
    let e = eng('2');
    assert.throws(() => transitionStage(e, 'filed'));
    e = transitionStage(e, 'missing_docs');
    e = transitionStage(e, 'in_prep');
    assert.throws(() => transitionStage(e, 'partner_review'));
    e = clearDocs(e);
    e = transitionStage(e, 'partner_review');
    e = transitionStage(e, 'awaiting_8879');
    e = transitionStage(e, 'ready_to_efile');
    e = transitionStage(e, 'filed');
    assert.throws(() => transitionStage(e, 'extended'));
    assert.throws(() => transitionStage({ ...e, stage: 'bogus' as never }, 'filed'));
    const x = markExtended(eng('3'));
    assert.equal(x.stage, 'extended');
    assert.equal(x.extensionFiled, true);
    assert.equal(transitionStage(x, 'in_prep').extensionFiled, true);
  });

  it('builds board, partner review queue, risk buckets, and blocker summary', () => {
    const overdue = { ...clearDocs(eng('od', { returnType: '1065' })), stage: 'in_prep' as const };
    const review = { ...clearDocs(eng('rv')), stage: 'partner_review' as const, signingPartnerId: 'partner-b' };
    const reviewA = { ...clearDocs(eng('ra')), stage: 'partner_review' as const };
    const filed = { ...eng('fd'), stage: 'filed' as const };
    const extended = markExtended(eng('ex'));
    const later = eng('lt', { returnType: 'IT-540' });
    const board = [overdue, review, reviewA, filed, extended, later];
    const rows = buildDeadlineBoard(board, '2026-04-10');
    assert.equal(rows[0]!.engagementId, 'od');
    assert.equal(rows.find((r) => r.engagementId === 'ex')!.effectiveDueDate, '2026-10-15');
    const queue = partnerReviewQueue(board, '2026-04-10');
    assert.deepEqual(queue.map((r) => r.engagementId).sort(), ['ra', 'rv']);
    assert.deepEqual(partnerReviewQueue(board, '2026-04-10', { signingPartnerId: 'partner-b' }).map((r) => r.engagementId), ['rv']);
    assert.equal(partnerReviewQueue(board, '2026-04-10', { reviewerId: 'nobody' }).length, 0);
    assert.equal(partnerReviewQueue(board, '2026-04-10', { reviewerId: 'rev-1' }).length, 2);
    const risk = riskBuckets(board, '2026-04-10', 7);
    assert.deepEqual(risk.overdue.map((r) => r.engagementId), ['od']);
    assert.deepEqual(risk.dueSoon.map((r) => r.engagementId).sort(), ['ra', 'rv']);
    assert.deepEqual(risk.completed.map((r) => r.engagementId), ['fd']);
    assert.deepEqual(risk.later.map((r) => r.engagementId).sort(), ['ex', 'lt']);
    const summary = missingDocumentSummary(board, '2026-04-10');
    assert.equal(summary.engagementsWithBlockers, 2);
    assert.equal(summary.totalBlockers, 8);
    assert.throws(() => riskBuckets(board, '2026-04-10', -1));
    assert.throws(() => riskBuckets(board, '2026-04-10', 1.5));
    assert.throws(() => buildDeadlineBoard([eng('d'), eng('d')], '2026-04-10'));
    assert.throws(() => buildDeadlineBoard('x' as never, '2026-04-10'));
  });
});

describe('extension drafts', () => {
  it('drafts Form 4868 with exact cents and payment reminder', () => {
    const d = generateExtensionDraft({ returnType: '1040', taxYear: 2025, clientName: ' Jane Doe ', estimatedTaxLiabilityCents: 1_250_050, paymentsToDateCents: 1_000_000 });
    assert.equal(d.drafts.length, 1);
    const p = d.drafts[0]!;
    assert.equal(p.form, '4868');
    assert.equal(p.clientName, 'Jane Doe');
    assert.equal(p.balanceDueWithExtensionCents, 250_050);
    assert.equal(p.paymentDueDate, '2026-04-15');
    assert.match(p.notices[0]!, /NOT an extension of time to pay/);
  });

  it('drafts Form 7004 and optional Louisiana R-2868 with separate LA amounts', () => {
    const d = generateExtensionDraft({
      returnType: '1120S', taxYear: 2025, clientName: 'Acme', estimatedTaxLiabilityCents: 500, paymentsToDateCents: 900,
      includeLouisiana: true, louisianaReturnType: 'IT-540B', louisianaEstimatedTaxLiabilityCents: 300, louisianaPaymentsToDateCents: 100,
    });
    assert.deepEqual(d.drafts.map((x) => x.form), ['7004', 'R-2868']);
    assert.equal(d.drafts[0]!.overpaymentCents, 400);
    assert.equal(d.drafts[0]!.balanceDueWithExtensionCents, 0);
    assert.equal(d.drafts[1]!.balanceDueWithExtensionCents, 200);
    assert.equal(d.drafts[1]!.extendedDueDate, '2026-11-16');
    const same = generateExtensionDraft({ returnType: '1065', taxYear: 2025, clientName: 'P', estimatedTaxLiabilityCents: 10, paymentsToDateCents: 0, includeLouisiana: true });
    assert.equal(same.drafts[1]!.returnType, 'IT-540');
    assert.equal(same.drafts[1]!.balanceDueWithExtensionCents, 10);
  });

  it('drafts Louisiana-only extensions and rejects bad money', () => {
    const la = generateExtensionDraft({ returnType: 'IT-540B', taxYear: 2025, clientName: 'NR', estimatedTaxLiabilityCents: 100, paymentsToDateCents: 40 });
    assert.equal(la.drafts[0]!.form, 'R-2868');
    assert.equal(la.drafts[0]!.balanceDueWithExtensionCents, 60);
    assert.throws(() => generateExtensionDraft({ returnType: '990' as never, taxYear: 2025, clientName: 'X', estimatedTaxLiabilityCents: 1, paymentsToDateCents: 1 }));
    assert.throws(() => generateExtensionDraft({ returnType: '1040', taxYear: 2025, clientName: ' ', estimatedTaxLiabilityCents: 1, paymentsToDateCents: 1 }));
    assert.throws(() => generateExtensionDraft({ returnType: '1040', taxYear: 2025, clientName: 'X', estimatedTaxLiabilityCents: -1, paymentsToDateCents: 1 }));
    assert.throws(() => generateExtensionDraft({ returnType: '1040', taxYear: 2025, clientName: 'X', estimatedTaxLiabilityCents: 1.5, paymentsToDateCents: 1 }));
    assert.throws(() => generateExtensionDraft({ returnType: '1040', taxYear: 2025, clientName: 'X', estimatedTaxLiabilityCents: Number.NaN, paymentsToDateCents: 1 }));
  });
});
