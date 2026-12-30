/** Compare identity without echoing a name, address or EIN into a review message. */
import { fail } from '../core/errors.ts';
import { openingDigest } from './opening-baseline.ts';
import type { BusinessOpening, ReturnWorkspace } from './types.ts';

type Identity = NonNullable<BusinessOpening['identity']>;
const labels = { entityName:'entity name', ein:'EIN', address:'mailing address' } as const;

/** Empty address inputs have the same meaning as an old, absent address. */
export function identityDigests(ws: ReturnWorkspace): Identity {
  const { entityName, ein, address } = ws.business;
  const parts = [address?.line1, address?.line2, address?.city, address?.state, address?.postalCode, address?.country];
  return {
    entityName: openingDigest([entityName]), ein: openingDigest([ein]),
    ...(parts.some(Boolean) ? {address:openingDigest(parts.map(part => part || ''))} : {}),
  };
}

/** Legacy balance records without identity evidence can only be linked when both years agree. */
export function originalOpening(saved: ReturnWorkspace, old: BusinessOpening, next: BusinessOpening): BusinessOpening {
  if (!next.identity || old.identity) return old;
  if (openingDigest(identityDigests(saved)) !== openingDigest(next.identity)) {
    fail('INVALID_INPUT', 'The original entity name or EIN is untracked. Compare both returns and correct the identity and mailing address before refreshing.');
  }
  return { ...old, identity: next.identity };
}

/** Only replace values still equal to the original carry, or already corrected in both years. */
export function correctedIdentity(saved: ReturnWorkspace, fresh: ReturnWorkspace, old: BusinessOpening, changes: string[]) {
  if (!old.identity) return {};
  const actual = identityDigests(saved);
  const revised = identityDigests(fresh);
  const updates: { entityName?: string; ein?: string; address?: ReturnWorkspace['business']['address'] } = {};
  for (const field of ['entityName', 'ein', 'address'] as const) {
    if (old.identity[field] === revised[field]) continue;
    checkIdentityField(field, actual, old.identity, revised);
    changes.push('Update the ' + labels[field] + ' from the prior year.');
    if (field === 'address') updates.address = fresh.business.address;
    else updates[field] = fresh.business[field];
  }
  return updates;
}

function checkIdentityField(field: keyof Identity, actual: Identity, original: Identity, revised: Identity) {
  if (![original[field], revised[field]].includes(actual[field])) {
    fail('INVALID_INPUT', 'The ' + labels[field] + ' changed in both years. Compare the entity workpapers before refreshing.');
  }
}
