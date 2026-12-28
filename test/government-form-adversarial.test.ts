import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  classifyDrillDown,
  computeForm1116,
  computeOilGasLos,
  crossFootColumns,
  deleteAutoFlowRow,
  mapStatementField,
  normalizeCountryCode,
  parseMoneyTokenToCents,
  recordOverrideAdjustment,
  sampleOilGasLos,
  savePayerTemplate,
  tokenizeStatement,
  buildRolloverWorkpaper,
} from '../src/index.ts';

describe('Government Form adversarial and fail-closed guards', () => {
  it('rejects non-integer cents, empty override memos, and prototype-pollution tokens', () => {
    assert.throws(() => crossFootColumns(null, 10.5, null), /finite safe integer/);
    assert.throws(() => recordOverrideAdjustment({
      workpaperId: 'wp',
      rowId: 'r1',
      formId: '1040',
      line: '1a',
      actor: 'A',
      seat: 'staff',
      originalCents: 0,
      newCents: 1,
      reasonMemo: '   ',
    }), /reason memo/);
    assert.throws(() => parseMoneyTokenToCents('=CMD'), /not a money amount/);
    assert.throws(() => tokenizeStatement('x'.repeat(200_001), 'csv'), /character limit/);
  });

  it('fails closed on invalid Form 1116 country codes, baskets via compute, and LOS destinations', () => {
    assert.throws(() => normalizeCountryCode('USA'), /country code/);
    assert.throws(() => computeForm1116({
      taxYear: 2025,
      usTaxCents: 1.2,
      worldwideTaxableIncomeCents: 100,
      lines: [],
      carryforwards: [],
    }), /finite safe integer/);
    const royalty = sampleOilGasLos()[0]!;
    assert.throws(() => computeOilGasLos({ ...royalty, destination: 'schedule-c' }), /Schedule E/);
    const working = sampleOilGasLos()[1]!;
    assert.throws(() => computeOilGasLos({ ...working, destination: 'schedule-e' }), /Schedule C/);
  });

  it('refuses deleting non-auto-flow rows and mapping out-of-range tokens', () => {
    const wp = buildRolloverWorkpaper({
      workpaperId: 'wp:x',
      formId: '1040',
      line: '1a',
      title: 'Wages',
      priorYearRows: [],
      autoFlowRows: [{ rowId: 'manual-keep', label: 'Keep', source: null, pyCents: null, autoFlowCents: 0, origin: 'manual' }],
    });
    assert.throws(() => deleteAutoFlowRow(wp, 'manual-keep'), /Only auto-flow/);
    assert.throws(() => mapStatementField({ fieldId: 'x', tokenIndex: 99, tokens: ['$1.00'], taxField: 'wages' }), /out of range/);
    assert.throws(() => savePayerTemplate({ templateId: 't', payerName: 'P', statementKind: 'csv', mappings: [] }), /at least one/);
    const pass = classifyDrillDown({
      sources: [],
      aggregated: false,
      adjusted: false,
      edgeCase: false,
      workpaperId: 'wp',
    });
    assert.equal(pass.kind, 'workpaper');
  });
});
