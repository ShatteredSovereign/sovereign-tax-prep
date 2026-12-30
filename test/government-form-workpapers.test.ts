import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import {
  addWorkpaperRow,
  applyPayerTemplate,
  archiveWorkpaperRow,
  BUNDLED_TERMS_TEXT,
  buildRolloverWorkpaper,
  buildSampleGovernmentFormWorkstation,
  classifyDrillDown,
  computeForm1116,
  computeOilGasLos,
  crossFootColumns,
  deleteAutoFlowRow,
  dollars,
  exportWorkpapersToXlsx,
  isPassThroughDrillDown,
  loadGovernmentFormState,
  mapStatementField,
  normalizeCountryCode,
  parseMoneyTokenToCents,
  pyVarianceFlags,
  sideBySideAmount,
  markRowLifecycle,
  pendingReviewAdjustments,
  recordWorkpaperAudit,
  readXlsxArchiveEntries,
  recordOverrideAdjustment,
  renderPrintableReturnHtml,
  renderWebUiHtml,
  sampleForm1116Lines,
  sampleFtcCarryforwards,
  sampleOilGasLos,
  saveGovernmentFormState,
  savePayerTemplate,
  setWorkpaperOverride,
  startLocalUiServer,
  tokenizeStatement,
  SAMPLE_TALENT_STATEMENT,
} from '../src/index.ts';
import { computeForm1040 } from '../src/federal/form1040.ts';
import { sampleWorkstation1040 } from '../src/workpapers/sample.ts';

describe('Government Form workpapers, Form 1116, mapping, and LOS', () => {
  it('cross-foots Auto-Flow + Delta = Final and leaves untouched overrides blank', () => {
    const blank = crossFootColumns(dollars(100), dollars(120), null);
    assert.equal(blank.overrideCents, null);
    assert.equal(blank.deltaCents, 0);
    assert.equal(blank.finalCents, dollars(120));
    const overridden = crossFootColumns(dollars(100), dollars(120), dollars(150));
    assert.equal(overridden.deltaCents, dollars(30));
    assert.equal(overridden.autoFlowCents + overridden.deltaCents, overridden.finalCents);
  });

  it('classifies 1-to-1 pass-through vs aggregated workpaper drill-down', () => {
    const source = { sourceId: 'w2-0', kind: 'w2' as const, label: 'W-2', pageHint: 'Box 1' };
    const pass = classifyDrillDown({ sources: [source], aggregated: false, adjusted: false, edgeCase: false, workpaperId: 'wp:1040:1a' });
    assert.equal(isPassThroughDrillDown(pass), true);
    const agg = classifyDrillDown({ sources: [source, { ...source, sourceId: 'w2-1' }], aggregated: true, adjusted: false, edgeCase: false, workpaperId: 'wp:1040:1a' });
    assert.equal(agg.kind, 'workpaper');
  });

  it('rolls workpapers forward, adds/archives/deletes rows, and keeps live footing', () => {
    const wp = buildRolloverWorkpaper({
      workpaperId: 'wp:schB:2',
      formId: 'schB',
      line: '2',
      title: 'Schedule B interest',
      priorYearRows: [{ rowId: 'acct-a', label: 'Closed CU', source: null, pyCents: dollars(50), autoFlowCents: 0, origin: 'prior_year' }],
      autoFlowRows: [{ rowId: '1099int-0', label: 'Gulf Coast', source: null, pyCents: dollars(40), autoFlowCents: dollars(42), origin: 'auto_flow' }],
    });
    assert.equal(wp.crossFoots, true);
    const added = addWorkpaperRow(wp, { rowId: 'manual-1', label: 'Manual interest' });
    const overridden = setWorkpaperOverride(added, 'manual-1', dollars(10));
    assert.equal(overridden.rows.find((r) => r.rowId === 'manual-1')?.columns.finalCents, dollars(10));
    const archived = archiveWorkpaperRow(overridden, 'acct-a');
    assert.equal(archived.rows.find((r) => r.rowId === 'acct-a')?.status, 'archived');
    const deleted = deleteAutoFlowRow(archived, '1099int-0');
    assert.equal(deleted.rows.find((r) => r.rowId === '1099int-0')?.status, 'deleted');
    assert.equal(deleted.totals.finalCents, dollars(10));
  });

  it('records tagged override adjustments and PY variance flags', () => {
    const adj = recordOverrideAdjustment({
      workpaperId: 'wp:1040:1a',
      rowId: 'w2-0',
      formId: '1040',
      line: '1a',
      actor: 'Jordan Hale CPA',
      seat: 'partner',
      originalCents: dollars(90_000),
      newCents: dollars(90_500),
      reasonMemo: 'Corrected Box 1 after W-2c',
      timestamp: '2026-12-28T00:00:00.000Z',
    });
    assert.equal(adj.deltaCents, dollars(500));
    assert.deepEqual(pyVarianceFlags(dollars(420), 0), ['drop_to_zero', 'yoy_variance']);
    assert.ok(pyVarianceFlags(dollars(1_000), dollars(3_000)).includes('yoy_variance'));
    assert.equal(sideBySideAmount(dollars(100), dollars(80)).deltaCents, dollars(-20));
    assert.equal(pendingReviewAdjustments([adj]).length, 1);
    const audit = recordWorkpaperAudit({
      workpaperId: 'wp:1040:1a',
      rowId: 'w2-0',
      action: 'archive',
      actor: 'Jordan Hale CPA',
      seat: 'senior',
      detail: 'Closed account',
    });
    const marked = markRowLifecycle({
      adjustments: [],
      audit: [],
      payerTemplates: [],
      showPyColumn: true,
      archivedRowIds: [],
      deletedRowIds: [],
      addedRows: [],
      rowOverrides: {},
    }, 'w2-0', 'archived', audit);
    assert.deepEqual(marked.archivedRowIds, ['wp:1040:1a::w2-0']);
  });

  it('computes Form 1116 by basket including RIC and 10-year carryforwards', () => {
    assert.equal(normalizeCountryCode('ric'), 'RIC');
    const result = computeForm1116({
      taxYear: 2025,
      usTaxCents: dollars(12_000),
      worldwideTaxableIncomeCents: dollars(80_000),
      lines: sampleForm1116Lines(),
      carryforwards: sampleFtcCarryforwards(),
    });
    assert.ok(result.creditAllowedCents > 0);
    assert.ok(result.limitationByBasket.passive >= 0);
    const ws = buildSampleGovernmentFormWorkstation();
    assert.ok(ws.form1116.rows.some((r) => r.countryCode === 'RIC'));
    assert.ok(ws.boxes.some((b) => b.formId === '1040' && b.line === '1a' && b.drillDown.kind === 'source'));
    assert.ok(ws.boxes.some((b) => b.formId === '1040' && b.line === '3b' && b.drillDown.kind === 'workpaper'));
    assert.ok(ws.forms.includes('f8995A'));
  });

  it('maps Oil & Gas LOS royalty to Schedule E and working interest to Schedule C', () => {
    const [royalty, working] = sampleOilGasLos().map(computeOilGasLos);
    assert.equal(royalty?.destination, 'schedule-e');
    assert.ok((royalty?.depletionCents ?? 0) > 0);
    assert.equal(working?.destination, 'schedule-c');
    assert.ok((working?.depletionCents ?? 0) > 0);
  });

  it('tokenizes statements, maps money fields, and saves payer templates', () => {
    const tokens = tokenizeStatement(SAMPLE_TALENT_STATEMENT, 'talent');
    const idx = tokens.tokens.findIndex((t) => t.includes('12,400'));
    assert.ok(idx >= 0);
    const mapping = mapStatementField({ fieldId: 'gross', tokenIndex: idx, tokens: tokens.tokens, taxField: 'scheduleC.grossReceiptsCents' });
    assert.equal(mapping.amountCents, dollars(12_400));
    const template = savePayerTemplate({ templateId: 't1', payerName: 'Crescent Talent LLC', statementKind: 'talent', mappings: [mapping] });
    const applied = applyPayerTemplate(template, tokens.tokens);
    assert.equal(applied[0]?.amountCents, dollars(12_400));
    assert.equal(parseMoneyTokenToCents('$1,860.00'), dollars(1_860));
  });

  it('exports live-formula workpaper xlsx and neutralizes formula injection', () => {
    const ws = buildSampleGovernmentFormWorkstation();
    const poisoned = {
      ...ws,
      adjustments: [{
        adjustmentId: 'adj_x',
        workpaperId: 'wp:1040:3b',
        rowId: '1099div-vanguard',
        formId: '1040' as const,
        line: '3b',
        actor: 'Jordan',
        seat: 'partner' as const,
        timestamp: '2026-12-28T00:00:00.000Z',
        originalCents: 0,
        newCents: 1,
        deltaCents: 1,
        reasonMemo: '=CMD|calc',
      }],
    };
    const bytes = exportWorkpapersToXlsx(poisoned);
    const entries = readXlsxArchiveEntries(bytes);
    const audit = [...entries.values()].join('\n');
    assert.ok(audit.includes('Auto-Flow'));
    assert.ok(audit.includes("'=CMD") || audit.includes('&apos;=CMD') || !audit.includes('=CMD|calc'));
    assert.ok([...entries.keys()].some((k) => k.includes('sheet')));
  });

  it('persists government form state atomically and serves the workstation UI', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'stax-govform-'));
    try {
      saveGovernmentFormState(dir, {
        adjustments: [],
        audit: [],
        payerTemplates: [],
        showPyColumn: false,
        archivedRowIds: [],
        deletedRowIds: [],
        addedRows: [],
        rowOverrides: {},
      });
      assert.equal(loadGovernmentFormState(dir).showPyColumn, false);
      const html = renderWebUiHtml();
      assert.ok(html.includes('panel-govform'));
      assert.ok(html.includes('Government Form Workstation'));
      assert.ok(html.includes('PY | Auto-Flow | Override | Delta | Final') || html.includes('Unified Form 1116'));
      assert.ok(html.includes('U.S. Individual Income Tax Return'));
      assert.ok(html.includes('OMB No. 1545-0074'));
      assert.ok(html.includes('Your social security number'));
      assert.ok(html.includes('Ordinary dividends'));
      assert.ok(html.includes('grid-template-columns:220px minmax(0,1fr) minmax(280px,340px)'));
      assert.ok(html.includes('text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap'));
      assert.ok(html.includes('function gfMoney(cents)'));
      assert.ok(html.includes(".replace(/\\B(?=(\\d{3})+(?!\\d))/g, ',')"));
      assert.ok(html.includes("return (neg ? '-$' : '$') + whole + '.' + frac;"));
      assert.equal(html.includes("Math.abs(n).toFixed(2)"), false);
      const server = await startLocalUiServer({ dataDir: dir, port: 0 });
      try {
        const page = await fetch(server.url + '/');
        const body = await page.text();
        assert.ok(body.includes('data-tab="govform"'));
        const ws = await fetch(server.url + '/api/govform/workstation', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
        const json = await ws.json() as { boxes: unknown[]; form1116: { rows: unknown[] }; returnFace: { taxpayer: { lastName: string } } };
        assert.ok(json.boxes.length > 5);
        assert.ok(json.form1116.rows.length >= 4);
        assert.equal(json.returnFace.taxpayer.lastName, 'Hale');
        const pop = await fetch(server.url + '/gov/popout?view=workpaper');
        assert.ok((await pop.text()).includes('Glass-Box Workpaper'));
      } finally {
        await server.close();
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('updates in-app license notices to Infinite Systems Source-Available License 1.0', () => {
    assert.ok(BUNDLED_TERMS_TEXT.includes('Infinite Systems Source-Available License 1.0'));
    assert.equal(BUNDLED_TERMS_TEXT.includes('MIT LICENSE'), false);
    const html = renderPrintableReturnHtml({
      taxpayerName: 'Jordan Hale',
      federal: computeForm1040(sampleWorkstation1040()),
      copyLabel: 'CLIENT COPY',
    });
    assert.ok(html.includes('Infinite Systems Source-Available License 1.0'));
    assert.equal(html.includes('MIT License'), false);
  });
});
