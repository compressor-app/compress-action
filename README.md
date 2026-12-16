# Compressor for GitHub Actions

[![CI](https://github.com/compressor-app/compress-action/actions/workflows/ci.yml/badge.svg)](https://github.com/compressor-app/compress-action/actions/workflows/ci.yml) [![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

> **Try Compressor free.** Every account starts with 200 MB of compression and full API access. No credit card needed. [Create a free account](https://app.compressor.app/signup?utm_source=github&utm_medium=readme&utm_campaign=compress-action)

[![Watch the 32-second video: Compressor for GitHub pull requests](https://compressor.app/assets/images/videos/github-action-play.jpg)](https://compressor.app/videos/github-action)

Compresses the images of a pull request with [Compressor](https://compressor.app), commits the smaller files to the branch and comments with the savings.

[Overview and recipes](https://compressor.app/integrations/github-action) · [Documentation](https://compressor.app/docs/api/github-action) · [API keys](https://app.compressor.app/api/keys) · [Help](https://compressor.app/help)

> ### Compressor
>
> Compressed **3 images**, saving **3.92 MB** (86.8%).
>
> The smaller files are in `4f2a91c`.
>
> | File | Before | After | Saved |
> |---|--:|--:|--:|
> | `public/hero.png` | 2.41 MB | 312 kB | 87.1% |
> | `public/team/anna.jpg` | 1.12 MB | 148 kB | 86.8% |
> | `public/team/ben.jpg` | 980 kB | 131 kB | 86.6% |
> | **Total** | **4.51 MB** | **591 kB** | **86.9%** |

## Usage

Add your API key to the repository as a secret named `COMPRESSOR_API_KEY`, and create `.github/workflows/compress-images.yml`:

```yaml
name: Compress images

on:
  pull_request:
    paths: ["**.jpg", "**.jpeg", "**.png", "**.webp", "**.avif"]

permissions:
  contents: write
  pull-requests: write

jobs:
  compress:
    runs-on: ubuntu-latest
    # Pull requests from forks get no secrets and cannot be pushed to
    if: github.event.pull_request.head.repo.full_name == github.repository
    steps:
      - uses: actions/checkout@v4
        with:
          ref: ${{ github.head_ref }}

      - uses: compressor-app/compress-action@v1
        with:
          api-key: ${{ secrets.COMPRESSOR_API_KEY }}
```

`ref: ${{ github.head_ref }}` matters: without it the checkout holds a merge commit that cannot be pushed to the branch, and the action stops before it sends anything.

## What it does

1. Takes the images the pull request adds or changes. After a later push, only the images of that push.
2. Compresses each one in place, in its own format. Nothing is renamed or converted, so nothing that refers to the files breaks.
3. Keeps a result only when it is at least 2% smaller. Images that are already optimized are left exactly as they are, so a second run finds nothing to commit.
4. Commits the smaller files to the branch of the pull request and comments with a table of the savings. The comment is updated on later runs, not repeated.

The commit is made with the token of the workflow, and commits made with that token do not start workflows. The action therefore never triggers itself.

## Inputs

| Input | Default | What it does |
|---|---|---|
| `api-key` | | Your Compressor API key. Required. |
| `paths` | `.` | Files, folders and patterns to look in, one per line. |
| `extensions` | `jpg,jpeg,png,webp,avif` | The file extensions to compress. |
| `level` | | `medium`, `high` or `ultra`. Without it the default of the API is used (`high`). |
| `min-savings` | `2` | Keep a result only when it is at least this many percent smaller. |
| `all-files` | `false` | Compress every matching file, not only the ones the pull request changed. |
| `commit` | `true` | Commit and push the smaller files. With `false` they stay in the workspace for later steps. |
| `commit-message` | `Compress images` | The message of that commit. |
| `comment` | `true` | Comment on the pull request with the savings. |
| `token` | `${{ github.token }}` | The token used to read the pull request and to comment. |

## Outputs

| Output | What it holds |
|---|---|
| `files` | How many files were made smaller. |
| `saved-bytes` | The bytes saved in total. |
| `saved-percent` | The share of the original size that was saved, in percent. |
| `committed` | `true` when a commit was pushed. |
| `commit-sha` | The SHA of that commit. |

## More examples

Only one folder, as small as possible:

```yaml
- uses: compressor-app/compress-action@v1
  with:
    api-key: ${{ secrets.COMPRESSOR_API_KEY }}
    paths: |
      public/images
      docs/assets
    level: ultra
```

Every image in the repository, once, started by hand. Outside a pull request the action takes every matching file and pushes to the branch the workflow runs on:

```yaml
on: workflow_dispatch

permissions:
  contents: write

jobs:
  compress:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: compressor-app/compress-action@v1
        with:
          api-key: ${{ secrets.COMPRESSOR_API_KEY }}
```

Fail a pull request that adds unoptimized images, without changing it:

```yaml
- id: compressor
  uses: compressor-app/compress-action@v1
  with:
    api-key: ${{ secrets.COMPRESSOR_API_KEY }}
    commit: false

- if: steps.compressor.outputs.files != '0'
  run: |
    echo "::error::${{ steps.compressor.outputs.files }} images can be made smaller. Run: npx @compressor-app/cli <files> --in-place"
    exit 1
```

## Good to know

- Every image that is sent counts against the quota of your account, like any other job. The action sends only what a pull request changes, and files that fail leave the rest of the run alone.
- A rejected API key or a used-up quota fails the step and leaves every file as it was.
- The `defaults` of a `.cmpsrrc.json` in the repository apply, as they do to the [command line](https://compressor.app/docs/api/cli). A default that converts images renames them, and the references to them are yours to update.
- On a branch that requires pull requests or signed commits, the push is refused. Use `commit: false` there, together with an action that opens a pull request.
- The action needs no setup step. It downloads [`cmpsr`](https://github.com/compressor-app/compressor-cli), a single binary with no dependencies, from its GitHub release once per runner. The version and the checksum of the download are pinned in this repository (`vendor/cmpsr.json`), and a download that does not match is never run. Runners are supported on Linux and macOS (x64, arm64) and Windows (x64). On a runner that cannot reach github.com, set the environment variable `CMPSR_BINARY` to a `cmpsr` binary of your own.

## Development

```bash
npm test             # unit tests, and the action end to end in a real git repository
scripts/vendor.sh    # pin the latest cmpsr release (version and checksums) in vendor/cmpsr.json
```

The tests need no API key: they run the pinned `cmpsr` against a stand-in for the API. Set `COMPRESSOR_API_URL` and `COMPRESSOR_TEST_KEY` to run them against a real one.

## License

MIT
