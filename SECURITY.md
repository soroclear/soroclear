# Security Policy

## Scope

SoroClear is a **preview and readability tool**, not a security guarantee. See
[docs/THREAT_MODEL.md](docs/THREAT_MODEL.md) for what it can and cannot detect.

That said, bugs in SoroClear could cause users to misunderstand a transaction's
effects, which is a security-relevant issue.

## Reporting a vulnerability

If you discover a security vulnerability in SoroClear, please report it
responsibly:

1. **Do NOT open a public GitHub issue.**
2. Use GitHub's private vulnerability reporting, enabled on this
   repository: go to the
   [Security tab](https://github.com/soroclear/soroclear/security) and
   click **Report a vulnerability**, or go directly to
   [github.com/soroclear/soroclear/security/advisories/new](https://github.com/soroclear/soroclear/security/advisories/new).
   Include:
   - A description of the vulnerability.
   - Steps to reproduce.
   - The potential impact (e.g. "could cause a malicious transfer to be
     displayed as benign").
3. We will acknowledge your report within 48 hours and aim to publish a fix
   within 7 days for critical issues.

## Supported versions

| Version | Supported |
| ------- | --------- |
| 0.x     | ✅ Yes    |

## Disclosure policy

We follow coordinated disclosure. We will:

1. Confirm the vulnerability.
2. Develop and test a fix.
3. Release the fix.
4. Credit the reporter (unless they prefer anonymity).
5. Publish a security advisory.
