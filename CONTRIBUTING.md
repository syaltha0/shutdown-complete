# Contributing

See the [development guide](docs/development.md) for local setup. Follow the
[Code of Conduct](CODE_OF_CONDUCT.md) when participating in the project.

- Write commit messages in English and give each meaningful change its own
  commit. Explain what changed and why.
- Add UI text to both `client/src/lib/words/en/<area>.tsx` and
  `client/src/lib/words/tr/<area>.tsx`.
- Keep the UI achromatic. Use `#1d5fbf` as the single data colour on the
  primary data element. Use Jost for typography and avoid gradients, glow,
  and emoji.
- Keep secrets only in `.env`. Add new environment variables with empty values
  in `.env.example` and document them in the README settings table.

Before opening a pull request, run `npm run typecheck`, `npm run build`,
`npm test`, `npm run lint:taste`, and the relevant `node tools/e2e/<name>.mjs` scripts. For
visible changes also run `node tools/e2e/a11y-axe.mjs` (WCAG 2.2 A/AA). A new browser check belongs in
`tools/e2e/run.mjs` so the full suite runs it. Describe the checks you ran in the pull request.

Contributions are licensed under [AGPL-3.0-only](LICENSE).
