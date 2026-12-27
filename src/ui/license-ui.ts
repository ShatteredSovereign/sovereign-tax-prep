/**
 * License runtime and Flagship HTML status for the local Web UI.
 */
import { resolveLicensePublicKey } from '../support/license-public-key.ts';
import { getActiveLicenseStatus } from '../support/license-store.ts';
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

/** Renders the Flagship HTML with live license status and the CSRF token. */
export function renderUiHome(dataDir: string, runtime: UiRuntime): string {
  return renderWebUiHtml(
    buildWorkspaceSnapshot(dataDir),
    buildWhatsNewView(dataDir),
    { status: getActiveLicenseStatus(dataDir, runtime.licensePublicKey), csrf: runtime.csrfToken },
  );
}
