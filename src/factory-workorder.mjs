/** Review-only domain intake/pilot projection. Not a Linear connector, grant, queue or dispatcher. */
import { performance } from 'node:perf_hooks';
import { digest, canonicalJson, hashText, ID_PATTERN, SHA1_PATTERN, SHA256_PATTERN, FIXTURE, strictObject, parseFactoryIssue, makeFixtureIssue, externalRefFor, requireFixture } from './factory-contracts.mjs';
import { createFixtureFactory, defaultFixtureRoles } from './factory-workflow.mjs';

const BOUNDARY=Object.freeze({dispatch:'disabled',authority:'none',evidenceKind:'synthetic_fixture'});
const POLICY=Object.freeze({
  schema:'aion.factory.work-order-profile.v1',
  profileId:'forge.synthetic.fixture.v1',
  proposerActorId:'actor_fixture_intake',
  riskLevel:'R3',
  maxCostUnits:0,
  egress:'none',
  maxRepairs:2,
  wallTargetMs:15000,
  approvalRequired:true,
  ...BOUNDARY,
});
const SNAPSHOT_FIELDS=['schema','source','sourceInstance','tenantId','workspaceId','issueId','issueRevision',
  'repoId','baseSha','allowedPaths','fixtureId','idempotencyKey','observedAt','intentCode'];
const SNAPSHOT_SCHEMA='aion.factory.issue-snapshot.v1';
const INTENT='fixture.arithmetic.add';
function canonicalTime(x) {
  if(typeof x!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(x))return false;
  const d=new Date(x);return Number.isFinite(d.valueOf())&&d.toISOString()===x;
}
export function defaultWorkOrderProfile() { return POLICY; }
/** Fixed trusted local fixture profile, never inferred from caller snapshot or adapter text. */
function checkedProfile(profile) {
  strictObject(profile,Object.keys(POLICY),'workorder_profile_shape');
  requireFixture(digest(profile)===digest(POLICY),'workorder_profile_mismatch');
  return POLICY;
}
function normalizedIssue(snapshot) {
  const s=strictObject(snapshot,SNAPSHOT_FIELDS,'invalid_issue_snapshot_shape');
  requireFixture(s.schema===SNAPSHOT_SCHEMA&&s.source==='normalized_fixture'&&s.intentCode===INTENT&&canonicalTime(s.observedAt),'fixture_snapshot_only');
  const {sourceInstance,tenantId,workspaceId,issueId,issueRevision,repoId,baseSha,allowedPaths,fixtureId,idempotencyKey}=s;
  const issue=parseFactoryIssue({schema:'aion.factory.issue.v1',sourceInstance,tenantId,workspaceId,issueId,
    issueRevision,repoId,baseSha,allowedPaths,fixtureId,idempotencyKey});
  // Canonical values from the existing strict issue schema, not caller object references.
  return {issue,snapshot:Object.freeze({schema:SNAPSHOT_SCHEMA,source:'normalized_fixture',sourceInstance:issue.sourceInstance,
    tenantId:issue.tenantId,workspaceId:issue.workspaceId,issueId:issue.issueId,issueRevision:issue.issueRevision,
    repoId:issue.repoId,baseSha:issue.baseSha,allowedPaths:issue.allowedPaths,fixtureId:issue.fixtureId,
    idempotencyKey:issue.idempotencyKey,observedAt:s.observedAt,intentCode:INTENT})};
}
export function makeFixtureIssueSnapshot(overrides={}) {
  const {schema:_,...issue}=makeFixtureIssue();
  const s={schema:SNAPSHOT_SCHEMA,source:'normalized_fixture',...issue,observedAt:'2000-01-01T00:00:00.000Z',intentCode:INTENT,...overrides};
  return normalizedIssue(s).snapshot;
}
/** Pure admission projection: proposed WorkOrder only, never launches a job or approves. */
export function proposeWorkOrder(snapshot, trustedProfile=POLICY) {
  const policy=checkedProfile(trustedProfile), {issue,snapshot:normalized}=normalizedIssue(snapshot);
  const snapshotDigest=digest(normalized), profileDigest=digest(policy), externalRef=externalRefFor(issue);
  const orderRef='workorder:'+digest([snapshotDigest,profileDigest,externalRef]);
  return Object.freeze({
    schema:'aion.factory.work-order.v1',status:'proposed',orderRef,externalRef,snapshotDigest,profileDigest,
    proposedBy:policy.proposerActorId,
    issue,scope:Object.freeze({repoId:issue.repoId,baseSha:issue.baseSha,allowedPaths:issue.allowedPaths,fixtureId:issue.fixtureId}),
    executionProfile:Object.freeze({profileId:policy.profileId,riskLevel:policy.riskLevel,maxCostUnits:policy.maxCostUnits,
      egress:policy.egress,maxRepairs:policy.maxRepairs,wallTargetMs:policy.wallTargetMs}),
    approvalRequired:true,approvalState:'not_requested',...BOUNDARY,
  });
}
const ORDER_KEYS=['schema','status','orderRef','externalRef','snapshotDigest','profileDigest','proposedBy','issue','scope',
  'executionProfile','approvalRequired','approvalState','dispatch','authority','evidenceKind'];
/** Recompute from current exact snapshot + trusted profile; forged output never confers authority. */
export function validateWorkOrder(order,snapshot,trustedProfile=POLICY) {
  strictObject(order,ORDER_KEYS,'invalid_workorder_shape');
  const expected=proposeWorkOrder(snapshot,trustedProfile);
  requireFixture(digest(order)===digest(expected),'workorder_scope_or_evidence_drift');
  return expected;
}
const localMonotonicClock=()=>performance.now();
function monotonic(clock) {
  const x=clock();requireFixture(typeof x==='number'&&Number.isFinite(x)&&x>=0,'pilot_clock_invalid');return x;
}
function instrumentAdapters(config, counts) {
  const out=Object.create(null);
  for (const key of Object.keys(config.adapters)) {
    const desc=Object.getOwnPropertyDescriptor(config.adapters,key);
    requireFixture(desc&&Object.hasOwn(desc,'value'),'pilot_adapter_descriptor');
    const a=desc.value;
    strictObject(a,['providerId','role','actorId','capability','contractVersion','costUnits','egress','dispatch','authority','evidenceKind','run'],'pilot_adapter_descriptor');
    requireFixture(typeof a.run==='function','pilot_adapter_descriptor');
    // Preserve exact advertised capability/version, safety and actor metadata;
    // the existing factory performs authoritative fixture-contract admission.
    // Trusted local test functions only; no implicit provider fallback or authority.
    const run=a.run,role=a.role;
    out[key]=Object.freeze({...a,run:async (task,options)=>{
      requireFixture(Object.hasOwn(counts,role),'pilot_role_unknown');counts[role]++;
      return run(task,options);
    }});
  }
  return out;
}
const PROPOSAL_KEYS=['schema','tenantId','workspaceId','source','sourceInstance','externalRef','issueId','issueRevision','repoId','baseSha','headSha',
  'allowedPaths','authorId','diffSha256','planApproval','testEvidence','reviewEvidence','ciEvidence','proposalRef','repairCount','dispatch','authority','evidenceKind'];
const hash64=x=>typeof x==='string'&&SHA256_PATTERN.test(x)&&!/^[0]+$/.test(x);
const hash40=x=>typeof x==='string'&&SHA1_PATTERN.test(x)&&!/^[0]+$/.test(x);
function eq(a,b){return digest(a)===digest(b);}
function hasBoundary(r){return r.dispatch==='disabled'&&r.authority==='none'&&r.evidenceKind==='synthetic_fixture';}
function dataArray(a,max) {
  requireFixture(Array.isArray(a)&&Object.getPrototypeOf(a)===Array.prototype&&a.length<=max,'invalid_receipt_history');
  const d=Object.getOwnPropertyDescriptors(a);
  requireFixture(Reflect.ownKeys(d).length===a.length+1&&Array.from({length:a.length},(_,i)=>String(i)).every(k=>
    Object.hasOwn(d,k)&&d[k].enumerable&&Object.hasOwn(d[k],'value')),'invalid_receipt_history');
  return Array.from({length:a.length},(_,i)=>d[String(i)].value);
}
function testRecord(x,stage,head){
  strictObject(x,['evidenceKind','stage','testId','headSha','exitCode','logSha256','testSourceSha256'],'invalid_receipt_test');
  requireFixture(x.evidenceKind==='synthetic_fixture'&&x.stage===stage&&x.testId===FIXTURE.testId&&x.headSha===head&&
    Number.isInteger(x.exitCode)&&x.exitCode>=0&&hash64(x.logSha256)&&hash64(x.testSourceSha256),'invalid_receipt_test');
}
const SAFE_REASONS=new Set(['idempotency_conflict','fixture_checkout_held','fixture_plan_denied','fixture_repair_limit',
  'fixture_adapter_uncertain','fixture_process_uncertain','fixture_unknown','fixture_cleanup_uncertain','fixture_git_failed',
  'fixture_workspace_escape','fixture_base_mismatch','fixture_dirty','fixture_test_changed','fixture_source_changed',
  'fixture_remote_forbidden','fixture_patch_scope','fixture_no_change','fixture_scope_violation','fixture_diff_failed',
  'fixture_test_head_mismatch','invalid_agent_result','agent_result_scope_violation','invalid_role_result',
  'role_result_scope_violation','fixture_plan_scope','invalid_fixture_approval','fixture_review_scope']);
/** Fixture receipts may be replayed from local storage; they are not authority.
 * Fail closed on malformed or cross-scope replay, and return no raw witness/report.
 */
function verifyPilotReceipt(raw,order,roles,planActorId){
  const d=raw&&Object.getOwnPropertyDescriptor(raw,'status');
  requireFixture(d&&Object.hasOwn(d,'value')&&['proposal_only','failed','denied','reconciliation_required'].includes(d.value),'invalid_pilot_receipt');
  const common=['status','externalRef','dispatch','authority','evidenceKind'];
  if(d.value!=='proposal_only'){
    strictObject(raw,[...common,'reason'],'invalid_pilot_receipt');
    requireFixture(hasBoundary(raw)&&raw.externalRef===order.externalRef&&typeof raw.reason==='string'&&ID_PATTERN.test(raw.reason),'pilot_receipt_scope');
    return {receipt:Object.freeze({status:raw.status,externalRef:raw.externalRef,reason:SAFE_REASONS.has(raw.reason)?raw.reason:'fixture_receipt_nonproposal',...BOUNDARY}),testEvidenceCount:null};
  }
  strictObject(raw,[...common,'proposal','proposalDigest','trustedFixture','report'],'invalid_pilot_receipt');
  requireFixture(hasBoundary(raw)&&raw.externalRef===order.externalRef,'pilot_receipt_scope');
  const p=strictObject(raw.proposal,PROPOSAL_KEYS,'invalid_pilot_proposal');
  const issue=order.issue;
  requireFixture(p.schema==='aion.factory.proposal.v1'&&p.source==='forge'&&hasBoundary(p)&&p.externalRef===order.externalRef&&
    ['tenantId','workspaceId','sourceInstance','issueId','issueRevision','repoId','baseSha'].every(k=>p[k]===issue[k])&&
    eq(p.allowedPaths,issue.allowedPaths)&&hash40(p.headSha)&&p.headSha!==issue.baseSha&&hash64(p.diffSha256)&&
    p.authorId===roles.implementer&&Number.isInteger(p.repairCount)&&p.repairCount>=0&&p.repairCount<=order.executionProfile.maxRepairs&&
    raw.proposalDigest===digest(p),'pilot_proposal_scope');
  strictObject(p.planApproval,['actorId','digest'],'invalid_pilot_plan');
  const planDigest=digest([p.tenantId,p.workspaceId,p.sourceInstance,p.issueId,p.issueRevision,p.repoId,p.baseSha,p.allowedPaths,p.authorId,planActorId]);
  requireFixture(p.planApproval.actorId===planActorId&&p.planApproval.digest===planDigest&&
    p.proposalRef==='proposal:'+digest([p.externalRef,p.headSha,p.diffSha256,planDigest]),'pilot_plan_or_reference');
  for(const evidence of [p.testEvidence,p.ciEvidence]){
    strictObject(evidence,['headSha','digest','passed'],'invalid_pilot_evidence');
    requireFixture(evidence.headSha===p.headSha&&evidence.passed===true&&hash64(evidence.digest),'pilot_evidence_scope');
  }
  strictObject(p.reviewEvidence,['actorId','headSha','digest','verdict'],'invalid_pilot_review');
  requireFixture(p.reviewEvidence.actorId===roles.reviewer&&p.reviewEvidence.actorId!==p.authorId&&p.reviewEvidence.headSha===p.headSha&&
    p.reviewEvidence.verdict==='approved'&&hash64(p.reviewEvidence.digest),'pilot_review_scope');
  const w=strictObject(raw.trustedFixture,['kind','active','issueTuple','sourceInstance','authorId','planApproval','headSha','proposalRef','repairCount','diff','changedPaths','testEvidence','ciEvidence','reviewEvidence'],'invalid_pilot_witness');
  requireFixture(w.kind==='synthetic_fixture'&&w.active===true&&eq(w.issueTuple,[p.tenantId,p.workspaceId,p.issueId,p.issueRevision,p.repoId,p.baseSha,p.allowedPaths])&&
    w.sourceInstance===p.sourceInstance&&w.authorId===p.authorId&&eq(w.planApproval,p.planApproval)&&w.headSha===p.headSha&&
    w.proposalRef===p.proposalRef&&w.repairCount===p.repairCount&&typeof w.diff==='string'&&w.diff.length<=4096&&hashText(w.diff)===p.diffSha256&&
    eq(w.changedPaths,p.allowedPaths)&&eq(w.testEvidence,p.testEvidence)&&eq(w.ciEvidence,p.ciEvidence)&&eq(w.reviewEvidence,p.reviewEvidence),'pilot_witness_scope');
  const report=strictObject(raw.report,['evidenceKind','planApproval','history','providerSelection','workspaceEphemeral','actualCI','actualHumanApproval','actualProviderExecution','actualPR'],'invalid_pilot_report');
  strictObject(report.providerSelection,['planner','implementer','reviewer'],'invalid_pilot_report');
  requireFixture(Object.values(report.providerSelection).every(x=>typeof x==='string'&&ID_PATTERN.test(x))&&
    report.evidenceKind==='synthetic_fixture'&&eq(report.planApproval,p.planApproval)&&report.workspaceEphemeral===true&&
    report.actualCI===false&&report.actualHumanApproval===false&&report.actualProviderExecution===false&&report.actualPR===false,'pilot_report_scope');
  const history=dataArray(report.history,order.executionProfile.maxRepairs+1);
  requireFixture(history.length===p.repairCount+1,'pilot_receipt_repair_count');
  let testEvidenceCount=0;
  for(let i=0;i<history.length;i++){
    const x=history[i];const review=x&&Object.hasOwn(x,'review'),ci=x&&Object.hasOwn(x,'fixtureCi');
    strictObject(x,['attempt','headSha','diffSha256','test',...(review?['review']:[]),...(ci?['fixtureCi']:[])],'invalid_receipt_history');
    requireFixture(x.attempt===i&&hash40(x.headSha)&&hash64(x.diffSha256),'invalid_receipt_history');
    testRecord(x.test,'test',x.headSha);testEvidenceCount++;
    if(review){
      strictObject(x.review,['actorId','headSha','diffSha256','testDigest','planDigest','verdict','evidenceKind'],'invalid_receipt_review');
      requireFixture(x.review.actorId===roles.reviewer&&x.review.headSha===x.headSha&&x.review.diffSha256===x.diffSha256&&
        x.review.testDigest===digest(x.test)&&x.review.planDigest===planDigest&&['approved','changes_requested'].includes(x.review.verdict)&&
        x.review.evidenceKind==='synthetic_fixture','invalid_receipt_review');
    }
    if(ci){testRecord(x.fixtureCi,'fixture_ci',x.headSha);testEvidenceCount++; }
    if(i===history.length-1)requireFixture(x.headSha===p.headSha&&x.diffSha256===p.diffSha256&&x.test.exitCode===0&&
      digest(x.test)===p.testEvidence.digest&&review&&x.review.verdict==='approved'&&digest(x.review)===p.reviewEvidence.digest&&
      ci&&x.fixtureCi.exitCode===0&&digest(x.fixtureCi)===p.ciEvidence.digest,'pilot_final_evidence_mismatch');
  }
  // Projection deliberately omits raw synthetic diff, arbitrary journal report
  // and witness. Existing proposal contract retained; no actual approval implied.
  const proposal=JSON.parse(canonicalJson(p));
  return {receipt:Object.freeze({status:'proposal_only',externalRef:order.externalRef,proposal,proposalDigest:digest(proposal),...BOUNDARY}),testEvidenceCount};
}
/** Explicit local synthetic pilot only. Intake never invokes this automatically. */
export async function runWorkOrderPilot({
  order,snapshot,profile=POLICY,localFixtureOptIn=false,journal,configuration=defaultFixtureRoles(),
  clock=localMonotonicClock,
}) {
  requireFixture(localFixtureOptIn===true,'explicit_local_fixture_opt_in_required');
  const validated=validateWorkOrder(order,snapshot,profile);
  requireFixture(typeof journal?.claim==='function'&&typeof journal?.finish==='function','fixture_journal_required');
  strictObject(configuration,['adapters','profile','planApproverId','approvePlan',...(Object.hasOwn(configuration,'timeoutMs')?['timeoutMs']:[])],'pilot_configuration_shape');
  const roleCalls={planner:0,implementer:0,reviewer:0};let mockPlanApprovalRequests=0, mockPlanApprovals=0;
  const adapters=instrumentAdapters(configuration,roleCalls);
  const factory=createFixtureFactory({...configuration,journal,adapters,
    approvePlan:async(task,options)=>{
      mockPlanApprovalRequests++;
      const r=await configuration.approvePlan(task,options);
      // Count only a mock approval that meets the same strict shape/binding
      // validation the underlying fixture subsequently applies.
      try { strictObject(r,['approved','actorId','digest'],'invalid_fixture_approval');
        if(r.approved===true&&r.actorId===configuration.planApproverId&&r.digest===task.digest)mockPlanApprovals++;
      } catch { /* underlying factory rejects the result; no approval counted */ }
      return r;
    }});
  const start=monotonic(clock);
  const rawReceipt=await factory.run(validated.issue);
  const {receipt,testEvidenceCount:receiptTestEvidenceCount}=verifyPilotReceipt(rawReceipt,validated,
    {implementer:adapters[configuration.profile.implementer].actorId,reviewer:adapters[configuration.profile.reviewer].actorId},configuration.planApproverId);
  const finish=monotonic(clock);requireFixture(finish>=start,'pilot_clock_regressed');
  // This is an observed measurement, not a claim to enforce a process-wall
  // deadline. The actual fixture workflow has fixed subprocess/adapter timeouts
  // and a two-repair cap; production wall/resource limits remain Runtime/Infra.
  const elapsedMs=Math.round((finish-start)*1000)/1000;requireFixture(Number.isFinite(elapsedMs),'pilot_clock_invalid');
  const measured=clock===localMonotonicClock;
  const replayedProposal=receipt.status==='proposal_only'&&roleCalls.planner===0&&roleCalls.implementer===0&&roleCalls.reviewer===0;
  const metrics=Object.freeze({
    schema:'aion.factory.pilot-metrics.v1',orderRef:validated.orderRef,externalRef:validated.externalRef,
    status:receipt.status,measuredElapsedMs:measured?elapsedMs:null,modeledElapsedMs:measured?null:elapsedMs,
    elapsedEvidence:measured?'local_monotonic_observation':'injected_clock_simulated',observedRoleCalls:Object.freeze({...roleCalls}),
    mockPlanApprovalRequests,mockPlanApprovals,
    observedRepairAttempts:Math.max(0,roleCalls.implementer-1),
    proposalRepairCount:receipt.proposal?.repairCount??null,
    observedFixtureTestExecutions:replayedProposal?0:receiptTestEvidenceCount,
    receiptTestEvidenceCount,replayedProposal,
    // Mock approval and review are not measurements of real human intervention.
    actualHumanInterventions:null,humanInterventionMeasurement:'not_measured_synthetic',
    // A local fixture port declaration is not telemetry for arbitrary trusted
    // injected JS or an actual external cost meter. Do not fabricate measurements.
    declaredFixtureDispatches:0,declaredFixtureCostUnits:0,actualProviderDispatches:null,actualProviderCostUnits:null,
    providerEvidence:'fixture_declarations_only_external_dispatch_and_spend_not_measured',
    observedWallTargetExceeded:measured?elapsedMs>validated.executionProfile.wallTargetMs:null,
    modeledWallTargetExceeded:measured?null:elapsedMs>validated.executionProfile.wallTargetMs,
    proposalDigest:receipt.proposalDigest??null,
    ...BOUNDARY,
  });
  requireFixture(roleCalls.implementer<=validated.executionProfile.maxRepairs+1,'pilot_repair_limit_exceeded');
  return Object.freeze({order:validated,receipt,metrics});
}
