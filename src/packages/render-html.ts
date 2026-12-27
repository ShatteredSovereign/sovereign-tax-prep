/**
 * Deterministic, one-click collated printable HTML Binder Renderer.
 * Zero external scripts/fonts. Dark Obsidian screen view + clean white @media print view
 * with exact @page margins, page breaks between sections/vouchers, and screen-only Print toolbar.
 */
import { escapeHtml } from './masking.ts';
import {
  renderAccountantHtmlSections,
  renderClientHtmlSections,
  renderGovernmentHtmlSections,
} from './render-sections.ts';
import type { AnyDeliveryPackage } from './types.ts';

const BINDER_CSS = `
  :root { color-scheme: dark; }
  @page { size: letter; margin: 0.65in; }
  body { font-family: system-ui, -apple-system, sans-serif; background: #0d1117; color: #e6edf3; margin: 24px; line-height: 1.45; }
  .print-toolbar { display: flex; justify-content: space-between; align-items: center; padding: 10px 14px; margin-bottom: 18px; background: #161b22; border: 1px solid #30363d; border-radius: 6px; }
  .print-btn { background: #d4af37; color: #0d1117; border: none; padding: 8px 16px; border-radius: 4px; font-weight: 700; cursor: pointer; font-size: 13px; }
  .print-meta { font-size: 12px; color: #8b949e; }
  h1 { font-size: 20px; border-bottom: 2px solid #d4af37; padding-bottom: 8px; color: #f0f6fc; }
  h2 { font-size: 16px; margin-top: 16px; color: #d4af37; border-bottom: 1px solid #30363d; padding-bottom: 4px; }
  table { width: 100%; border-collapse: collapse; margin-top: 8px; margin-bottom: 12px; font-size: 13px; }
  th, td { border: 1px solid #30363d; padding: 6px 8px; text-align: left; }
  th { background: #161b22; color: #f0f6fc; }
  .num { text-align: right; font-variant-numeric: tabular-nums; }
  .watermark { display: inline-block; padding: 4px 10px; border: 2px solid #d4af37; color: #d4af37; font-size: 12px; font-weight: 700; letter-spacing: 0.06em; margin-bottom: 12px; }
  .voucher-card { border: 2px dashed #8b949e; padding: 16px; border-radius: 6px; margin-top: 12px; }
  .sig-line { margin-top: 32px; padding-top: 12px; font-size: 13px; }
  .signoff { margin-top: 16px; font-weight: 600; }
  .page-section { margin-bottom: 24px; }
  @media print {
    :root { color-scheme: light; }
    body { background: #ffffff; color: #111111; margin: 0; }
    .print-toolbar { display: none !important; }
    h1, h2 { color: #111111; border-color: #222222; }
    th { background: #f2f2f2; color: #111111; }
    th, td { border-color: #bbbbbb; }
    .watermark { border-color: #333333; color: #333333; }
    .voucher-card { border-color: #333333; }
    .page-section { break-before: page; page-break-before: always; margin-bottom: 0; }
    .page-section:first-of-type { break-before: auto; page-break-before: auto; }
    .voucher-card { break-before: page; page-break-before: always; }
  }
`;

function getPackageTitle(pkg: AnyDeliveryPackage): string {
  if (pkg.packageType === 'client-delivery-package') {
    return `${pkg.taxYear} Client Delivery Package — ${pkg.transmittalLetter.taxpayerName}`;
  }
  if (pkg.packageType === 'accountant-copy-package') {
    return `${pkg.taxYear} Accountant Copy — ${pkg.clientPackage.transmittalLetter.taxpayerName}`;
  }
  return `${pkg.taxYear} Government Paper-Filing Return — ${pkg.taxpayerName}`;
}

function renderBodySections(pkg: AnyDeliveryPackage): string {
  if (pkg.packageType === 'client-delivery-package') return renderClientHtmlSections(pkg);
  if (pkg.packageType === 'accountant-copy-package') return renderAccountantHtmlSections(pkg);
  return renderGovernmentHtmlSections(pkg);
}

/** Render a pre-collated Client, Accountant, or Government Delivery Package as printable HTML. */
export function renderPackageHtml(pkg: AnyDeliveryPackage): string {
  const title = getPackageTitle(pkg);
  const watermarkBlock =
    pkg.watermark !== null ? `<div class="watermark">${escapeHtml(pkg.watermark)}</div>` : '';
  const body = renderBodySections(pkg);

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="sovereign-section-order" content="${escapeHtml(pkg.sectionOrder.join(','))}" />
<title>${escapeHtml(title)}</title>
<style>${BINDER_CSS}</style>
</head>
<body>
  <div class="print-toolbar">
    <span class="print-meta">Pre-Collated Print-Ready Binder &middot; ${pkg.sectionOrder.length} sections</span>
    <button type="button" class="print-btn" onclick="window.print()">Print / Save PDF</button>
  </div>
  ${watermarkBlock}
  <h1>${escapeHtml(title)}</h1>
  ${body}
</body>
</html>`;
}
