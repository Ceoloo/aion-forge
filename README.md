# AION Forge

AION-owned governed development workspace. **v0.2 trust-boundary code is review-only; not production-ready.**

## Present

- v0.1: request schema, Actor/tenant/R3 policy preflight, existing Runtime command transport, disabled Herdr-core interface.
- v0.2: Sentinel verification adapter and same-request credential binding; strictly allowlisted audit event adapter requiring a committed persistence acknowledgment.
- Node 22 security-negative tests, CI, zero installed Herdr binaries.

## Verify

    npm run check
    npm run status

The status command intentionally reports identityWiredToLiveSentinel=false, auditWiredToLiveData=false, engineEnabled=false, runtimeConnected=false and productionReady=false.

## Boundary

    trusted Sentinel verifier -> durable Principal/Actor binding
      -> Forge preflight -> trusted AION Data audit
      -> existing AION Runtime POST /v1/commands
      -> AION Core R3 policy/human approval
      -> future isolated worker -> Herdr-core (DISABLED)

Forge product must not directly query Data or expose a Herdr terminal socket. A trusted Runtime-side adapter will be required before deployment. The proposed forge.session.launch catalog capability is NOT registered.

Read docs/v0.2-trust-boundary.md, docs/security-gates.md, docs/architecture.md, and docs/repository-audit.md.

Herdr-core upstream is Apache-2.0. No Herdr code or binaries are bundled here. Existing GE-001 and AIO-111 production gates are unchanged.

## Issue-to-PR synthetic precursor (review-only)

The provider-neutral factory fixture is a separate local domain flow. It validates a
synthetic issue and immutable scope, uses explicit interchangeable planner,
implementer and reviewer fixture adapters, makes a deterministic change in a
disposable Git repository, tests and reviews the exact head, and emits a
proposal-only evidence package. No provider SDK, model, Herdr process, real
repository write, GitHub PR, production authorization, or actual deployment is
enabled. Real orchestration and authorization remain in AION Core/Runtime.

Node 22.13+ with built-in SQLite is required. From a controlled Linux
development environment (no external dependency install needed):

    npm run check
    AION_ENVIRONMENT=local AION_FACTORY_FIXTURE_ENABLED=true npm run factory:fixture
    npm run status

The demo uses a fresh temporary fixture and removes it; integration tests use an
explicit private SQLite journal to verify restart/idempotency and fail-closed
reconciliation. CI evidence in the package is a **local synthetic CI rehearsal**,
not GitHub CI or human approval. See docs/factory-fixture.md for the contract,
provider seam and gates.

## Proposed WorkOrder intake + synthetic pilot measurements

A normalized synthetic issue snapshot produces a versioned **proposed**
WorkOrder with immutable snapshot/profile digests, scoped base SHA and path,
R3-review intent, zero synthetic provider costs, deny-egress intent and
approval still not requested. It cannot dispatch. Real issue data, source
credentials, caller-supplied approvals or identity, and scope drift rejected.
An explicitly opted-in local pilot reuses the original fixture workflow and
measures elapsed time, role calls, repairs and mock approval counts; it never
claims actual human intervention or production admission.

    AION_ENVIRONMENT=local AION_FACTORY_FIXTURE_ENABLED=true npm run factory:workorder

See docs/workorder-intake.md. No Linear provider, new canonical state, live
execution, production rollout or authorization added.
