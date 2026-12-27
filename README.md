<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/logo-dark.svg">
    <img src="docs/images/logo-light.svg" alt="Shell Note" width="264">
  </picture>
</p>

<p align="center">Shell Note is an AI-native note-taking workspace where humans and AI work together.</p>

<p align="center">
  <a href="https://shellnote.app/app/"><img src="docs/images/button-browser.svg" alt="Open in your browser" height="32"></a>
  <a href="https://github.com/Akshat-Kumar-dot/Shell-Note/releases/latest/download/ShellNote-Setup.exe"><img src="docs/images/button-windows.svg" alt="Download for Windows" height="32"></a>
  <a href="docs/features.md"><img src="docs/images/button-features.svg" alt="See all features" height="32"></a>
  <a href="LICENSE"><img src="docs/images/button-licence.svg" alt="Licence: Apache 2.0" height="32"></a>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/hero-dark.webp">
    <img src="docs/images/hero-light.webp" alt="A page of notes on a pendulum experiment, open beside a library of folders: typed words, a table of times and a drawing by hand. A pen draws red arrows down the sides of the table and writes times 4 and times 2 beside them." width="100%">
  </picture>
</p>

Shell Note runs in the browser and on Windows. It is free and open source, there is no account to make, and your notes
are saved on your own computer.

This is version 0.2 and it is still changing. The file format may change too before 1.0, so keep a copy of anything you
can't afford to lose.

## Handwriting

Take the pen and write anywhere on the page, over the typing too. On an endless sheet, a circle round a word stays round
that word when you type more above it.

<p>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/ink-dark.webp">
    <img src="docs/images/ink-light.webp" alt="The words 20 swings are circled in red and the word twice is underlined in blue. A new sentence is typed at the start of the paragraph, and both marks move along with their words." width="100%">
  </picture>
</p>

## Flowcharts

A flowchart can show its code beside it, written in [Mermaid](docs/flowchart-code.md). Type in the code and the chart
changes. Edit the chart and the code changes. If you would rather not see the code, close it and draw.

<p>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/flow-dark.webp">
    <img src="docs/images/flow-light.webp" alt="A flowchart with its code on the left. A question is changed in the code and the diamond in the chart changes with it. Then the last step is changed in the chart and its line of code changes." width="100%">
  </picture>
</p>

## AI

Select something, press <kbd>Ctrl</kbd>+<kbd>K</kbd> and say what should be different. Only what you selected can change,
and <kbd>Ctrl</kbd>+<kbd>Z</kbd> takes it back.

<p>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/ai-dark.webp">
    <img src="docs/images/ai-light.webp" alt="A long paragraph is selected, the request is half as long, and the paragraph becomes two short sentences. The heading and the paragraph below it stay as they were." width="100%">
  </picture>
</p>

The answer above came from Gemma 4 E4B, a small model running on the same computer through
[LM Studio](https://lmstudio.ai). You can also use a hosted model with your own [OpenRouter](https://openrouter.ai) key.
[Setting up the AI](#setting-up-the-ai) explains both. Requests like "make it bold" need no model, and neither does the
rest of the app.

With the Windows app, an AI assistant can also read and edit your notes, through [a server that runs on your own
computer](docs/mcp.md).

## Canvas

Lay out notes, pictures, PDFs and videos on one large board and join them with arrows. The page on the left is the note
from the first picture. It isn't a copy, so a change to the note shows here as well.

<p>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/canvas-dark.webp">
    <img src="docs/images/canvas-light.webp" alt="A canvas for a lab report. The pendulum note is on the left, with an arrow to a graph, another from the graph to the result, a list of what is left to do, and nearly there written in red." width="100%">
  </picture>
</p>

A canvas can be saved as a [`.canvas` file](docs/canvas-files.md), which Obsidian opens too.

## Notes from a video

Play a YouTube video or a file of your own beside the page. Each line you write keeps the time it was written at. Click
the time and the video goes back there.

<p>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/video-dark.webp">
    <img src="docs/images/video-light.webp" alt="A video of a swinging pendulum, stopped at 21 seconds. Beside it are three handwritten lines, each with its time: it stops at each end, fastest in the middle, same time big or small." width="100%">
  </picture>
</p>

In the Windows app you can do the same beside a browser, a PDF reader, PowerPoint or VS Code. A line then remembers the
page, the slide or the file you were looking at.

The full list of what it does is in [docs/features.md](docs/features.md), with the keyboard shortcuts.

## Install

There is nothing to install for the browser version. Open [shellnote.app/app](https://shellnote.app/app/) and start a note. It is
kept in that browser, and clearing the browser's data removes it, so press <kbd>Ctrl</kbd>+<kbd>S</kbd> to save the notes
that matter as files.

For Windows, download [the installer](https://github.com/Akshat-Kumar-dot/Shell-Note/releases/latest/download/ShellNote-Setup.exe).
It isn't signed yet, so Windows may warn you the first time. Click *More info*, then *Run anyway*. When there is a new
version the app tells you, and it installs when you click *Update now*.

### Setting up the AI

The AI is optional. To use it, open Settings and, under AI, choose where the model runs:

- On your own computer, and nothing you write leaves it. Install [LM Studio](https://lmstudio.ai), download a model (one
  of about 4B parameters or larger works well) and start its server with *Enable CORS* turned on, in Developer, Server
  Settings. Then choose the model in Shell Note. Stop the server when you have finished, because with CORS on, other
  websites could use your model too.
- With a hosted service. Paste your [OpenRouter](https://openrouter.ai) key. It is kept on your device and goes only to
  OpenRouter. Hosted models cost money.

## Not there yet

- There is no phone app. The website opens on a phone, but it is made for a bigger screen.
- Formulas show as LaTeX code.
- There is no sync service. In the Windows app you can keep your library in a OneDrive, Dropbox, Google Drive or iCloud
  folder, and your other computers get the same notes from there.

## Building it

You need [Node.js](https://nodejs.org) 22.12 or later and [pnpm](https://pnpm.io).

```sh
git clone https://github.com/Akshat-Kumar-dot/Shell-Note.git
cd Shell-Note
pnpm install
pnpm dev
```

Then open http://localhost:5190. [CONTRIBUTING.md](CONTRIBUTING.md) covers the Windows app and the tests, and
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) explains how the code is put together.

Bugs and ideas go in the [issues](https://github.com/Akshat-Kumar-dot/Shell-Note/issues). Please report a security problem
privately, as [SECURITY.md](SECURITY.md) describes.

## Licence

[Apache 2.0](LICENSE). Copyright 2026 Akshat Kumar. The packages it uses are listed with their licences in
[apps/web/public/licences](apps/web/public/licences) and [apps/desktop/licences](apps/desktop/licences).
