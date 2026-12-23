# Canvas files

A canvas can be opened from a `.canvas` file and saved as one. That is the [JSON Canvas](https://jsoncanvas.org/spec/1.0/)
format, an open format which Obsidian and other programs keep their canvases in. ShellNote's own file, `.shellnote`,
keeps everything about a canvas; a `.canvas` file is for taking one to another program, or bringing one from it.

## Opening one

Open a file (Ctrl+O) takes:

- a `.canvas` file alone;
- a `.canvas` file and the files it shows, chosen together;
- a zip with one `.canvas` file in it and the files it shows.

A `.canvas` file holds only the paths of the notes, pictures and files its cards show, never the files themselves, so
ShellNote looks for each by its name:

1. A `.md` path is a note of your library with that title, if there is one. The card shows that note as it is now.
2. Any path is a file you chose with the canvas, or one in its zip. A picture becomes a picture, a PDF or a video its own
   card, a `.md` file a card with its words.
3. What is found nowhere becomes a card with the file's name on it, and ShellNote says which.

A canvas opened is a new note in your library. The file it came from is never changed.

## Saving one

In a canvas's menu, choose Save as a .canvas file, or type `file.saveCanvas` on the command line. A canvas of words and
arrows is saved as one `.canvas` file. One that shows pictures, files or notes is saved as a zip: the `.canvas` file, the
pictures and files, and each note as Markdown. Take them out of the zip into one folder, such as an Obsidian vault's
own, and the cards find them.

## What becomes what

| In a `.canvas` file | In ShellNote |
|---|---|
| A `text` node | A card, its Markdown read into headings, lists, to-dos, tables and formulas |
| A `file` node | A picture, a card that shows a note, or a card with a file |
| A `link` node | A card with the web address, as a link |
| A `group` node | A group, with its name |
| An edge | An arrow, with its sides, its words, its colour and which ends have a head |
| `color` `"1"` to `"6"` | Red, orange, yellow, green, a blue-green, purple; any other colour as its code |
| 1 pixel | 0.25 mm: 20 pixels are the 5 mm from one dot to the next |

Not kept when a canvas is opened: a group's background picture, the part of a file a card points at (`subpath`), a second
arrow the same way between the same two cards, and anything the format does not name.

Not kept in a `.canvas` file, which has no place for them: handwriting, pictures among a card's words, and an arrow that
is straight, dotted or thick, which becomes a plain one.

Whatever could not be kept is told to you as the file is opened or saved.
