# The in-cluster MaaS

> Status: **Proposed** ([ADR-0016](adr/0016-in-cluster-maas.md)). Installed by hand on `bhr6s` and
> validated with a judged run; the charts below reproduce those steps and are
> **not yet validated from git** on a cluster. Opt-in: `platform.maas.enabled`.

Every task of a run reads one endpoint, `MAAS_BASE_URL`, and one key from the
Secret `lightwell-maas`. Only the model changes per candidate
(`--model-a`, `--model-b`, `--judge-model`). To give a candidate a different
vendor than the other, one endpoint has to front them all. This is that endpoint:
the RHOAI 3.5 MaaS (`aigateway.modelsAsAService`) running in the pipeline's own
cluster, with the hosted Red Hat MaaS and the TMM MaaS as upstream providers.

## What gets installed

| Application | Chart | What |
|---|---|---|
| `platform-maas-infra` | `deployments/platform/maas-infra` | Red Hat Connectivity Link (`rhcl-operator`) and the `Kuadrant` CR, User Workload Monitoring, a **dev-grade** PostgreSQL, the `maas-default-gateway` Gateway, and two Jobs: one generates the database Secrets, one creates the Route (`maas.<cluster domain>`) and turns on Authorino TLS |
| `platform-openshift-ai` | `deployments/platform/openshift-ai` | The DSC's `aigateway` and `modelsAsAService` set to `Managed` (a value override when `platform.maas.enabled`) |
| `platform-maas-models` | `deployments/platform/maas-models` | `ExternalProvider`, `ExternalModel`, `MaaSModelRef`, `MaaSAuthPolicy`, `MaaSSubscription` |

The Gateway runs in `ocproute` mode: a ClusterIP Service with a service-ca
certificate behind a re-encrypt Route. No cloud load balancer, no DNS work, and
the Route's certificate is publicly trusted so pods call it without extra CA.

## Enable it

In `deploy/values/local.yaml` (gitignored):

```yaml
platform:
  maas:
    enabled: true
    models:
      group:
        users: [admin]            # who the key is minted for
      providers:
        - name: tmm-maas
          endpoint: <TMM host>    # a host, not a URL
          secretName: tmm-maas-credentials
        - name: redhat-maas
          endpoint: <Red Hat MaaS host>
          secretName: redhat-maas-credentials
```

In `secrets/secrets.env`, the keys the MaaS uses **upstream**:
`TMM_API_KEY` and `MAAS_UPSTREAM_API_KEY`. `make secrets` turns them into one
Secret per provider ([ADR-0007](adr/0007-in-cluster-credential-delivery.md)).

Then, from `deploy/`: `make deploy`, then `make secrets`.

## Mint the key, point the pipeline at it

The key an agent sends is minted by `maas-api` for a member of the group, so a
person with a cluster token does it. See the MaaS documentation of the RHOAI
version in use for the call, then set in `secrets/secrets.env`:

```text
MAAS_BASE_URL=https://maas.<cluster domain>
MAAS_API_KEY=<the minted key>
MAAS_MODEL=claude-sonnet-4-6
```

and run `make secrets` again. Check the catalogue answers (`Authorization: Bearer`
only, the in-cluster MaaS rejects `x-api-key` alone):

```bash
curl -s -H "Authorization: Bearer $MAAS_API_KEY" "$MAAS_BASE_URL/v1/models" | jq '.data[].id'
```

A key lasts as long as it was minted for (36 hours on `bhr6s`); renewing it is
still manual ([ADR-0016](adr/0016-in-cluster-maas.md), open questions).

## Run with a different model per role

```bash
scripts/run-remediation.sh <record> --vulnerability <CVE> --judged \
  --model-a claude-sonnet-4-6 --model-b glm-53-flash-messages \
  --judge-model claude-opus-4-6 --combine-model claude-opus-4-6
```

Model names are the `ExternalModel` names in `platform.maas.models.models`. The
Messages-protocol entry of a non-Anthropic model is `<model>-messages`: the
suffix names the protocol (`/v1/messages`, the only one Claude Code speaks), not
the vendor.

## Known limits

- **The database is dev grade.** One replica, no backup, no HA. Point
  `maas-db-config` at an external PostgreSQL for anything that must survive.
- **GLM through TMM does not close its stream.** The Gateway cuts it at about
  31 s, which every agent turn pays. A candidate on GLM takes about twice as
  long as one on Sonnet (patch about 9.5 min against 5, measured). Claude Code
  2.1.210 or later can bound it with `CLAUDE_BYTE_STREAM_IDLE_TIMEOUT_MS=10000`
  (minimum 10 s); it is not wired into the runtime.
- **Claude Code does not know the GLM model id** and assumes a 1M-token context,
  so automatic compaction may not trigger on a very long session. No error was
  seen in the one judged run.
- **`platform.maas` owns `cluster-monitoring-config`** while
  `userWorkloadMonitoring.enabled` is true. Turn it off if something else does.
