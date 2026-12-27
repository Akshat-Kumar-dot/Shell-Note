# Architecture

A tour of the code for anyone opening ShellNote for the first time. It shows where things live, then follows five
actions through the code, from the hand to the saved note.

## The parts

| Folder | What it holds | What it may not do |
|---|---|---|
| `packages/core` | The note and everything worked out about it: its schema, its one way of changing, the AI's steps, the pen's maths, the commands | Touch a browser or Node: no DOM, no files. What differs by platform is passed in |
| `packages/editor` | The note on screen, in React and Tiptap: pages and boards, frames, the pen layer, the toolbars, the panels, the command line | Know about Tauri: the app gives it what the system can do (`program/host.ts`) |
| `packages/providers` | The adapter that talks to OpenAI-compatible servers, such as LM Studio and OpenRouter (`openai.ts`) | |
| `packages/library` | The library of notes and folders behind one interface (`store.ts`), and the one kept in a folder of files (`library.ts`) | Touch a browser, Node or Tauri: it reaches files only through the `Files` it is given |
| `apps/web` | The app itself: the library's screens, settings, saving, and the workspace around the editor | |
| `apps/web/landing` | The website's main page, at `/` where the app is at `/app/` | Reach another site: it shares the app's address, so a script on it could read the notes |
| `apps/desktop` | The same app in a Tauri window, and the Rust side, chiefly other programs on a panel (`src-tauri/src`) | |
| `apps/vscode-companion` | A small VS Code extension that tells ShellNote the open file and line | |
| `apps/mcp-server` | A program an AI app starts to list, read and edit the notes of a library kept in a folder ([the MCP server](mcp.md)) | Reach anything but that folder and its own place; open a port; print anything but the protocol on standard output |

## Three things to know first

**Only `apply(doc, ops)` changes a note** (`packages/core/src/apply.ts`). A `Doc` is never changed in place: `apply`
takes one, with a list of operations, and returns a new one, with the operations that would undo it. Typing, the pen,
undo and the AI all end there, so when something changes wrongly, there is one door to watch.

**`EditorStore` holds the open note** (`packages/editor/src/store.ts`). `store.apply(ops)` calls core's `apply`,
records the undo step and tells whoever listens. React components read the note with
`useSyncExternalStore(store.subscribe, ...)`.

**Numbers in a note are whole:** 1 unit is 0.01 mm, and there are no floats in a saved file. Every block has `r`, the
revision that last changed it, set by `apply` and never by hand: that is how an AI edit knows the block it read has
changed since.

## Five actions, followed through

### 1. A key typed

1. Tiptap, inside `frame/FrameEditor.tsx`, changes its own text. Tiptap owns what is inside a frame; React does not
   draw it.
2. Its update turns into the smallest set of operations: `draftsOf` reads the editor's text, and `frameOps`
   (`core/src/frame.ts`) compares it with the note.
3. `store.apply(ops, { origin: frameId, ... })`. The `origin` is how the frame knows not to redraw what it already
   shows. A change from elsewhere (undo, the AI) comes back into Tiptap as the smallest replacement, so the caret stays.
4. `overflow.ts` moves text that ran past the page's bottom margin onto the next page.
5. A moment later `apps/web/src/Workspace.tsx` keeps the note through the library (`library/chosen.ts`): in IndexedDB
   (`library/indexeddb.ts`; a big note in parts, `library/noteRecord.ts`), or, in the desktop app, in a folder the
   person chose (`packages/library/src/library.ts`; the note's file made in a worker, `library/folder/worker.ts`).
6. A page that closes before that leaves the changes not kept yet in `localStorage`, which is written at once
   (`library/unkept.ts`, and `core/src/sync/unkept.ts` for what they are). They go into the note when the app next
   starts or the note is next opened, merged with anything that changed in it since.

### The library in a folder, and sync

The folder is how notes travel between a person's devices: a cloud service copies the files, and ShellNote keeps the
notes the same. Three parts, kept apart so that another way for files to travel can use the same merge:

- **The merge** is in core and knows nothing of files (`core/src/sync/`). `merge.ts` takes two versions of a note and
  gives the note both become; `diff.ts` turns the difference between two versions into operations, so the result goes
  in through `apply`; `lineage.ts` is what a file says of its past (`sync.json`, [the file format](file-format.md#sync)),
  from which a device tells a newer version from one written apart; `rebase.ts` fits the undo steps to a note that
  took in a change.
- **The files** are behind a small interface (`packages/library/src/files.ts`: list, read, write, move, remove). The desktop
  app reaches a real folder through its own commands (`apps/web/src/library/folder/desktopFiles.ts`, `src-tauri/src/library.rs`), which refuse any
  path outside the chosen folder and write each file whole or not at all; the tests keep the files in memory.
- **The library** (`packages/library/src/library.ts`) keeps this device's own copy of every note outside the folder, looks
  at the folder every two seconds, and brings each note together with its file: taken as it is, merged, or written
  again. A second file of the same note, as cloud services leave after a conflict, is merged and moved to Recently
  deleted.

A change that arrives for the open note is handed back when the note is next kept (`exchange`), and
`EditorStore.absorb` merges it with what was typed since: no undo step, and the caret stays.

### 2. A stroke of the pen

All in `packages/editor/src/ink/PenLayer.tsx`, the longest file in the project, with the maths in `core/src/ink/`.

1. `onDown` decides what the press is: a palm, fingers scrolling, the eraser, the wand's box, or a stroke
   (`startDrawing`).
2. `addSamples`, on every pen event: each sample goes through `PointFilter`, then `StrokeModel`
   (`core/src/ink/smooth.ts`), and each new piece is drawn once on a canvas over the pages (`render.ts`,
   `drawStroke`). Held still, `heldShape` (`core/src/ink/learn.ts`, `shapes.ts`) snaps it to a line or a shape.
3. `endDrawing`, on lifting: `placeStroke` (`core/src/ink/group.ts`) makes the operations, and the stroke goes in as
   drawn. Its correction, if any, is a second undo step. Otherwise the word is tidied (`tidy.ts`, `neaten.ts`).
4. The page draws the kept stroke the same way the live canvas did, so nothing moves when the pen lifts.

This path is what people feel most, so read `addSamples` with care before changing it: `pnpm perf:ui` and
`apps/web/e2e/pen.spec.ts` tell you if it got slower or changed.

### 3. An AI edit (Ctrl+K)

1. `editor/src/ai/AiLayer.tsx` is the box; `ai/run.ts`'s `aiEdit` sends the request with the note as it is at that
   moment.
2. `runEdit` (`core/src/ai/edit.ts`) is the whole method, its steps listed at the top of that file:
   - `chooseByKind` turns "all headings" into a selection, and `makeAliases` gives the blocks short names for the
     model;
   - `instantEdit` (`instant.ts`) answers with no model at all when code understands the request;
   - otherwise the model picks operations under a JSON Schema (`schema/protocol.ts`), `parseReply` reads them, and a
     content step writes any words, through `model.complete` (`providers/src/openai.ts`);
   - `compile.ts` turns each operation into `apply`'s operations; `scope.ts` checks nothing outside the selection
     changed.
3. One failure gets one retry, told in plain words what was wrong. Back in `aiEdit`,
   `store.apply(outcome.applied, { baseRev })` refuses the edit if a block it touched changed while the model worked.

The reply schema, the prompt and the rulebook are versioned ([the protocol](protocol.md)). A change to any of them
changes what every model sees, so measure it against several models before it ships.

### 4. A line in the command line (Ctrl+Shift+P)

1. `editor/src/terminal/Terminal.tsx` takes the line; `stepsOf` and `parseLine` (`core/src/command/terminal.ts`) read
   it.
2. `runLines` (`terminal/run.ts`) makes each line ready. `video: start seconds=120` goes to `route`
   (`command/router.ts`), which picks the command inside that area; plain words go to `Finder` (`command/finder.ts`).
3. The command is a function in `editor/src/commands/`, and any change to the note goes through `store.apply`.
4. With Ctrl+Enter, `agentRun` (`terminal/agent.ts`) sends the request to the model, which writes such lines; they
   run the same way. The note's own commands are compiled by `core/src/note/compile.ts`.

By design, no command, agent or line in the command line ever controls the program panel: other programs are moved
only by the person's own hand. A unit test holds this (`packages/core/test/command/spec.test.ts`).

### 5. Another program on a panel (the desktop app, on Windows)

1. `editor/src/program/ProgramPanel.tsx` asks `programHost` (`host.ts`) to hold a window. The editor knows no Tauri:
   `apps/web/src/desktop.ts` gives it a host that calls `invoke('apps_hold', ...)`.
2. `src-tauri/src/apps.rs` makes the real window sit over the panel and follow it, owned by ShellNote's window, and
   gives it back exactly as it was when let go. `picture.rs` makes its live picture, for when the window itself cannot
   be seen on the panel: something of ShellNote covers it, or the program was left where it is, elsewhere.
3. A line written beside it: `momentNow` at pen-down and `kept` at the lift (`program/moment.ts`) ask `place.rs` where
   the program is, and that goes on the stroke as `pm`, in the stroke's own undo step. A tap on its mark calls
   `apps_go_to`.

`place.rs` reads another program only through its normal doors (its address bar, PowerPoint's own COM interface, the
companion's small file), and what it reads is data, never instructions.

## Where to look when

| You want to | Start at |
|---|---|
| Add a kind of change to a note | `core/src/schema/ops.ts`, then `apply.ts` |
| See what a saved file holds | [the file format](file-format.md), `core/src/schema/doc.ts`, `core/src/io/container.ts` |
| Change what a pen stroke does | `PenLayer.tsx`, `core/src/ink/` |
| Change a board on the screen, or what a press on it does | `editor/src/board/BoardView.tsx` (its view in `camera.ts`, what it draws near the view in `near.ts`, its areas in `AreaView.tsx`), `core/src/board/` (shapes, links and their words, kept from change to change in `drawing.ts`, layout, what the hand and the pen make); `pnpm perf:board` measures a board of 50,000 steps |
| Change how a flowchart is read or written as code | `core/src/board/code/`, one step after another: words (`lex.ts`), sentences (`parse.ts`), what they mean (`mean.ts`), ShellNote's own code (`own.ts`), the change that makes the board so (`change.ts`), a change on the board put into the code (`patch.ts`), both kept in step (`session.ts`); the pane is `editor/src/board/code/` |
| Change a canvas's cards, groups or arrows | `core/src/board/canvas.ts` (what a group holds, an arrow's way, what the hand makes), `core/src/board/cards.ts` (a card's size, its words as Markdown), `editor/src/board/` as for any board, with `EmbedView.tsx` for a note or a file on a card |
| Change how a `.canvas` file is read or written | `core/src/io/jsonCanvas.ts` (the file), `web/src/library/canvasFile.ts` (what its cards show); [what is kept](canvas-files.md) |
| Change how a board prints | `core/src/board/sheets.ts` (which areas print, on which sheet, how large), `editor/src/board/BoardPrint.tsx` (each sheet drawn), `editor/src/PrintView.tsx` (the print window) |
| Add a command | `core/src/command/app.ts` (what it takes and how it is said), `editor/src/commands/` (what it does) |
| Change the panels | `editor/src/layout/tree.ts` (the layout, no React), `layout/DockArea.tsx` |
| Change where a menu opens, or how a bar fits down a side | `editor/src/popover.ts`, `layout/stripFit.ts` |
| Change how two versions of a note are merged | `core/src/sync/merge.ts`, with `core/test/sync/`, `packages/library/test/` and `apps/web/test/folder/` (devices and a cloud service, in memory) |
| Follow a Rust call | `apps/web/src/desktop.ts` (the page's side), `src-tauri/src/lib.rs` (the list of commands) |

## Running and testing

[CONTRIBUTING.md](../CONTRIBUTING.md#every-command) lists every command. The ones used most:

```bash
pnpm check
```

runs the typecheck, the linter and the unit tests. `pnpm dev` serves the app at http://localhost:5190, and `pnpm e2e`
runs the browser tests. Tests live next to what they test: `packages/*/test/`, `apps/web/test/` and `apps/web/e2e/`.
`pnpm desktop:smoke`, `pnpm desktop:apps`, `pnpm desktop:update` and `pnpm desktop:e2e` check the desktop app as built,
in a copy of its own (`pnpm desktop:build:check`). Only that copy reads the checks' switches from the environment (a
debugging port for the web view, a window's size, a folder for the library, where to look for an update): the app
people run reads none of them.
