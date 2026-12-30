/** Form 1040 page 1. An unmarked answer is distinct from an explicit negative. */
import type { FilingStatus } from '../tax-packs/types.ts';

/** Extra mailing lines travel with the taxpayer, independently of annual elections. */
export interface PersonalMailing {
  readonly apartment: string;
  readonly country: string;
  readonly province: string;
  readonly postalCode: string;
}

/** A page 1 entry records the preparer's boxes, not a determination of credit eligibility. */
export interface PersonalDependent {
  readonly firstName: string;
  readonly lastName: string;
  readonly ssn: string;
  readonly relationship: string;
  readonly livedWith: boolean;
  readonly inUS: boolean;
  readonly student: boolean;
  readonly disabled: boolean;
  readonly credit: '' | 'child' | 'other' | 'none';
}

type Answer = '' | 'yes' | 'no';

/** Declarations apply only to the reviewed tax year. A rollover carries none of them. */
export interface PersonalHeader {
  readonly taxYear: number;
  readonly reviewedStatus: FilingStatus;
  readonly digitalAssets: Answer;
  readonly authorized: Answer;
  readonly spouseAuthorized: Answer;
  readonly campaign: boolean;
  readonly spouseCampaign: boolean;
  readonly homeUS: boolean;
  readonly separated: boolean;
  readonly childName: string;
  readonly residentSpouse: string;
  readonly lateElection: boolean;
  readonly combatZone: string;
  readonly deceased: string;
  readonly spouseDeceased: string;
  readonly other: string;
  readonly dependents: readonly PersonalDependent[];
}
