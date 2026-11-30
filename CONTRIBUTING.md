# Contributing

Bug reports and small, focused fixes are welcome.

- Read the [developer guide](docs/development.md) first. It explains how the code fits together and the decisions to keep.
- This project stays small on purpose. Propose a new feature or dependency in an issue before writing it.
- Accessibility (WCAG 2.2 AA), donor privacy and accurate totals are requirements, not extras.
- Use made-up data only. Never include a real donation email, donor name, payment address, spreadsheet or script address. Fictional identifiers start with `FICTIONAL` or `EXAMPLE`.
- Automated tests must never contact PayPal, Cash App or Google.
- Run `npm run verify` before sending a change, and say what you could not check.
- If a provider changed a notification's layout, describe the change with invented values. Never paste the real email.
