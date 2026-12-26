/**
 * Typed error class for sovereign-tax-prep with structured failure codes.
 */
export type TaxPrepErrorCode =
  | 'INVALID_INPUT'
  | 'UNSAFE_PATH'
  | 'SYMLINK_REJECTED'
  | 'TERMS_NOT_ACCEPTED'
  | 'ATTESTATION_REQUIRED'
  | 'KBA_LOCKED'
  | 'UNSUPPORTED_TAX_YEAR'
  | 'UNSUPPORTED_STATE'
  | 'MEF_VALIDATION_FAILED'
  | 'IO_FAILURE';

/** Type `TaxPrepError`. */
export class TaxPrepError extends Error {
  public readonly code: TaxPrepErrorCode;

  public constructor(code: TaxPrepErrorCode, message: string) {
    super(message);
    this.name = 'TaxPrepError';
    this.code = code;
  }
}

/** Operation `fail`. */
export function fail(code: TaxPrepErrorCode, message: string): never {
  throw new TaxPrepError(code, message);
}
