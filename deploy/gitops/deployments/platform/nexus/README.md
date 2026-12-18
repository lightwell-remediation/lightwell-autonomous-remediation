# Nexus

Values for the Red Hat CoP chart `sonatype-nexus` 1.1.12. There is no local
chart here: Application `platform-nexus` installs the upstream chart, and
Application `platform-nexus-lightwell` registers the Lightwell proxies after
`nexus-setup` completes.

Decision: [ADR-0019](../../../../../docs/adr/0019-nexus-lightwell-maven-front-end.md).
Install and checks: [docs/nexus.md](../../../../../docs/nexus.md).
