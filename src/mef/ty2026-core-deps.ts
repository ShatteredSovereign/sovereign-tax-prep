/**
 * Shared internal MeF dependency bundle to keep per-module fan-out low.
 */
export { buildFilingSecurityNode, isValidSystemTimestamp, validateFilingSecurity, type FilingSecurityInput } from './filing-security.ts';
export { buildStateSubmissionManifestXml, deriveNameControl, validateStateManifest } from './manifest.ts';
export { buildMefSubmissionZip, type MefBinaryAttachment, type MefZipPackageResult } from './package-zip.ts';
export { IRS_MEF_NAMESPACE, LA_STATE_SCHEMA_VERSION, resolveTy2026ReturnVersion } from './schema-version.ts';
export { digitsOnly, validateTaxpayerBlock } from './ty2026-form4868.ts';
export type { MefSoftwareConfig, MefValidationIssue } from './types.ts';
export { serializeXmlDocument, xmlEl, xmlGroup, type XmlNode } from './xml-writer.ts';
export { buildIrsSubmissionManifestXml, validateIrsManifest } from './manifest.ts';
