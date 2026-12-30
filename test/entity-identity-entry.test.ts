/** Identity entry must survive reopening and roll forward with the correct return. */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Script } from 'node:vm';
import { applyWorkspaceField } from '../src/return-workspace/edits.ts';
import { emptyReturnWorkspace } from '../src/return-workspace/empty.ts';
import { addOwner } from '../src/return-workspace/more-edits.ts';
import { applyOpeningRefresh, previewOpeningRefresh } from '../src/return-workspace/opening-refresh.ts';
import { rollForwardWorkspace } from '../src/return-workspace/rollover.ts';
import { loadReturnWorkspace, returnContext } from '../src/return-workspace/store.ts';
import { IDENTITY_CLIENT } from '../src/ui/identity-client.ts';
import { startLocalUiServer } from '../src/ui/server.ts';

const address = {line1:'34 Test Lane', line2:'Suite Z', city:'Example', state:'OR', postalCode:'00123', country:'US'};
const body = {
  action:'identity', 'business.entityName':'Example Workshop', 'business.ein':'',
  ...Object.fromEntries(Object.entries(address).map(([key, value]) => ['business.address.' + key, value])),
};

describe('return-specific identity', () => {
  it('stores a complete business address, permits deliberate clearing and preserves omitted fields', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'return-identity-'));
    const server = await startLocalUiServer({ dataDir:dir, port:0 });
    async function post(path: string, fields: object, status = 200) {
      const context = returnContext(loadReturnWorkspace(dir));
      const res = await fetch(server.url + '/api/return-workspace/' + path, {
        method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify({...fields, context}),
      });
      assert.equal(res.status, status, await res.text());
    }
    try {
      for (const form of ['1120-S', '1065'] as const) {
        await post('start', {form, taxYear:2025});
        await post('action', {...body, 'individual.taxpayer.streetAddress':'Other'});
        const saved = loadReturnWorkspace(dir);
        assert.ok(saved);
        assert.deepEqual(saved.business.address, address);
        assert.equal(saved.business.entityName, 'Example Workshop');
        assert.notEqual(saved.individual.taxpayer.streetAddress, 'Other');
        const prior = addOwner(saved, {name:'Sample', ownershipPercent:'100', stockBasis:'20', outsideBasis:'20', distributions:'0'});
        assert.deepEqual(rollForwardWorkspace(prior).business.address, address);
        await post('action', {...body, 'business.address.line1':'Different', 'business.address.city':23}, 400);
        assert.deepEqual(loadReturnWorkspace(dir)?.business.address, address);
        const legacy = {action:'identity', 'business.entityName':'Updated', 'business.ein':''};
        await post('action', legacy);
        assert.deepEqual(loadReturnWorkspace(dir)?.business.address, address);
        await post('action', {...legacy, 'business.address.line2':''});
        assert.deepEqual(loadReturnWorkspace(dir)?.business.address, {...address, line2:''});
        assert.throws(() => applyWorkspaceField(saved, 'business.address.extra', 'bad'), /address/);
      }
    } finally {
      await server.close();
      rmSync(dir, { recursive:true, force:true });
    }
  });

  it('reviews address corrections without overwriting a later move or echoing private values', () => {
    for (const form of ['1120-S', '1065'] as const) {
      const start = emptyReturnWorkspace(form, 2025);
      const prior = addOwner({...start, business:{...start.business, address}}, {
        name:'Test', ownershipPercent:'100', stockBasis:'30', outsideBasis:'30', distributions:'0',
      });
      const saved = rollForwardWorkspace(prior);
      const changed = applyWorkspaceField(prior, 'business.address.city', 'New Town');
      const review = previewOpeningRefresh(changed, saved);
      assert.equal(review.status, 'review', review.message);
      assert.match(review.changes.join(' '), /mailing address/);
      assert.doesNotMatch(JSON.stringify(review), /Test Lane|New Town/);
      assert.ok(review.token);
      const refreshed = applyOpeningRefresh(changed, saved, review.token);
      assert.deepEqual(refreshed.business.address, {...address, city:'New Town'});
      const moved = applyWorkspaceField(saved, 'business.address.city', 'Another Town');
      assert.equal(previewOpeningRefresh(changed, moved).status, 'blocked');
      assert.equal(previewOpeningRefresh(prior, moved).status, 'current');
      const removed = {...prior, business:{...prior.business, address:{}}};
      const reset = previewOpeningRefresh(removed, saved);
      assert.ok(reset.token);
      assert.deepEqual(applyOpeningRefresh(removed, saved, reset.token).business.address, {});
    }
  });

  it('switches the visible fields and submits only data for that kind of return', () => {
    const personal = {disabled:false};
    const entity = {disabled:false};
    const blocks = [personal, entity].map((input, i) => ({
      dataset:{identity:i ? 'entity' : 'personal'}, style:{display:''}, querySelectorAll:() => [input],
    }));
    const fields = new Map<string, {value:string}>();
    const document = {
      querySelectorAll:() => blocks,
      getElementById:(key:string) => {
        if (!fields.has(key)) fields.set(key, {value:''});
        return fields.get(key);
      },
    };
    const script = new Script(IDENTITY_CLIENT + '\nrwShowIdentity(ws); rwIdentityBody(ws);');
    const rwVal = (key:string) => fields.get(key)?.value;
    const ws = emptyReturnWorkspace('1065', 2025);
    const company = {...ws, business:{...ws.business, entityName:'Example Workshop', address}};
    const actual = script.runInNewContext({document, rwVal, ws:company}) as Record<string, unknown>;
    assert.deepEqual({...actual}, body);
    assert.equal(personal.disabled, true);
    assert.equal(entity.disabled, false);
    const individual = emptyReturnWorkspace('1040', 2025);
    const next = script.runInNewContext({document, rwVal, ws:individual}) as Record<string, unknown>;
    assert.equal(personal.disabled, false);
    assert.equal(entity.disabled, true);
    assert.equal(next['individual.taxpayer.streetAddress'], '');
    assert.equal('business.entityName' in next, false);
    assert.throws(() => applyWorkspaceField(individual, 'business.address.city', 'Other'), /address/);
  });
});
