#!/usr/bin/env node
import { mkdtempSync,rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FixtureJournal } from './factory-journal.mjs';
import { makeFixtureIssueSnapshot,proposeWorkOrder,runWorkOrderPilot } from './factory-workorder.mjs';

if(process.env.AION_ENVIRONMENT!=='local'||process.env.AION_FACTORY_FIXTURE_ENABLED!=='true'){
  console.error('Synthetic fixture requires AION_ENVIRONMENT=local and AION_FACTORY_FIXTURE_ENABLED=true');
  process.exitCode=2;
}else{
  const dir=mkdtempSync(join(tmpdir(),'aion-workorder-demo-'));let journal;
  try{
    journal=new FixtureJournal(join(dir,'factory-fixture.sqlite3'));
    const snapshot=makeFixtureIssueSnapshot(),order=proposeWorkOrder(snapshot);
    const first=await runWorkOrderPilot({snapshot,order,journal,localFixtureOptIn:true});
    const replay=await runWorkOrderPilot({snapshot,order,journal,localFixtureOptIn:true});
    console.log(JSON.stringify({order,metrics:[first.metrics,replay.metrics]},null,2));
    if(first.receipt.status!=='proposal_only'||!replay.metrics.replayedProposal)process.exitCode=1;
  }finally{if(journal)journal.close();rmSync(dir,{recursive:true,force:true});}
}
