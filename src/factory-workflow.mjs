/**
 * Local synthetic Issue -> reviewed proposal. Domain orchestration only.
 * No Runtime grant, real agent launch, provider client, PR write, or authority.
 * Future production adapters belong behind the Core HarnessExecutionProvider.
 */
import { FIXTURE, ID_PATTERN, FactoryFixtureError, requireFixture, strictObject, digest,
  parseFactoryIssue, makeAgentTask, parseAgentResult, externalRefFor } from './factory-contracts.mjs';
import { createSyntheticWorkspace } from './factory-fixture-git.mjs';

const BOUNDARY=Object.freeze({dispatch:'disabled',authority:'none',evidenceKind:'synthetic_fixture'});
const ROLE_CAPABILITIES=Object.freeze({planner:'factory.fixture.plan',implementer:'factory.fixture.implement',reviewer:'factory.fixture.review'});
const VERSION='1';
const TEST_ID=FIXTURE.testId;
const MAX_REPAIRS=2;
function roleTask(schema,issue,externalRef,fields={}) {
  return Object.freeze({schema, externalRef, tenantId:issue.tenantId,workspaceId:issue.workspaceId,
    issueId:issue.issueId,issueRevision:issue.issueRevision,repoId:issue.repoId,baseSha:issue.baseSha,
    allowedPaths:issue.allowedPaths,fixtureId:issue.fixtureId,...fields});
}
function boundedResult(schema,task,fields={}) {
  return {schema,externalRef:task.externalRef,...fields,...BOUNDARY};
}
export function makeLocalFixtureAdapter({providerId,role,actorId,run}) {
  requireFixture(typeof providerId==='string'&&ID_PATTERN.test(providerId) && Object.hasOwn(ROLE_CAPABILITIES,role) &&
    typeof actorId==='string'&&ID_PATTERN.test(actorId)&&typeof run==='function','invalid_fixture_adapter');
  return Object.freeze({providerId,role,actorId,capability:ROLE_CAPABILITIES[role],contractVersion:VERSION,
    costUnits:0,egress:'none',dispatch:'disabled',authority:'none',evidenceKind:'synthetic_fixture',run});
}
export function defaultFixtureRoles({variant='a'}={}) {
  requireFixture(variant==='a'||variant==='b','fixture_adapter_unknown');
  const planner=makeLocalFixtureAdapter({providerId:'fixture-planner',role:'planner',actorId:'actor_fixture_planner',
    run: async task=>boundedResult('aion.factory.plan-result.v1',task,{
      baseSha:task.baseSha,allowedPaths:[...task.allowedPaths],testId:TEST_ID,
    })});
  const makeImplementer=providerId=>makeLocalFixtureAdapter({providerId,role:'implementer',actorId:'actor_fixture_implementer',
    run:async task=>boundedResult('aion.factory.agent-result.v1',task,{
      issueId:task.issueId,issueRevision:task.issueRevision,baseSha:task.baseSha,
      patch:[{path:FIXTURE.allowedPath,change:'fix-addition-v1'}],
    })});
  const reviewer=makeLocalFixtureAdapter({providerId:'fixture-reviewer',role:'reviewer',actorId:'actor_fixture_reviewer',
    run:async task=>boundedResult('aion.factory.review-result.v1',task,{
      headSha:task.headSha,diffSha256:task.diffSha256,verdict:'approved',
    })});
  return {
    adapters:{'fixture-planner':planner,'fixture-executor-a':makeImplementer('fixture-executor-a'),
      'fixture-executor-b':makeImplementer('fixture-executor-b'),'fixture-reviewer':reviewer},
    profile:{planner:'fixture-planner',implementer:'fixture-executor-'+variant,reviewer:'fixture-reviewer'},
    planApproverId:'actor_fixture_plan_approver',
    approvePlan: async task=>({approved:true,actorId:'actor_fixture_plan_approver',digest:task.digest}),
  };
}
function select(adapters,key,role) {
  requireFixture(typeof key==='string'&&ID_PATTERN.test(key),'fixture_adapter_unknown');
  const own=Object.getOwnPropertyDescriptor(adapters,key);
  requireFixture(own && Object.hasOwn(own,'value'),'fixture_adapter_unknown');
  const a=own.value;
  requireFixture(a&&a.providerId===key&&a.role===role&&a.capability===ROLE_CAPABILITIES[role]&&
    a.contractVersion===VERSION&&a.costUnits===0&&a.egress==='none'&&a.dispatch==='disabled'&&
    a.authority==='none'&&a.evidenceKind==='synthetic_fixture'&&typeof a.actorId==='string'&&ID_PATTERN.test(a.actorId)&&
    typeof a.run==='function','fixture_adapter_contract_mismatch');
  // Capture reviewed metadata/function; not a sandbox for arbitrary JS plugins.
  return Object.freeze({providerId:a.providerId,actorId:a.actorId,run:a.run});
}
async function bounded(operation,input,timeoutMs) {
  const controller=new AbortController();
  let timer;
  try {
    const timeout=new Promise((_,reject)=>{
      timer=setTimeout(()=>{controller.abort();reject(new FactoryFixtureError('fixture_adapter_uncertain'));},timeoutMs);
    });
    try { return await Promise.race([Promise.resolve().then(()=>operation(input,{signal:controller.signal})),timeout]); }
    catch { throw new FactoryFixtureError('fixture_adapter_uncertain'); }
  } finally { clearTimeout(timer); }
}
function verifyCommon(result,schema,externalRef,fields) {
  strictObject(result,['schema','externalRef',...fields,'dispatch','authority','evidenceKind'],'invalid_role_result');
  requireFixture(result.schema===schema&&result.externalRef===externalRef&&result.dispatch==='disabled'&&
    result.authority==='none'&&result.evidenceKind==='synthetic_fixture','role_result_scope_violation');
  return result;
}
function receipt(status,externalRef,reason,extra={}) {
  return {status,externalRef,...(reason?{reason}:{}),...BOUNDARY,...extra};
}
function approvalDigest(issue,authorId,actorId) {
  return digest([issue.tenantId,issue.workspaceId,issue.sourceInstance,issue.issueId,issue.issueRevision,
    issue.repoId,issue.baseSha,issue.allowedPaths,authorId,actorId]);
}
function compactEvidence(x) { return {headSha:x.headSha,digest:x.digest,passed:x.passed}; }
/** All ports are trusted, injected **local fixture functions**. Providers never supply authority. */
export function createFixtureFactory({journal,adapters,profile,planApproverId,approvePlan,timeoutMs=2000}) {
  requireFixture(typeof journal?.claim==='function'&&typeof journal?.finish==='function','fixture_journal_required');
  strictObject(profile,['planner','implementer','reviewer'],'invalid_fixture_profile');
  requireFixture(Number.isInteger(timeoutMs)&&timeoutMs>=10&&timeoutMs<=5000,'invalid_fixture_timeout');
  const planner=select(adapters,profile.planner,'planner'),implementer=select(adapters,profile.implementer,'implementer'),
    reviewer=select(adapters,profile.reviewer,'reviewer');
  requireFixture(typeof planApproverId==='string'&&ID_PATTERN.test(planApproverId)&&typeof approvePlan==='function'&&
    new Set([planner.actorId,implementer.actorId,reviewer.actorId,planApproverId]).size===4,'fixture_independent_roles_required');

  return Object.freeze({
    async run(rawIssue) {
      const issue=parseFactoryIssue(rawIssue),externalRef=externalRefFor(issue),claim=journal.claim(issue);
      if(claim.kind==='conflict') return receipt('denied',externalRef,'idempotency_conflict');
      if(claim.kind==='hold') return receipt('reconciliation_required',externalRef,'fixture_checkout_held');
      if(claim.kind==='replay') return claim.receipt;
      requireFixture(claim.kind==='claimed','fixture_claim_invalid');
      let result,workspace;const history=[];
      try {
        const planInput=roleTask('aion.factory.plan-task.v1',issue,externalRef,{testId:TEST_ID});
        const plan=verifyCommon(await bounded(planner.run,planInput,timeoutMs),'aion.factory.plan-result.v1',
          externalRef,['baseSha','allowedPaths','testId']);
        requireFixture(plan.baseSha===issue.baseSha&&digest(plan.allowedPaths)===digest(issue.allowedPaths)&&plan.testId===TEST_ID,'fixture_plan_scope');
        const planDigest=approvalDigest(issue,implementer.actorId,planApproverId);
        const response=strictObject(await bounded(approvePlan,Object.freeze({...planInput,authorId:implementer.actorId,actorId:planApproverId,digest:planDigest}),timeoutMs),['approved','actorId','digest'],'invalid_fixture_approval');
        requireFixture(response.actorId===planApproverId&&response.digest===planDigest&&typeof response.approved==='boolean','invalid_fixture_approval');
        if(!response.approved) result=receipt('denied',externalRef,'fixture_plan_denied');
        else {
          const planApproval={actorId:planApproverId,digest:planDigest};
          workspace=createSyntheticWorkspace();
          for(let attempt=0;attempt<=MAX_REPAIRS;attempt++) {
            const task=makeAgentTask(issue,externalRef,attempt);
            // Contract carries a symbolic scoped patch; no arbitrary model-provided code is executed.
            const patch=parseAgentResult(await bounded(implementer.run,task,timeoutMs),task);
            const artifact=workspace.applySymbolicPatch(patch,attempt);
            const tested=workspace.runFixedTest('test',artifact.headSha);
            const row={attempt,headSha:artifact.headSha,diffSha256:artifact.diffSha256,test:tested.details};
            history.push(row);
            if(!tested.passed){if(attempt===MAX_REPAIRS)result=receipt('failed',externalRef,'fixture_repair_limit');continue;}
            const reviewTask=roleTask('aion.factory.review-task.v1',issue,externalRef,{
              headSha:artifact.headSha,diffSha256:artifact.diffSha256,testEvidence:Object.freeze(compactEvidence(tested)),
              authorId:implementer.actorId,planApproval:Object.freeze(planApproval),
            });
            const rv=verifyCommon(await bounded(reviewer.run,reviewTask,timeoutMs),'aion.factory.review-result.v1',
              externalRef,['headSha','diffSha256','verdict']);
            requireFixture(rv.headSha===artifact.headSha&&rv.diffSha256===artifact.diffSha256&&
              ['approved','changes_requested'].includes(rv.verdict),'fixture_review_scope');
            row.review={actorId:reviewer.actorId,headSha:artifact.headSha,diffSha256:artifact.diffSha256,
              testDigest:tested.digest,planDigest:planApproval.digest,verdict:rv.verdict,evidenceKind:'synthetic_fixture'};
            if(rv.verdict!=='approved'){if(attempt===MAX_REPAIRS)result=receipt('failed',externalRef,'fixture_repair_limit');continue;}
            const ci=workspace.runFixedTest('fixture_ci',artifact.headSha);row.fixtureCi=ci.details;
            if(!ci.passed){if(attempt===MAX_REPAIRS)result=receipt('failed',externalRef,'fixture_repair_limit');continue;}
            const reviewEvidence={actorId:reviewer.actorId,headSha:artifact.headSha,digest:digest(row.review),verdict:'approved'};
            const proposal={
              schema:'aion.factory.proposal.v1', tenantId:issue.tenantId, workspaceId:issue.workspaceId,source:'forge',
              sourceInstance:issue.sourceInstance,externalRef,issueId:issue.issueId,issueRevision:issue.issueRevision,
              repoId:issue.repoId,baseSha:issue.baseSha,headSha:artifact.headSha,allowedPaths:[...issue.allowedPaths],
              authorId:implementer.actorId,diffSha256:artifact.diffSha256,planApproval,testEvidence:compactEvidence(tested),
              reviewEvidence,ciEvidence:compactEvidence(ci),proposalRef:'proposal:'+digest([externalRef,artifact.headSha,artifact.diffSha256,planDigest]),
              repairCount:attempt,...BOUNDARY,
            };
            // Synthetic counterpart for cross-repo conformance. In real operations
            // only Runtime/Data trusted records may establish evidence or authority.
            const trustedFixture={
              kind:'synthetic_fixture',active:true,issueTuple:[issue.tenantId,issue.workspaceId,issue.issueId,issue.issueRevision,issue.repoId,issue.baseSha,[...issue.allowedPaths]],
              sourceInstance:issue.sourceInstance,authorId:implementer.actorId,planApproval,
              headSha:artifact.headSha,proposalRef:proposal.proposalRef,repairCount:attempt,diff:artifact.fixtureDiff,
              changedPaths:[...artifact.allowedPaths],testEvidence:proposal.testEvidence,ciEvidence:proposal.ciEvidence,reviewEvidence,
            };
            result=receipt('proposal_only',externalRef,null,{proposal,proposalDigest:digest(proposal),trustedFixture,
              report:{evidenceKind:'synthetic_fixture',planApproval,history,providerSelection:{
                planner:planner.providerId,implementer:implementer.providerId,reviewer:reviewer.providerId},
                workspaceEphemeral:true,actualCI:false,actualHumanApproval:false,actualProviderExecution:false,actualPR:false}});
            break;
          }
          if(!result)result=receipt('failed',externalRef,'fixture_repair_limit');
        }
      } catch(e) {
        const code=e instanceof FactoryFixtureError?e.code:'fixture_unknown';
        const uncertain=['fixture_adapter_uncertain','fixture_process_uncertain','fixture_unknown'].includes(code);
        result=receipt(uncertain?'reconciliation_required':'failed',externalRef,code);
      } finally {
        if(workspace) {
          try{workspace.close();}
          catch{result=receipt('reconciliation_required',externalRef,'fixture_cleanup_uncertain');}
        }
      }
      // A journal write failure leaves the durable claim held; never rerun.
      journal.finish(claim,result);
      return result;
    }
  });
}
