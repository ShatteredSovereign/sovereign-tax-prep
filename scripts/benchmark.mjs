/**
 * Reproducible stress & benchmark harness for sovereign-tax-prep.
 */
import { computeForm1040, dollars, generateMef1040Xml, getStatePlugin } from '../dist/index.js';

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
const rssMb = (process.memoryUsage().rss / (1024 * 1024)).toFixed(1);
console.log(JSON.stringify({
  iterations: ITERATIONS,
  elapsedMs: Number(elapsedMs.toFixed(2)),
  returnsPerSec: Math.round((ITERATIONS / elapsedMs) * 1000),
  peakRssMb: Number(rssMb),
}, null, 2));
