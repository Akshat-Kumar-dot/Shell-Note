# Changelog

All notable changes to ShellNote are listed here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org).

## [Unreleased]

### Added

- A main page at [shellnote.app](https://shellnote.app), with the terms and the privacy policy.
- On A4 pages, a circle, an underline or a highlight drawn over a word goes with that word as you type above it, to the
  next page too. What you draw in the margin or on open paper stays where it is. ShellNote 0.2.0 says to update when it
  opens an A4 note with such marks.

### Changed

- The app in the browser is at [shellnote.app/app](https://shellnote.app/app/). Your notes are there as before, and old
  links and bookmarks open the same note.
- Beside a note with no video shown, the Video part itself has the box for a YouTube link and the button for a video file.

### Fixed

- An underline drawn right after a circle on another line is a drawing of its own, and stays with its own words.

## [0.2.0] - 2026-12-26

### Added

- The first public testing version.
- Pages built from blocks: text, headings, lists, to-dos, tables, equations, pictures and Mermaid diagrams, with
  editing like a word processor and a Select box for any part of a page.
- Handwriting with a pen: smooth ink with pressure, lines and shapes straightened, handwriting tidied as you write, an
  eraser for whole or part strokes, and a pen that learns how you draw.
- AI edits that change only the selection, as one undo step, with local models through LM Studio or hosted models
  through OpenRouter; simple requests run instantly with no model.
- A command line for every action, with an AI agent that writes commands for a request.
- Notes beside a YouTube video or a video file, each line remembering its moment.
- A library of notes and folders kept on the device, and notes saved as single `.shellnote` files.
- A Windows desktop app, with other programs (a browser, a PDF reader, PowerPoint, VS Code) on a panel beside the
  note, and a VS Code companion extension.
- Pages added between two pages, before the first or at the end, and deleted, each one step to undo.
- The library beside a note: folders and notes, a search by name, a new note or folder, on the left or the right, hidden
  or shown with its arrow.
- In the Windows app, the library in a folder you choose (Settings): each note one `.shellnote` file, folders as real
  folders, Recently deleted a folder of its own. A cloud service that copies the folder keeps the notes the same on
  every device. A note changed on two devices is merged block by block, and a paragraph whose same words both changed
  is kept twice; a service's "conflicted copy" is merged in and moved to Recently deleted; a half-copied file never
  replaces a note. Notes already in the app are copied into the folder, and nothing is removed from the app.
- A change from another device goes into the open note beside what is being typed; Undo still takes back only what
  you did.
- An MCP server for AI assistants on your own computer ([docs/mcp.md](docs/mcp.md)): with the library kept in a
  folder, an assistant can list your notes, read them and edit them by block, and you see each edit in the open note a
  moment later. It reaches that one folder and nothing else, has no network code, and cannot delete a note. An edit
  made with an out-of-date view of a block is refused. Each edit shows in the note's AI log with an Undo, and the note
  as it was is kept before a run of edits, to be brought back from the command line.

- A note says what it is for, Text, Sketch or Mixed, and how its pages show: one below another, or as one sheet with
  no page breaks. The pages are the same either way, so changing the view changes nothing in the note, and it prints as
  its pages. Its size, A4, A5, A6 or Letter, always upright, is chosen in its menu, and what each page holds is fitted
  to a new size. The note file is version 5 ([docs/file-format.md](docs/file-format.md)).
- What is placed on a page (a picture, a formula, a diagram, and handwriting on a note shown with no page breaks) never
  lies across the line to the next page: a thing that would moves whole to the top of the next page, with what touches
  it and the ink on its line, and what is in its way there moves down together, just enough. Only ink taller than a
  whole page is cut at the line, its two parts meeting exactly. On a note shown as pages, handwriting stays where you
  wrote it, anywhere on its paper, the bottom margin too: only typed text growing above it can push it past the
  paper's foot, and then it goes on to the next page. Typed text flows on as before. One undo takes back the change and
  the move together, and the same rule follows a change merged from another device.
- The note's own menu, at the end of the tabs: its kind, its pages, its paper, a cover picture of your own kept in the
  note's file, and Export: print it, or save it as a PDF from the print window, each page on its own sheet at its real
  size.
- Dark paper in the dark theme, chosen in Settings, Appearance, with its ink in colours that read on it; printing is
  always on white. A text note shown with no page breaks has no paper at all: its words sit on the app's own surface,
  under its title and a line saying its folder and when it was last edited.
- A Sketch note opens with the pen in hand, says in the status line that its sheet grows, and grows as you write near
  its end. The pen's own touch chooses for itself: a stroke writes, whatever tool is in hand, and a tap on typed words
  puts the caret there. The Hand, in the pen's row, moves the sheet. More has a Diagram that starts a flowchart under
  the caret's line.
- A note shown with no page breaks opens as wide as the window, right under its row of tools, and stays so as the
  window or the panels beside it change; a zoom chosen by hand stays until Fit width, in the zoom's menu. It is never
  shown past 150 %: in a wider window it sits in the middle. Round it is the paper's own colour, with no edge, as in a
  document. Pages one below another still open at their actual size, on the desk.
- Two notes side by side: right-click a note's tab, or its line in the library, and choose Open beside, or drag the
  tab onto the right half of the note. Each note keeps its own scroll, zoom and saving. The tool bar, the status line,
  the note's menu and the AI panel work on the side you last clicked or typed in, which has a coloured line on its
  head; a click on the other note's tab gives it the keys. Drag the bar between the two to give one more room, and
  double-click it to put it back in the middle. The × on a side's head closes that side, and the note keeps its tab.
  The address holds both notes, so a reload, Back and a link open the pair again. In a narrow window one note shows at
  a time, with a switch to the other on its head. Another browser tab shows both notes read-only while this one edits
  them.
- A new note asks how its paper is laid out: A4 pages, one below another; A4, endless down, one sheet as wide as A4
  that grows down as you write; or endless every way, one sheet that grows left, right and down as you write near its
  edges. The way usual for the note's kind is marked, so Enter or one click makes the note: a text note endless down,
  a sketch endless every way, a mixed note A4 pages. Escape makes no note, and a board is never asked. A note the AI
  makes is laid out as its kind usually is.
- An endless sheet is written on anywhere, its margins too, and nothing on it ever moves to another page. It prints on
  A4, cut into pages as typed text is: a paragraph between two of its lines, and a line of handwriting on the page that
  holds most of it, its foot in the bottom margin if need be, or whole on the next page when most of it lies past the
  end or it would hang off the paper. A sheet wider than A4 prints at one size, its farthest left and right across
  the paper and everything else in its place. A note with an endless sheet is file version 8
  ([docs/file-format.md](docs/file-format.md)).
- On an endless sheet, what is drawn or put at typed words stays with them. A circle or an underline goes with its word,
  a tick or a picture in the margin with its line, and a drawing under a paragraph with that paragraph, whole: type
  above them, and they come along. A paragraph cut or deleted takes what belongs to it, and one pasted brings it back,
  all in one Undo; one copied leaves it where it is. What is drawn on open paper, above the words, well below them or
  far to the side, stays where it was put, and so does everything in a sketch. On a computer whose fonts differ, the
  marks are still at their words. The AI, an assistant and an export read each such thing right after its paragraph:
  a circle, and the word in it.
- The note's menu, Page, shows a note four ways: Pages, No page breaks (One growing sheet for a sketch), Endless down,
  and Endless every way. An endless note made pages is cut exactly as it prints, made smaller to fit when it is wider
  than its paper; pages made endless go one below another with nothing on them moved. Each is one change, which Undo
  takes back; the commands `note.endless` and `note.across` do the same.
- Boards: one endless page, of one of two kinds, asked as it is made. A flowchart has steps joined by arrows, with text
  boxes, pictures and handwriting anywhere on it, Tidy to lay it out again, and areas that each print on a page of their
  own. A canvas has cards put anywhere, which hold words, pictures, files (a PDF is read and a video played on its card)
  and your other notes, with arrows between them and groups round them. It opens and saves `.canvas` files, the open
  format Obsidian uses ([docs/canvas-files.md](docs/canvas-files.md)).
- On a board, the arrow does what is under it. Pointing at a step shows its four points, and a drag from one to another
  step joins the two. A double-click on the bare board makes a step of the shape last used, ready to type in. A step
  chosen with a click takes what you type, at the end of its words. The pointer says what a press will do: a move
  arrow over a step, its words included, and a cross over a point.
- With Type, a double-click on bare paper starts a text there, as Word's Click and Type and OneNote do. One click still
  puts the caret on the nearest line.
- Text on A4 pages runs on: what does not fit on a page goes to the next one as it is typed, two lines of a paragraph at
  least on each page, and comes back as it is deleted. A page is added when it is needed and goes when it is empty again.
- Typing as in a word processor: `**bold**`, `# ` and `- ` become what they mean, straight quotes and `--` become curly
  quotes and dashes (Backspace takes that back, and Settings turns it off), `/` on an empty line lists what it can
  become, a formula is written in a small box that says what is wrong with it, Alt+Shift+↑ and ↓ move a paragraph, and
  Ctrl+Shift+V pastes the words alone. A note opens with the caret where it was left.
- On a board, the AI knows a step by its words: "make Publish green" or "remove the arrow from Draft to Review" changes
  just that, with nothing chosen first and no model. The words you give for a new step, a card or an arrow are used as
  you wrote them. A chart whose steps you list ("a chart: Draft, Review, Publish") is drawn at once, of those steps
  alone.
- Find, and find and replace, in a note (Ctrl+F, Ctrl+H): its text, tables, captions and a board's steps.
- A flowchart as code: three buttons on a board show the chart, its code, or both side by side. The code is Mermaid, or
  ShellNote's own, which also says places, sizes, colours, bends and areas. Each follows the other: what you type is
  drawn a moment later, steps you placed stay where they are, a mistake is marked on its line, and Ctrl+Z takes back what
  you typed. A step keeps its name in the code (file format version 11).
- Tables sized by hand: a row's lower line drags it taller, an outer edge moves that side alone and the corner the whole
  table, and a small + on a line adds a row or a column there. Size, in the table's bar and its right-click menu, makes
  rows or columns even, or fits the table to its words or to the text's width.
- Pictures laid out as in a word processor: a picture in a text has a width, dragged at its corners, and its layout
  button puts it on a line of its own, at a side with the words running beside it, behind the text or in front of it. On
  an endless sheet it moves with the words or stays in its place. A picture in a text is dragged by itself, to another
  place in it or out on to the page; one on the page goes into a text by its handle. A note that holds any of this is
  file version 10 ([docs/file-format.md](docs/file-format.md)).
- Each release of the Windows app comes as an installer that installs it for you alone, with no administrator rights,
  and as a portable copy that runs from any folder with nothing installed. Both are built by GitHub from the released
  code, scanned by Microsoft Defender, and listed with their SHA-256 and a record of where they were built, which
  anyone can check.
- The installed Windows app says when a newer version is out: it looks as it starts, once a day at most, and shows
  what is new, Update now and Later. Update now fetches it, checks that ShellNote signed it for that very version, keeps
  your notes, installs it and opens it. An update that is not signed so is thrown away, and a note that could not be
  kept stops it. The portable copy only says that there is a newer version. Settings, About, has a button that looks at
  once, and a switch for the daily look.

### Changed

- ShellNote is now licensed under the Apache License 2.0 alone, in place of a choice of MIT or Apache-2.0.
- The app's surfaces are plain greys in light and in dark, and its buttons black or white, in place of the violet it
  had. Settings, Appearance offers a colour for the buttons and for what is chosen: graphite, which is none, or blue,
  teal, green, amber, rose or red. The choice is kept on the device, and has its command, `settings.accent`.
- A new frame round every screen. A rail of the app's places down the left edge: the library, a search of its names,
  the AI, what is beside the note, the terminal, where your notes are kept, and Settings. The library's column beside
  every screen, to search, sort, hide or move to the other side, with Recently deleted at its foot. Tabs of the open
  notes, the Library first, each note renamed in its tab. On a phone or an upright tablet the rail lies along the
  bottom.
- One slim row of tools on a note in place of the two bars: undo, redo, the block's style, font and size, bold, italic,
  underline, colour, alignment and indent, link, picture, table, and More for the rest (the other marks, the paper, the
  Select box and the free cursor). With the pen, highlighter or eraser in hand, the pen's row takes its place: select,
  the pen and its kinds, highlighter, eraser, four colours and more, one width, undo, redo, tidy, type and picture.
  More can show both rows at once. The row sits under the tabs, down either side, along the bottom, or floats as a
  pill; narrower than its tools, it scrolls sideways.
- A status line under the note: how safe it is, where it is kept, its pages and words, and the zoom. Save, open a file,
  the note's full view and what the AI changed are in the note's own menu, at the end of the tabs.
- One panel beside the note, from the window's top: the AI (its chat, what it changed, the scratch pad) or Beside (a
  video, a web page, or in the Windows app another program). A video shows inside Beside with its name and time under
  it, its description, transcript and a timer below; it can be taken out into a panel of its own, beside, above or
  below the note or floating, and put back with its menu or the new command `video.inside`. A program has the same,
  by its own buttons alone. A panel moved about gives its room back to the note.
- What the stroke recorder is for, and the way to it, are in the pen's settings, under Your hand.
- The AI's box in the panel beside the note: Ask, Table, Flowchart and Summarise above it, a picture's clip and the send
  button on its line, and the model in use named in the panel's head.
- Pages are upright only, A4, A5, A6 or Letter: the menu's Which way up is gone. A note made across before keeps its
  pages until a size is chosen, which turns them upright, each keeping its size.
- The pen writes only on the paper. On a note shown as pages, a stroke goes to the page that holds most of it, and
  what lies past that page's paper is dropped; what you write on the paper stays where you wrote it. On an endless
  sheet only its top is an edge.
- The pen's switches that change your ink by themselves start off: lines and arrows, shapes, tidy handwriting (the
  Tidy button still tidies when you press it), symbols, and scratch out. Smoothing, pressure and fingers stay as they
  were, and a switch you changed yourself stays as you set it.

### Security

- The website carries a content security policy in its own page, and both the website and the Windows app take
  scripts from ShellNote alone. YouTube's player is spoken to through its frame: no script of YouTube's runs in
  ShellNote's page any more.
- A picture or video in a note file is kept only as one of the kinds ShellNote takes; anything else a file calls a
  picture is plain bytes, which a browser neither shows nor runs.
- A diagram never fetches a picture from the web: a node that names one is drawn with its words and no picture, and
  the app's policy loads no picture from another site. A picture so fetched would tell its site that the note was
  opened, with no click.
- The website draws nothing when another site shows it in a frame.
- The YouTube Data API key is sent to Google as a header, never in the address.
- In the Windows app, the library's folder commands reach notes and the library's own files, and no other file of the
  folder you chose; a folder is removed only once it holds no file, and a rename never takes another file's place.
- In the Windows app: only a window offered in the list can be put on a panel; a place kept with a line opens a file
  on this computer only; the app's window stays on the app's own pages; the microphone opens only for the window in
  front; Windows' own libraries are loaded from Windows' folder.
- In the Windows app, the OpenRouter key is kept by Windows, sealed for your account, and no longer as plain text in
  the app's own storage; a key kept before moves over the first time the app starts.
- KaTeX, minimatch and tokio are at versions past known faults, and a workflow looks for new ones every week.
- A private browser window is known in the browser's own words in other languages too: Firefox's, Chrome's and
  Brave's in their twenty-two most used languages beside English (Edge's word is the same in all). Before, a private
  window of a browser set to another language could be listed for the panel.
- In the Windows app, a note removed for good from a library kept in a folder goes to Windows' Recycle Bin, so one
  removed by mistake can be brought back as any file can.
- The Windows app reads none of the checks' switches from its environment (a debugging port for its web view, a
  window's size, a folder for the library): only a copy built for the checks does (`pnpm desktop:build:check`).
- A note holds at most 50,000 blocks: a file with more is refused before it can hold the app up.
- The build's GitHub Actions are named by commit, and each job has only the permissions it needs.

### Fixed

- Full screen in the desktop app fills the whole screen from a maximised window, keeps the window buttons, and Esc
  leaves it.
- Deleting a page also removes the video marks placed on it, so the note still opens.
- The window is titled ShellNote again after a note is closed.
- Every open-source package the app is built on now has its licence notice shipped with the app, not only a few.
- The window no longer gains a scrollbar, and its content no longer jumps sideways, for the moment a note's diagram is
  being drawn.
- The pen no longer slows down on a page scribbled on and on: a new stroke is drawn without drawing again all the
  handwriting already there.
- Asking the AI to reword, translate or mend a flowchart's step works. Before, it always failed.
- An ordinary word is no longer taken for a mistyped one in a request to the AI: "light green" also moved the words to
  the right, and "the next step" was made a double circle.
- Writing on a board with a rest at the end of a stroke stays as you wrote it: only a shape that makes a step, such as a
  box, a diamond or a circle, snaps there, and only from 8 mm across on the screen. A line, an arc or a curve was
  straightened or rounded before, and a written o, 0 or D became a step.
- An arc or a curve held into shape keeps its start, and its end stays with the pen as you pull it. Before, it grew
  and shrank from its middle, away from the pen.
- A key pressed while the app is busy for a moment acts where the caret is. Before, Enter pressed just after Home or a
  click could part the line where the caret had been.
- What you typed last is kept, however soon its page is closed or loaded again. Before, words typed in the last half
  second could be lost. Typing without a pause is saved every two seconds, and the browser asks before the page goes only
  when something could not be kept.
