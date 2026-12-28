/**
 * Government Form workstation CSS: split-pane, PY column, cross-foot grid, 1116 table.
 */
export const GOVERNMENT_FORM_CSS = `
.gov-shell{display:grid;grid-template-columns:minmax(0,1.4fr) minmax(280px,1fr);gap:12px}
@media(max-width:980px){.gov-shell{grid-template-columns:1fr}}
.gov-form-paper{background:#f7f4ea;color:#16141f;border:1px solid #b9ac8f;border-radius:8px;padding:14px}
[data-theme="dark"] .gov-form-paper{background:#f4f0e4}
.gov-form-paper h3{margin:0 0 8px;font-size:15px;letter-spacing:.02em}
.gov-box{display:grid;grid-template-columns:52px minmax(0,1fr) 88px 88px auto;gap:6px;align-items:center;padding:6px 4px;border-bottom:1px solid #d9d0bb;cursor:pointer}
.gov-box:hover{background:#efe6cc}
.gov-box .py-col{color:#1d4ed8;font-weight:700;font-variant-numeric:tabular-nums}
.gov-box .amt{font-variant-numeric:tabular-nums;text-align:right;font-weight:700}
.gov-flag{font-size:10px;font-weight:700;padding:1px 6px;border-radius:999px;border:1px solid #c23442;color:#c23442}
.wp-grid{width:100%;border-collapse:collapse;font-size:12px}
.wp-grid th,.wp-grid td{border:1px solid var(--border);padding:5px 6px}
.wp-grid .muted{color:var(--ink-muted);font-style:italic}
.wp-grid .ovr-blank{color:var(--ink-muted);background:transparent}
.wp-grid .ovr-set{background:var(--amber-soft);color:var(--amber);font-weight:700}
.gov-split{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.gov-compare{display:grid;grid-template-columns:1fr 1fr;gap:10px;max-height:520px;overflow:auto}
.f1116-table td,.f1116-table th{font-size:11px}
.map-token{display:inline-block;margin:2px;padding:2px 6px;border:1px dashed var(--border-strong);border-radius:6px;cursor:pointer}
.map-token.mapped{border-color:var(--accent);color:var(--accent)}
`;
