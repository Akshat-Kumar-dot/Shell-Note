# Contributing to ShellNote

Thanks for your interest in ShellNote. Bug reports, ideas and pull requests are all welcome.

## Before you start

- **Bugs:** search the [issues](https://github.com/Akshat-Kumar-dot/Shell-Note/issues) first, then open one with
  the steps to reproduce it, what you expected and what happened.
- **Titles:** say where it is, then what goes wrong or what you would like, so the list can be read without opening
  each one: "Tables: a dragged row jumps back on release", "Sync: keep notes the same through OneDrive". One problem
  to an issue.
- **Larger changes:** open an issue to talk about the idea before writing the code, so your time is not spent on
  something that cannot be merged.
- **Security problems:** do not open a public issue; follow [SECURITY.md](SECURITY.md).

## Setting up

You need [Node.js](https://nodejs.org) 22.12 or later. The pnpm version is pinned in `package.json`, and Corepack
provides it:

```bash
corepack enable
pnpm install
pnpm dev        # http://localhost:5190
```

For the desktop app you also need Windows, the [Rust toolchain](https://rustup.rs) and WebView2 (part of Windows 11).

Add `?sample=mixed`, `?sample=physics` or `?sample=long` to the address to open a sample note. For everyday use, `pnpm app`
builds the app for production and serves it at the same address: typing is much lighter than in the development server.

### The desktop app

It is built with [Tauri 2](https://tauri.app).

```bash
pnpm desktop          # the app in a window, reloading as the code changes
pnpm desktop:build    # a release build: apps/desktop/src-tauri/target/release/shellnote.exe
pnpm desktop:build:check   # the copy the desktop checks run, in apps/desktop/src-tauri/target/check
```

### Every command

| Command | What it does |
|---|---|
| `pnpm check` | Typecheck, lint and run the unit tests |
| `pnpm test` | The unit tests (Vitest) |
| `pnpm test:quick` | The unit tests, all but the slowest, in under half a minute |
| `pnpm e2e` | The browser tests (Playwright, in Microsoft Edge locally and Chromium on CI) |
| `pnpm build` | Build the website: the main page, and the app at `/app/` |
| `pnpm site` | Build the website and serve it at http://localhost:5190 |
| `pnpm dev:landing` | The main page alone, reloading as its code changes, at http://localhost:5195 |
| `pnpm e2e:site` | Build the website and test it as a whole: the main page, the app, and old links |
| `pnpm desktop:build:check` | Build the check copy of the desktop app, which the four checks below run |
| `pnpm desktop:smoke` | Open the check copy and check that it works |
| `pnpm desktop:apps` | Check other programs on a panel, in the check copy |
| `pnpm desktop:update` | Check an update from start to finish, in the check copy, with nothing installed |
| `pnpm desktop:e2e` | Run the browser tests inside the check copy |
| `pnpm perf:log` | Time and count the everyday jobs on very big notes, beside the run before; `--show` lists the last six runs |
| `pnpm licences` | Check every dependency's licence and rewrite the notices file |

### Where things are

| Folder | What it holds |
|---|---|
| [`packages/core`](packages/core) | The note itself: its schema, the one function that changes it, the AI's steps, the pen's maths and the commands. No DOM and no Node APIs, so it runs anywhere |
| [`packages/editor`](packages/editor) | The note on screen, in React and Tiptap: pages, frames, the pen layer, toolbars, panels and the command line |
| [`packages/providers`](packages/providers) | The adapter for OpenAI-compatible servers (LM Studio, OpenRouter) |
| [`packages/library`](packages/library) | The library of notes and folders, and the one kept in a folder of files that a cloud service can sync |
| [`apps/web`](apps/web) | The app: the library's screens, settings, saving, and the workspace around the editor |
| [`apps/web/landing`](apps/web/landing) | The website's main page, with the terms and the privacy policy: plain HTML, CSS and JavaScript |
| [`apps/desktop`](apps/desktop) | The same app in a Tauri window, with the Rust side for what a browser cannot do |
| [`apps/vscode-companion`](apps/vscode-companion) | A small VS Code extension that tells ShellNote the open file and line |
| [`apps/mcp-server`](apps/mcp-server) | A local [MCP server](docs/mcp.md): an AI assistant on your computer can list, read and edit your notes |
| [`docs`](docs) | [Architecture](docs/ARCHITECTURE.md), the [file format](docs/file-format.md), [flowcharts as code](docs/flowchart-code.md), [canvas files](docs/canvas-files.md), the [AI protocol](docs/protocol.md) and the [MCP server](docs/mcp.md) |

## Making a change

1. Create a branch from `main`.
2. Keep each commit small and focused, and add tests next to what you change: unit tests in `packages/*/test/` and
   `apps/web/test/`, browser tests in `apps/web/e2e/`.
3. Run the checks before you push:
   ```bash
   pnpm check      # typecheck, lint and unit tests
   pnpm e2e        # browser tests, for anything people see or touch
   ```
   While you work, `pnpm test:quick` runs all but the slowest unit tests in under half a minute.
4. Open a pull request and fill in the template. The checks run again there and must pass before it is merged.

[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) explains where things live and how a keystroke, a pen stroke or an AI
edit travels through the code.

## Speed

A test never judges speed by the clock, since a slow or busy computer would fail it: it counts the work the code does
(`packages/core/test/steps.ts`), which is the same on every computer.

To see what a change does to speed, run `pnpm perf:log` before it and after it. It times and counts the everyday jobs on
very big notes and shows them beside the run before; `pnpm perf:log --show` shows the last six runs. The log stays on
your computer.

## Code conventions

- **TypeScript in strict mode, ES modules.** Relative imports end in `.js`, even though the file on disk is `.ts`.
- **Only `apply(doc, ops)` in `packages/core` changes a note.** The editor, the AI and undo all go through it. Never
  change a `Doc` in place: `apply` returns a new one.
- **`packages/core` uses no DOM and no Node-only APIs.** ESLint enforces this. Platform behaviour is passed in by the
  caller.
- **Schemas are defined once, with Zod,** in `packages/core/src/schema/`; TypeScript types come from `z.infer`.
- **Geometry is in whole numbers:** 1 unit = 0.01 mm. No floats in a saved file.
- **Every block has `r`,** the revision of the change that last touched it. `apply` sets it; never set it by hand.
- **Comments explain why,** in plain words, for the next person reading the code.

## Dependencies

Keep them few. A new dependency must be under MIT, Apache-2.0, MPL-2.0 or ISC (font files may also be under the SIL
Open Font License 1.1). `pnpm licences` checks every package the code depends on and rewrites the notices file; a
package under any other licence needs a discussion in an issue first.

## Commit messages

A short subject in the imperative with an area prefix, then a body that says why:

```text
editor: keep the caret when undo changes the frame

Undo replaced the frame's whole text, so the caret jumped to the end.
It now applies the smallest replacement, as typing does.
```

Common prefixes: `core:`, `editor:`, `web:`, `desktop:`, `providers:`, `docs:`, `build:`, `ci:`.

## License

By contributing, you agree that your contributions are licensed under the project's licence, the
[Apache License 2.0](LICENSE), as its section 5 describes.
