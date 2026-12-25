import { createHash } from 'node:crypto';

export const FIXTURE = Object.freeze({
  fixtureId: 'arith-add-v1',
  repoId: 'aion-fixture-repo',
  baseSha: '717ebe422a3cc36de102073cdda22aeb9d6d6d30',
  allowedPath: 'src/add.mjs',
  testId: 'fixture.add.test.v1',
});
export const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
export const SHA1_PATTERN = /^[a-f0-9]{40}$/;
export const SHA256_PATTERN = /^[a-f0-9]{64}$/;
export const SYMBOLIC_CHANGES = Object.freeze(['fix-addition-v1', 'multiply-instead-v1']);

export class FactoryFixtureError extends Error {
  constructor(code) { super(code); this.name = 'FactoryFixtureError'; this.code = code; }
}
export function requireFixture(ok, code) { if (!ok) throw new FactoryFixtureError(code); }

export function strictObject(value, keys, code = 'invalid_shape') {
  requireFixture(value !== null && typeof value === 'object' && !Array.isArray(value) &&
    (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null), code);
  const descriptors = Object.getOwnPropertyDescriptors(value);
  const actual = Reflect.ownKeys(descriptors);
  requireFixture(actual.length === keys.length && actual.every(k => typeof k === 'string' && keys.includes(k) &&
    descriptors[k].enumerable && Object.hasOwn(descriptors[k], 'value')), code);
  return value;
}
function strictArray(value, length, code) {
  requireFixture(Array.isArray(value) && Object.getPrototypeOf(value) === Array.prototype && value.length === length, code);
  const d = Object.getOwnPropertyDescriptors(value);
  requireFixture(Reflect.ownKeys(d).length === length+1 && Array.from({length},(_,i)=>String(i)).every(k =>
    Object.hasOwn(d,k) && d[k].enumerable && Object.hasOwn(d[k],'value')),code);
  return Array.from({length},(_,i)=>d[String(i)].value);
}
export const hashText = value => createHash('sha256').update(value).digest('hex');
export function canonicalJson(value) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value);
  if (typeof value === 'number') {
    requireFixture(Number.isFinite(value), 'invalid_canonical_number'); return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    requireFixture(value.length <= 1024,'invalid_canonical_array');
    return '[' + strictArray(value,value.length,'invalid_canonical_array').map(canonicalJson).join(',') + ']';
  }
  requireFixture(value && typeof value === 'object' && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null), 'invalid_canonical_object');
  const desc = Object.getOwnPropertyDescriptors(value);
  const keys = Reflect.ownKeys(desc);
  requireFixture(keys.every(k => typeof k === 'string' && desc[k].enumerable && Object.hasOwn(desc[k], 'value')), 'invalid_canonical_object');
  return '{' + keys.sort().map(k => JSON.stringify(k) + ':' + canonicalJson(desc[k].value)).join(',') + '}';
}
export const digest = value => hashText(canonicalJson(value));
export function externalRefFor(issue) {
  return 'forge:' + digest([issue.tenantId, issue.workspaceId, issue.issueId, issue.issueRevision, issue.repoId, issue.baseSha, [...issue.allowedPaths].sort()]);
}
const ISSUE_KEYS = ['schema','tenantId','workspaceId','sourceInstance','issueId','issueRevision','repoId','baseSha','allowedPaths','fixtureId','idempotencyKey'];
export function parseFactoryIssue(value) {
  const issue = strictObject(value, ISSUE_KEYS, 'invalid_issue_shape');
  requireFixture(issue.schema === 'aion.factory.issue.v1', 'unsupported_issue_schema');
  for (const k of ['tenantId','workspaceId','sourceInstance','issueId','issueRevision','idempotencyKey'])
    requireFixture(typeof issue[k] === 'string' && ID_PATTERN.test(issue[k]), 'invalid_issue_identifier');
  requireFixture(issue.repoId === FIXTURE.repoId && issue.fixtureId === FIXTURE.fixtureId, 'fixture_only');
  requireFixture(issue.baseSha === FIXTURE.baseSha, 'fixture_base_mismatch');
  const paths=strictArray(issue.allowedPaths,1,'fixture_scope_violation');
  requireFixture(paths[0]===FIXTURE.allowedPath,'fixture_scope_violation');
  return Object.freeze({...issue,allowedPaths:Object.freeze(paths)});
}
export function makeFixtureIssue(overrides = {}) {
  return parseFactoryIssue({
    schema:'aion.factory.issue.v1', tenantId:'tenant-fixture', workspaceId:'workspace-fixture',
    sourceInstance:'forge-fixture-local', issueId:'FORGE-FIXTURE-001', issueRevision:'1',
    repoId:FIXTURE.repoId, baseSha:FIXTURE.baseSha, allowedPaths:[FIXTURE.allowedPath],
    fixtureId:FIXTURE.fixtureId, idempotencyKey:'fixture-request-1', ...overrides,
  });
}
export function makeAgentTask(issue, externalRef, attempt) {
  requireFixture(Number.isInteger(attempt) && attempt >= 0 && attempt <= 2, 'repair_budget_exceeded');
  return Object.freeze({...issue, schema:'aion.factory.agent-task.v1',
    idempotencyKey:'factory:' + digest([issue.idempotencyKey,externalRef,'implementer',attempt]), externalRef,
  });
}
export function parseAgentResult(value, task) {
  const x = strictObject(value,['schema','externalRef','issueId','issueRevision','baseSha','patch','dispatch','authority','evidenceKind'],'invalid_agent_result');
  requireFixture(x.schema === 'aion.factory.agent-result.v1' && x.externalRef === task.externalRef &&
    x.issueId === task.issueId && x.issueRevision === task.issueRevision && x.baseSha === task.baseSha &&
    x.dispatch === 'disabled' && x.authority === 'none' && x.evidenceKind === 'synthetic_fixture','agent_result_scope_violation');
  const patches=strictArray(x.patch,1,'fixture_patch_scope');
  const patch = strictObject(patches[0],['path','change'],'fixture_patch_scope');
  requireFixture(patch.path === FIXTURE.allowedPath && SYMBOLIC_CHANGES.includes(patch.change),'fixture_patch_scope');
  return Object.freeze({path:patch.path,change:patch.change});
}
