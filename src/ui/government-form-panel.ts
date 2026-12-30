/**
 * Government Form workstation HTML: CPA shell, IRS paper sheets, and drill-down drawer.
 */
import { renderIrsForm1040Html } from './irs-form-1040-html.ts';
import { renderIrsScheduleSheetsHtml, renderIrsSupportViewsHtml } from './irs-form-html.ts';
import { renderIrsBusinessAndInvestmentHtml } from './irs-form-business-html.ts';
import { individualK1Workpaper } from './individual-k1.ts';
import { yearComparisonPane, yearControls } from './comparison-client.ts';
import { officerWorkpaper } from './officer-client.ts';

function navItem(id: string, label: string, returns: string): string {
  return `<button type="button" class="gov-nav-item" data-form="${id}" data-returns="${returns}"><span class="gov-nav-dot empty" data-dot="${id}"></span>${label}</button>`;
}

function navReturns(): string {
  return [
    '<div class="gov-nav-group">',
    navItem('1040', 'Form 1040', '1040'),
    navItem('f1120s', 'Form 1120-S', '1120-S'),
    navItem('f1065', 'Form 1065', '1065'),
    '</div>',
  ].join('');
}

function navSchedules(): string {
  return [
    '<div class="gov-nav-group"><button type="button" class="gov-nav-label" data-group="schedules">Schedules</button>',
    ...['1', '2', '3', 'A', 'B', 'C', 'D', 'E', 'F', 'SE'].map(code => navItem('sch' + code, 'Schedule ' + code, '1040')),
    navItem('f1120sK', 'Schedule K', '1120-S'),
    navItem('f1120sL', 'Schedule L', '1120-S'),
    navItem('f1120sM1', 'Schedule M-1', '1120-S'),
    navItem('f1120sM2', 'Schedule M-2', '1120-S'),
    navItem('f1120sK1', 'Schedule K-1', '1120-S'),
    navItem('f1065K', 'Schedule K', '1065'),
    navItem('f1065L', 'Schedule L', '1065'),
    navItem('f1065M1', 'Schedule M-1', '1065'),
    navItem('f1065M2', 'Schedule M-2', '1065'),
    navItem('f1065K1', 'Schedule K-1', '1065'),
    '</div>',
  ].join('');
}

function navForms(): string {
  return [
    '<div class="gov-nav-group"><button type="button" class="gov-nav-label" data-group="forms">Forms</button>',
    navItem('f1116', 'Form 1116', '1040'),
    navItem('f4562', 'Form 4562', '1040 1120-S 1065'),
    navItem('f4797', 'Form 4797', '1040 1120-S 1065'),
    navItem('f6251', 'Form 6251', '1040'),
    navItem('f8582', 'Form 8582', '1040'),
    navItem('f8949', 'Form 8949', '1040'),
    navItem('f8959', 'Form 8959', '1040'),
    navItem('f8960', 'Form 8960', '1040'),
    navItem('f8995A', 'Form 8995-A', '1040'),
    navItem('f6781', 'Form 6781', '1040'),
    navItem('f7203', 'Form 7203', '1120-S'),
    navItem('f1125e', 'Form 1125-E', '1120-S'),
    navItem('partnerBasis', 'Partner Outside Basis', '1065'),
    '</div>',
  ].join('');
}

function navSupport(): string {
  return [
    '<div class="gov-nav-group"><button type="button" class="gov-nav-label" data-group="support">Supporting Input / Statements</button>',
    navItem('wp-identity', 'Identity', '1040 1120-S 1065 1120'),
    navItem('wp-w2', 'W-2 / wages', '1040'),
    navItem('wp-scha', 'Schedule A workpaper', '1040'),
    navItem('wp-schc', 'Schedule C workpaper', '1040'),
    navItem('wp-sche', 'Schedule E workpaper', '1040'),
    navItem('wp-k1', 'Schedule K-1 received', '1040'),
    navItem('wp-4562', 'Form 4562 assets', '1040 1120-S 1065'),
    navItem('wp-4797', 'Form 4797 sales', '1040 1120-S 1065'),
    navItem('wp-invest', 'Brokerage / crypto', '1040'),
    navItem('wp-8582', 'Form 8582 inputs', '1040'),
    navItem('wp-biz', 'Business amounts', '1120-S 1065 1120'),
    navItem('wp-schl', 'Schedule L workpaper', '1120-S 1065 1120'),
    navItem('wp-owner', 'Owners and basis', '1120-S 1065'),
    navItem('wp-officers', 'Officer compensation', '1120-S'),
    navItem('wp-takeover', 'Prior-year takeover', '1040 1120-S 1065 1120'),
    navItem('wp-tieout', 'Internal checks', '1040 1120-S 1065 1120'),
    navItem('los', 'Oil &amp; Gas LOS', '1040'),
    navItem('statements', 'Non-Standard Statements', '1040'),
    navItem('cpa-queue', 'CPA Review Queue', '1040 1120-S 1065 1120'),
    '</div>',
  ].join('');
}

function formNavigator(): string {
  return [
    '<nav id="gf-nav" class="gov-nav" aria-label="Return forms">',
    '<input id="gf-nav-expand" class="gov-nav-expand" type="checkbox" aria-label="Show all forms and schedules" />',
    '<label for="gf-nav-expand" class="gov-nav-toggle"><span>Choose form or schedule ▾</span></label>',
    '<h2>Return Forms</h2>',
    navReturns(),
    navSchedules(),
    navForms(),
    navSupport(),
    '</nav>',
  ].join('');
}

function toolbar(): string {
  return [
    '<div class="gov-toolbar">',
    '<div class="gov-title" id="gf-form-title">Form 1040</div>',
    yearControls(),
    '<button id="gf-split-btn" type="button" class="btn-sm">Split Pane</button>',
    '<button id="gf-popout-form" type="button" class="btn-sm">Pop-out Form</button>',
    '<button id="gf-popout-wp" type="button" class="btn-sm">Pop-out Workpaper</button>',
    '<button id="gf-popout-src" type="button" class="btn-sm">Pop-out Source</button>',
    '<button id="gf-export-xlsx" type="button" class="btn-accent btn-sm">Export Workpaper Binder (.xlsx)</button>',
    '<span id="gf-action-status" role="alert"></span><span id="gf-review-badge" class="pill">Override review: clear</span>',
    '<select id="gf-form" class="hidden" aria-label="Government form"></select>',
    '</div>',
  ].join('');
}

/** Render the Government Form workstation panel. */
export function renderGovernmentFormPanelHtml(): string {
  return [
    '<section id="panel-govform" class="hidden">',
    '<div class="card" style="padding:10px;">',
    '<div class="item-head"><div><h2 style="margin:0;">Government Form Workstation</h2>',
    '<div class="mono">Work directly on the IRS form · Double-click a box to drill down · No interview forms</div></div></div>',
    toolbar(),
    '<div id="gf-opening-warning" role="alert"></div>',
    '<div id="gf-shell" class="gov-shell gov-drawer-closed">',
    formNavigator(),
    '<div id="gf-form-pane" class="gov-desk">',
    '<div id="gf-periods" class="gf-periods"></div>',
    '<div id="gf-boxes">',
    renderIrsForm1040Html(),
    renderIrsScheduleSheetsHtml(),
    renderIrsSupportViewsHtml(),
    individualK1Workpaper(),
    officerWorkpaper(),
    renderIrsBusinessAndInvestmentHtml(),
    '</div></div>',
    '<aside id="gf-detail-pane" class="gov-drawer hidden"><h2 id="gf-detail-title">Glass-Box Workpaper</h2>',
    '<div id="gf-detail" class="mono">Double-click a government-form box to drill down.</div></aside>',
    '</div>',
    yearComparisonPane(),
    '</div></section>',
  ].join('');
}
