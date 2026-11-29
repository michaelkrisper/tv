# Contributing

## Workflow

1. Every change starts with an issue: a bug report or a feature request.
2. Work on a branch named after the issue. `gh issue develop <issue> --checkout`
   creates `<issue>-<title>`.
3. Open a pull request against `main`. The _Tickets_ check links the issue
   (`Closes #<issue>`); a pull request without a ticket fails.
4. CI runs on every pull request. When all checks are green, _Auto-merge_
   squash-merges it. Open the pull request as a draft while it is not ready.
   Dependabot's updates of npm packages and of the Go module are the
   exception: the server builds the app itself and runs their code, so they
   are read and merged by hand (`gh pr merge --squash`).
5. The merge closes the issue. `main` always holds the latest valid state
   (trunk-based development).

## Versions and releases

- Versions follow [Semantic Versioning](https://semver.org) and exist only as
  git tags (`vMAJOR.MINOR.PATCH`).
- CI tags every merge to `main` with the next patch version.
- A release bundles the changes since the previous one: run
  _Actions → Release → Run workflow_ and pick `minor` or `major`. It tags
  `main` and publishes a GitHub release listing the merged pull requests and
  closed tickets.

## Development

Requirements: Node.js 26 (see [`.nvmrc`](.nvmrc)) and Go 1.24 or newer for the
API service (`npm run serve` and the tests build it).

```sh
npm ci
npm run build                     # fetch data and write dist/ (~10 s)
npm run serve                     # http://localhost:8080
npm run check                     # lint (Biome), unit tests and the API's Go tests
npx playwright install chromium   # once
npm run test:e2e                  # browser tests against dist/
```

Commit messages, comments and identifiers in English; the user interface
stays German.
