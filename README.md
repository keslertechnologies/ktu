[![GitLab](https://img.shields.io/badge/GitLab-FC6D26?logo=gitlab&logoColor=white)](https://gitlab.com/keslers/ktu)
[![GitHub](https://img.shields.io/badge/GitHub-181717?logo=github&logoColor=white)](https://github.com/keslertechnologies/ktu)
[![npm version](https://img.shields.io/npm/v/@keslers/ktu.svg)](https://www.npmjs.com/package/@keslers/ktu)
[![npm downloads](https://img.shields.io/npm/dm/@keslers/ktu.svg)](https://www.npmjs.com/package/@keslers/ktu)
[![license](https://img.shields.io/npm/l/@keslers/ktu)](https://www.npmjs.com/package/@keslers/ktu)

<img src="https://gitlab.com/keslers/ktu/-/raw/main/ktu.png" alt="KTU" width="200" />

# @keslers/ktu — Keslers Terminal Utility

A CLI tool for streamlining common development workflows.

- Standardized formatting and linting
- Git workflow shortcuts
- Wrangler / Cloudflare deployment shortcuts
- Project file utilities

## Requirements

- Node.js 18+

## Installation

```bash
npm install -g @keslers/ktu
ktu --help
```

## Commands

### Formatting

| Command  | Description                                                                    |
| -------- | ------------------------------------------------------------------------------ |
| `ktu pf` | Format all supported files with Prettier (`--write --ignore-unknown`)          |
| `ktu bf` | Format all supported files with Biome (VCS-aware, respects `.gitignore`)       |
| `ktu bi` | Write a `biome.json` to the current directory (Tailwind CSS + organizeImports) |

### Git

| Command                  | Description                                                                                             |
| ------------------------ | ------------------------------------------------------------------------------------------------------- |
| `ktu gco <branch>`       | Smart checkout: fetch → checkout → pull                                                                 |
| `ktu gr <branch> <onto>` | Smart rebase: fetch → pull both branches → rebase `<branch>` onto `<onto>`                              |
| `ktu go <branch>`        | Git overlay: restore all files to match a branch without changing commits                               |
| `ktu gu`                 | Undo last commit, keep changes staged (`reset --soft HEAD~1`)                                           |
| `ktu gn`                 | ⚠️ Nuke all uncommitted changes (`reset --hard` + `clean -fd`)                                          |
| `ktu gn <branch>`        | ⚠️ Nuke all uncommitted changes, then smart checkout branch                                             |
| `ktu purge` / `ktu gp`   | ⚠️ Purge all untracked & ignored files, then reset tracked files (`clean -ffdx` + `reset --hard`)       |
| `ktu gf <n>`             | Fixup last `n` commits into the one before them (non-interactive rebase)                                |
| `ktu ga [branch]`        | Analyze authorship on a branch (default `main`): line changes, or commits with `-c`                     |

### GitLab

| Command              | Description                                                                                                                                   |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `ktu glm <mr-id>`    | Pull and save a GitLab MR's title, description, and comments via `glab` to `mr-<id>-comments.md` (excludes resolved threads by default)       |
| `ktu gli <issue-id>` | Pull and save a GitLab issue's title, description, and comments via `glab` to `issue-<id>-comments.md` (excludes resolved threads by default) |

`ktu glm` / `ktu gli` options:

| Option                | Description                                                                                               |
| --------------------- | --------------------------------------------------------------------------------------------------------- |
| `-a, --all`           | Include resolved threads as well                                                                          |
| `--json`              | Save output as structured JSON (`mr-<id>-comments.json` / `issue-<id>-comments.json`) instead of Markdown |
| `-s, --system`        | Include GitLab system activity notes                                                                      |
| `-R, --repo <repo>`   | Target another repository (`OWNER/REPO`, `GROUP/NAMESPACE/REPO`, or URL)                                  |
| `-o, --output <file>` | Custom output file path                                                                                   |

> `ktu glm` and `ktu gli` require the `glab` CLI to be installed and authenticated (`glab auth login`).

### Wrangler — Pages (`ktu wp`)

| Command         | Description                                                   |
| --------------- | ------------------------------------------------------------- |
| `ktu wp`        | Build, deploy to Cloudflare Pages, then clean old deployments |
| `ktu wp build`  | Build the project (`tsc -b && vite build`)                    |
| `ktu wp deploy` | Deploy `dist/` to Cloudflare Pages                            |
| `ktu wp clean`  | Delete deployments older than one month                       |

`ktu ga` options:

| Option               | Description                                                                                         |
| -------------------- | --------------------------------------------------------------------------------------------------- |
| `-l, --lines`        | Show lines added, deleted, and changed (default)                                                    |
| `-c, --commits`      | Show commit counts instead of lines (combine with `-l` for both)                                    |
| `-s, --since <date>` | Only count commits after this date (default: `1 year ago`; any git date works, e.g. `3 months ago`) |
| `-u, --until <date>` | Only count commits before this date                                                                 |

> Example: `ktu ga -c -s 2026-01-01 -u 2026-09-30`

> `ktu wp clean` requires `jq` to be installed.

### Testing

| Command    | Description                    |
| ---------- | ------------------------------ |
| `ktu nrit` | Run `npm run integration-test` |
| `ktu nrut` | Run `npm run unit-test`        |
| `ktu mit`  | Run `make integration-test`    |
| `ktu mut`  | Run `make unit-test`           |

### Utilities

| Command      | Description                                                        |
| ------------ | ------------------------------------------------------------------ |
| `ktu spj`    | Sort all `package.json` files in the current and child directories |
| `ktu fpc`    | Add a relative file path comment to the top of all JS/TS(X) files  |
| `ktu update` | Update ktu to the latest published version                         |

## Philosophy

Simplifying and standardizing repeatable tasks common to projects, teams, and development environments. Commands are intentionally terse — short aliases over long flags.

## License

ISC
