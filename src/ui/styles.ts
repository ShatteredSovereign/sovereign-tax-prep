/**
 * Flagship CSS for Sovereign Tax Prep (Dark Obsidian default + Crisp Paper-Light).
 * Uses tabular-nums for all dollar, date, and count columns.
 */
import { SOVEREIGN_DARK_TOKENS, SOVEREIGN_LIGHT_TOKENS } from './brand.ts';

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
.topbar{position:sticky;top:0;z-index:20;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 22px;background:var(--bg-nav);border-bottom:1px solid var(--border)}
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

/** Government Form workstation CSS: split-pane, PY column, cross-foot grid, 1116 table. */
const GOVERNMENT_FORM_CSS = `
.gov-shell{display:grid;grid-template-columns:minmax(0,1.4fr) minmax(280px,1fr);gap:12px}
@media(max-width:980px){.gov-shell{grid-template-columns:1fr}}
.gov-form-paper{background:#f7f4ea;color:#16141f;border:1px solid #b9ac8f;border-radius:8px;padding:14px}
[data-theme="dark"] .gov-form-paper{background:#f4f0e4}
.gov-form-paper h3{margin:0 0 8px;font-size:15px;letter-spacing:.02em}
.gov-head,.gov-box{display:grid;grid-template-columns:3.5rem minmax(0,1fr) 8.5rem 8.5rem 6.5rem;gap:6px;align-items:center;padding:6px 4px;border-bottom:1px solid #d9d0bb}
.gov-nopy .gov-head,.gov-nopy .gov-box,.gov-head.gov-nopy,.gov-box.gov-nopy{grid-template-columns:3.5rem minmax(0,1fr) 8.5rem 6.5rem}
.gov-head.gov-cmp,.gov-box.gov-cmp{grid-template-columns:5.5rem minmax(0,1fr) 8.5rem 6.5rem}
.gov-head.gov-pop,.gov-box.gov-pop{grid-template-columns:5.5rem minmax(0,1fr) 8.5rem 8.5rem 6.5rem}
#gf-1116,#gf-los{overflow-x:auto}
.gov-head{font-size:10px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:#5c5648;cursor:default;border-bottom:1px solid #b9ac8f}
.gov-box{cursor:pointer}
.gov-box:hover{background:#efe6cc}
.gov-box .py-col,.gov-box .amt,.gov-head .num{color:inherit;font-weight:700;text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
.gov-box .py-col,.gov-head .py-col{color:#1d4ed8}
.gov-flag{font-size:10px;font-weight:700;padding:1px 6px;border-radius:999px;border:1px solid #c23442;color:#c23442;white-space:nowrap}
.gov-box .gov-flag-slot,.gov-head .gov-flag-slot{min-width:0}
.wp-grid,.f1116-table,#gf-los table{width:100%;border-collapse:collapse;font-size:12px}
.wp-grid th,.wp-grid td{border:1px solid var(--border);padding:5px 6px}
.wp-grid .muted{color:var(--ink-muted);font-style:italic}
.wp-grid .ovr-blank{color:var(--ink-muted);background:transparent}
.wp-grid .ovr-set{background:var(--amber-soft);color:var(--amber);font-weight:700}
.wp-grid th.num,.wp-grid td.num,.f1116-table th.num,.f1116-table td.num,#gf-los th.num,#gf-los td.num{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
.wp-grid th.src,.wp-grid td.src{text-align:center}
.gov-split{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.gov-compare{display:grid;grid-template-columns:1fr 1fr;gap:10px;max-height:520px;overflow:auto}
.f1116-table td,.f1116-table th{font-size:11px}
.map-token{display:inline-block;margin:2px;padding:2px 6px;border:1px dashed var(--border-strong);border-radius:6px;cursor:pointer}
.map-token.mapped{border-color:var(--accent);color:var(--accent)}
`;

/** Render the full stylesheet with Dark Obsidian default and Paper-Light toggle. */
export function renderStylesheet(): string {
  return `:root,[data-theme="dark"]{${themeVars(SOVEREIGN_DARK_TOKENS)}}[data-theme="light"]{${themeVars(SOVEREIGN_LIGHT_TOKENS)}}${LAYOUT_CSS}${GOVERNMENT_FORM_CSS}`;
}
