/**
 * Sovereign Suite Bolt-In Module Contract (sovereign.module.v1).
 * Enables sovereign-tax-prep to run 100% standalone OR bolt seamlessly into
 * sovereign-accounting's Unified Suite Shell with shared company/taxpayer context.
 */
import { join } from 'node:path';
import { ensureSafeDir } from '../storage/fs-atomic.ts';

/** Constant `SOVEREIGN_MODULE_CONTRACT`. */
export const SOVEREIGN_MODULE_CONTRACT = 'sovereign.module.v1' as const;
/** Constant `TAX_PREP_CONTRACT_TAG`. */
export const TAX_PREP_CONTRACT_TAG = 'sovereign.tax-prep.v1' as const;
/** Constant `TAX_PREP_MODULE_ID`. */
export const TAX_PREP_MODULE_ID = 'tax-prep' as const;

/** Type `ContextSeatRole`. */
export type ContextSeatRole =
  | 'owner'
  | 'partner'
  | 'manager'
  | 'preparer'
  | 'reviewer'
  | 'bookkeeper'
  | 'read-only';

/** Type `SuiteContextState`. */
export interface SuiteContextState {
  readonly activeCompanyId: string | null;
  readonly activeCompanyName: string;
  readonly activeBooksPath: string | null;
  readonly taxYear: number;
  readonly activeSeatId: string | null;
  readonly activeSeatName: string;
  readonly activeSeatRole: ContextSeatRole;
  readonly updatedAt: string;
}

/** Type `SovereignModuleManifest`. */
export interface SovereignModuleManifest {
  readonly contract: typeof SOVEREIGN_MODULE_CONTRACT;
  readonly moduleContractTag: typeof TAX_PREP_CONTRACT_TAG;
  readonly id: typeof TAX_PREP_MODULE_ID;
  readonly name: string;
  readonly version: string;
  readonly description: string;
  readonly required: boolean;
  readonly defaultEnabled: boolean;
  readonly standaloneCapable: true;
  readonly navRoutes: readonly string[];
  readonly dataTables: readonly string[];
  readonly storageSubdir: 'tax-prep';
}

/** Constant `TAX_PREP_MODULE_MANIFEST`. */
export const TAX_PREP_MODULE_MANIFEST: SovereignModuleManifest = {
  contract: SOVEREIGN_MODULE_CONTRACT,
  moduleContractTag: TAX_PREP_CONTRACT_TAG,
  id: TAX_PREP_MODULE_ID,
  name: 'Sovereign Tax Prep',
  version: '0.2.1',
  description:
    'Standalone & bolted-in US federal (1040/1120-S/1065/1120) and 50-state tax preparation, Client/Accountant copies, Form 8879 e-sign, and Phase 1 IRS Software Developer MeF XML.',
  required: false,
  defaultEnabled: true,
  standaloneCapable: true,
  navRoutes: ['/tax-prep', '/tax-prep/federal', '/tax-prep/states', '/tax-prep/esign', '/tax-prep/mef'],
  dataTables: ['tax_returns', 'tax_esign_packets', 'tax_mef_envelopes', 'tax_attestations'],
  storageSubdir: 'tax-prep',
};

/** Build a standalone context when running without sovereign-accounting. */
export function createStandaloneContext(options: {
  readonly companyName: string;
  readonly dataDir: string;
  readonly taxYear: number;
  readonly seatName?: string;
  readonly seatRole?: ContextSeatRole;
}): SuiteContextState {
  return {
    activeCompanyId: 'standalone',
    activeCompanyName: options.companyName,
    activeBooksPath: options.dataDir,
    taxYear: options.taxYear,
    activeSeatId: 'local-user',
    activeSeatName: options.seatName ?? 'Local Preparer',
    activeSeatRole: options.seatRole ?? 'owner',
    updatedAt: new Date().toISOString(),
  };
}

/** Resolve non-destructive tax-prep storage directory under the chosen company/taxpayer folder. */
export function resolveTaxPrepStorageDir(baseDataDir: string): string {
  const safeBase = ensureSafeDir(baseDataDir);
  return ensureSafeDir(join(safeBase, TAX_PREP_MODULE_MANIFEST.storageSubdir));
}
