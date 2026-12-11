# Security Policy

## Supported Versions

Only the latest commit on the `main` branch, deployed to
[GitHub Pages](https://camiu01.github.io/PolySheet/), is actively maintained.

| Version | Supported |
| ------- | --------- |
| latest  | ✅ |
| legacy  | ❌ |

## Reporting Issues

PolySheet is a local-first, client-side PWA with no backend and no accounts.
Character data stays in the browser; browser data and exported backups are not encrypted.

1. For bugs, open a [standard GitHub issue](https://github.com/camiu01/PolySheet/issues) with exact reproduction steps.
2. For security flaws, open a [Private Vulnerability Report](https://github.com/camiu01/PolySheet/security/advisories/new) instead of a public issue.

### Input surfaces to keep hardened

- **System and catalog imports** (JSON links, GitHub folders, exported folders): untrusted content, never executed or injected as HTML.
- **Formulas** in imported definitions: evaluated by the app's own evaluator, never with `eval`.
- **Backup restore and character-export import**: validated before being written to browser storage.
- **Service worker**: same-origin app shell; report any cross-origin cache poisoning.
