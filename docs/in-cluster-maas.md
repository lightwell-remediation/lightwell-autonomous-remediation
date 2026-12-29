# The in-cluster MaaS

> Status: **Proposed** ([ADR-0018](adr/0018-in-cluster-maas.md)). Installed by hand on `bhr6s` and
> validated with a judged run. Deployed from the charts on `ln5ds`
> (2026-12-29): the catalogue lists every model, and `scripts/test-glm-maas.sh`
> passes for `glm-5-3-messages` and `muse-spark-open-messages`. On by default
> (`platform.maas.enabled: true`). The provider hosts go in `local.yaml`.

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

**The provider hosts are not in git, on purpose.** This repository is public,
and the hosts of the TMM MaaS and EnMaaS are internal services. The charts ship
every provider with `endpoint: ""`, and a provider with no endpoint is not
created. Get the hosts from the team, and write them only in `local.yaml`, next
to the cluster's domain. The Red Hat hosted MaaS host is the one in
`MAAS_BASE_URL` of your hosted-MaaS key, without `https://`.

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
        - name: enmaas                       # optional
          api: anthropic                     # x-api-key, not Bearer
          endpoint: <EnMaaS host>
          secretName: enmaas-credentials
```

In `secrets/secrets.env`, the keys the MaaS uses **upstream**:
`TMM_API_KEY`, `MAAS_UPSTREAM_API_KEY` and, for EnMaaS, `ENMAAS_API_KEY`.
`make secrets` turns them into one Secret per provider ([ADR-0007](adr/0007-in-cluster-credential-delivery.md)).

Set `MAAS_IN_CLUSTER=true` there too: the key does not exist before the
cluster does, so `MAAS_BASE_URL` and `MAAS_API_KEY` may stay `CHANGE_ME` on the
first run.

Then, from `deploy/`: `make deploy-all`. It ends with `make maas-key`.

## The key

`make maas-key` (run by `deploy-all`, re-runnable) waits for the subscription
`lightwell-agents` to be `Active`, mints a key with `maas-api`, writes
`MAAS_BASE_URL=https://maas.<cluster domain>` and `MAAS_API_KEY` into
`secrets/secrets.env`, and runs `make secrets`. It never prints the key. A key
that is already there and still answers is kept; `make maas-key FORCE=1` mints a
new one.

`maas-api` mints a key for the user whose token calls it, and that user has to
be in the group of the subscription, so **the login that runs `make` must be
listed in `platform.maas.models.group.users`** (or be in the group some other
way). The token is the one `oc` already holds: nothing is pasted.

The key lasts `MAAS_KEY_TTL`, `2160h` (90 days) by default, enough for a demo.
`maas-api` accepted it on `bhr6s` (RHOAI 3.5, 2026-12-17: expiry 2027-03-17);
if a different version refuses, the script says so and a shorter `MAAS_KEY_TTL`
works. Renewing is the same command.

Check the catalogue answers (`Authorization: Bearer` only, the in-cluster MaaS
rejects `x-api-key` alone):

```bash
curl -s -H "Authorization: Bearer $MAAS_API_KEY" "$MAAS_BASE_URL/v1/models" | jq '.data[].id'
```

## EnMaaS

EnMaaS serves hosted open-weight models over the Anthropic Messages API. The
chart registers four of them when the `enmaas` provider has an endpoint:
`glm-5-3-messages` (`rits/zai-org/glm-5-3`), `muse-spark-open-messages`
(`rits/meta-models/Muse-Spark-Open-816B-A42B-NVFP4`), `inkling-2-small-messages`
(`rits/thinkingmachines/Inkling-2-Small`) and `ergo-messages`
(`rits/Amazon-FMR/Ergo`). Called directly (2026-12-29),
EnMaaS answers `/v1/messages` with `x-api-key` and `anthropic-version`. It
answers 401 to `Authorization: Bearer` alone, and 401 without
`anthropic-version`. That is why the provider is declared with
`api: anthropic`: with the default (`openai`) the gateway sends Bearer and
EnMaaS answers "missing API key". Runs never call it directly. They reach it
through the in-cluster MaaS, with the MaaS key.

Unlike GLM through TMM, EnMaaS accepts a `tool_result` with `is_error: true`
(checked 2026-12-29, both models: 200; `glm-53-flash-messages`: 400). A refused
or failed tool therefore no longer ends the session. It also accepts `thinking`
and `cache_control`.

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
- **The Messages-to-Chat-Completions translation in front of GLM refuses two
  fields Claude Code sends**: `thinking` and `cache_control` on the system
  blocks, each a 400 on the first turn (seen 2026-12-23 on jthxh: the GLM
  candidate of a judged run failed in `analyze` and the judge delivered the
  other). `run-agent.sh` sets `CLAUDE_CODE_DISABLE_THINKING=1` and
  `DISABLE_PROMPT_CACHING=1` for any model whose id does not start with
  `claude-`; with them a plain and a tool-calling turn complete. Which hop
  translates (the Gateway or TMM) was not isolated.
  `scripts/test-glm-maas.sh` checks it on a cluster: the three requests on
  the wire (plain, `thinking`, `cache_control`), then a plain and a
  tool-calling turn of Claude Code in a container with the runtime's
  switches. Exit 0 means GLM works the way the runtime drives it;
  `--no-switches` shows the refusal.
- **Claude Code does not know the GLM model id** and assumes a 1M-token context,
  so automatic compaction may not trigger on a very long session. No error was
  seen in the one judged run.
- **`platform.maas` owns `cluster-monitoring-config`** while
  `userWorkloadMonitoring.enabled` is true. Turn it off if something else does.
