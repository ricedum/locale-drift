# locale-drift

Catch missing translations when a pull request adds a key to your source locale. Existing gaps and copy edits stay out of the report.

```text
locales/ko.json  Missing key: checkout.payNow (added in locales/en.json)
```

## Run locally

Requires Git and Node.js 22 or later. Run these commands in the Git repository you want to check.

```sh
npm install --save-dev locale-drift
npm exec -- locale-drift --source locales/en.json --base origin/main
```

`locales/en.json` and `origin/main` are the defaults. The source path is relative to the Git repository root. Each other JSON file in the same directory is treated as a target locale.

The check compares keys in the source JSON in your working tree with the common ancestor of `HEAD` and `--base`. It includes uncommitted changes. It checks string values in flat and nested objects, ignores arrays, and keeps a key containing a literal dot distinct from a nested path. An empty string counts as a present translation. When the source file itself is new, all of its string keys are checked.

## Run in GitHub Actions

Install `locale-drift` as a dev dependency and check out the pull request with enough Git history to find its common ancestor. After `npm ci`, add this step to your `pull_request` job:

```yaml
- name: Check new translation keys
  env:
    BASE_SHA: ${{ github.event.pull_request.base.sha }}
  run: npm exec -- locale-drift --base "$BASE_SHA"
```

| Exit code | Meaning |
| --- | --- |
| `0` | All new keys are present in the target locales. |
| `1` | At least one target locale is missing a new key. |
| `2` | The check could not run because of an input, file, or Git error. |

Run `npm test` to exercise the CLI in temporary Git repositories.

[MIT](LICENSE)
