import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, symlinkSync, mkdirSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FixtureJournal,createFixtureFactory,defaultFixtureRoles,makeFixtureIssue,makeLocalFixtureAdapter,createHerdrCoreAdapter,externalRefFor } from '../src/index.mjs';
import { digest,FIXTURE,parseFactoryIssue } from '../src/factory-contracts.mjs';

function setup(t) {
  const dir=mkdtempSync(join(tmpdir(),'aion-factory-test-')), path=join(dir,'factory-fixture.sqlite3');
  let journal=new FixtureJournal(path);
  t.after(()=>{try{journal.close();}catch{}rmSync(dir,{recursive:true,force:true});});
  return {path,get journal(){return journal;},reopen(){journal.close();journal=new FixtureJournal(path);return journal;}};
}
function config(overrides={}) { return {...defaultFixtureRoles(),...overrides}; }
function withRole(cfg,role,run,actorId) {
  const providerId='fixture-'+role+'-test';
  cfg.adapters[providerId]=makeLocalFixtureAdapter({providerId,role,actorId:actorId??cfg.adapters[cfg.profile[role]].actorId,run});
  cfg.profile[role]=providerId;
  return cfg;
}
function validResult(task,change='fix-addition-v1') {
  return {schema:'aion.factory.agent-result.v1',externalRef:task.externalRef,issueId:task.issueId,issueRevision:task.issueRevision,
    baseSha:task.baseSha,patch:[{path:FIXTURE.allowedPath,change}],dispatch:'disabled',authority:'none', evidenceKind:'synthetic_fixture'};
}
const run=(journal,cfg=defaultFixtureRoles(),issue=makeFixtureIssue())=>createFixtureFactory({journal,...cfg}).run(issue);
const REQUIRED=['schema','tenantId','workspaceId','source','sourceInstance','externalRef','issueId','issueRevision','repoId','baseSha','headSha',
  'allowedPaths','authorId','diffSha256','planApproval','testEvidence','reviewEvidence','ciEvidence','proposalRef','repairCount','dispatch','authority','evidenceKind'];
test('complete proposal uses actual synthetic Git head and two local Node test attestations, not live CI',async t=>{
  const s=setup(t),issue=makeFixtureIssue(),r=await run(s.journal,defaultFixtureRoles(),issue);
  assert.equal(r.status,'proposal_only'); const p=r.proposal;
  assert.deepEqual(Object.keys(p).sort(),REQUIRED.sort()); assert.equal(p.baseSha,FIXTURE.baseSha);
  assert.match(p.headSha,/^[0-9a-f]{40}$/);assert.notEqual(p.headSha,p.baseSha);
  assert.equal(p.externalRef,externalRefFor(issue));assert.equal(p.dispatch,'disabled');assert.equal(p.authority,'none');
  assert.equal(p.evidenceKind,'synthetic_fixture');assert.equal(p.testEvidence.headSha,p.headSha);
  assert.equal(p.ciEvidence.headSha,p.headSha);assert.equal(p.reviewEvidence.headSha,p.headSha);
  assert.notEqual(p.reviewEvidence.actorId,p.authorId);assert.equal(p.repairCount,0);
  assert.equal(p.planApproval.digest,digest([p.tenantId,p.workspaceId,p.sourceInstance,p.issueId,p.issueRevision,p.repoId,p.baseSha,p.allowedPaths,p.authorId,p.planApproval.actorId]));
  assert.equal(r.report.actualCI,false);assert.equal(r.report.actualHumanApproval,false);assert.equal(r.report.actualPR,false);
  assert.equal(r.report.actualProviderExecution,false);assert.equal(r.trustedFixture.diff.includes('a + b'),true);
  assert.equal(r.proposalDigest,digest(p));assert.equal(createHerdrCoreAdapter().enabled,false);
});
test('two interchangeable local adapters preserve scope, head, diff, correlation and authority',async t=>{
  const a=setup(t),b=setup(t),x=await run(a.journal,defaultFixtureRoles({variant:'a'})),y=await run(b.journal,defaultFixtureRoles({variant:'b'}));
  assert.equal(x.status,'proposal_only');assert.equal(y.status,'proposal_only');
  for(const k of ['externalRef','baseSha','headSha','diffSha256','dispatch','authority','authorId','proposalRef'])
    assert.equal(x.proposal[k],y.proposal[k],k);
  assert.notEqual(x.report.providerSelection.implementer,y.report.providerSelection.implementer);
});
test('unknown or wrong capability, version, cost, egress or authority adapter cannot route/fallback',t=>{
  const s=setup(t);
  for(const [field,value] of [['capability','unrelated'],['contractVersion','2'],['costUnits',1],['egress','network'],['authority','granted'],['dispatch','enabled']]){
    const cfg=defaultFixtureRoles();cfg.adapters['fixture-executor-a']={...cfg.adapters['fixture-executor-a'],[field]:value};
    assert.throws(()=>createFixtureFactory({journal:s.journal,...cfg}),/fixture_adapter_contract_mismatch/);
  }
  const cfg=defaultFixtureRoles();cfg.profile.implementer='missing';
  assert.throws(()=>createFixtureFactory({journal:s.journal,...cfg}),/fixture_adapter_unknown/);
});
test('author and reviewer must differ and plan approval independent',t=>{
  const s=setup(t),cfg=withRole(defaultFixtureRoles(),'reviewer',async()=>{},'actor_fixture_implementer');
  assert.throws(()=>createFixtureFactory({journal:s.journal,...cfg}),/fixture_independent_roles_required/);
  assert.throws(()=>createFixtureFactory({journal:s.journal,...config({planApproverId:'actor_fixture_implementer'})}),/fixture_independent_roles_required/);
});
test('no command, model, provider, arbitrary repo/base or path accepted from issue',()=>{
  const valid=makeFixtureIssue();
  for(const bad of [{command:'rm -rf /'},{model:'some-model'},{provider:'unknown'},{repoId:'real'},{baseSha:'f'.repeat(40)},
    {fixtureId:'other'},{allowedPaths:['../host']},{allowedPaths:['src/add.mjs','other']},{issueId:'bad\nvalue'}])
    assert.throws(()=>parseFactoryIssue({...valid,...bad}));
  let touched=false;const bad=[FIXTURE.allowedPath];Object.defineProperty(bad,0,{enumerable:true,get(){touched=true;return FIXTURE.allowedPath;}});
  assert.throws(()=>parseFactoryIssue({...valid,allowedPaths:bad}),/fixture_scope_violation/);assert.equal(touched,false);
});
test('denied plan stops before implementer',async t=>{
  const s=setup(t);let count=0;
  const cfg=withRole(config({approvePlan:async task=>({approved:false,actorId:task.actorId,digest:task.digest})}),'implementer',async task=>{count++;return validResult(task);});
  const r=await run(s.journal,cfg);assert.equal(r.status,'denied');assert.equal(count,0);
});
test('forged plan approval digest does not permit work',async t=>{
  const s=setup(t);let count=0;
  const cfg=withRole(config({approvePlan:async task=>({approved:true,actorId:task.actorId,digest:'0'.repeat(64)})}),'implementer',async task=>{count++;return validResult(task);});
  const r=await run(s.journal,cfg);assert.equal(r.status,'failed');assert.equal(r.reason,'invalid_fixture_approval');assert.equal(count,0);
});
test('untrusted adapter path escape or extra field/authority never executes patch',async t=>{
  for(const alter of [x=>({...x,patch:[{path:'../../private',change:'fix-addition-v1'}]}),x=>({...x,patch:[{path:FIXTURE.allowedPath,change:'arbitrary-code'}]}),x=>({...x,authority:'granted'}),x=>({...x,model:'vendor'}),x=>({...x,externalRef:'wrong'})]){
    const s=setup(t),cfg=withRole(defaultFixtureRoles(),'implementer',async task=>alter(validResult(task)));
    const r=await run(s.journal,cfg);assert.equal(r.status,'failed');assert.equal(r.proposal,undefined);
  }
});
test('repair failing synthetic test with fresh scoped attempt idempotency; exact same scope',async t=>{
  const s=setup(t),seen=[];
  const cfg=withRole(defaultFixtureRoles(),'implementer',async task=>{seen.push(task);return validResult(task,seen.length===1?'multiply-instead-v1':'fix-addition-v1');});
  const r=await run(s.journal,cfg);assert.equal(r.status,'proposal_only');assert.equal(r.proposal.repairCount,1);
  assert.equal(r.report.history[0].test.exitCode,1);assert.equal(r.report.history[1].test.exitCode,0);
  assert.notEqual(seen[0].idempotencyKey,seen[1].idempotencyKey);assert.equal(seen[0].externalRef,seen[1].externalRef);
  assert.deepEqual(seen.map(x=>x.allowedPaths),[[FIXTURE.allowedPath],[FIXTURE.allowedPath]]);
});
test('repair budget at most two, failed review/test never becomes proposal',async t=>{
  const s=setup(t);let calls=0;
  const cfg=withRole(defaultFixtureRoles(),'implementer',async task=>{calls++;return validResult(task,calls===2?'fix-addition-v1':'multiply-instead-v1');});
  withRole(cfg,'reviewer',async task=>({schema:'aion.factory.review-result.v1',externalRef:task.externalRef,headSha:task.headSha,
    diffSha256:task.diffSha256,verdict:'changes_requested',dispatch:'disabled',authority:'none',evidenceKind:'synthetic_fixture'}));
  const r=await run(s.journal,cfg);assert.equal(r.status,'failed');assert.equal(r.reason,'fixture_repair_limit');assert.equal(calls,3);assert.equal(r.proposal,undefined);
});
test('reviewer wrong head cannot approve',async t=>{
  const s=setup(t),cfg=withRole(defaultFixtureRoles(),'reviewer',async task=>({schema:'aion.factory.review-result.v1',externalRef:task.externalRef,headSha:'0'.repeat(40),diffSha256:task.diffSha256,verdict:'approved',dispatch:'disabled',authority:'none',evidenceKind:'synthetic_fixture'}));
  const r=await run(s.journal,cfg);assert.equal(r.reason,'fixture_review_scope');assert.equal(r.proposal,undefined);
});
test('native fixture journal replay after reopen returns exact receipt without re-running',async t=>{
  const s=setup(t);let count=0;const cfg=withRole(defaultFixtureRoles(),'implementer',async task=>{count++;return validResult(task);});
  const first=await run(s.journal,cfg);assert.equal(first.status,'proposal_only');
  const second=await run(s.reopen(),cfg);assert.deepEqual(second,first);assert.equal(count,1);
});
test('same idempotency key with mutated issue or same scope new key fails closed',async t=>{
  const s=setup(t);let count=0;const cfg=withRole(defaultFixtureRoles(),'implementer',async task=>{count++;return validResult(task);});
  await run(s.journal,cfg);
  for(const issue of [makeFixtureIssue({issueRevision:'2'}),makeFixtureIssue({idempotencyKey:'different'})]){
    const r=await run(s.journal,cfg,issue);assert.equal(r.reason,'idempotency_conflict');
  }
  assert.equal(count,1);
});
test('interrupted checkout held over restart, no replay or provider action',async t=>{
  const s=setup(t),issue=makeFixtureIssue();assert.equal(s.journal.claim(issue).kind,'claimed');
  let count=0;const cfg=withRole(defaultFixtureRoles(),'implementer',async task=>{count++;return validResult(task);});
  const r=await run(s.reopen(),cfg,issue);assert.equal(r.status,'reconciliation_required');assert.equal(count,0);
});
test('overlapping work coalesces to held checkout, first result subsequently replays',async t=>{
  const s=setup(t);let gate,started;const ready=new Promise(r=>{started=r;});let count=0;
  const cfg=withRole(defaultFixtureRoles(),'implementer',async task=>{count++;started();await new Promise(r=>{gate=r;});return validResult(task);});
  const first=run(s.journal,cfg);await ready;
  const held=await run(s.journal,cfg);assert.equal(held.status,'reconciliation_required');gate();
  const p=await first;assert.equal(p.status,'proposal_only');assert.deepEqual(await run(s.journal,cfg),p);assert.equal(count,1);
});
test('adapter timeout marks reconciliation required; subsequent request does not retry',async t=>{
  const s=setup(t);let count=0;
  const cfg=withRole(config({timeoutMs:20}),'implementer',async()=>{count++;return new Promise(()=>{});});
  const first=await run(s.journal,cfg),second=await run(s.reopen(),cfg);
  assert.equal(first.status,'reconciliation_required');assert.deepEqual(second,first);assert.equal(count,1);
});
test('journal rejects ambient or symlink path and non-private directory',t=>{
  const d=mkdtempSync(join(tmpdir(),'aion-factory-path-test-')); t.after(()=>rmSync(d,{recursive:true,force:true}));
  assert.throws(()=>new FixtureJournal(':memory:'),/explicit_fixture_journal_required/);
  const path=join(d,'factory-fixture.sqlite3');symlinkSync(join(d,'does-not-exist'),path);
  assert.throws(()=>new FixtureJournal(path),/fixture_journal_escape/);
  const sub=join(d,'public');mkdirSync(sub,{mode:0o755});chmodSync(sub,0o755);
  assert.throws(()=>new FixtureJournal(join(sub,'factory-fixture.sqlite3')),/private_fixture_journal_directory_required/);
});
