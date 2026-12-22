# Nexus Lightwell registration

One Job, plus a console launcher link. The Job waits for `nexus-setup`,
creates the `lightwell-validated` and `lightwell-remediated` Maven proxies,
and puts them first in `maven-public`. When `clusterDomain` is set, a
ConsoleLink named `nexus` opens `https://nexus-<namespace>.<domain>` from the
OpenShift application menu, with the Nexus repository icon.

The chart names Secret `nexus-lightwell` and ConfigMap `nexus-lightwell-repos`.
`make secrets` creates both. This chart does not render their values.

Decision: [ADR-0019](../../../../../docs/adr/0019-nexus-lightwell-maven-front-end.md).
Behavior: [`specs/platform/nexus.spec.md`](../../../../../specs/platform/nexus.spec.md).
Install and checks: [docs/nexus.md](../../../../../docs/nexus.md).
