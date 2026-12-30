/**
 * Sovereign Flagship Design System: 4-pointed Crown SVG emblem,
 * Dark Obsidian & Crisp Paper-Light tokens, HTML escaping, and tutorial steps.
 */

const DEFAULT_EMBLEM_SIZE = 28;
const MIN_EMBLEM_SIZE = 16;
const MAX_EMBLEM_SIZE = 128;

/** Dark Obsidian flagship color tokens (matches infinitesystems.org & sovereign-tax-research). */
export const SOVEREIGN_DARK_TOKENS = {
  bgCanvas: '#0C0C10',
  bgSurface: '#13131A',
  bgSubtle: '#1B1626',
  bgNav: '#09090D',
  border: '#241B35',
  borderStrong: '#3B2667',
  inkPrimary: '#F3F1F8',
  inkSecondary: '#CFC9DC',
  inkMuted: '#948CA8',
  accent: '#C9A24B',
  gold: '#D4AF37',
  emerald: '#2E9E6B',
  emeraldSoft: '#102B20',
  amber: '#E5A93B',
  amberSoft: '#2E220D',
  danger: '#E0525E',
  dangerSoft: '#2E1218',
} as const;

/** Crisp Paper-Light flagship color tokens. */
export const SOVEREIGN_LIGHT_TOKENS = {
  bgCanvas: '#F6F5F1',
  bgSurface: '#FFFFFF',
  bgSubtle: '#EFECE4',
  bgNav: '#FAF9F6',
  border: '#DFD9CB',
  borderStrong: '#B9AC8F',
  inkPrimary: '#16141F',
  inkSecondary: '#3C374C',
  inkMuted: '#6D667F',
  accent: '#8C6718',
  gold: '#A37B20',
  emerald: '#157A4B',
  emeraldSoft: '#E3F5EC',
  amber: '#9A6208',
  amberSoft: '#FEF3D7',
  danger: '#C23442',
  dangerSoft: '#FDE8EA',
} as const;

/** One step in the replayable interactive onboarding walkthrough. */
export interface TaxPrepTutorialStep {
  readonly id: string;
  readonly targetId: string;
  readonly title: string;
  readonly body: string;
}

/** Built-in replayable onboarding tutorial steps for Sovereign Tax Prep. */
export const TAX_PREP_TUTORIAL_STEPS: readonly TaxPrepTutorialStep[] = [
  {
    id: 'deadline-board',
    targetId: 'panel-deadlines',
    title: '1. Busy-Season Deadline & Risk Board',
    body: 'Track every 1040, 1120-S, 1065, 1120, 1041, and Louisiana IT-540/IT-540B return across Overdue, Due-Soon, and On-Track buckets. Filter by return type, workflow stage, or signing partner.',
  },
  {
    id: 'missing-docs',
    targetId: 'missing-docs-strip',
    title: '2. Missing-Docs Blocker Badges',
    body: 'Each row surfaces exact missing-document blockers (W-2, 1099-NEC, K-1, Bank Statements) and feeds the Partner Review Queue so incomplete returns never stall silently.',
  },
  {
    id: 'extension-drafts',
    targetId: 'panel-deadlines',
    title: '3. Extension drafts (4868 / 7004 / LA R-2868)',
    body: 'Select an engagement, enter the estimated tax and payments, and review the balance and due dates. Saving a draft leaves the original deadline in place. Record a filed extension separately.',
  },
  {
    id: 'esign-preflight',
    targetId: 'panel-esign',
    title: '4. Form 8879 & Engagement E-Sign Preflight',
    body: 'Compare the current document with the saved original and check which signers still need to review it. Local signature records require a separate check of filing authorization.',
  },
  {
    id: 'quick-jump',
    targetId: 'cmd-open',
    title: '5. Ctrl+K Quick Jump & Theme Toggle',
    body: 'Press Ctrl+K (or Cmd+K) anywhere to jump across clients, e-sign packets, and views. Switch between Dark Obsidian and Crisp Paper-Light anytime — your choice persists locally.',
  },
];

/** Escape untrusted text for safe insertion into HTML text nodes and attributes. */
export function escapeHtml(raw: string): string {
  return raw
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/** Render the original 4-pointed Sovereign Crown inline SVG emblem. */
export function renderSovereignEmblemSvg(size = DEFAULT_EMBLEM_SIZE): string {
  const clamped = Number.isFinite(size)
    ? Math.max(MIN_EMBLEM_SIZE, Math.min(MAX_EMBLEM_SIZE, Math.round(size)))
    : DEFAULT_EMBLEM_SIZE;
  const s = String(clamped);
  return [
    `<svg class="sov-emblem" width="${s}" height="${s}" viewBox="0 0 32 32" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">`,
    '<rect x="2" y="2" width="28" height="28" rx="6" fill="#13131A" stroke="#3B2667" stroke-width="1.5"/>',
    '<path d="M8.4 21.2L6.5 13.4L10.4 17.2L13.3 10.2L16 15.8L18.7 10.2L21.6 17.2L25.5 13.4L23.6 21.2H8.4Z" fill="#C9A24B"/>',
    '<circle cx="6.5" cy="12.4" r="1.1" fill="#D4AF37"/>',
    '<circle cx="13.3" cy="9.2" r="1.15" fill="#D4AF37"/>',
    '<circle cx="18.7" cy="9.2" r="1.15" fill="#D4AF37"/>',
    '<circle cx="25.5" cy="12.4" r="1.1" fill="#D4AF37"/>',
    '<path d="M16 5.6L17.05 8.1A1.1 1.1 0 1 1 14.95 8.1Z" fill="#D4AF37"/>',
    '<rect x="8.4" y="22.1" width="15.2" height="3.1" rx="0.9" fill="#C9A24B" stroke="#D4AF37" stroke-width="0.6"/>',
    '<circle cx="12" cy="23.65" r="0.85" fill="#D4AF37"/>',
    '<circle cx="16" cy="23.65" r="0.85" fill="#D4AF37"/>',
    '<circle cx="20" cy="23.65" r="0.85" fill="#D4AF37"/>',
    '</svg>',
  ].join('');
}
