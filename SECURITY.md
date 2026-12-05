# Security policy

## Supported versions

The 1.x line is supported. Security fixes are released as patch versions.

## Reporting a vulnerability

Please report security issues privately through GitHub's **Security advisories**
on this repository:

1. Open the repository's **Security** tab.
2. Choose **Report a vulnerability**.
3. Include the extension version, VS Code version, a minimal reproduction and
   the impact you observed.

Do not open a public issue for a vulnerability, and do not include tokens,
credentials, private schema URLs or other secrets in an issue or a reproduction
file.

## Scope

StringSyntax Colorizer is a local, read-only highlighter. It does not run
workspace code, write source files or collect telemetry. Relevant areas include:

- the extension host code and the tree-sitter runtime;
- schema loading from `file:` and `http(s):` URIs, including redirects, size
  limits and timeouts;
- the vendored grammars and their licenses;
- the private-desktop test harness, which must not touch the active desktop or
  the user's profile.

Remote schemas are treated as untrusted configuration. The extension limits a
fetch to 5 seconds, 2 MB, at most three redirects and a JSON body. A schema that
fails to load leaves the document plain; it is not executed.

## Response

Reports are reviewed on a best-effort basis. A fix is prepared privately and
released as a patch with a changelog entry that does not disclose the exploit
before the fix is available.
