import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { renderStylesheet } from '../src/ui/styles.ts';

function rule(css: string, selector: string): string {
  const start = css.indexOf(selector + '{');
  assert.notEqual(start, -1, 'Missing CSS rule: ' + selector);
  const end = css.indexOf('}', start);
  return css.slice(start + selector.length + 1, end);
}

describe('responsive tax preparation layout', () => {
  const css = renderStylesheet();

  it('keeps all seven deadline-board columns within the card with consistent alignment', () => {
    assert.equal(rule(css, '#panel-deadlines'), 'grid-template-columns:minmax(0,1fr)');
    assert.ok(rule(css, '#panel-deadlines table').includes('table-layout:fixed'));
    const cells = rule(css, '#panel-deadlines th,#panel-deadlines td');
    assert.ok(cells.includes('text-align:left'));
    assert.ok(cells.includes('white-space:normal'));
    const widths = [...css.matchAll(/#panel-deadlines th:nth-child\((\d)\)\{width:(\d+)%\}/g)].map((m) => Number(m[2]));
    assert.equal(widths.length, 7);
    assert.equal(widths.reduce((a, b) => a + b, 0), 100);
  });

  it('wraps government-form controls and keeps the module header in normal flow', () => {
    const toolbar = rule(css, '.gov-toolbar');
    assert.ok(toolbar.includes('flex-wrap:wrap'));
    assert.ok(!toolbar.includes('overflow-x:auto'));
    assert.ok(rule(css, '.topbar').includes('position:relative'));
    assert.ok(!rule(css, '.topbar').includes('position:sticky'));
  });

  it('aligns the worksheet detail headers with their numeric cells', () => {
    assert.equal(rule(css, '#ws-detail-grid .num'), 'text-align:right;font-variant-numeric:tabular-nums');
    assert.ok(rule(css, '#ws-detail-grid table').includes('table-layout:fixed'));
  });
});
