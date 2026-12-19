# Security policy

## Supported versions

Security fixes are provided for the latest minor release series only. Use the
newest patch in the [current release series](https://github.com/syaltha0/shutdown-complete/releases/latest).

## Report a vulnerability

Submit a private report through
[GitHub Security Advisories](https://github.com/syaltha0/shutdown-complete/security/advisories/new).
Include the affected version, your deployment setup, the impact, and enough
detail to reproduce the issue on an instance you control. Redact secrets and
personal data. Keep the report private while a fix is coordinated.

Shutdown Complete has one maintainer. Expect an initial reply on a best-effort
basis, usually within a week. Fix timelines depend on severity and complexity.

## Scope

Security flaws in the application or its official deployment defaults are in
scope, including authentication, account isolation, and exposure of private
data through built-in integrations.

Operator misconfiguration is out of scope. Examples include exposing a
deployment without the required TLS or reverse-proxy settings, leaking secrets,
or leaving backups publicly accessible. Contact the operator about issues
specific to their instance.
