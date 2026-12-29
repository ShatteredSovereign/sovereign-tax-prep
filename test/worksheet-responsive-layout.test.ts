import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { renderWorksheetsPanelHtml } from '../src/ui/worksheet-panel.ts';
import { renderStylesheet } from '../src/ui/styles.ts';

describe('responsive calculation worksheet table', () => {
  it('keeps numeric cells right-aligned inside a keyboard-accessible scroll region', () => {
    const html = renderWorksheetsPanelHtml();
    assert.match(html, /<div class="ws-table-scroll" role="region" aria-label="Calculated return lines" tabindex="0">\s*<table class="ws-lines-table">/);
    const table = html.slice(html.indexOf('<table class="ws-lines-table">'), html.indexOf('</table>', html.indexOf('<table class="ws-lines-table">')));
    assert.equal([...table.matchAll(/<col /g)].length, 6);
    assert.equal([...table.matchAll(/<th class="num">/g)].length, 3);
    assert.ok(html.includes('</table></div></div><div id="ws-detail-card"'));
    const css = renderStylesheet();
    assert.ok(css.includes('table-layout:fixed'));
    assert.ok(css.includes('.ws-table-scroll{width:100%;max-width:100%;overflow-x:auto;'));
    assert.ok(css.includes('.ws-lines-table th.num,.ws-lines-table td.num{text-align:right;'));
    const widths = [...css.matchAll(/\.ws-lines-table \.ws-col-[a-z]+\{width:(\d+)%\}/g)].map((m) => Number(m[1]));
    assert.equal(widths.length, 6);
    assert.equal(widths.reduce((a, b) => a + b, 0), 100);
  });
});
