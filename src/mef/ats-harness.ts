/**
 * TY 2026 IRS MeF (Scenarios 1–7) + Louisiana LDR (IT-540 & IT-540B) ATS Test Harness.
 * Verifies XML generation, manifest, ZIP structure, CRC32, byte-0 XML declaration,
 * preflight validation, and double-run byte-for-byte determinism (FM-018).
 * Zero network calls, zero live filing.
 */
import {
  buildIrsAtsForm1040Scenarios,
  buildIrsAtsForm4868Scenario,
  buildLouisianaAtsScenarios,
} from './ats-scenarios.ts';
import { generateLouisianaIt540BMef, generateLouisianaIt540Mef } from './louisiana-efile.ts';
import { inspectMefSubmissionZip } from './package-zip.ts';
import type { Irs1040SchemaVersion } from './schema-version.ts';
import { generateTy2026Form1040Mef, generateTy2026Form4868Mef, validateTy2026MefXmlString } from './ty2026-generator.ts';

/** Which ATS suite to execute. */
export type AtsSuiteFilter = 'all' | 'irs' | 'la';

/** Result of executing one ATS scenario through the full local XML + ZIP pipeline. */
export interface AtsScenarioRunResult {
  readonly id: string;
  readonly label: string;
  readonly jurisdiction: 'IRS' | 'LA';
  readonly formType: '1040' | '4868' | 'IT-540' | 'IT-540B';
  readonly schemaVersion: string;
  readonly submissionId: string;
  readonly passed: boolean;
  readonly deterministic: boolean;
  readonly zipValid: boolean;
  readonly zipFileName: string;
  readonly zipEntries: readonly string[];
  readonly submissionSha256: string;
  readonly errors: readonly string[];
}

/** Summary report for a full ATS harness run. */
export interface AtsHarnessReport {
  readonly suite: AtsSuiteFilter;
  readonly schemaVersion: Irs1040SchemaVersion;
  readonly total: number;
  readonly passed: number;
  readonly failed: number;
  readonly allPassed: boolean;
  readonly results: readonly AtsScenarioRunResult[];
}

function collectRunErrors(
  first: {
    readonly valid: boolean;
    readonly submissionXml: string;
    readonly issues: readonly { readonly ruleCode: string; readonly message: string }[];
  },
  checkIrsXml: boolean,
  deterministic: boolean,
  zipErrors: readonly string[],
): string[] {
  const errors: string[] = first.valid ? [] : first.issues.map((i) => `${i.ruleCode}: ${i.message}`);
  if (checkIrsXml && first.submissionXml.length > 0) {
    const xmlCheck = validateTy2026MefXmlString(first.submissionXml);
    errors.push(...xmlCheck.issues.map((i) => `${i.ruleCode}: ${i.message}`));
  }
  if (!deterministic) errors.push('Double-run determinism check failed.');
  errors.push(...zipErrors);
  return errors;
}

function evaluateRun(
  meta: {
    readonly id: string;
    readonly label: string;
    readonly jurisdiction: 'IRS' | 'LA';
    readonly formType: '1040' | '4868' | 'IT-540' | 'IT-540B';
    readonly schemaVersion: string;
  },
  first: {
    readonly valid: boolean;
    readonly submissionId: string;
    readonly submissionXml: string;
    readonly submissionSha256: string;
    readonly zipPackage?: { readonly fileName: string; readonly entries: readonly string[]; readonly bytes: Uint8Array; readonly sha256: string };
    readonly issues: readonly { readonly ruleCode: string; readonly message: string }[];
  },
  secondSha256: string,
  checkIrsXml: boolean,
): AtsScenarioRunResult {
  const deterministic = first.submissionSha256.length > 0 && first.submissionSha256 === secondSha256;
  const zipCheck = first.zipPackage ? inspectMefSubmissionZip(first.zipPackage.bytes) : { valid: false, errors: ['Missing ZIP package.'] };
  const errors = collectRunErrors(first, checkIrsXml, deterministic, zipCheck.errors);
  return {
    ...meta,
    submissionId: first.submissionId,
    passed: errors.length === 0,
    deterministic,
    zipValid: zipCheck.valid,
    zipFileName: first.zipPackage?.fileName ?? '',
    zipEntries: first.zipPackage?.entries ?? [],
    submissionSha256: first.submissionSha256,
    errors,
  };
}

function runIrs4868Scenario(scenarioFilter?: string): AtsScenarioRunResult[] {
  const s7 = buildIrsAtsForm4868Scenario();
  if (scenarioFilter && s7.id !== scenarioFilter) return [];
  const first = generateTy2026Form4868Mef(s7.input);
  const second = generateTy2026Form4868Mef(s7.input);
  return [evaluateRun(
    { id: s7.id, label: s7.label, jurisdiction: 'IRS', formType: '4868', schemaVersion: first.returnVersion },
    first,
    second.submissionSha256,
    true,
  )];
}

function runIrsScenarios(schemaVersion: Irs1040SchemaVersion, scenarioFilter?: string): {
  readonly results: AtsScenarioRunResult[];
  readonly firstFederalXml?: string;
} {
  const selected = buildIrsAtsForm1040Scenarios(schemaVersion).filter((sc) => !scenarioFilter || sc.id === scenarioFilter);
  const results: AtsScenarioRunResult[] = [];
  let firstFederalXml: string | undefined;
  for (const sc of selected) {
    const first = generateTy2026Form1040Mef(sc.input);
    const second = generateTy2026Form1040Mef(sc.input);
    firstFederalXml ??= first.valid ? first.submissionXml : undefined;
    results.push(evaluateRun(
      { id: sc.id, label: sc.label, jurisdiction: 'IRS', formType: '1040', schemaVersion: first.returnVersion },
      first,
      second.submissionSha256,
      true,
    ));
  }
  results.push(...runIrs4868Scenario(scenarioFilter));
  return { results, ...(firstFederalXml ? { firstFederalXml } : {}) };
}

function runLouisianaScenarios(linkedFederalXml?: string, scenarioFilter?: string): AtsScenarioRunResult[] {
  const results: AtsScenarioRunResult[] = [];
  const la = buildLouisianaAtsScenarios(linkedFederalXml);

  for (const sc of la.it540) {
    if (scenarioFilter && sc.id !== scenarioFilter) continue;
    const first = generateLouisianaIt540Mef(sc.input);
    const second = generateLouisianaIt540Mef(sc.input);
    results.push(evaluateRun(
      { id: sc.id, label: sc.label, jurisdiction: 'LA', formType: 'IT-540', schemaVersion: first.stateSchemaVersionNum },
      first,
      second.submissionSha256,
      false,
    ));
  }
  for (const sc of la.it540b) {
    if (scenarioFilter && sc.id !== scenarioFilter) continue;
    const first = generateLouisianaIt540BMef(sc.input);
    const second = generateLouisianaIt540BMef(sc.input);
    results.push(evaluateRun(
      { id: sc.id, label: sc.label, jurisdiction: 'LA', formType: 'IT-540B', schemaVersion: first.stateSchemaVersionNum },
      first,
      second.submissionSha256,
      false,
    ));
  }
  return results;
}

/** Run the TY 2026 IRS + Louisiana LDR ATS Test Harness locally (zero network calls). */
export function runTy2026AtsHarness(options: {
  readonly suite?: AtsSuiteFilter;
  readonly schemaVersion?: Irs1040SchemaVersion;
  readonly scenarioId?: string;
} = {}): AtsHarnessReport {
  const suite: AtsSuiteFilter = options.suite ?? 'all';
  const schemaVersion: Irs1040SchemaVersion = options.schemaVersion ?? '2026v5.0';
  const irs = suite !== 'la' ? runIrsScenarios(schemaVersion, options.scenarioId) : { results: [], firstFederalXml: undefined };
  const laResults = suite !== 'irs' ? runLouisianaScenarios(irs.firstFederalXml, options.scenarioId) : [];
  const results = [...irs.results, ...laResults];
  const passed = results.filter((r) => r.passed).length;
  return {
    suite,
    schemaVersion,
    total: results.length,
    passed,
    failed: results.length - passed,
    allPassed: results.length > 0 && passed === results.length,
    results,
  };
}
