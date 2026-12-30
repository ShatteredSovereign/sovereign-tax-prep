import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { SAMPLE_TALENT_STATEMENT, startLocalUiServer } from '../src/index.ts';

interface WorkstationJson {
  readonly workpapers: readonly {
    readonly workpaperId: string;
    readonly formId: string;
    readonly line: string;
    readonly rows: readonly {
      readonly rowId: string;
      readonly status: string;
      readonly origin: string;
      readonly columns: { readonly overrideCents: number | null; readonly finalCents: number };
    }[];
  }[];
  readonly boxes: readonly { readonly formId: string; readonly line: string; readonly reviewBadge: boolean }[];
  readonly adjustments: readonly { readonly actor: string; readonly seat: string; readonly reasonMemo: string; readonly newCents: number }[];
  readonly audit: readonly { readonly action: string; readonly actor: string }[];
  readonly payerTemplates: readonly { readonly payerName: string; readonly templateId: string }[];
  readonly showPyColumn: boolean;
  readonly sampleStatement: string;
}

async function postJson(url: string, path: string, body: Record<string, unknown>): Promise<Response> {
  return fetch(`${url}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

async function postWorkstation(url: string, path: string, body: Record<string, unknown>): Promise<WorkstationJson> {
  const res = await postJson(url, path, body);
  assert.equal(res.status, 200);
  return await res.json() as WorkstationJson;
}

describe('Government Form workstation HTTP routes', () => {
  it('covers override, row lifecycle, mapping, template, export, PY toggle, and pop-out views', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'stax-govform-routes-'));
    const server = await startLocalUiServer({ dataDir: dir, port: 0 });
    try {
      const initial = await postWorkstation(server.url, '/api/govform/workstation', {});
      assert.equal(initial.sampleStatement, SAMPLE_TALENT_STATEMENT);
      const wp = initial.workpapers.find((item) => item.formId === '1040' && item.line === '3b');
      assert.ok(wp);
      const row = wp.rows.find((item) => item.status === 'active');
      assert.ok(row);

      const missingWp = await postJson(server.url, '/api/govform/override', {
        workpaperId: 'missing',
        rowId: row.rowId,
        overrideDollars: 10,
        reasonMemo: 'x',
      });
      assert.equal(missingWp.status, 400);

      const missingRow = await postJson(server.url, '/api/govform/override', {
        workpaperId: wp.workpaperId,
        rowId: 'no-such-row',
        overrideCents: 100,
        reasonMemo: 'x',
      });
      assert.equal(missingRow.status, 400);

      const blankMemo = await postJson(server.url, '/api/govform/override', {
        workpaperId: wp.workpaperId,
        rowId: row.rowId,
        overrideCents: 190_000,
        reasonMemo: '   ',
      });
      assert.equal(blankMemo.status, 400);

      const badSeat = await postJson(server.url, '/api/govform/override', {
        workpaperId: wp.workpaperId,
        rowId: row.rowId,
        overrideCents: 190_000,
        reasonMemo: 'Broker restated ordinary dividends',
        seat: 'intern',
      });
      assert.equal(badSeat.status, 400);

      const overridden = await postWorkstation(server.url, '/api/govform/override', {
        workpaperId: wp.workpaperId,
        rowId: row.rowId,
        overrideCents: 190_000.4,
        reasonMemo: 'Broker restated ordinary dividends',
        actor: 'Jordan Hale CPA',
        seat: 'partner',
      });
      assert.equal(overridden.adjustments.length, 1);
      assert.equal(overridden.adjustments[0]?.newCents, 190_000);
      assert.equal(overridden.boxes.find((box) => box.formId === '1040' && box.line === '3b')?.reviewBadge, true);
      const overriddenRow = overridden.workpapers
        .find((item) => item.workpaperId === wp.workpaperId)
        ?.rows.find((item) => item.rowId === row.rowId);
      assert.equal(overriddenRow?.columns.overrideCents, 190_000);

      const dollarOverride = await postWorkstation(server.url, '/api/govform/override', {
        workpaperId: wp.workpaperId,
        rowId: row.rowId,
        overrideDollars: 1_850,
        reasonMemo: 'Rounded broker statement to whole dollars',
      });
      assert.equal(dollarOverride.adjustments.at(-1)?.actor, 'Staff Preparer');
      assert.equal(dollarOverride.adjustments.at(-1)?.seat, 'staff');
      assert.equal(dollarOverride.adjustments.at(-1)?.newCents, 185_000);

      const added = await postWorkstation(server.url, '/api/govform/row', {
        action: 'add',
        workpaperId: wp.workpaperId,
        rowId: 'manual-div-1',
        label: 'Manual dividend row',
        actor: 'Jordan Hale CPA',
        seat: 'senior',
      });
      const addedWp = added.workpapers.find((item) => item.workpaperId === wp.workpaperId);
      assert.ok(addedWp?.rows.some((item) => item.rowId === 'manual-div-1'));

      const addedDefault = await postWorkstation(server.url, '/api/govform/row', {
        action: 'add',
        workpaperId: wp.workpaperId,
      });
      assert.ok(addedDefault.workpapers
        .find((item) => item.workpaperId === wp.workpaperId)
        ?.rows.some((item) => item.rowId.startsWith('manual-')));
      assert.equal(addedDefault.audit.at(-1)?.actor, 'Staff Preparer');

      const archived = await postWorkstation(server.url, '/api/govform/row', {
        action: 'archive',
        workpaperId: wp.workpaperId,
        rowId: 'manual-div-1',
        actor: 'Jordan Hale CPA',
        seat: 'senior',
      });
      assert.ok(archived.workpapers.find((item) => item.workpaperId === wp.workpaperId)?.rows.some((item) => item.rowId === 'manual-div-1' && item.status === 'archived'));

      const autoRow = wp.rows.find((item) => item.origin === 'auto_flow' && item.rowId !== row.rowId) ?? row;
      const deleted = await postJson(server.url, '/api/govform/row', {
        action: 'delete',
        workpaperId: wp.workpaperId,
        rowId: autoRow.rowId,
        actor: 'Jordan Hale CPA',
        seat: 'senior',
      });
      assert.equal(deleted.status, 200);

      const badAction = await postJson(server.url, '/api/govform/row', { action: 'rename', workpaperId: wp.workpaperId });
      assert.equal(badAction.status, 400);

      const tokens = await (await postJson(server.url, '/api/govform/tokenize', {
        text: SAMPLE_TALENT_STATEMENT,
        sourceKind: 'talent',
      })).json() as { tokens: string[] };
      const idx = tokens.tokens.findIndex((token) => token.includes('12,400'));
      assert.ok(idx >= 0);

      const defaultTokens = await (await postJson(server.url, '/api/govform/tokenize', {
        text: SAMPLE_TALENT_STATEMENT,
      })).json() as { sourceKind: string };
      assert.equal(defaultTokens.sourceKind, 'custom');

      const csvTokens = await (await postJson(server.url, '/api/govform/tokenize', {
        text: 'payer,amount\nCrescent,$12400.00',
        sourceKind: 'csv',
      })).json() as { tokens: string[] };
      assert.ok(csvTokens.tokens.includes('$12400.00'));

      const oversized = await postJson(server.url, '/api/govform/tokenize', { text: 'x'.repeat(200_001) });
      assert.equal(oversized.status, 400);

      const mapped = await (await postJson(server.url, '/api/govform/map', {
        tokens: tokens.tokens,
        tokenIndex: idx,
        taxField: 'scheduleC.grossReceiptsCents',
        fieldId: 'gross',
      })).json() as { mapping: { amountCents: number } };
      assert.equal(mapped.mapping.amountCents, 1_240_000);

      const defaultMap = await (await postJson(server.url, '/api/govform/map', {
        tokens: tokens.tokens,
        tokenIndex: idx,
        taxField: 'scheduleC.grossReceiptsCents',
      })).json() as { mapping: { fieldId: string } };
      assert.equal(defaultMap.mapping.fieldId, 'map');

      const badIndex = await postJson(server.url, '/api/govform/map', {
        tokens: tokens.tokens,
        tokenIndex: 9_999,
        taxField: 'scheduleC.grossReceiptsCents',
      });
      assert.equal(badIndex.status, 400);

      const missingTaxField = await postJson(server.url, '/api/govform/map', {
        tokens: tokens.tokens,
        tokenIndex: idx,
      });
      assert.equal(missingTaxField.status, 400);

      const nonArrayTokens = await postJson(server.url, '/api/govform/map', {
        tokens: 'not-an-array',
        tokenIndex: 0,
        taxField: 'scheduleC.grossReceiptsCents',
      });
      assert.equal(nonArrayTokens.status, 400);

      const templated = await postWorkstation(server.url, '/api/govform/template', {
        templateId: 'payer-crescent',
        payerName: 'Crescent Talent LLC',
        statementKind: 'talent',
        mappings: [mapped.mapping],
      });
      assert.equal(templated.payerTemplates[0]?.payerName, 'Crescent Talent LLC');

      const defaultTemplate = await postJson(server.url, '/api/govform/template', {
        payerName: 'Crescent Talent LLC',
        mappings: [mapped.mapping],
      });
      assert.equal(defaultTemplate.status, 200);
      const defaultTemplateBody = await defaultTemplate.json() as WorkstationJson;
      assert.ok(defaultTemplateBody.payerTemplates.some((item) => item.templateId === 'payer-template'));

      const emptyTemplate = await postJson(server.url, '/api/govform/template', {
        templateId: 'payer-empty',
        payerName: 'Crescent Talent LLC',
        mappings: [],
      });
      assert.equal(emptyTemplate.status, 400);

      const unnamedTemplate = await postJson(server.url, '/api/govform/template', {
        templateId: 'payer-unnamed',
        mappings: [mapped.mapping],
      });
      assert.equal(unnamedTemplate.status, 400);

      const xlsx = await postJson(server.url, '/api/govform/export-xlsx', {});
      assert.equal(xlsx.status, 200);
      assert.equal(xlsx.headers.get('content-type'), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      assert.ok((xlsx.headers.get('content-disposition') ?? '').includes('sovereign-workpaper-binder.xlsx'));
      assert.ok((await xlsx.arrayBuffer()).byteLength > 100);

      const pyOff = await postWorkstation(server.url, '/api/govform/py-toggle', { showPyColumn: false });
      assert.equal(pyOff.showPyColumn, false);
      const pyOn = await postWorkstation(server.url, '/api/govform/py-toggle', {});
      assert.equal(pyOn.showPyColumn, true);

      const popWp = await (await fetch(`${server.url}/gov/popout?view=workpaper`)).text();
      const popSrc = await (await fetch(`${server.url}/gov/popout?view=source`)).text();
      const popForm = await (await fetch(`${server.url}/gov/popout?view=other`)).text();
      assert.ok(popWp.includes('Glass-Box Workpaper'));
      assert.ok(popSrc.includes('Source Document'));
      assert.ok(popForm.includes('Government Form'));
      assert.ok(popForm.includes('.gov-shell'));
      assert.ok(popForm.includes('govform-ready'));
      assert.ok(popForm.includes('Waiting for the active workstation'));
      assert.ok(!popForm.includes('U.S. Individual Income Tax Return'));
      assert.ok(!popForm.includes('/api/govform/workstation'));
    } finally {
      await server.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
