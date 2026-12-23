# Workarounds

Active workarounds applied in this project. Each entry documents a known issue and its temporary fix.

## Trusted Profile Analyzer runs on a separate cluster

- **Date**: 2026-10-23
- **Affected version**: Red Hat Trusted Profile Analyzer 3.1 (Trustify 3.1.0), Milestone 1
- **Bug/Issue**: no upstream issue — a project scoping decision. Tracked in
  [ROADMAP — Phase 3](ROADMAP.md#phase-3-inventory-validation-tpa)
- **Expected resolution**: Milestone 2 (RH One 2027) — TPA on the pipeline's
  own cluster
- **Status (2026-11-30)**: the in-cluster install is written
  ([ADR-0013](adr/0013-trusted-profile-analyzer-in-cluster.md),
  `deploy/gitops/deployments/platform/tpa/`, `platform.tpa`) and validated on
  two clusters, the second from scratch. What stays blocked is the Lightwell
  data in TPA (TC-7303 entry below): with TPA 3.1.2 the pull request's TPA
  section reports `CVE-2026-68079` as "not reported" in both inventories. Delete
  this entry when the comparison can be shown.

### Problem

The pipeline's cluster has the `rh-tpa` operator (3.1.1) installed and no
instance. Standing one up is not just an operand: to say that
the Lightwell rebuild fixes the CVE, TPA needs the Lightwell integration and the
Lightwell OSV records loaded. A TPA on another RHDP cluster (Roman's) already
has both, plus the demo application's 1.0.0 and 1.0.1 inventories.

### Workaround

The `sbom` task's `validate` step talks to that instance over its public
route. Nothing in the pipeline knows it is remote: the URL, the Keycloak
token endpoint and an OIDC client (client-credentials grant) live in the
optional `lightwell-tpa` Secret, filled from `secrets/secrets.env` by
`scripts/push-secrets.sh tpa`. The application's baseline inventory is
registered once with `scripts/tpa-onboard.sh`.

What this costs:

- **The RHDP cluster expires.** The Act 4 recording has to happen while it
  exists.
- **A replicator has no TPA.** The Secret is optional: without it the step
  records that there was nothing to validate against and the pull request
  carries no TPA section. Everything else runs unchanged.
- **Egress** from `lightwell-agents` to a public route on another cluster.
- **A fresh copy of a template cannot be onboarded on a shared instance.**
  TPA deduplicates an inventory it already holds: uploading the copy's
  `sbom.json`, identical to the original's, returns the existing SBOM with the
  original application's labels, and no baseline is ever found under the
  copy's name. Found replicating on 2026-10-27: `tpa-onboard.sh` reported
  success and the pull request said no baseline was registered. This is why
  TPA was taken out of the replication guide.
- **Onboard before the run.** The `sbom` task looks the baseline up while the
  run is in progress; registering it afterwards leaves that run without one.

### How to verify the fix

When TPA runs on the pipeline's cluster with the Lightwell OSV records
loaded: point the four `TPA_*` values in `secrets/secrets.env` at it, run
`scripts/push-secrets.sh tpa` and `scripts/tpa-onboard.sh`, and do a real run.
The pull request's *Inventory validated in Trusted Profile Analyzer* section
should show the vulnerability affected in the baseline and gone on the branch.
Then delete this entry. No code changes — the instance is configuration.

## TPA 3.1.1 refuses Lightwell credentials mounted from a Secret

- **Date**: 2026-11-27 (applied in the `tpa` chart, verified on a cluster)
- **Affected version**: Red Hat Trusted Profile Analyzer 3.1.1 and 3.1.2
- **Bug/Issue**: [TC-7588](https://redhat.atlassian.net/browse/TC-7588)
- **Expected resolution**: not announced

### Problem

The importer logs `file credential source is disabled; set
IMPORTER_CREDENTIAL_PATHS to allow one or more paths` and never reads the
Lightwell repositories.

### Workaround

Set `IMPORTER_CREDENTIAL_PATHS` on the `importer` Deployment to the directory
the `rhtpa-rhlw-creds` Secret is mounted at. The operator's chart has no value
for it: `modules.importer.credentialPaths` and `extraEnv` are accepted by the CR
and ignored (checked on 3.1.2), so a PostSync Job
(`templates/importer-credential-paths.yaml`) runs `oc set env` once the
operator has created the Deployment. Found in
[rmarting/rhtpa-openshift-demo](https://github.com/rmarting/rhtpa-openshift-demo#unable-to-authenticate-to-lightwell-network-repositories).

### How to verify the fix

Remove the Job and check that the importer logs no `file credential source is
disabled` error. Then delete this entry.

## Curated dataset while the Lightwell importers stay off

- **Date**: 2026-12-17
- **Affected version**: Red Hat Trusted Profile Analyzer 3.1.x (`stable-v3`).
  Expected to lift on 3.2
- **Bug/Issue**: the published Lightwell OSV does not describe the demo fixes
  the way this pipeline needs (ecosystem name, affected ranges, and which
  advisory carries the CVE). Tracked with
  [TC-7303](https://redhat.atlassian.net/browse/TC-7303) below
- **Expected resolution**: Trusted Profile Analyzer 3.2, then turn the
  importers back on and stop uploading the zip

### Problem

The HTTP importers (Java remediated, Python remediated, and the public
osv.dev repository) would load Lightwell's own advisories. Those records do
not match the remediated package versions this demo has to show, so a
customized set of OSV and CVE documents is what TPA should hold instead.

### Workaround

The importers are declared and **disabled**
(`lightwell.importers.*` / `platform.tpa.lightwellImporters`, all false).

After `make deploy-all`, once `deployment/server` in `trusted-profile-analyzer`
is Available, and before `make tpa-load` and `make tpa-onboard`:

```bash
make -C deploy tpa-dataset-load
```

That command zips `lightwell/datasets/osv` (`GHSA-*.json`) and
`lightwell/datasets/cve` (`CVE-*.json`) into `lightwell/datasets/lw-dataset.zip`
and posts the archive to `POST /api/v3/dataset`. The zip is gitignored and
rebuilt on every run. A file in those folders whose name is not an advisory
id is left out. Re-run it after the JSON changes.

`make tpa-load` still sends the broader Lightwell record set through the
advisory API (the next section). It does not replace this dataset.

### How to verify the fix

On TPA 3.2, set the importer flags to true, confirm the importer log shows the
Lightwell repositories loading, and delete this entry and
`scripts/tpa-dataset-load.sh` if the curated zip is no longer required.

## TPA 3.1.1 rejects the Lightwell Maven ecosystem

- **Date**: 2026-11-27 (workaround applied and run on a cluster)
- **Affected version**: Red Hat Trusted Profile Analyzer 3.1.1 and **3.1.2**
  (`stable-v3` resolves to 3.1.2; the importer still logs the error there)
- **Bug/Issue**: [TC-7303](https://redhat.atlassian.net/browse/TC-7303)
- **Expected resolution**: the issue says 3.1.2, which did not fix it. Unknown.

### Problem

The importer rejects every record whose ecosystem is `Red Hat Lightwell:Maven`
(`unknown variant ... expected Ecosystem`), so the Java remediation records
never reach the instance.

### Workaround

Load the records through the API with the ecosystem rewritten from
`Red Hat Lightwell:Maven` to `Maven`: `scripts/tpa-load-lightwell.sh`. TPA
accepts them that way (HTTP 201; 303 of 303 records loaded on 2026-11-27) and
matches on the purl, the affected range and the fixed version, which are
untouched. The cost is that a record no longer says it came from Lightwell.
Run it after `make secrets` and before the first run; rerun it to pick up new
records. The Roman's reference deployment
([rmarting/rhtpa-openshift-demo](https://github.com/rmarting/rhtpa-openshift-demo))
has no workaround, only the note that 3.1.2 would fix it, which it did not.

### Checked on a fresh cluster, 2026-11-30: the demo CVE cannot be shown

`CVE-2026-68079` exists only in the hash-named records, so with TPA 3.1.2:

- the importer rejects those records (about 1,460 `unknown variant` errors in
  one pass) and ingests only the older `x_RHLW-CVE-*` ones, which link their CVE
  through the id, and the repository has none for this CVE;
- the 317 records `make tpa-load` uploads are accepted but carry no
  vulnerability (the CVEs are in `upstream`);
- result: the baseline of the demo application shows 0 vulnerabilities and the
  pull request's TPA section says "not reported" for both inventories. The
  agent's patch itself is correct (`cxf.version` 4.2.2 -> 4.2.2.rhlw-00006).

Validate again with a TPA that reads the Lightwell ecosystem (or `upstream`).
Not worked around on purpose: it would mean rewriting Lightwell's records
beyond the ecosystem name. Roman's reference deployment has the same open issue
and has started importing the Lightwell VEX repository
(`redhat-lightwell-vex-java-remediated`, disabled in his repo); untested here.

### What the workaround does not solve (seen 2026-11-27, not fixed here on purpose)

The loader changes one thing in a record, the ecosystem, and nothing else. Two
effects of leaving the rest as Lightwell publishes it, to report to whoever owns
TC-7303:

- **A hash-named record has no CVE for TPA.** The CVEs it fixes are in
  `upstream`, and TPA links vulnerabilities by `id` and `aliases`: the advisory
  loads with no vulnerability and matches nothing. The older
  `x_RHLW-CVE-<cve>-<version>` records carry the CVE in the id and do link.
  Whether copying `upstream` into `aliases` works is not verified.
- **One advisory per release line, all `introduced: "0"`.** TPA reads the range,
  not `versions`, so a fixed version can still count as affected by the advisory
  of a higher line (1.5.38.rhlw-00006 against the 1.6.1 line's fix). The
  `x_RHLW-*` records the importer loads untouched behave the same.

### How to verify the fix

The importer log shows no `Red Hat Lightwell:Maven` error. Then delete this
entry and `scripts/tpa-load-lightwell.sh`. Still to check: a CVE fixed by a
Lightwell rebuild shows as fixed in the pull request's TPA section.

## The Kuadrant operator starts before the Gateway API provider exists

- **Date**: 2026-12-18
- **Affected version**: Red Hat Connectivity Link 1.4.3 (Kuadrant operator 1.5.3)
  on OpenShift 4.22.25, seen on a clean cluster (`7t7sb`) with `platform.maas`
- **Bug/Issue**: no upstream issue found or verified. The operator's own status
  message asks for the restart ("please restart Kuadrant Operator pod once
  dependency has been installed"), so this is its documented behaviour today
- **Expected resolution**: unknown. Delete this entry when the operator
  re-detects the provider by itself, or when `maas-infra` orders the
  GatewayClass before the Subscription (see Options)

### Problem

`platform-maas-infra` applies the RHCL Subscription at wave 0 and the
GatewayClass `openshift-default` at wave 4. The GatewayClass is what makes
OpenShift install the Gateway API provider (`istiod-openshift-gateway` and the
Istio CRDs). The Kuadrant operator looks for that provider once, at start: its
log says `istio is not installed. skipping related watches and reconcilers` and
it never looks again. The `Kuadrant` CR stays `Ready=False`, the MaaSAuthPolicy
stays `Pending`, the MaaSSubscription `Degraded`, and `make maas-key` fails
after 900 s with "the MaaS subscription or its policy is not Active".

### Workaround

Job `maas-kuadrant-provider` (`maas-infra`, wave 5, Sync hook). It waits up to
five minutes for the `Kuadrant` CR to be Ready. If it is not, and the message
names the Gateway API provider, it deletes the operator pod once and waits up
to five more minutes. When the CR is already Ready it does nothing. By hand:

```bash
oc delete pod -n kuadrant-system -l control-plane=controller-manager,app=kuadrant
```

A `rollout restart` of the Deployment does not work: OLM owns it and reverts
the change, so the pod keeps its age.

### Options

Ordering is the cause and a better fix: the GatewayClass before the
Subscription, with a Job in between that waits for `istiod` and the Istio CRDs.
Not done yet. The restart Job is the smaller change and also covers a cluster
where Kuadrant already started badly.

### How to verify the fix

On a clean cluster, after the first sync: `oc get maassubscription
lightwell-agents -n models-as-a-service` reports `Active` without anyone
touching the operator. Only the "already Ready, nothing to do" path was run
on a live cluster; the restart path needs a cluster where Kuadrant starts first.

## odh-model-controller builds the Authorino TLS EnvoyFilter only once

- **Date**: 2026-12-22
- **Affected version**: RHOAI 3.5.6 (`odh-model-controller`, controller
  `gateway-auth-bootstrap`) with Red Hat Connectivity Link 1.4.3, seen on a
  clean RHDP cluster (`fzl25`) with `platform.maas`
- **Bug/Issue**: no upstream issue found or verified
- **Expected resolution**: unknown. Delete this entry when the controller
  watches the `Authorino` CR, or when Authorino TLS can be declared before the
  Gateway exists (ADR-0018, open question on the TLS bootstrap)

### Problem

The Gateway carries `security.opendatahub.io/authorino-tls-bootstrap: "true"`.
`odh-model-controller` reconciles it and, only if Authorino already listens
with TLS, creates the EnvoyFilter `<gateway>-authn-ssl`, which gives the
gateway's cluster towards Authorino (port 50051) a TLS transport socket. The
`maas-finish` Job turns Authorino TLS on a few seconds after the Gateway is
created. The controller saw TLS disabled, logged
`Authorino TLS is not enabled, skipping EnvoyFilter creation`, and never looked
again: it does not watch Authorino.

The gateway then speaks plaintext gRPC to a TLS listener. Every call that goes
through the AuthPolicy, even one with a bogus token, returns
`500 Internal Server Error.`, the gateway logs
`kuadrant_wasm_shim: gRPC status code is not OK`, and `make maas-key` fails
eight times with `no JSON`. `/maas-api/health` still answers 200, because it
is not behind the policy.

### Workaround

`maas-finish` (`maas-infra`, wave 6) annotates the Gateway once Authorino has
rolled out with TLS, which makes the controller reconcile it again, and waits
for `<gateway>-authn-ssl` to exist. By hand:

```bash
oc annotate gateway maas-default-gateway -n openshift-ingress \
  lightwell.dev/authorino-tls="$(date +%s)" --overwrite
oc get envoyfilter maas-default-gateway-authn-ssl -n openshift-ingress
```

### How to verify the fix

`curl -X POST https://maas.<domain>/maas-api/v1/api-keys -H 'Authorization:
Bearer bogus'` answers 401, not 500, and `make maas-key` mints a key. On
`fzl25` the annotation by hand fixed it at once: 401 for a bogus token, a key
minted, the catalogue listing four models and Sonnet replying. The Job path
itself has not yet run on a fresh cluster.
