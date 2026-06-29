# Security Policy

## Supported Versions

This project is in alpha. Security fixes are targeted at the current default
branch and the latest published extension version.

## Reporting A Vulnerability

Please do not file public issues for security-sensitive reports.

Use GitHub private vulnerability reporting if it is enabled for the repository.
If private reporting is not available, contact the maintainers privately before
publishing details.

## Scope

Relevant reports include:

- Unsafe execution behavior caused by this extension.
- Unsafe handling of notebook-rendered content.
- Command injection or argument handling bugs in runtime launch paths.
- Accidental leakage of workspace data through extension commands.

Mantra itself is experimental and is not a sandbox. Do not run untrusted Mantra
programs or notebooks.
