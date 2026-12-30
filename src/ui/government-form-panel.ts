/**
 * Government Form workstation HTML: CPA shell, IRS paper sheets, and drill-down drawer.
 */
import { renderIrsForm1040Html } from './irs-form-1040-html.ts';
import { renderIrsScheduleSheetsHtml, renderIrsSupportViewsHtml } from './irs-form-html.ts';
import { renderIrsBusinessAndInvestmentHtml } from './irs-form-business-html.ts';

function navItem(id: string, label: string): string {
  return `<button type="button" class="gov-nav-item" data-form="${id}"><span class="gov-nav-dot empty" data-dot="${id}"></span>${label}</button>`;
}

function formNavigator(): string {
  return [
    '<nav id="gf-nav" class="gov-nav" aria-label="Return forms">',
    '<input id="gf-nav-expand" class="gov-nav-expand" type="checkbox" aria-label="Show all forms and schedules" />',
    '<label for="gf-nav-expand" class="gov-nav-toggle"><span>Choose form or schedule ▾</span></label>',
    '<h2>Return Forms</h2>',
    '<div class="gov-nav-group">',
    navItem('1040', 'Form 1040'),
    navItem('f1120s', 'Form 1120-S'),
    navItem('f1065', 'Form 1065'),
    '</div>',
    '<div class="gov-nav-group"><button type="button" class="gov-nav-label" data-group="schedules">Schedules</button>',
    navItem('sch1', 'Schedule 1'),
    navItem('sch2', 'Schedule 2'),
    navItem('sch3', 'Schedule 3'),
    navItem('schA', 'Schedule A'),
    navItem('schB', 'Schedule B'),
    navItem('schC', 'Schedule C'),
    navItem('schD', 'Schedule D'),
    navItem('schE', 'Schedule E'),
    navItem('schF', 'Schedule F'),
    navItem('schSE', 'Schedule SE'),
    navItem('f1120sK', '1120-S Schedule K'),
    navItem('f1120sL', '1120-S Schedule L'),
    navItem('f1120sM2', 'Schedule M-2'),
    navItem('f1065K', '1065 Schedule K'),
    navItem('f1065L', '1065 Schedule L'),
    '</div>',
    '<div class="gov-nav-group"><button type="button" class="gov-nav-label" data-group="forms">Forms</button>',
    navItem('f1116', 'Form 1116'),
    navItem('f4562', 'Form 4562'),
    navItem('f4797', 'Form 4797'),
    navItem('f6251', 'Form 6251'),
    navItem('f8582', 'Form 8582'),
    navItem('f8949', 'Form 8949'),
    navItem('f8959', 'Form 8959'),
    navItem('f8960', 'Form 8960'),
    navItem('f8995A', 'Form 8995-A'),
    navItem('f6781', 'Form 6781'),
    navItem('f7203', 'Form 7203'),
    navItem('partnerBasis', 'Partner Outside Basis'),
    '</div>',
    '<div class="gov-nav-group"><button type="button" class="gov-nav-label" data-group="support">Supporting Input / Statements</button>',
    navItem('wp-identity', 'Identity'),
    navItem('wp-w2', 'W-2 / wages'),
    navItem('wp-schc', 'Schedule C workpaper'),
    navItem('wp-sche', 'Schedule E workpaper'),
    navItem('wp-4562', 'Form 4562 assets'),
    navItem('wp-4797', 'Form 4797 sales'),
    navItem('wp-invest', 'Brokerage / crypto'),
    navItem('wp-8582', 'Form 8582 inputs'),
    navItem('wp-biz', 'Business amounts'),
    navItem('wp-schl', 'Schedule L workpaper'),
    navItem('wp-owner', 'Owners and basis'),
    navItem('wp-takeover', 'Prior-year takeover'),
    navItem('wp-tieout', 'Internal checks'),
    navItem('los', 'Oil &amp; Gas LOS'),
    navItem('statements', 'Non-Standard Statements'),
    navItem('cpa-queue', 'CPA Review Queue'),
    '</div></nav>',
  ].join('');
}

function toolbar(): string {
  return [
    '<div class="gov-toolbar">',
    '<div class="gov-title" id="gf-form-title">Form 1040</div>',
    '<label class="mono" style="display:inline-flex;align-items:center;gap:5px;color:#d7deea;"><input id="gf-py-toggle" type="checkbox" checked /> PY Column</label>',
    '<button id="gf-compare-btn" type="button" class="btn-sm">Side-by-Side PY Compare</button>',
    '<button id="gf-split-btn" type="button" class="btn-sm">Split Pane</button>',
    '<button id="gf-popout-form" type="button" class="btn-sm">Pop-out Form</button>',
    '<button id="gf-popout-wp" type="button" class="btn-sm">Pop-out Workpaper</button>',
    '<button id="gf-popout-src" type="button" class="btn-sm">Pop-out Source</button>',
    '<button id="gf-export-xlsx" type="button" class="btn-accent btn-sm">Export Workpaper Binder (.xlsx)</button>',
    '<span id="gf-review-badge" class="pill">Override review: clear</span>',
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
    '<div id="gf-shell" class="gov-shell gov-drawer-closed">',
    formNavigator(),
    '<div id="gf-form-pane" class="gov-desk">',
    '<div id="gf-boxes">',
    renderIrsForm1040Html(),
    renderIrsScheduleSheetsHtml(),
    renderIrsSupportViewsHtml(),
    renderIrsBusinessAndInvestmentHtml(),
    '</div></div>',
    '<aside id="gf-detail-pane" class="gov-drawer hidden"><h2 id="gf-detail-title">Glass-Box Workpaper</h2>',
    '<div id="gf-detail" class="mono">Double-click a government-form box to drill down.</div></aside>',
    '</div>',
    '<div id="gf-compare" class="gov-compare hidden"></div>',
    '</div></section>',
  ].join('');
}
