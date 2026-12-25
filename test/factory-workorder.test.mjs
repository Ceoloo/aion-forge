import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync,rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defaultWorkOrderProfile,makeFixtureIssueSnapshot,proposeWorkOrder,validateWorkOrder,runWorkOrderPilot,
  FixtureJournal,defaultFixtureRoles,makeLocalFixtureAdapter } from '../src/index.mjs';
import { digest,externalRefFor,FIXTURE } from '../src/factory-contracts.mjs';

function setup(t) {
  const d=mkdtempSync(join(tmpdir(),'aion-workorder-test-'));const path=join(d,'factory-fixture.sqlite3');
  let journal=new FixtureJournal(path);
  t.after(()=>{try{journal.close();}catch{}rmSync(d,{recursive:true,force:true});});
  return {get journal(){return journal;},reopen(){journal.close();journal=new FixtureJournal(path);return journal;}};
}
const snapshot=()=>makeFixtureIssueSnapshot();
const clone=x=>JSON.parse(JSON.stringify(x));
const baseArgs=t=>{const s=setup(t),snp=snapshot();return {s,args:{order:proposeWorkOrder(snp),snapshot:snp,journal:s.journal,localFixtureOptIn:true}};};
function withRole(cfg,role,run) {
  const key='fixture-'+role+'-workorder-test',actorId=cfg.adapters[cfg.profile[role]].actorId;
  cfg.adapters[key]=makeLocalFixtureAdapter({providerId:key,role,actorId,run});cfg.profile[role]=key;return cfg;
}
function implement(task,change='fix-addition-v1') {
  return {schema:'aion.factory.agent-result.v1',externalRef:task.externalRef,issueId:task.issueId,issueRevision:task.issueRevision,
    baseSha:task.baseSha,patch:[{path:FIXTURE.allowedPath,change}],dispatch:'disabled',authority:'none',evidenceKind:'synthetic_fixture'};
}
test('pure normalized synthetic snapshot pins revision/base/path, derives stable proposed work order only',()=>{
  const s=snapshot(),p=defaultWorkOrderProfile(),a=proposeWorkOrder(s,p),b=proposeWorkOrder(clone(s),clone(p));
  assert.deepEqual(a,b);assert.equal(a.schema,'aion.factory.work-order.v1');assert.equal(a.status,'proposed');
  assert.equal(a.externalRef,externalRefFor(a.issue));assert.equal(a.snapshotDigest,digest(s));assert.equal(a.profileDigest,digest(p));
  assert.equal(a.scope.baseSha,FIXTURE.baseSha);assert.deepEqual(a.scope.allowedPaths,[FIXTURE.allowedPath]);
  assert.equal(a.executionProfile.riskLevel,'R3');assert.equal(a.executionProfile.maxCostUnits,0);
  assert.equal(a.executionProfile.egress,'none');assert.equal(a.executionProfile.maxRepairs,2);assert.equal(a.approvalState,'not_requested');
  assert.equal(a.approvalRequired,true);assert.equal(a.authority,'none');assert.equal(a.dispatch,'disabled');
  assert.equal(a.proposedBy,'actor_fixture_intake');assert.deepEqual(validateWorkOrder(a,s),a);
});
test('snapshot rejects private text, real provider data, caller actor, approval, risk and credential fields',()=>{
  const good=snapshot();
  for(const extra of [{title:'customer issue'},{description:'private'},{authorId:'forged'},{approved:true},{approval:'granted'},
    {riskLevel:'R0'},{cost:99},{egress:'internet'},{token:'forged'},{dispatch:'enabled'},{source:'linear'},
    {intentCode:'arbitrary-shell'},{schema:'other'},{observedAt:'yesterday'},{observedAt:'2026-02-30T00:00:00.000Z'}])
    assert.throws(()=>proposeWorkOrder({...good,...extra}));
});
test('scope pins known fixture repository/base/files and rejects traversal or unknown fixture',()=>{
  const good=snapshot();
  for(const changes of [{baseSha:'a'.repeat(40)},{repoId:'actual-repo'},{fixtureId:'other'},{allowedPaths:['../private']},
    {allowedPaths:['src/add.mjs','src/other.mjs']},{issueId:'bad\nactor'}])
    assert.throws(()=>proposeWorkOrder({...good,...changes}));
});
test('profile is trusted fixed synthetic contract, not source-authorized configuration',()=>{
  const p=defaultWorkOrderProfile();
  for(const changes of [{proposerActorId:'pretend_owner'},{riskLevel:'R0'},{maxCostUnits:1},{egress:'internet'},
    {dispatch:'enabled'},{authority:'granted'},{maxRepairs:3},{wallTargetMs:100000},{approvalRequired:false}])
    assert.throws(()=>proposeWorkOrder(snapshot(),{...p,...changes}),/workorder_profile_mismatch/);
});
test('WorkOrder tamper or approval/author forgery rejected even if caller recomputes one digest',()=>{
  const s=snapshot(),good=proposeWorkOrder(s);
  for(const changes of [{proposedBy:'forged'},{approvalRequired:false},{approvalState:'approved'},{status:'running'},
    {authority:'granted'},{dispatch:'enabled'},{orderRef:'other'},{externalRef:'other'},{snapshotDigest:'0'.repeat(64)},
    {profileDigest:'f'.repeat(64)},{authorId:'forged'}])
    assert.throws(()=>validateWorkOrder({...good,...changes},s));
  const x=clone(good);x.scope.allowedPaths=['src/other.mjs'];assert.throws(()=>validateWorkOrder(x,s));
  const y=clone(good);y.executionProfile.egress='internet';assert.throws(()=>validateWorkOrder(y,s));
});
test('revision/observation/source or issue mutation invalidates old work order',()=>{
  const s=snapshot(),old=proposeWorkOrder(s);
  for(const change of [{issueRevision:'2'},{sourceInstance:'another-fixture'},{observedAt:'2000-01-02T00:00:00.000Z'},
    {tenantId:'other'},{workspaceId:'other'},{idempotencyKey:'new-key'}])
    assert.throws(()=>validateWorkOrder(old,{...s,...change}),/workorder_scope_or_evidence_drift/);
  const revised=proposeWorkOrder({...s,issueRevision:'2'});assert.notEqual(revised.orderRef,old.orderRef);
});
test('pilot requires explicit local opt-in and validates tampered order before adapter execution',async t=>{
  const {args}=baseArgs(t);let calls=0;
  const cfg=withRole(defaultFixtureRoles(),'implementer',async task=>{calls++;return implement(task);});
  await assert.rejects(runWorkOrderPilot({...args,configuration:cfg,localFixtureOptIn:false}),/explicit_local_fixture_opt_in_required/);
  await assert.rejects(runWorkOrderPilot({...args,configuration:cfg,order:{...args.order,approvalState:'approved'}}),/workorder_scope_or_evidence_drift/);
  assert.equal(calls,0);
});
test('explicit pilot produces existing proposal with actual timing and separately labeled mock interventions',async t=>{
  const {args}=baseArgs(t);const r=await runWorkOrderPilot(args),m=r.metrics;
  assert.equal(r.receipt.status,'proposal_only');assert.equal(r.order.status,'proposed');assert.equal(r.order.approvalState,'not_requested');
  assert.equal(m.schema,'aion.factory.pilot-metrics.v1');assert.ok(m.measuredElapsedMs>=0);
  assert.deepEqual(m.observedRoleCalls,{planner:1,implementer:1,reviewer:1});
  assert.equal(m.mockPlanApprovalRequests,1);assert.equal(m.mockPlanApprovals,1);assert.equal(m.actualHumanInterventions,null);
  assert.equal(m.humanInterventionMeasurement,'not_measured_synthetic');assert.equal(m.observedRepairAttempts,0);
  assert.equal(m.observedFixtureTestExecutions,2);assert.equal(m.receiptTestEvidenceCount,2);assert.equal(m.proposalDigest,r.receipt.proposalDigest);
  assert.equal(m.actualProviderDispatches,null);assert.equal(m.actualProviderCostUnits,null);assert.equal(m.declaredFixtureDispatches,0);assert.equal(m.declaredFixtureCostUnits,0);assert.equal(m.elapsedEvidence,'local_monotonic_observation');assert.equal(m.authority,'none');
});
test('interchangeable explicit local fixture providers produce same work order/head/diff/authority',async t=>{
  const a=baseArgs(t),b=baseArgs(t);
  const x=await runWorkOrderPilot({...a.args,configuration:defaultFixtureRoles({variant:'a'})});
  const y=await runWorkOrderPilot({...b.args,configuration:defaultFixtureRoles({variant:'b'})});
  assert.deepEqual(x.order,y.order);
  for(const key of ['baseSha','headSha','externalRef','diffSha256','authority','dispatch'])
    assert.equal(x.receipt.proposal[key],y.receipt.proposal[key]);
  assert.deepEqual(x.metrics.observedRoleCalls,y.metrics.observedRoleCalls);
});
test('replayed proposal metrics count zero new role calls, approvals or observed tests',async t=>{
  const {args,s}=baseArgs(t);const first=await runWorkOrderPilot(args);
  const second=await runWorkOrderPilot({...args,journal:s.reopen()});
  assert.deepEqual(second.receipt,first.receipt);assert.equal(second.metrics.replayedProposal,true);
  assert.deepEqual(second.metrics.observedRoleCalls,{planner:0,implementer:0,reviewer:0});
  assert.equal(second.metrics.mockPlanApprovalRequests,0);assert.equal(second.metrics.observedFixtureTestExecutions,0);
  assert.equal(second.metrics.receiptTestEvidenceCount,2);
});
test('repair metrics count measured attempts, fixed scope and no authority',async t=>{
  const {args}=baseArgs(t);let calls=0;
  const cfg=withRole(defaultFixtureRoles(),'implementer',async task=>{calls++;return implement(task,calls===1?'multiply-instead-v1':'fix-addition-v1');});
  const r=await runWorkOrderPilot({...args,configuration:cfg});
  assert.equal(r.receipt.status,'proposal_only');assert.equal(r.metrics.observedRoleCalls.implementer,2);
  assert.equal(r.metrics.observedRepairAttempts,1);assert.equal(r.metrics.proposalRepairCount,1);
  assert.equal(r.metrics.observedFixtureTestExecutions,3);assert.equal(r.metrics.actualProviderDispatches,null);assert.equal(r.metrics.declaredFixtureDispatches,0);
});
test('denied mock plan metrics reflect no implementation/review or test evidence, never approval',async t=>{
  const {args}=baseArgs(t);
  const cfg={...defaultFixtureRoles(),approvePlan:async task=>({approved:false,actorId:task.actorId,digest:task.digest})};
  const r=await runWorkOrderPilot({...args,configuration:cfg});
  assert.equal(r.receipt.status,'denied');assert.deepEqual(r.metrics.observedRoleCalls,{planner:1,implementer:0,reviewer:0});
  assert.equal(r.metrics.mockPlanApprovalRequests,1);assert.equal(r.metrics.mockPlanApprovals,0);assert.equal(r.metrics.observedFixtureTestExecutions,null);
  assert.equal(r.metrics.proposalDigest,null);assert.equal(r.order.status,'proposed');
});
test('incompatible local adapter capability/version/egress cannot bypass existing admission',async t=>{
  const {args}=baseArgs(t);
  for(const changes of [{contractVersion:'2'},{capability:'wrong'},{egress:'internet'},{authority:'granted'},{costUnits:1}]){
    const cfg=defaultFixtureRoles();cfg.adapters['fixture-executor-a']={...cfg.adapters['fixture-executor-a'],...changes};
    await assert.rejects(runWorkOrderPilot({...args,configuration:cfg}),/fixture_adapter_contract_mismatch/);
  }
});
test('wall measurement is observed target only, not claimed real enforcement',async t=>{
  const {args}=baseArgs(t);let i=0;const clock=()=>i++===0?100:15101;
  const r=await runWorkOrderPilot({...args,clock});
  assert.equal(r.metrics.measuredElapsedMs,null);assert.equal(r.metrics.modeledElapsedMs,15001);assert.equal(r.metrics.observedWallTargetExceeded,null);assert.equal(r.metrics.modeledWallTargetExceeded,true);assert.equal(r.metrics.elapsedEvidence,'injected_clock_simulated');
  assert.equal(r.metrics.actualHumanInterventions,null);assert.equal(r.metrics.authority,'none');
});

test('malformed mock approval is never counted as a valid approval',async t=>{
  const {args}=baseArgs(t);
  const cfg={...defaultFixtureRoles(),approvePlan:async task=>({approved:true,actorId:task.actorId,digest:task.digest,authority:'granted'})};
  const r=await runWorkOrderPilot({...args,configuration:cfg});
  assert.equal(r.receipt.status,'failed');assert.equal(r.metrics.mockPlanApprovalRequests,1);assert.equal(r.metrics.mockPlanApprovals,0);
  assert.equal(r.metrics.observedRoleCalls.implementer,0);assert.equal(r.metrics.authority,'none');
});

test('unused adapter with accessor rejected before reading role/run',async t=>{
  const {args}=baseArgs(t);const cfg=defaultFixtureRoles();let touched=false;
  const malicious={...cfg.adapters['fixture-executor-b']};
  Object.defineProperty(malicious,'run',{enumerable:true,get(){touched=true;return async()=>{};}});
  cfg.adapters['fixture-executor-b']=malicious;
  await assert.rejects(runWorkOrderPilot({...args,configuration:cfg}),/pilot_adapter_descriptor/);
  assert.equal(touched,false);
});
test('new scoped observation creates distinct order but reuses unchanged issue receipt, not new evidence',async t=>{
  const {args,s}=baseArgs(t);const first=await runWorkOrderPilot(args);
  const nextSnapshot={...args.snapshot,observedAt:'2000-01-02T00:00:00.000Z'};
  const nextOrder=proposeWorkOrder(nextSnapshot);
  assert.notEqual(nextOrder.orderRef,first.order.orderRef);assert.equal(nextOrder.externalRef,first.order.externalRef);
  const reobserved=await runWorkOrderPilot({...args,snapshot:nextSnapshot,order:nextOrder,journal:s.reopen()});
  assert.deepEqual(reobserved.receipt,first.receipt);assert.equal(reobserved.metrics.replayedProposal,true);
  assert.deepEqual(reobserved.metrics.observedRoleCalls,{planner:0,implementer:0,reviewer:0});
  assert.equal(reobserved.metrics.observedFixtureTestExecutions,0);assert.equal(reobserved.order.approvalState,'not_requested');
});

test('malformed journal replay cannot escape WorkOrder authority or correlation',async t=>{
  const {args}=baseArgs(t);
  for(const raw of [
    {status:'proposal_only',externalRef:'foreign',authority:'granted',dispatch:'enabled',evidenceKind:'synthetic_fixture'},
    {status:'reconciliation_required',externalRef:'foreign',reason:'fixture_checkout_held',authority:'none',dispatch:'disabled',evidenceKind:'synthetic_fixture'},
    {status:'failed',externalRef:args.order.externalRef,reason:'fixture_plan_denied',authority:'granted',dispatch:'disabled',evidenceKind:'synthetic_fixture'},
  ]){
    const journal={claim:()=>({kind:'replay',receipt:raw}),finish:()=>{throw new Error('unexpected write');}};
    await assert.rejects(runWorkOrderPilot({...args,journal}),/invalid_pilot_receipt|pilot_receipt_scope/);
  }
});
test('scope and head evidence of nested replay proposal independently verified; raw report/witness omitted',async t=>{
  const {args}=baseArgs(t);const raw=await import('../src/factory-workflow.mjs').then(({createFixtureFactory,defaultFixtureRoles})=>
    createFixtureFactory({journal:args.journal,...defaultFixtureRoles()}).run(args.order.issue));
  assert.equal(raw.status,'proposal_only');
  for(const update of [
    x=>{x.proposal.authority='granted';},x=>{x.proposal.tenantId='another';},x=>{x.proposal.baseSha='f'.repeat(40);},
    x=>{x.proposal.authorId='forged';},x=>{x.proposal.testEvidence.headSha='1'.repeat(40);},
    x=>{x.trustedFixture.changedPaths=['src/foreign'];},x=>{x.report.history[0].test.exitCode=1;},
  ]){
    const forged=clone(raw);update(forged);forged.proposalDigest=digest(forged.proposal);
    const journal={claim:()=>({kind:'replay',receipt:forged}),finish:()=>{throw new Error('unexpected write');}};
    await assert.rejects(runWorkOrderPilot({...args,journal}),/pilot_|invalid_receipt_/);
  }
  const journal={claim:()=>({kind:'replay',receipt:raw}),finish:()=>{throw new Error('unexpected write');}};
  const ok=await runWorkOrderPilot({...args,journal});
  assert.equal(ok.receipt.dispatch,'disabled');assert.equal(ok.receipt.authority,'none');
  assert.equal(ok.receipt.trustedFixture,undefined);assert.equal(ok.receipt.report,undefined);
  assert.equal(ok.metrics.replayedProposal,true);
});
