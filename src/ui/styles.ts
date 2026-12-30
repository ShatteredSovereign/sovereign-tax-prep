/**
 * Flagship CSS for Sovereign Tax Prep (Dark Obsidian default + Crisp Paper-Light).
 * Uses tabular-nums for all dollar, date, and count columns.
 */
import { SOVEREIGN_DARK_TOKENS, SOVEREIGN_LIGHT_TOKENS } from './brand.ts';
import { SCHEDULE_E_STYLES } from './schedule-e-client.ts';

function themeVars(t: typeof SOVEREIGN_DARK_TOKENS | typeof SOVEREIGN_LIGHT_TOKENS): string {
  return [
    `--bg-canvas:${t.bgCanvas};`,
    `--bg-surface:${t.bgSurface};`,
    `--bg-subtle:${t.bgSubtle};`,
    `--bg-nav:${t.bgNav};`,
    `--border:${t.border};`,
    `--border-strong:${t.borderStrong};`,
    `--ink-primary:${t.inkPrimary};`,
    `--ink-secondary:${t.inkSecondary};`,
    `--ink-muted:${t.inkMuted};`,
    `--accent:${t.accent};`,
    `--gold:${t.gold};`,
    `--emerald:${t.emerald};`,
    `--emerald-soft:${t.emeraldSoft};`,
    `--amber:${t.amber};`,
    `--amber-soft:${t.amberSoft};`,
    `--danger:${t.danger};`,
    `--danger-soft:${t.dangerSoft};`,
  ].join('');
}

const LAYOUT_CSS = `
*{box-sizing:border-box}
body{margin:0;background:var(--bg-canvas);color:var(--ink-primary);font:14px/1.5 -apple-system,BlinkMacSystemFont,'Segoe UI',Inter,Roboto,sans-serif;-webkit-font-smoothing:antialiased}
.num,.stat-val,td.num,.mono{font-variant-numeric:tabular-nums}
.mono{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px;color:var(--ink-muted)}
.topbar{position:relative;z-index:20;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px 12px;padding:8px 22px;background:var(--bg-nav);border-bottom:1px solid var(--border)}
.topbar .brand{min-width:0;flex:1 1 220px}
.topbar .actions{min-width:0;max-width:100%}
.brand{display:flex;align-items:center;gap:10px;font-weight:700;font-size:15px;letter-spacing:-0.01em}
.brand-sub{font-size:11px;font-weight:500;color:var(--ink-muted)}
.actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
button,.btn{cursor:pointer;border:1px solid var(--border-strong);background:var(--bg-subtle);color:var(--ink-primary);border-radius:8px;padding:6px 11px;font:600 12px/1.3 inherit;transition:border-color .15s,background .15s}
button:hover{border-color:var(--accent)}
.btn-accent{background:var(--accent);color:#0C0C10;border-color:var(--accent)}
.btn-accent:hover{filter:brightness(1.06)}
.btn-sm{padding:4px 8px;font-size:11px;border-radius:6px}
.kbd{display:inline-block;padding:1px 5px;border-radius:4px;border:1px solid var(--border-strong);background:var(--bg-surface);color:var(--ink-muted);font:600 10px/1.4 ui-monospace,monospace;margin-left:4px}
.shell{max-width:1360px;margin:0 auto;padding:18px 22px 48px}
.tabs{display:flex;gap:6px;margin-bottom:16px;border-bottom:1px solid var(--border);padding-bottom:10px;flex-wrap:wrap}
.tab{background:transparent;border:1px solid transparent;color:var(--ink-muted);padding:7px 13px;border-radius:8px}
.tab.active{background:var(--bg-subtle);border-color:var(--border-strong);color:var(--accent)}
.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px;margin-bottom:16px}
.stat{background:var(--bg-surface);border:1px solid var(--border);border-radius:10px;padding:12px 14px}
.stat-label{font-size:11px;text-transform:uppercase;letter-spacing:.05em;color:var(--ink-muted);font-weight:600}
.stat-val{font-size:22px;font-weight:700;margin-top:4px;color:var(--ink-primary)}
.stat-val.danger{color:var(--danger)}
.stat-val.amber{color:var(--amber)}
.stat-val.emerald{color:var(--emerald)}
.grid{display:grid;grid-template-columns:minmax(0,2.2fr) minmax(290px,1fr);gap:16px;align-items:start}
.grid>div,.grid>aside,.card{min-width:0;max-width:100%}
.card h2{flex-wrap:wrap}
#panel-deadlines{grid-template-columns:minmax(0,1fr)}
#panel-deadlines table{width:100%;table-layout:fixed;font-size:12px}
#panel-deadlines th,#panel-deadlines td{padding:8px 5px;text-align:left;vertical-align:top;white-space:normal;overflow-wrap:anywhere}
#panel-deadlines th:nth-child(1){width:20%}
#panel-deadlines th:nth-child(2){width:12%}
#panel-deadlines th:nth-child(3){width:12%}
#panel-deadlines th:nth-child(4){width:15%}
#panel-deadlines th:nth-child(5){width:14%}
#panel-deadlines th:nth-child(6){width:15%}
#panel-deadlines th:nth-child(7){width:12%}
#panel-deadlines .pill{max-width:100%;white-space:normal;overflow-wrap:anywhere;margin-right:2px}
#panel-deadlines button{max-width:100%;white-space:normal;padding:5px 6px}
#panel-deadlines .filters{display:grid;grid-template-columns:repeat(4,minmax(0,1fr))}
#panel-deadlines .filters select{width:100%;min-width:0}
@media(min-width:1500px){#panel-deadlines{grid-template-columns:minmax(0,3fr) minmax(290px,1fr)}}
@media(max-width:560px){#panel-deadlines .filters{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media(max-width:980px){.grid{grid-template-columns:1fr}}
.card{background:var(--bg-surface);border:1px solid var(--border);border-radius:12px;padding:16px;margin-bottom:16px}
.card h2{margin:0 0 10px;font-size:14px;font-weight:700;letter-spacing:-0.01em;display:flex;align-items:center;justify-content:space-between;gap:8px}
.filters{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:12px;align-items:center}
input,select,textarea{background:var(--bg-subtle);color:var(--ink-primary);border:1px solid var(--border);border-radius:8px;padding:7px 10px;font:13px/1.3 inherit}
input:focus,select:focus,textarea:focus{outline:none;border-color:var(--accent)}
table{width:100%;border-collapse:collapse;font-size:13px}
th{text-align:left;font-size:11px;text-transform:uppercase;letter-spacing:.04em;color:var(--ink-muted);padding:8px 8px;border-bottom:1px solid var(--border)}
td{padding:9px 8px;border-bottom:1px solid var(--border);vertical-align:top}
tr:last-child td{border-bottom:none}
.pill{display:inline-flex;align-items:center;gap:4px;padding:2px 8px;border-radius:999px;font-size:11px;font-weight:600;border:1px solid var(--border-strong);background:var(--bg-subtle);color:var(--ink-secondary);margin-right:4px;white-space:nowrap}
.pill-danger{background:var(--danger-soft);border-color:var(--danger);color:var(--danger)}
.pill-amber{background:var(--amber-soft);border-color:var(--amber);color:var(--amber)}
.pill-ok{background:var(--emerald-soft);border-color:var(--emerald);color:var(--emerald)}
.pill-gold{border-color:var(--accent);color:var(--accent)}
.item{padding:11px 12px;border:1px solid var(--border);border-radius:10px;background:var(--bg-subtle);margin-bottom:10px}
.item:last-child{margin-bottom:0}
.item-head{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:6px}
.notice{padding:10px 12px;border-radius:8px;border:1px solid var(--amber);background:var(--amber-soft);color:var(--amber);font-size:12px;font-weight:600;margin:10px 0}
.banner{padding:10px 14px;border-radius:10px;border:1px solid var(--border-strong);background:var(--bg-subtle);margin-bottom:14px;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
.hidden{display:none}
.modal-backdrop{position:fixed;inset:0;z-index:50;background:rgba(5,5,9,.72);display:none;align-items:center;justify-content:center;padding:18px}
.modal-backdrop.open{display:flex}
.modal{width:min(660px,100%);max-height:86vh;overflow:auto;background:var(--bg-surface);border:1px solid var(--border-strong);border-radius:14px;padding:18px;box-shadow:0 24px 64px rgba(0,0,0,.45)}
.modal h3{margin:0 0 8px;font-size:15px;color:var(--accent)}
.cmd-item{display:flex;justify-content:space-between;align-items:center;padding:8px 10px;border-radius:8px;border:1px solid var(--border);margin-top:6px;cursor:pointer;background:var(--bg-subtle)}
.cmd-item:hover{border-color:var(--accent)}
.tut-highlight{outline:2px solid var(--accent);outline-offset:4px;border-radius:12px}
.tut-footer{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:14px}
.form-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px;margin-bottom:12px}
.field{display:flex;flex-direction:column;gap:4px}
.field label{font-size:11px;color:var(--ink-muted);font-weight:600}
.override-cell{background:var(--amber-soft);color:var(--amber);font-weight:700}
.ws-layout{grid-template-columns:minmax(0,2.2fr) minmax(290px,1fr)}
.ws-layout>div,.ws-layout>aside{min-width:0}
.ws-lines-table{width:100%;table-layout:fixed;border-collapse:collapse;font-size:13px}
.ws-lines-table .ws-col-form{width:19%}
.ws-lines-table .ws-col-description{width:21%}
.ws-lines-table .ws-col-computed{width:16%}
.ws-lines-table .ws-col-override{width:15%}
.ws-lines-table .ws-col-final{width:16%}
.ws-lines-table .ws-col-review{width:13%}
.ws-lines-table th,.ws-lines-table td{padding:8px 6px;overflow-wrap:anywhere;vertical-align:top}
.ws-lines-table th.num,.ws-lines-table td.num{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
.ws-lines-table th.num{white-space:normal}
.ws-lines-table th:last-child,.ws-lines-table td:last-child{padding-left:12px}
.ws-table-scroll{width:100%;max-width:100%;overflow-x:auto;overflow-y:hidden;scrollbar-width:auto;scrollbar-color:#8793a5 transparent}
.ws-table-scroll:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.ws-scroll-hint{display:none}
@media screen and (max-width:1000px){
  #panel-worksheets > .card{padding:10px}
  .ws-layout{grid-template-columns:minmax(0,1fr);gap:0}
  .ws-layout .card h2{flex-wrap:wrap}
  .ws-lines-table{min-width:580px;font-size:12px}
  .ws-lines-table th,.ws-lines-table td{padding:7px 4px}
  .ws-lines-table .pill{padding:1px 2px}
}
@media screen and (max-width:679px){
  .ws-scroll-hint{display:block;margin:0 0 6px;color:var(--ink-secondary)}
}
#ws-detail-grid{width:100%;max-width:100%;overflow-x:auto}
#ws-detail-grid table{width:100%;table-layout:fixed;font-size:12px}
#ws-detail-grid th,#ws-detail-grid td{padding:7px 4px;overflow-wrap:anywhere;vertical-align:top}
#ws-detail-grid th:nth-child(1){width:9%}
#ws-detail-grid th:nth-child(2){width:17%}
#ws-detail-grid th:nth-child(3){width:17%}
#ws-detail-grid th:nth-child(4){width:15%}
#ws-detail-grid th:nth-child(5),#ws-detail-grid th:nth-child(6),#ws-detail-grid th:nth-child(7){width:14%}
#ws-detail-grid .num{text-align:right;font-variant-numeric:tabular-nums}
#ws-detail-grid button{max-width:100%;overflow-wrap:anywhere}
.ws-line-row{cursor:pointer}
.ws-line-row:hover{background:var(--bg-subtle)}
.ctx-menu{position:fixed;z-index:60;min-width:220px;background:var(--bg-surface);border:1px solid var(--border-strong);border-radius:10px;padding:6px;box-shadow:0 14px 36px rgba(0,0,0,.45);display:flex;flex-direction:column;gap:2px}
.ctx-item{text-align:left;border:none;background:transparent;padding:7px 10px;border-radius:6px;font-size:12px}
.ctx-item:hover:not(:disabled){background:var(--bg-subtle);color:var(--accent)}
.ctx-item:disabled{opacity:.42;cursor:not-allowed}
.ws-tooltip{position:fixed;z-index:55;max-width:320px;background:var(--bg-nav);border:1px solid var(--accent);border-radius:10px;padding:10px 12px;box-shadow:0 12px 28px rgba(0,0,0,.4);pointer-events:none;font-size:12px}
pre.out{background:var(--bg-nav);border:1px solid var(--border);border-radius:10px;padding:12px;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;font:12px/1.45 ui-monospace,monospace;max-height:360px}
.cmp-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px}
.cpa-summary-card{border:1px solid var(--border);border-radius:10px;padding:12px;background:var(--bg-subtle)}
.sum-row{display:flex;justify-content:space-between;gap:12px;padding:6px 0;border-bottom:1px solid var(--border)}
.sum-row:last-child{border-bottom:none}
.pkg-preview{margin-top:12px;border:1px solid var(--border);border-radius:10px;padding:12px;background:var(--bg-nav);max-height:640px;overflow:auto}
.pkg-preview .page-section{margin-bottom:18px;padding-bottom:12px;border-bottom:1px dashed var(--border)}
.pkg-preview .voucher-card{border:2px dashed var(--border-strong);padding:12px;border-radius:8px;margin-top:8px}
@media print{
  body.print-package-mode .topbar,body.print-package-mode .tabs,body.print-package-mode .stats,body.print-package-mode .banner,body.print-package-mode .actions,body.print-package-mode #whats-new-banner,body.print-package-mode .shell > :not(#panel-package){display:none !important}
  body.print-package-mode #panel-package{display:block !important;border:none;background:#fff;color:#111}
  body.print-package-mode .pkg-preview{max-height:none;overflow:visible;border:none;background:#fff;color:#111}
  body.print-package-mode .page-section{break-before:page;page-break-before:always}
  body.print-package-mode .page-section:first-of-type{break-before:auto;page-break-before:auto}
  body.print-package-mode .voucher-card{break-before:page;page-break-before:always}
}
`;

/** Government Form workstation CSS: IRS paper sheets, navigator, and workpaper grids. */
const GOVERNMENT_FORM_CSS = `
body.govform-open .shell{max-width:1760px}
body.govform-open .stats{display:none}
.gov-toolbar{display:flex;align-items:center;gap:6px;flex-wrap:wrap;overflow-x:visible;padding:8px 10px;background:#1a1c22;border:1px solid #2c3140;border-radius:8px;margin-bottom:10px}
.gov-toolbar .gov-title{font-weight:700;color:#f3f4f6;white-space:nowrap;margin-right:6px}
.gov-toolbar label,.gov-toolbar .pill,.gov-toolbar button{white-space:nowrap}
.gov-shell{display:grid;grid-template-columns:220px minmax(0,1fr) minmax(280px,340px);gap:10px;align-items:start;min-height:720px}
.gov-shell.gov-drawer-closed{grid-template-columns:220px minmax(0,1fr)}
.gov-shell.gov-split{grid-template-columns:220px minmax(0,1fr) minmax(0,1fr)}
@media(max-width:1100px){.gov-shell,.gov-shell.gov-drawer-closed,.gov-shell.gov-split{grid-template-columns:minmax(0,1fr);min-height:0;align-content:start}}
.gov-nav{background:#14161c;border:1px solid #2c3140;border-radius:8px;padding:8px 6px;max-height:none;overflow:visible;position:sticky;top:8px}
.gov-nav h2{margin:4px 8px 8px;font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:#9aa3b5}
.gov-nav-group{margin:0 0 8px}
.gov-nav-label{display:flex;align-items:center;justify-content:space-between;width:100%;background:transparent;border:none;color:#c5cddb;font-size:11px;font-weight:700;padding:4px 8px;text-align:left}
.gov-nav-item{display:flex;align-items:center;gap:6px;width:100%;background:transparent;border:none;color:#d7deea;font-size:12px;padding:4px 8px 4px 16px;text-align:left;border-radius:6px}
.gov-nav-item:hover,.gov-nav-item.active{background:#232836;color:#fff}
.gov-nav-dot{width:7px;height:7px;border-radius:50%;background:#3b82f6;flex:0 0 7px}
.gov-nav-dot.override{background:#f59e0b}
.gov-nav-dot.empty{background:transparent;border:1px solid #4b5568}
.gov-desk{background:#2b2d33;border-radius:8px;padding:16px 12px 28px;overflow:visible;max-height:none;min-width:0}
.irs-sheet{width:min(8.5in,100%);margin:0 auto 18px;background:#ffffff;color:#111111;font-family:Arial,"Helvetica Neue",Helvetica,sans-serif;border:1px solid #111111;box-shadow:0 10px 28px rgba(0,0,0,.45);padding:0.32in 0.34in 0.28in;position:relative}
.irs-sheet,.irs-sheet *{box-sizing:border-box}
.irs-rule{border:none;border-top:2px solid #111;margin:0 0 4px}
.irs-sheet th,.irs-sheet label,.irs-sheet .wp-grid th{color:#273345}
.irs-sheet th{text-transform:none;letter-spacing:normal}
.irs-rule-thin{border:none;border-top:1px solid #111;margin:4px 0}
.irs-mast{display:grid;grid-template-columns:118px minmax(0,1fr) 168px;gap:8px;align-items:start;padding-bottom:4px;border-bottom:2px solid #111}
.irs-form-kicker{font-size:11px;font-weight:700}
.irs-form-no{font-size:28px;font-weight:800;line-height:.95;letter-spacing:-.03em;white-space:nowrap}
.irs-dept{text-align:center;font-size:11px;line-height:1.25}
.irs-dept strong{display:block;font-size:15px;margin-top:2px}
.irs-year{font-size:28px;font-weight:800;text-align:right;line-height:1}
.irs-omb,.irs-use-only{font-size:9px;text-align:right;line-height:1.25}
.irs-status{display:flex;flex-wrap:wrap;gap:8px 12px;align-items:center;border:1px solid #111;padding:4px 6px;margin:6px 0;font-size:11px}
.irs-check{display:inline-flex;align-items:center;gap:4px}
.irs-box{width:11px;height:11px;border:1px solid #111;display:inline-flex;align-items:center;justify-content:center;font-size:10px;font-weight:800;background:#fff}
.irs-box.on{background:#111;color:#fff}
.irs-id{width:100%;border-collapse:collapse;margin:4px 0 6px}
.irs-id td{border:1px solid #111;padding:2px 5px 3px;vertical-align:top;font-size:10px}
.irs-id .cap{display:block;font-size:8px;color:#111;line-height:1.2}
.irs-id .val{display:block;min-height:14px;font-size:12px;font-weight:700}
.irs-q{font-size:10px;border:1px solid #111;padding:4px 6px;margin:4px 0}
.irs-deps{width:100%;border-collapse:collapse;margin:4px 0 8px;font-size:10px}
.irs-deps th,.irs-deps td{border:1px solid #111;padding:3px 4px;text-align:left}
.irs-income{display:grid;grid-template-columns:18px minmax(0,1fr);gap:4px;margin-top:4px}
.irs-vert{writing-mode:vertical-rl;transform:rotate(180deg);font-weight:800;font-size:12px;letter-spacing:.12em;text-align:center;border-right:1px solid #111;padding:4px 0}
.irs-line{display:grid;grid-template-columns:2.1rem minmax(0,1fr) 5.6rem 6.6rem;gap:4px;align-items:end;padding:1px 0;font-size:11px;line-height:1.25}
.irs-sheet.gov-nopy .irs-line,.irs-line.gov-nopy-line{grid-template-columns:2.1rem minmax(0,1fr) 6.6rem}
.irs-line .ln{font-weight:800;font-size:11px}
.irs-line .lbl{border-bottom:1px dotted #111;padding-bottom:1px}
.irs-line.emph .lbl,.irs-line.emph .ln{font-weight:800}
.irs-amt,.irs-py{display:block;min-height:16px;border:1px solid #111;background:#e7f1fb;text-align:right;font-variant-numeric:tabular-nums;font-weight:700;font-size:11px;padding:0 4px;white-space:nowrap;cursor:pointer}
.irs-py{background:#eef4ff;color:#1d4ed8}
.irs-sheet.gov-nopy .irs-py{display:none}
.irs-amt.override{background:#fff4d6}
.irs-line .irs-amt,.irs-line .irs-py{white-space:normal;overflow-wrap:anywhere;align-self:stretch}
.irs-line:hover .irs-amt{outline:1px solid #1d4ed8}
.irs-foot{display:flex;justify-content:space-between;gap:8px;font-size:8px;margin-top:8px;border-top:1px solid #111;padding-top:3px}
.irs-page-break{margin:10px auto;width:min(8.5in,100%);text-align:center;color:#d1d5db;font-size:11px;letter-spacing:.08em}
.irs-page2-head{display:flex;justify-content:space-between;font-size:11px;font-weight:700;border-bottom:2px solid #111;margin-bottom:6px;padding-bottom:3px}
.irs-sign{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px;border-top:2px solid #111;padding-top:6px;font-size:10px}
.irs-sign .box{border:1px solid #111;min-height:42px;padding:4px}
.irs-sec{font-size:11px;font-weight:800;margin:8px 0 3px;border-bottom:1px solid #111}
.irs-pair{display:grid;grid-template-columns:1fr 1fr;gap:8px;align-items:end;margin:1px 0}
.irs-pair .irs-line{grid-template-columns:2.1rem minmax(0,1fr) 4.4rem 5.2rem}
.irs-sheet.gov-nopy .irs-pair .irs-line,.irs-pair .irs-line.gov-nopy-line{grid-template-columns:2.1rem minmax(0,1fr) 5.2rem}
/* Give the right-hand paired lines the same prior-year and current-year column tracks as full-width lines. */
@media screen and (min-width:1001px){.irs-pair{grid-template-columns:2.1rem minmax(0,1fr) 4.4rem 5.2rem 4px 2.1rem minmax(0,1fr) 5.6rem 6.6rem;gap:4px}.irs-pair>.irs-line:first-child{grid-column:1 / span 4}.irs-pair>.irs-line:last-child{grid-column:6 / span 4}.irs-sheet.gov-nopy .irs-pair,.irs-pair:has(>.irs-line.gov-nopy-line:first-child):has(>.irs-line.gov-nopy-line:last-child){grid-template-columns:2.1rem minmax(0,1fr) 5.2rem 4px 2.1rem minmax(0,1fr) 6.6rem}.irs-sheet.gov-nopy .irs-pair>.irs-line:first-child,.irs-pair:has(>.irs-line.gov-nopy-line:first-child):has(>.irs-line.gov-nopy-line:last-child)>.irs-line:first-child{grid-column:1 / span 3}.irs-sheet.gov-nopy .irs-pair>.irs-line:last-child,.irs-pair:has(>.irs-line.gov-nopy-line:first-child):has(>.irs-line.gov-nopy-line:last-child)>.irs-line:last-child{grid-column:5 / span 3}.irs-pair>.irs-line,.irs-sheet.gov-nopy .irs-pair>.irs-line,.irs-pair>.irs-line.gov-nopy-line{grid-template-columns:subgrid}}
/* Keep paired-line descriptions readable and aligned with the other amount columns on narrow screens. */
@media screen and (max-width:1000px){.irs-pair{grid-template-columns:minmax(0,1fr);gap:1px}.irs-pair .irs-line{grid-template-columns:2.1rem minmax(0,1fr) 5.6rem 6.6rem}.irs-sheet.gov-nopy .irs-pair .irs-line,.irs-pair .irs-line.gov-nopy-line{grid-template-columns:2.1rem minmax(0,1fr) 6.6rem}}
.irs-year-span{font-size:8px;margin-top:4px;line-height:1.2}
.irs-std-note{font-size:9px;margin:2px 0 6px}
.gov-nav-group.collapsed .gov-nav-item{display:none}
.gov-drawer{background:#171920;border:1px solid #2c3140;border-radius:8px;padding:10px;max-height:none;overflow:visible;position:sticky;top:8px}
.gov-drawer h2{margin:0 0 8px;font-size:13px}
/* Stacked layouts must scroll the navigator and drawer away instead of covering the form. */
.gov-nav-expand,.gov-nav-toggle{display:none}
@media(max-width:1100px){.gov-nav{position:relative;top:auto;max-height:none;display:flex;flex-wrap:wrap;align-items:center;gap:2px 6px;position:relative}.gov-nav h2,.gov-nav-label{display:none}.gov-nav-group{display:contents}.gov-nav-item{width:auto;padding:4px 8px}.gov-nav-toggle{order:-1;display:inline-flex;align-items:center;margin-left:0;margin-right:8px;padding:4px 10px;border:1px solid #3b4d68;border-radius:6px;color:#e5edf8;font-size:12px;cursor:pointer}.gov-nav-expand{display:block;position:absolute;width:1px;height:1px;opacity:0;pointer-events:none}.gov-nav-expand:focus-visible+.gov-nav-toggle{outline:2px solid #8ab4f8}.gov-nav:not(:has(.gov-nav-expand:checked)) .gov-nav-item:not(.active){display:none}.gov-drawer{position:static;top:auto}}
.gov-form-paper{background:#ffffff;color:#111111}
.gov-shell.gov-comparing{display:none}
.gf-periods:not(:empty){padding:6px;background:#fff;color:#1e3a8a;font-size:12px;line-height:1.4}
.gov-drawer .sum-row strong{white-space:nowrap;font-variant-numeric:tabular-nums}
.gov-compare{max-width:100%;overflow-x:auto;background:var(--bg-surface);color:var(--ink-primary);padding:10px;border-radius:8px}
.gov-compare table{width:100%;border-collapse:collapse;font-size:13px}
.gov-compare caption{font-weight:700;text-align:left;padding:8px 0}
.gov-compare td,.gov-compare th{padding:6px;border-bottom:1px solid var(--border);text-align:left}
.gov-compare .num{font-variant-numeric:tabular-nums;text-align:right;white-space:nowrap}
.gov-compare th[scope="row"]{white-space:nowrap}
.gov-compare td.gf-prior{background:#eff6ff;color:#1e40af}
.gov-compare .gf-zero,.irs-line .gf-zero-line:after{display:block;padding:1px 4px;background:#fff3c8;color:#713f12;font-size:10px;font-weight:600}
.irs-line .gf-zero-line:after{content:"Dropped to zero"}
.gov-compare p{color:var(--ink-secondary)}
.gov-drawer{overflow-x:auto}
.gov-drawer,.gov-drawer .mono,.gov-drawer .rw-review,.gov-drawer label,.gov-drawer .wp-grid th{color:#e2e8f0}
[data-theme="light"] .btn-accent{color:white}
[data-theme="light"] .sov-license-billing{color:#25344a;border-color:#94a3b8}
[data-theme="light"] .sov-license-billing p{color:#334155}
[data-theme="light"] .sov-license-billing a,[data-theme="light"] .sov-license-billing a:visited{color:#174782 !important}
.wp-grid,.f1116-table,#gf-los table,#gf-1116 table{width:100%;border-collapse:collapse;font-size:12px}
.wp-grid th,.wp-grid td{border:1px solid var(--border);padding:5px 6px}
.gf-review-table{overflow:auto;max-width:100%}
.gf-work-editor{margin-top:10px;display:grid;gap:8px;min-width:0}
.gf-work-editor label{display:grid;gap:4px;min-width:0}
.gf-work-editor input,.gf-work-editor select{box-sizing:border-box;width:100%;min-width:0}
.gf-work-editor .form-grid{grid-template-columns:repeat(auto-fit,minmax(min(160px,100%),1fr))}
.gf-work-editor #gf-row-status{margin:0;color:#f8d577}
.gf-row-choice{white-space:normal;text-align:left;overflow-wrap:anywhere}
.gf-row-choice[aria-pressed=true]{outline:2px solid #92c5ff}
.wp-grid tr[data-status=prior]{color:#b4d5fc}
.wp-grid tr[data-status=deleted] td,.wp-grid tr[data-status=archived] td{color:#c1c5d2}
.wp-grid .muted{color:var(--ink-muted);font-style:italic}
.wp-grid .ovr-blank{color:var(--ink-muted);background:transparent}
.wp-grid .ovr-set{background:var(--amber-soft);color:var(--amber);font-weight:700}
.wp-grid th.num,.wp-grid td.num,.f1116-table th.num,.f1116-table td.num,#gf-los th.num,#gf-los td.num,.irs-amt,.irs-py{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
.wp-grid th.src,.wp-grid td.src{text-align:center}
.map-token{display:inline-block;margin:2px;padding:2px 6px;border:1px dashed var(--border-strong);border-radius:6px;cursor:pointer}
.map-token.mapped{border-color:var(--accent);color:var(--accent)}
.support-sheet{background:#fff;color:#111;padding:16px;border:1px solid #111;width:min(8.5in,100%);margin:0 auto}
.support-sheet .rw-help,.support-sheet p{color:#1f2937;font-size:13px;line-height:1.45}
.support-sheet label,.support-sheet .mono{color:#344054}
.support-sheet .form-grid{align-items:end}
.support-sheet .field{min-width:0}
.support-sheet input[type="file"],.support-sheet select{width:100%;min-width:0;max-width:100%;box-sizing:border-box}
.support-sheet input[inputmode="decimal"]{text-align:right;font-variant-numeric:tabular-nums}
.support-sheet h3{margin:0 0 6px;font-size:14px}
.rw-group{border:1px solid #cbd5e1;border-radius:8px;padding:10px;margin:10px 0;background:#f8fafc}
.support-sheet .rw-error[data-saved]{color:#08603d}
.rw-error{color:#9f1239;font-weight:700;margin-top:6px;min-height:1em}
.irs-amt.unsupported,.irs-py.unsupported{background:#f3f4f6;color:#6b7280;font-weight:600;font-size:9px}
.irs-l-head,.irs-l-line{display:grid;grid-template-columns:2.1rem minmax(0,1fr) 7.2rem 7.2rem;gap:4px;align-items:end}
.irs-l-head{font-size:10px;font-weight:800;margin:6px 0 2px}
.irs-l-head span:nth-child(3),.irs-l-head span:nth-child(4){text-align:right}
.irs-boy-eoy .irs-py{display:block !important}
.irs-8949-head,.irs-8949-row{display:grid;grid-template-columns:1.4fr .8fr .8fr .9fr .9fr .5fr .8fr .9fr;gap:4px;font-size:10px;border-bottom:1px solid #ddd;padding:2px 0}
.irs-8949-head{font-weight:800}
.irs-sales summary{cursor:pointer;padding:8px 0;border-bottom:1px solid #cbd5e1;font-size:12px}
.irs-sales summary strong{float:right;font-variant-numeric:tabular-nums}
.irs-8949-row,.irs-8949-head{grid-template-columns:minmax(46px,1fr) 53px 53px 72px 72px 25px 64px 72px;gap:3px}
.irs-8949-row span:first-child,.irs-8949-head span{overflow-wrap:anywhere}
.irs-8949-row span:nth-child(n+2),.rw-questions strong,.sum-row strong,#cr-tieout-table td.num{white-space:nowrap;font-variant-numeric:tabular-nums}
.irs-8949-head span:nth-child(n+4){text-align:right}
.rw-questions{color:#40280a;background:#fffbeb;border-left:3px solid #d97706;padding:10px;margin:10px 0}
.rw-questions h3,.rw-questions p,.rw-questions strong,.rw-questions span,.support-sheet .sum-row{color:inherit}
#cr-review-opening:not(:empty),#gf-opening-warning:not(:empty),#cr-opening-warning:not(:empty){color:#40280a;background:#fffbeb;border-left:3px solid #d97706;padding:12px;margin:10px 0}
#cr-review-opening button{margin:4px 8px 4px 0}
#rw-batch-result{white-space:pre-line;overflow-wrap:anywhere}
#rw-import-result th{color:#334155}
#rw-import-result details,.irs-sales{overflow-x:auto}
@media(max-width:800px){.irs-sheet{padding:14px 10px}.irs-8949-row,.irs-8949-head{font-size:9px}.gov-desk{padding:10px 4px}}

.irs-8949-row span:nth-child(n+4){text-align:right;font-variant-numeric:tabular-nums}
.sov-license-billing a{color:#9ec1ff !important}
.f1116-recon{margin-top:12px;background:#fff;color:#111;border:1px solid #111;padding:10px}
`;

/** Render the full stylesheet with Dark Obsidian default and Paper-Light toggle. */
export function renderStylesheet(): string {
  return `:root,[data-theme="dark"]{${themeVars(SOVEREIGN_DARK_TOKENS)}}[data-theme="light"]{${themeVars(SOVEREIGN_LIGHT_TOKENS)}}${LAYOUT_CSS}${GOVERNMENT_FORM_CSS}${SCHEDULE_E_STYLES}`;
}
