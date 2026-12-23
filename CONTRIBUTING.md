# Working on The Harbor

People run their own modified copies and pick updates **one commit at a time**
(`bin/update`), so the commit history is part of the product.

## Rules for commits on `main`

- **One commit, one change**, complete with its tests and docs. Someone must be
  able to take it, or skip it, on its own. Squash-merge pull requests.
- If a change needs an earlier one, say so in the message: `Needs: <commit>`.
- The subject is what people decide on: `Add: ...`, `Fix: ...`, `Update: ...`,
  `Remove: ...`, saying what it does for them. Put the why, and anything they
  must do afterwards, in the body.
- **Never rewrite `main` or move a tag.** Copies remember changes by commit id.
- Do not edit `CHANGELOG.md` by hand; `bin/release` writes it. Never commit a
  `.harbor-updates` file here; it belongs to people's copies.
- Nothing about one particular server goes in git: settings belong in `.env` or
  `config/`, with a commented default in the matching `.example` file. A new
  setting must have a default that keeps existing installs working.

## Releases

Semantic versions: major when people must act or something they use goes away,
minor for features, patch for fixes.

```sh
bin/release 1.1.0 --dry-run
bin/release 1.1.0
git push origin main v1.1.0
```

`bin/update` offers released changes by default, so a change reaches people when
it is released.

## Tests

Node 22+ and git; no dependencies, Docker or network needed.

```sh
node --test
```
