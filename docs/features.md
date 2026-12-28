# Everything Shell Note does

Every feature, then every keyboard shortcut. For a first look, see the [README](../README.md).

## Pages and blocks
- Text, headings, lists, to-dos, tables, pictures and Mermaid diagrams on real pages. Formulas are written, and for now
  shown, as LaTeX.
- Editing that feels like a word processor: fonts, colours, sizes, a table grid, and a Select box you drag over any
  part of a page, like a snipping tool. Double-click anywhere on the paper to start typing there.
- Type `**bold**`, `# ` for a heading or `- ` for a list, and it becomes one as you type. Straight quotes and `--` become
  curly quotes and dashes, in the way of your language; Backspace at once gives back what you typed, and a switch in
  Settings turns it off.
- `/` on an empty line lists what the line can become: a heading, a list, a table (`/table 4x2`), a picture, a formula.
- Tables sized as in a word processor: drag a line to make a row taller or a column wider, press the small + between two
  to add one there, and Size makes rows or columns even or fits them to their words.
- Pictures as wide as you drag them, on a line of their own, with words running beside them, behind the text or in front
  of it. Drag one to another place in the text, or out on to the page.
- Find and replace words anywhere in a note: its text, tables, captions, a board's steps and a canvas's cards (Ctrl+F,
  Ctrl+H).
- A note opens with the caret where you left it.
- Add a page anywhere, between two pages or at the end, and delete one, with Undo.
- Text runs on from one page to the next as you type, and back as you delete.
- Your choice of paper for each new note: A4 pages, one A4 sheet that grows down as you write, or one sheet that grows
  every way, left, right and down. An endless sheet is written on anywhere and prints on A4, each line whole on a page,
  a sheet wider than A4 made smaller to fit. Change it any time in the note's menu, with Undo.
- A circle, an underline or a highlight stays on its word however much you type above it, on to the next page too. On an
  endless sheet, a tick or a picture beside a line stays by that line as well. Cut the paragraph, and they go with it.

## A pen that keeps up
- Smooth ink with pressure, drawn as fast as the pen moves, however much is already on the page.
- The pen writes only on the paper, and what you write stays where you wrote it.
- In the pen's settings, if you want them: lines, shapes and arrows straightened when you hold the pen or lift it; a
  quick scribble over a word to delete it; handwriting tidied as you write, words levelled onto their line and evenly
  spaced, each change its own undo step. They start off, and the Tidy button tidies whenever you press it.
- An eraser for whole strokes or just the part it passes over, and a pen that learns how you draw.

## Boards
- A board is one endless page, of one of two kinds: a flowchart, or a canvas of cards. New asks which. Move it with the
  Hand, Space and a drag, or two fingers, and zoom with Ctrl and the wheel.
- The command line makes and changes boards too (add a step or a card, join two, draw a whole flowchart from Mermaid), and
  so can AI agents through the MCP server.

## A flowchart
- Steps joined by arrows, with text boxes, pictures and handwriting anywhere on it.
- Double-click the board to make a step and type in it, or click a step and just type. Point at a step to see its
  four points, and drag from one to another step to join the two. The Step tool and the pen draw steps too, and a line
  drawn from one step to another joins them. Tab adds the next step, and Tidy lays a whole flowchart out again.
- Take a step out of the middle of a flowchart and the steps on either side of it are joined, so the chart still runs
  through. A decision leads more than one way, so its arrows go with it.
- Arrows run at right angles, straight or curved, with their words placed where they cover nothing.
- See any flowchart as code beside the chart, in Mermaid or in ShellNote's own code, which also says places, sizes and
  colours. Type in the code and the chart follows; change the chart and the code follows. A mistake is marked where it
  is ([how the code is written](flowchart-code.md)).
- Draw areas to print: each area prints on an A4 page of its own, or the whole board prints on one page.
- A flowchart of 50,000 steps moves and zooms as smoothly as one of ten.

## A canvas
- Cards you put anywhere: words with headings, lists, to-dos and tables, pictures, files, and your other notes. Double-click
  the canvas for a card and type in it, or drop or paste onto it.
- A note on a card is the note itself, never a copy: change it, and the card shows the change. Double-click it to open it.
- Read a PDF or play a video on its card. Any other file is kept with the canvas, and can be saved back out.
- Point at a card to see a point on each side, and drag from one to another card for an arrow, or to an empty place for a
  new card. Arrows take words, colours, and a head at either end.
- Groups: draw a rectangle round cards, name and colour it, and moving it takes them along.
- Write on a card with the pen and the writing stays with it. A line drawn from one card to another is an arrow.
- Prints on one sheet, whole or the groups you choose.
- Opens and saves `.canvas` files, the open [JSON Canvas](https://jsoncanvas.org) format that Obsidian uses
  ([what is kept](canvas-files.md)).

## AI that edits only what you choose (Ctrl+K)
- Select something, type what you want ("make the heading blue", "turn this into a flowchart"), and only that changes,
  as one step you can undo.
- Simple requests ("bold", "make it red", "delete this") run instantly, with no model at all.
- On a board, ask for "a flowchart of making tea" (Ctrl+K, or the side panel's chat) and it is drawn where you are
  looking. A chart whose steps you list ("a chart with three steps: Draft, Review, Publish"), adding a step after
  another, renaming one, changing its shape, and making or taking away an arrow ("link this to Start") need no model. A
  step named by its words needs no choosing first: "make Publish green". On a canvas it writes cards, or a whole map of
  them: "a map of a trip to Japan".
- Works with small models on your own computer through [LM Studio](https://lmstudio.ai), or with hosted models through
  [OpenRouter](https://openrouter.ai) ([setting it up](../README.md#setting-up-the-ai)).

## A command line for the app (Ctrl+Shift+P)
- Every action has a command you can type. Ctrl+Enter asks an AI agent to write the commands for a request.

## Notes beside a video
- Play a YouTube video or a video file next to your notes. Every line you write remembers its moment in the video;
  tap it to jump back.

## Other programs beside your notes (Windows desktop app)
- Put a browser, a PDF reader, PowerPoint or VS Code on a panel next to the page. Lines written beside it remember the
  page, slide, or file and line ([VS Code companion](../apps/vscode-companion)); tap one to go back there.
- Private browser windows are never listed, shown or pictured, and no command or agent can control these programs.
  A private window is known by the browser's own words for it: Edge's in any language, and Firefox's, Chrome's and
  Brave's in English and their twenty-two most used other languages. In a browser set to another language, a private
  window may be listed like any other: leave it off the panel.

## Yours
- A library of notes and folders, kept on your device, and beside the note you are writing in: open another note in
  one click. It sits on the left or the right, and hides with its arrow.
- Light or dark, as your computer is set or as you choose. In the dark the paper stays white until you choose dark paper
  (Settings, Appearance), and a note prints on white either way.
- Save and open notes as single `.shellnote` files, and canvases as `.canvas` files too.
- In the Windows app, keep the library in a folder of your choice, where each note is a `.shellnote` file and folders
  are folders. Choose a folder inside OneDrive, Dropbox, Google Drive or iCloud Drive, and the same folder on your
  other computers, and your notes are the same on all of them: what two of them wrote apart is merged, and nothing is
  lost. A change from another computer goes into the note you have open as you type.
- Nothing is sent anywhere unless you choose a hosted AI model. The Windows app asks GitHub, once a day at most, whether
  there is a newer version, and sends nothing about you or your notes with it. Settings, About, turns that off, and looks
  at once when you ask. The installed app installs a newer version only when you click Update now, after checking that
  it was signed by ShellNote, and your notes are kept first.

## Keyboard shortcuts

| Keys | Action |
|---|---|
| Ctrl+K | Ask the AI about the selection |
| Ctrl+Shift+P | Open the command line |
| Ctrl+S, Ctrl+Shift+S | Save, save as a new file |
| Ctrl+O | Open a `.shellnote` or a `.canvas` file |
| Ctrl+Z, Ctrl+Y | Undo, redo |
| Ctrl+F, Ctrl+H | Find, or find and replace, in the note |
| Ctrl+B, Ctrl+I, Ctrl+U | Bold, italic, underline |
| Ctrl+E, Ctrl+Shift+X, Ctrl+Shift+H | Code, strikethrough, highlight |
| `/` on an empty line | Make it a heading, a list, a table, a picture, a formula or a diagram |
| Alt+Shift+↑, Alt+Shift+↓ | Move the paragraph up, down |
| Ctrl+Shift+V | Paste the words alone, without their look |
| **On a board** | |
| Space and a drag | Move the board, with any tool |
| Tab | Add a step, or on a canvas a card, after the chosen one, and type its words |
| Enter | Type the words of the chosen step, card or arrow, or the name of the chosen area or group; on a note or a file, open it |
| Escape | Stop typing; pressed again, let go of what is chosen |
| Delete | Remove what is chosen; a step or a card goes with its arrows, an area or a group leaves what lies inside it |
| Arrow keys, Shift+arrow keys | Move what is chosen 1 mm, 5 mm |
| Alt and a drag | Place a step or a card freely, off the dots |

On a Mac, use ⌘ in place of Ctrl.
