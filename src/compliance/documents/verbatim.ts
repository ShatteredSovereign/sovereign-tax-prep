/**
 * Locked mandatory statements from IRS Rev. Proc. 2013-14 section 5.04 (Form 1040 series).
 * Copied verbatim from the IRS PDF text (curly quotes preserved). Each string is pinned by SHA-256;
 * tests re-verify the pins, and every rendered consent is re-checked after rendering (FM-C1).
 * The preparer may substitute the preparer name for "we"/"our" (section 5.04(1)); this product keeps "we".
 */
import { createHash } from 'node:crypto';

/** Rev. Proc. 2013-14 mandatory statement DISCLOSE_OTHER_P1. */
export const DISCLOSE_OTHER_P1 =
  'Federal law requires this consent form be provided to you. Unless authorized by law, we cannot disclose your tax return information to third parties for purposes other than the preparation and filing of your tax return without your consent. If you consent to the disclosure of your tax return information, Federal law may not protect your tax return information from further use or distribution.';

/** Rev. Proc. 2013-14 mandatory statement DISCLOSE_OTHER_P2. */
export const DISCLOSE_OTHER_P2 =
  'You are not required to complete this form to engage our tax return preparation services. If we obtain your signature on this form by conditioning our tax return preparation services on your consent, your consent will not be valid. If you agree to the disclosure of your tax return information, your consent is valid for the amount of time that you specify. If you do not specify the duration of your consent, your consent is valid for one year from the date of signature.';

/** Rev. Proc. 2013-14 mandatory statement DISCLOSE_PREP_P1. */
export const DISCLOSE_PREP_P1 =
  'Federal law requires this consent form be provided to you. Unless authorized by law, we cannot disclose your tax return information to third parties for purposes other than those related to the preparation and filing of your tax return without your consent. If you consent to the disclosure of your tax return information, Federal law may not protect your tax return information from further use or distribution.';

/** Rev. Proc. 2013-14 mandatory statement DISCLOSE_PREP_P2. */
export const DISCLOSE_PREP_P2 =
  'You are not required to complete this form. Because our ability to disclose your tax return information to another tax return preparer affects the tax return preparation service(s) that we provide to you and its (their) cost, we may decline to provide you with tax return preparation services or change the terms (including the cost) of the tax return preparation services that we provide to you if you do not sign this form. If you agree to the disclosure of your tax return information, your consent is valid for the amount of time that you specify. If you do not specify the duration of your consent, your consent is valid for one year from the date of signature.';

/** Rev. Proc. 2013-14 mandatory statement USE_P1. */
export const USE_P1 =
  'Federal law requires this consent form be provided to you. Unless authorized by law, we cannot use your tax return information for purposes other than the preparation and filing of your tax return without your consent.';

/** Rev. Proc. 2013-14 mandatory statement USE_P2. */
export const USE_P2 =
  'You are not required to complete this form to engage our tax return preparation services. If we obtain your signature on this form by conditioning our tax return preparation services on your consent, your consent will not be valid. Your consent is valid for the amount of time that you specify. If you do not specify the duration of your consent, your consent is valid for one year from the date of signature.';

/** Rev. Proc. 2013-14 mandatory statement TIGTA_STATEMENT. */
export const TIGTA_STATEMENT =
  'If you believe your tax return information has been disclosed or used improperly in a manner unauthorized by law or without your permission, you may contact the Treasury Inspector General for Tax Administration (TIGTA) by telephone at 1-800-366-4484, or by email at complaints@tigta.treas.gov.';

/** Rev. Proc. 2013-14 mandatory statement OFFSHORE_MASKED. */
export const OFFSHORE_MASKED =
  'This consent to disclose may result in your tax return information being disclosed to a tax return preparer located outside the United States.';

/** Rev. Proc. 2013-14 mandatory statement OFFSHORE_UNMASKED_SSN. */
export const OFFSHORE_UNMASKED_SSN =
  'This consent to disclose may result in your tax return information being disclosed to a tax return preparer located outside the United States, including your personally identifiable information such as your Social Security Number (“SSN”). Both the tax return preparer in the United States that will disclose your SSN and the tax return preparer located outside the United States that will receive your SSN maintain an adequate data protection safeguard (as required by the regulations under 26 U.S.C. section 7216) to protect privacy and prevent unauthorized access of tax return information. If you consent to the disclosure of your tax return information, federal agencies may not be able to enforce United States laws that protect the privacy of your tax return information against a tax return preparer located outside of the United States to whom the information is disclosed.';

/** Pinned SHA-256 of each mandatory statement, keyed by constant name. */
export const MANDATORY_STATEMENT_SHA256: ReadonlyMap<string, string> = new Map([
  ['DISCLOSE_OTHER_P1', '75635da4757187e875a107e0d95abd2687cdf1e6192ae093bb26e71f8f0e30a8'],
  ['DISCLOSE_OTHER_P2', 'f488278a4afdf414cac260ecffe2d6a064b072d10ee0f4b3619b876d81b29d30'],
  ['DISCLOSE_PREP_P1', '9f4f94cfcca8ea7f59ffaa5df2451798c06a4fb36004c7e96a7c9c23afe2eeb8'],
  ['DISCLOSE_PREP_P2', '213bd449cb956a66dcf1bbbff95971adfc2017f74a0aa5557fc48d0ffb89107f'],
  ['USE_P1', '81bae5a8d6bf91d28ad42f04f06c2f877dbda1cc7bae510f22e04fcb7d5d0cfd'],
  ['USE_P2', 'b9eccba9f15ea2d0cd21aff099c88b4ead25459dcc3d87243f7065b153185819'],
  ['TIGTA_STATEMENT', '351e7b27a7a22c8245f68d0f356e755dfd8519ca19724ea226beb1e364f66c45'],
  ['OFFSHORE_MASKED', 'e26fcfe84576664308fb4e3a31fb98f36aa5a412d427b319ae9dc2ac17c1d135'],
  ['OFFSHORE_UNMASKED_SSN', 'e695bd4dc53e432cc4fd58441e3a044396150b3b93d3410ba207d0fea04907f7'],
]);

/** Mandatory statement text keyed by constant name, for pin verification. */
export const MANDATORY_STATEMENTS: ReadonlyMap<string, string> = new Map([
  ['DISCLOSE_OTHER_P1', DISCLOSE_OTHER_P1],
  ['DISCLOSE_OTHER_P2', DISCLOSE_OTHER_P2],
  ['DISCLOSE_PREP_P1', DISCLOSE_PREP_P1],
  ['DISCLOSE_PREP_P2', DISCLOSE_PREP_P2],
  ['USE_P1', USE_P1],
  ['USE_P2', USE_P2],
  ['TIGTA_STATEMENT', TIGTA_STATEMENT],
  ['OFFSHORE_MASKED', OFFSHORE_MASKED],
  ['OFFSHORE_UNMASKED_SSN', OFFSHORE_UNMASKED_SSN],
]);

/** SHA-256 hex digest of UTF-8 text or bytes. */
export function sha256Hex(text: string | Uint8Array): string {
  return createHash('sha256').update(text).digest('hex');
}

/** Verify every locked mandatory statement still matches its pinned SHA-256 (FM-C1). */
export function verifyMandatoryStatementPins(): boolean {
  for (const [name, text] of MANDATORY_STATEMENTS) {
    if (MANDATORY_STATEMENT_SHA256.get(name) !== sha256Hex(text)) return false;
  }
  return MANDATORY_STATEMENT_SHA256.size === MANDATORY_STATEMENTS.size;
}
