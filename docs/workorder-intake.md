# Proposed WorkOrder intake and synthetic pilot measurements

Review-only, provider-neutral **domain intake** atop Forge's existing synthetic
issue-to-PR fixture. This is neither a real Linear connector nor a new queue,
permission layer, canonical record store or production dispatch service. Do
not infer authorization from a WorkOrder. Core/Runtime/Compute/Sentinel/Data/
Infra remain authoritative; real intake data and durable canonical records
need separately reviewed connector, actor binding and policy approval.

## Versioned input and output

- Input aion.factory.issue-snapshot.v1 is a normalized synthetic snapshot:
  bounded identifiers, exact issue revision/source instance and observed UTC,
  fixture repository/base SHA, allowlisted relative file, idempotency key and
  a fixed symbolic intent. No description/title/body, raw actual issue, provider
  credentials, actor/approval claim, arbitrary path or command is admitted.
- The pure proposeWorkOrder function reuses aion.factory.issue.v1 and its
  stable externalRef. It derives snapshot and trusted fixture-profile digests,
  a stable WorkOrder reference and a fixed synthetic intake actor, while
  retaining the existing issue, base and path scope. Output
  aion.factory.work-order.v1 always has status proposed, approvalRequired true,
  approvalState not_requested, dispatch disabled, authority none and
  evidenceKind synthetic_fixture. It does not invoke any adapter.
- The fixed profile classifies the eventual real operation as R3-review
  intent, with synthetic zero provider-cost and deny-egress intent, bounded
  repairs, a measured 15-second wall **target**. These are a fixture profile,
  not real authority or OS controls. Actual Runtime/Infra enforcement,
  human approval, quotas, isolation and egress verification are still required.
  The pilot records whether the observed elapsed wall time exceeded the target;
  it does not claim to enforce a global sandbox deadline.
- validateWorkOrder recomputes the exact order from current scoped snapshot and
  trusted profile. Any changed revision, observation, source, base or scope,
  caller author/approval/risk/cost claim or mutated order is rejected. It does
  not accept self-calculated digests as authority. A new observed timestamp creates
  a different order reference, but an unchanged underlying issue+idempotency
  scope can replay its old fixture receipt: no fresh evidence or approval is implied.

## Separate opt-in local pilot

runWorkOrderPilot requires explicit localFixtureOptIn and the original exact
snapshot/order. It reuses existing FixtureJournal, planner/implementer/reviewer
roles, mock plan gate, fixed disposable Git/Node fixture and synthetic proposal
contract. Adapter selection is existing explicit compatible local fixture
profile only; no provider SDK/fallback or extra grant. Trusted test functions
are not an isolation sandbox; real provider calls remain disabled.

The output aion.factory.pilot-metrics.v1 reports observed local monotonic elapsed
milliseconds (an injected test clock is explicitly modeled, never measured),
role call counts, observed repairs, mock plan requests/approvals,
and existing receipt/test evidence. An exact replay records zero new role
calls and test executions, not double-counting receipt evidence. Replayed receipts are revalidated for exact
correlation, scope, digest, actor/role and evidence-head bindings, and projected
without raw witness/report. Malformed/corrupt replays fail closed. A denied or
uncertain workflow does not fabricate test counts; unknowns remain null.
actualHumanInterventions is null, because mock approval requests are not a
measurement of real human work. Provider figures are explicitly fixture declarations: zero declared dispatch/cost,
actual external dispatch and spend measurements null. Even trusted injected local
functions are not an egress monitor/cost meter. Do not infer production savings,
measured cloud spend or proven isolation. Proposal-only output and no actual approval.

Run locally on controlled Linux, Node 22.13+, no provider secrets or additional
dependencies:

    npm run check
    AION_ENVIRONMENT=local AION_FACTORY_FIXTURE_ENABLED=true npm run factory:workorder

Demo generates a proposed WorkOrder, explicitly runs the synthetic pilot once
and replays it, and prints only order/metrics. Temporary fixture state removed.
No actual Linear issue, external repository or provider contacted or changed;
no push, PR, merge, deploy or infrastructure mutation through this fixture.
