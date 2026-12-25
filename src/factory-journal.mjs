/** Disposable fixture evidence journal; not the canonical AION Data ledger. */
import { DatabaseSync } from 'node:sqlite';
import { chmodSync, lstatSync, realpathSync, statSync } from 'node:fs';
import { dirname, isAbsolute, basename, join } from 'node:path';
import { canonicalJson, digest, externalRefFor, requireFixture } from './factory-contracts.mjs';

export class FixtureJournal {
  constructor(path) {
    requireFixture(typeof path==='string' && isAbsolute(path) && basename(path)==='factory-fixture.sqlite3','explicit_fixture_journal_required');
    const dir=dirname(path);
    requireFixture(realpathSync(dir)===dir && statSync(dir).isDirectory() && statSync(dir).uid===process.getuid() && (statSync(dir).mode&0o077)===0,'private_fixture_journal_directory_required');
    try { requireFixture(lstatSync(path).isFile() && lstatSync(path).nlink===1 && lstatSync(path).uid===process.getuid() && realpathSync(path)===path,'fixture_journal_escape'); } catch(e) { if(e.code!=='ENOENT')throw e; }
    requireFixture(join(dir,basename(path))===path,'fixture_journal_escape');
    this.db=new DatabaseSync(path); chmodSync(path,0o600);
    this.db.exec('PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS factory_jobs (external_ref TEXT PRIMARY KEY, request_key TEXT UNIQUE NOT NULL, fingerprint TEXT NOT NULL, state TEXT NOT NULL, receipt TEXT)');
  }
  claim(issue) {
    const externalRef=externalRefFor(issue), fingerprint=digest(issue), key=issue.idempotencyKey;
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const byRef=this.db.prepare('SELECT * FROM factory_jobs WHERE external_ref=?').get(externalRef);
      const byKey=this.db.prepare('SELECT * FROM factory_jobs WHERE request_key=?').get(key);
      let result;
      const prior=byRef??byKey;
      if (prior) {
        if (prior.external_ref!==externalRef || prior.request_key!==key || prior.fingerprint!==fingerprint)
          result={kind:'conflict'};
        else if (prior.state==='in_progress') result={kind:'hold'};
        else result={kind:'replay',receipt:JSON.parse(prior.receipt)};
      } else {
        this.db.prepare('INSERT INTO factory_jobs VALUES (?,?,?,?,NULL)').run(externalRef,key,fingerprint,'in_progress');
        result={kind:'claimed',externalRef,fingerprint};
      }
      this.db.exec('COMMIT');return result;
    } catch(e) { this.db.exec('ROLLBACK');throw e; }
  }
  finish(claim, receipt) {
    requireFixture(claim.kind==='claimed' && ['proposal_only','failed','denied','reconciliation_required'].includes(receipt.status),'fixture_invalid_receipt');
    const result=this.db.prepare('UPDATE factory_jobs SET state=?, receipt=? WHERE external_ref=? AND fingerprint=? AND state=?')
      .run(receipt.status,canonicalJson(receipt),claim.externalRef,claim.fingerprint,'in_progress');
    requireFixture(result.changes===1,'fixture_journal_conflict');
  }
  close() { this.db.close(); }
}
