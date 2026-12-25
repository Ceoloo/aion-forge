/** Synthetic workspace with no caller-provided paths, commands, code, remotes, or credentials. */
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync, readFileSync, lstatSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FIXTURE, requireFixture, hashText, digest } from './factory-contracts.mjs';

const BASE_SOURCE = 'export function add(a, b) { return a - b; }\n';
const TEST_SOURCE = "import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { add } from '../src/add.mjs';\ntest('addition', () => assert.equal(add(2, 3), 5));\n";
const CHANGES = Object.freeze({
  'fix-addition-v1':'export function add(a, b) { return a + b; }\n',
  'multiply-instead-v1':'export function add(a, b) { return a * b; }\n',
});
const GIT = '/usr/bin/git';
const cfg = ['-c','core.hooksPath=/dev/null','-c','commit.gpgsign=false','-c','core.autocrlf=false'];
function env(root) {
  return {PATH:'/usr/bin:/bin', HOME:root, LANG:'C', LC_ALL:'C', TZ:'UTC', GIT_CONFIG_NOSYSTEM:'1',
    GIT_CONFIG_GLOBAL:'/dev/null',GIT_TERMINAL_PROMPT:'0',GIT_AUTHOR_NAME:'AION Fixture',
    GIT_AUTHOR_EMAIL:'fixture@invalid.local',GIT_COMMITTER_NAME:'AION Fixture',
    GIT_COMMITTER_EMAIL:'fixture@invalid.local',GIT_AUTHOR_DATE:'2000-01-01T00:00:00Z',GIT_COMMITTER_DATE:'2000-01-01T00:00:00Z'};
}
function invoke(file, args, root, timeout = 5000) {
  const x = spawnSync(file,args,{cwd:root,env:env(root),encoding:'utf8',timeout,maxBuffer:65536,stdio:['ignore','pipe','pipe'],shell:false});
  requireFixture(!x.error && !x.signal && Number.isInteger(x.status),'fixture_process_uncertain');
  return x;
}
function git(root,args) {
  const x=invoke(GIT,[...cfg,...args],root);
  requireFixture(x.status===0,'fixture_git_failed');
  return x.stdout.trim();
}
function ensureFile(root, relative) {
  const p=join(root,relative);
  requireFixture(lstatSync(p).isFile() && realpathSync(p)===p,'fixture_workspace_escape');
  return p;
}
export function createSyntheticWorkspace() {
  const root=realpathSync(mkdtempSync(join(tmpdir(),'aion-forge-fixture-')));
  try {
    mkdirSync(join(root,'src'),{mode:0o700});mkdirSync(join(root,'test'),{mode:0o700});
    writeFileSync(join(root,FIXTURE.allowedPath),BASE_SOURCE,{mode:0o600,flag:'wx'});
    writeFileSync(join(root,'test/add.test.mjs'),TEST_SOURCE,{mode:0o600,flag:'wx'});
    git(root,['init','--quiet','--object-format=sha1','--initial-branch=fixture','--template=']);
    git(root,['add','--',FIXTURE.allowedPath,'test/add.test.mjs']);
    git(root,['commit','--quiet','--no-gpg-sign','-m','fixture base']);
    const baseSha=git(root,['rev-parse','HEAD']);
    requireFixture(baseSha===FIXTURE.baseSha,'fixture_base_mismatch');
    let headSha=baseSha;
    function verify() {
      requireFixture(git(root,['rev-parse','HEAD'])===headSha && git(root,['status','--porcelain','--untracked-files=all'])==='','fixture_dirty');
      requireFixture(readFileSync(ensureFile(root,'test/add.test.mjs'),'utf8')===TEST_SOURCE,'fixture_test_changed');
      const s=readFileSync(ensureFile(root,FIXTURE.allowedPath),'utf8');
      requireFixture([BASE_SOURCE,...Object.values(CHANGES)].includes(s),'fixture_source_changed');
      requireFixture(git(root,['remote'])==='','fixture_remote_forbidden');
    }
    return Object.freeze({
      baseSha,
      applySymbolicPatch(patch, attempt) {
        verify();
        requireFixture(patch.path===FIXTURE.allowedPath && Object.hasOwn(CHANGES,patch.change) &&
          Number.isInteger(attempt) && attempt>=0 && attempt<=2,'fixture_patch_scope');
        const p=ensureFile(root,FIXTURE.allowedPath),next=CHANGES[patch.change];
        requireFixture(readFileSync(p,'utf8')!==next,'fixture_no_change');
        writeFileSync(p,next);
        git(root,['add','--',FIXTURE.allowedPath]);
        git(root,['commit','--quiet','--no-gpg-sign','-m','fixture change '+attempt]);
        headSha=git(root,['rev-parse','HEAD']);verify();
        const changed=git(root,['diff','--name-only','--no-renames',baseSha,headSha,'--']);
        requireFixture(changed===FIXTURE.allowedPath,'fixture_scope_violation');
        // Hash exact git stdout; no diff text or local path is returned.
        const d=invoke(GIT,[...cfg,'diff','--no-ext-diff','--no-textconv','--no-renames',baseSha,headSha,'--',FIXTURE.allowedPath],root);
        requireFixture(d.status===0 && d.stdout.length>0,'fixture_diff_failed');
        return Object.freeze({baseSha,headSha,diffSha256:hashText(d.stdout),fixtureDiff:d.stdout,allowedPaths:[FIXTURE.allowedPath]});
      },
      runFixedTest(stage, expectedHead) {
        requireFixture((stage==='test'||stage==='fixture_ci') && expectedHead===headSha,'fixture_test_head_mismatch');
        verify();
        const x=invoke(process.execPath,['--test','test/add.test.mjs'],root);
        verify();
        const details={evidenceKind:'synthetic_fixture',stage,testId:FIXTURE.testId,headSha,
          exitCode:x.status,logSha256:digest([x.stdout,x.stderr]),testSourceSha256:hashText(TEST_SOURCE)};
        return Object.freeze({headSha,digest:digest(details),passed:x.status===0,details:Object.freeze(details)});
      },
      close() { rmSync(root,{recursive:true,force:true}); },
    });
  } catch (e) { rmSync(root,{recursive:true,force:true}); throw e; }
}
