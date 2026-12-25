#!/usr/bin/env node
import { mkdtempSync,rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FixtureJournal } from './factory-journal.mjs';
import { createFixtureFactory,defaultFixtureRoles } from './factory-workflow.mjs';
import { makeFixtureIssue } from './factory-contracts.mjs';
if(process.env.AION_ENVIRONMENT!=='local'||process.env.AION_FACTORY_FIXTURE_ENABLED!=='true'){
  console.error('Synthetic fixture requires AION_ENVIRONMENT=local and AION_FACTORY_FIXTURE_ENABLED=true');
  process.exitCode=2;
}else{
  const dir=mkdtempSync(join(tmpdir(),'aion-forge-demo-'));let journal;
  try{
    journal=new FixtureJournal(join(dir,'factory-fixture.sqlite3'));
    const r=await createFixtureFactory({journal,...defaultFixtureRoles()}).run(makeFixtureIssue());
    // Print only structured report; raw synthetic diff stays out of the CLI display.
    console.log(JSON.stringify({status:r.status,reason:r.reason,dispatch:r.dispatch,authority:r.authority,
      evidenceKind:r.evidenceKind,proposal:r.proposal,proposalDigest:r.proposalDigest,report:r.report},null,2));
    if(r.status!=='proposal_only')process.exitCode=1;
  }finally{if(journal)journal.close();rmSync(dir,{recursive:true,force:true});}
}
