/**
 * Compliance facade: one import surface for engagement letters, IRC section 7216 consents,
 * GLBA privacy notices, the consent ledger, and the fail-closed Consent7216Gate.
 */
export { generate7216Consent } from './documents/generate-consent.ts';
export { generateEngagementLetter } from './documents/generate-engagement.ts';
export { generateGlbaPrivacyNotice } from './documents/generate-glba.ts';
export { assertFormat } from './documents/input-guards.ts';
export type { Consent7216Input, EngagementLetterInput, GeneratedDocument, GlbaNoticeInput, OutputFormat } from './documents/types.ts';
export { evaluateConsent7216Gate, type GateRequest } from './consent/consent-gate.ts';
export { appendGateAudit, listConsentStatus } from './consent/consent-status.ts';
export { recordEngagementAcceptance, recordSignedConsent, revokeConsent, type RecordSignedConsentInput } from './consent/record-consent.ts';
export { listProviders } from './consent/providers.ts';
