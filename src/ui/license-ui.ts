/**
 * License runtime and Flagship HTML status for the local Web UI.
 */
import { resolveLicensePublicKey } from '../support/license-public-key.ts';
import { getActiveLicenseStatus } from '../support/license-store.ts';
import { BUNDLED_TERMS_TEXT, checkTermsStatus } from '../compliance/terms.ts';
import { createCsrfToken } from './csrf.ts';
import { renderWebUiHtml } from './html.ts';
import { buildWhatsNewView } from './whats-new-panel.ts';
import { buildWorkspaceSnapshot } from './workspace-store.ts';

/** Per-server CSRF, origin, and license verification key. */
export interface UiRuntime {
  readonly csrfToken: string;
  readonly licensePublicKey: string | null;
  origin: string;
}

/** Creates CSRF and public-key runtime for one UI server process. */
export function createUiRuntime(licensePublicKey: string | null | undefined, envValue: string | undefined): UiRuntime {
  return {
    csrfToken: createCsrfToken(),
    licensePublicKey: licensePublicKey === undefined ? resolveLicensePublicKey(undefined, envValue) : licensePublicKey,
    origin: '',
  };
}

function hasCurrentAcceptance(dataDir: string): boolean {
  try {
    return checkTermsStatus(dataDir).accepted;
  } catch (error: unknown) {
    if (error instanceof SyntaxError) return false;
    throw error;
  }
}

/** Renders the Flagship HTML with live license status and the CSRF token. */
export function renderUiHome(dataDir: string, runtime: UiRuntime): string {
  return renderWebUiHtml(
    buildWorkspaceSnapshot(dataDir),
    buildWhatsNewView(dataDir),
    { status: getActiveLicenseStatus(dataDir, runtime.licensePublicKey), csrf: runtime.csrfToken },
    { accepted: hasCurrentAcceptance(dataDir), text: BUNDLED_TERMS_TEXT },
  );
}
