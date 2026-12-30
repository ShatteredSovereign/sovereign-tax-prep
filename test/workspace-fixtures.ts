/** Explicitly opt into the April 2026 scenario in isolated UI tests. */
import { createEngagement, setDocumentStatus, transitionStage, type DeadlineEngagement } from '../src/deadlines/index.ts';
import { createClientEsignPacket, recordClientSignature, revokeClientEsignPacket } from '../src/esign/packet-api.ts';
import { saveEngagements, saveStoredEsignPackets, type StoredEsignPacket } from '../src/ui/workspace-store.ts';

function receiveAllDocs(engagement: DeadlineEngagement): DeadlineEngagement {
  return engagement.checklist.reduce(
    (acc, item) => setDocumentStatus(acc, item.itemId, 'received'),
    engagement,
  );
}

function defaultIndividualEngagements(): readonly DeadlineEngagement[] {
  const indivDueSoon = receiveAllDocs(createEngagement({
    engagementId: 'ENG-2025-102', clientId: 'CLI-DUPUIS', clientName: 'Catherine Dupuis',
    taxYear: 2025, returnType: '1040', signingPartnerId: 'partner-castille',
    preparerId: 'prep-tolbert', reviewerId: 'rev-castille',
    requestedDocuments: ['W-2', '1099-R', 'SSA-1099'],
  }));
  const laState = receiveAllDocs(createEngagement({
    engagementId: 'ENG-2025-103', clientId: 'CLI-CALCASIEU', clientName: 'Calcasieu Marine Partners',
    taxYear: 2025, returnType: 'IT-540', signingPartnerId: 'partner-jones',
    preparerId: 'prep-tolbert', reviewerId: 'rev-jones',
    requestedDocuments: ['Federal 1040', 'LA W-2'],
  }));
  return [
    transitionStage(transitionStage(indivDueSoon, 'in_prep'), 'partner_review'),
    transitionStage(transitionStage(transitionStage(laState, 'in_prep'), 'partner_review'), 'awaiting_8879'),
  ];
}

function buildDefaultEngagements(): readonly DeadlineEngagement[] {
  const sCorp = createEngagement({
    engagementId: 'ENG-2025-101', clientId: 'CLI-BAYOU', clientName: 'Bayou Fabrication LLC',
    taxYear: 2025, returnType: '1120S', signingPartnerId: 'partner-castille',
    preparerId: 'prep-tolbert', reviewerId: 'rev-castille',
    requestedDocuments: ['Trial Balance', 'Fixed Asset Rollforward', 'K-1 Basis'],
  });
  const firstDocId = sCorp.checklist[0]?.itemId ?? '';
  const cCorp = createEngagement({
    engagementId: 'ENG-2025-104', clientId: 'CLI-GULF', clientName: 'Gulf Coast Seafood Inc.',
    taxYear: 2025, returnType: '1120', signingPartnerId: 'partner-castille',
    preparerId: 'prep-tolbert', reviewerId: 'rev-castille',
    requestedDocuments: ['Audited Financials', 'Depreciation Schedule'],
  });
  return [
    transitionStage(setDocumentStatus(sCorp, firstDocId, 'received'), 'missing_docs'),
    ...defaultIndividualEngagements(),
    transitionStage(cCorp, 'extended'),
  ];
}

function signedSamplePacket(): StoredEsignPacket {
  const documentText = 'IRS Form 8879 | TY2025 | Catherine Dupuis | AGI $84,200 | Tax $9,410';
  const packet = recordClientSignature(
    createClientEsignPacket({
      packetId: 'PKT-8879-201',
      documentKind: 'form_8879',
      documentBytes: documentText,
      signers: [{ role: 'taxpayer', name: 'Catherine Dupuis' }],
      pins: { eroPin: '72001', taxpayerSelfSelectPin: '48291' },
      createdAt: '2026-04-01T10:00:00Z',
      expiresAt: '2026-04-20T23:59:59Z',
    }),
    {
      role: 'taxpayer',
      signerName: 'Catherine Dupuis',
      esignConsent: true,
      identityMethod: 'prior_year_agi',
      signedAt: '2026-04-02T15:30:00Z',
      deviceNote: 'Signed in Lake Charles office',
    },
  );
  return { clientName: 'Catherine Dupuis', note: 'Ready for IRS MeF release', documentText, requiresSignatureAuthorization: true, packet };
}

function awaitingSamplePacket(): StoredEsignPacket {
  const documentText = 'IRS Form 8879 | TY2025 | Marcus & Elena Landry | MFJ | AGI $162,500';
  const packet = recordClientSignature(
    createClientEsignPacket({
      packetId: 'PKT-8879-202',
      documentKind: 'form_8879',
      documentBytes: documentText,
      jointFiling: true,
      signers: [
        { role: 'taxpayer', name: 'Marcus Landry' },
        { role: 'spouse', name: 'Elena Landry' },
      ],
      pins: { eroPin: '72001', taxpayerSelfSelectPin: '11223', spouseSelfSelectPin: '44556' },
      createdAt: '2026-04-03T09:00:00Z',
      expiresAt: '2026-04-18T23:59:59Z',
    }),
    {
      role: 'taxpayer',
      signerName: 'Marcus Landry',
      esignConsent: true,
      identityMethod: 'returning_client_pin',
      selfSelectPin: '11223',
      signedAt: '2026-04-04T11:15:00Z',
    },
  );
  return { clientName: 'Marcus & Elena Landry', note: 'Spouse signature pending', documentText, requiresSignatureAuthorization: true, packet };
}

function expiredSamplePacket(): StoredEsignPacket {
  const documentText = '2025 Tax Preparation Engagement Letter | Bayou Fabrication LLC';
  const packet = createClientEsignPacket({
    packetId: 'PKT-ENG-203',
    documentKind: 'engagement_letter',
    documentBytes: documentText,
    signers: [{ role: 'taxpayer', name: 'Bayou Fabrication LLC' }],
    pins: { eroPin: '72001' },
    createdAt: '2026-02-01T09:00:00Z',
    expiresAt: '2026-03-15T23:59:59Z',
  });
  return { clientName: 'Bayou Fabrication LLC', note: 'Engagement letter expired before intake', documentText, requiresSignatureAuthorization: false, packet };
}

function revokedSamplePacket(): StoredEsignPacket {
  const documentText = 'IRS Form 8879 | TY2025 | Gulf Coast Seafood (Superseded Draft)';
  const packet = revokeClientEsignPacket(
    createClientEsignPacket({
      packetId: 'PKT-8879-204',
      documentKind: 'form_8879',
      documentBytes: documentText,
      signers: [{ role: 'taxpayer', name: 'Gulf Coast Seafood Inc.' }],
      pins: { eroPin: '72001' },
      createdAt: '2026-03-20T09:00:00Z',
      expiresAt: '2026-04-20T23:59:59Z',
    }),
    {
      revokedAt: '2026-04-01T16:00:00Z',
      revokedBy: 'partner-castille',
      reason: 'Amended K-1 received; re-issued updated Form 8879',
    },
  );
  return { clientName: 'Gulf Coast Seafood Inc.', note: 'Superseded by revised return', documentText, requiresSignatureAuthorization: true, packet };
}

function buildDefaultEsignPackets(): readonly StoredEsignPacket[] {
  return [signedSamplePacket(), awaitingSamplePacket(), expiredSamplePacket(), revokedSamplePacket()];
}


/** Keep these synthetic records out of fresh or installed data directories. */
export function seedDeadlineTestWorkspace(dataDir: string): void {
  saveEngagements(dataDir, buildDefaultEngagements());
  saveStoredEsignPackets(dataDir, buildDefaultEsignPackets());
}
