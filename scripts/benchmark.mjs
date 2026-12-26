import { computeForm1040, dollars, generateMef1040Xml, getStatePlugin } from '../dist/index.js';
import {
  buildDeadlineBoard,
  createClientEsignPacket,
  createEngagement,
  partnerReviewQueue,
  recordClientSignature,
  riskBuckets,
  verifyClientEsignPacket,
} from '../dist/index.js';

const ITERATIONS = 1_000;
const input = {
  taxYear: 2025,
  filingStatus: 'mfj',
  filingMode: 'diy',
  selfSelectPin: { method: 'self-select-pin', taxpayerPin: '12345', taxpayerDob: '1990-01-01', priorYearAgiCents: dollars(140_000) },
  taxpayer: { firstName: 'Bench', lastName: 'User', ssn: '123-45-6789', dob: '1990-01-01', streetAddress: '100 Main', city: 'Lake Charles', state: 'LA', zip: '70601' },
  spouse: { firstName: 'Spouse', lastName: 'User', ssn: '234-56-7890', dob: '1991-01-01', streetAddress: '100 Main', city: 'Lake Charles', state: 'LA', zip: '70601' },
  w2s: [{ employerName: 'Co', employerEin: '72-1234567', wagesCents: dollars(150_000), federalWithheldCents: dollars(20_000), socialSecurityWagesCents: dollars(150_000), medicareWagesCents: dollars(150_000) }],
  scheduleC: [{ businessName: 'LLC', principalBusinessCode: '541511', grossReceiptsCents: dollars(45_000), operatingExpensesCents: dollars(12_000) }],
};
const cfg = { softwareId: '12345678', softwareVersion: '0.1.0', etin: '54321', efin: '720001', mode: 'ATS' };
const la = getStatePlugin('LA');

const t0 = performance.now();
for (let i = 0; i < ITERATIONS; i += 1) {
  const fed = computeForm1040(input);
  la.computeIndividual({ taxYear: 2025, filingStatus: 'mfj', federal: fed });
  generateMef1040Xml(input, fed, cfg);
}
const elapsedMs = performance.now() - t0;

const types = ['1040', '1065', '1120S', '1120', '1041', 'IT-540', 'IT-540B'];
const stages = ['intake', 'missing_docs', 'in_prep', 'partner_review', 'awaiting_8879', 'ready_to_efile', 'filed', 'extended'];
const engagements = [];
for (let i = 0; i < 500; i += 1) {
  const e = createEngagement({
    engagementId: 'e' + String(i).padStart(4, '0'),
    clientId: 'c' + i,
    clientName: 'Client ' + i,
    taxYear: 2025,
    returnType: types[i % types.length],
    signingPartnerId: 'partner-' + (i % 4),
    preparerId: 'prep-' + (i % 9),
    reviewerId: 'rev-' + (i % 3),
  });
  engagements.push({ ...e, stage: stages[i % stages.length], extensionFiled: stages[i % stages.length] === 'extended' });
}
const b0 = performance.now();
const rows = buildDeadlineBoard(engagements, '2026-04-01');
const queue = partnerReviewQueue(engagements, '2026-04-01', { signingPartnerId: 'partner-1' });
const risk = riskBuckets(engagements, '2026-04-01', 14);
const boardMs = performance.now() - b0;

const doc = 'Form 8879 stress document '.repeat(40);
let verified = 0;
let rejected = 0;
const e0 = performance.now();
for (let i = 0; i < 500; i += 1) {
  let p = createClientEsignPacket({
    documentKind: 'form_8879',
    documentBytes: doc + i,
    jointFiling: true,
    signers: [{ role: 'taxpayer', name: 'Taxpayer ' + i }, { role: 'spouse', name: 'Spouse ' + i }],
    pins: { eroPin: '12345' },
    createdAt: '2026-02-01T00:00:00.000Z',
    expiresAt: '2026-04-15T00:00:00.000Z',
    packetId: 'pkt-' + i,
  });
  p = recordClientSignature(p, { role: 'taxpayer', signerName: 'Taxpayer ' + i, esignConsent: true, identityMethod: 'in_person', signedAt: '2026-02-02T00:00:00.000Z' });
  p = recordClientSignature(p, { role: 'spouse', signerName: 'Spouse ' + i, esignConsent: true, identityMethod: 'prior_year_agi', signedAt: '2026-02-03T00:00:00.000Z' });
  if (verifyClientEsignPacket(p, doc + i, { now: '2026-03-01T00:00:00.000Z' }).valid) verified += 1;
  if (!verifyClientEsignPacket(p, doc + i + '!', { now: '2026-03-01T00:00:00.000Z' }).valid) rejected += 1;
}
const esignMs = performance.now() - e0;
const rssMb = (process.memoryUsage().rss / (1024 * 1024)).toFixed(1);
if (rows.length !== 500 || verified !== 500 || rejected !== 500) {
  console.error(JSON.stringify({ rows: rows.length, verified, rejected }));
  process.exit(1);
}
console.log(JSON.stringify({
  iterations: ITERATIONS,
  elapsedMs: Number(elapsedMs.toFixed(2)),
  deadlineBoardReturns: rows.length,
  partnerReviewQueue: queue.length,
  overdue: risk.overdue.length,
  deadlineBoardMs: Number(boardMs.toFixed(2)),
  esignPacketsVerified: verified,
  esignTamperedRejected: rejected,
  esignMs: Number(esignMs.toFixed(2)),
  rssMb: Number(rssMb),
}));
