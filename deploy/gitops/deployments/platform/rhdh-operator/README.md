# Red Hat Developer Hub operator

Installs the Operator from the OpenShift catalog. The Backstage instance is the
sibling chart [`../rhdh`](../rhdh). Decision: [ADR-0016](../../../../../docs/adr/0016-red-hat-developer-hub.md).

| Setting | Value |
|---|---|
| Namespace | `rhdh-operator` |
| Install mode | All namespaces (OperatorGroup `spec: {}`) |
| Package | `rhdh` |
| Channel | `fast-2.1` (2.1 line; `fast` still tracks 1.10) |
| Approval | Automatic |

`fast` and `fast-1.10` are the channels named first in the 2.1 procedure, and
that same procedure says a move onto 2.1 is a manual switch to `fast-2.1`.

The operator and the instance are two Argo CD Applications, `platform-rhdh-operator`
then `platform-rhdh`. Turn the operator off with `platform.rhdhOperator.enabled: false`.

## References

- [Install the Operator (RHDH 2.1)](https://docs.redhat.com/en/documentation/red_hat_developer_hub/2.1/install-proc_install_the_operator_for_install)
