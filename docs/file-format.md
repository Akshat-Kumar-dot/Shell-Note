# File format

Version 6. Written and read by `pack`, `unpack`, `toFiles` and `fromFiles` in [packages/core/src/io/container.ts](../packages/core/src/io/container.ts).

## Layout

One document is one zip file, with the extension `.shellnote`.

```
doc.json              the document, without its blocks
pages/<pageId>.json   the blocks on one page
assets/<hash>         image bytes
sync.json             only in a library kept in a synced folder (see Sync)
```

The same layout unzipped is a folder, the **folder form**. The desktop app and the MCP server can use it directly.

Anything else inside a zip is skipped and never read.

## doc.json

```json
{
  "v": 6,
  "id": "d1",
  "title": "Physics lecture 4",
  "kind": "mixed",
  "view": "seamless",
  "rev": 12,
  "pages": ["p1"],
  "page": {
    "p1": {"id":"p1","w":21000,"h":29700,"bg":"ruled","free":["f1","g1","k1"]}
  },
  "asset": {
    "a91f": {"mime":"image/png","w":1600,"h":1200,"bytes":184322}
  },
  "rules": [
    "Headings are blue."
  ]
}
```

| Field | Meaning |
|---|---|
| `v` | Schema version. Every schema change raises it and ships a migration. |
| `id` | The document's id. Ids are unique across the document, its pages and its blocks. |
| `title` | The title. |
| `kind` | From version 5, and only when set: what the note is for, `text`, `sketch` or `mixed`. It chooses the tools shown first, the paper of new pages and the note's picture in the library; it never changes what the note holds. Missing: `mixed`. From version 6 also `board`, which is made as a board and stays one (see Boards). |
| `canvas` | From version 11, and only on a board made as a canvas: `true` (see Canvases). |
| `view` | From version 5, and only when set: how the pages are shown, `pages` (one below another, with a gap) or `seamless` (one sheet with no breaks, the margins between two pages folded away). The pages are the same either way. Missing: `pages`. |
| `cover` | From version 5, and only when set: the hash of the note's cover picture, one of its own assets. |
| `rev` | Goes up by one with each change. Edits from an AI or MCP name the `rev` they were based on. |
| `pages` | Page order. |
| `page` | Each page: size in units of 0.01 mm (A4 is 21000 × 29700), background, and `free`, its free blocks from back to front. A board's one page has `"endless": true` in place of a size (see Boards). From version 8, a note may be one endless sheet: its one page has `"long": true`, and its size is the paper it prints on (see Endless sheets). |
| `asset` | Metadata of each image, keyed by content hash. |
| `rules` | The user's notebook rules, one short line each. |
| `pen` | From version 3, and only when the note sets any: the pen switches this note sets for itself, over each person's own defaults (see Ink). |

### Pages, and what lies on them

Every page has a margin of 20 mm (a quarter of a page shorter than 80 mm). A block placed on a page that is not a
frame of typed text (ink, a picture, a formula, a diagram) lies on its page clear of the line to the next page: above
the bottom margin (the top margin and the writing area are one room), or wholly in the bottom margin. The app keeps it
so after every change: a block that would lie across the line moves whole to the top of the next page's writing area
(or down to its own page's, when it reaches over the page's top edge), with what touches it and the ink on its line of
writing; what is in its way there moves down
together, just enough; a page like the last is added at the end when needed. Only ink taller than a whole writing area
is cut at the line, the point where a stroke crosses kept in both parts. Typed text flows into a continuation frame on
the next page instead. This is `settle` in [packages/core/src/pages/settle.ts](../packages/core/src/pages/settle.ts),
which also runs after two versions of a note are merged. So the seamless view can fold the margins between two pages
away and show everything whole, and printing cuts nothing. On a note shown as pages, ink anywhere on its paper, the
bottom margin too, is where it belongs: the pen writes only on the paper, and its ink stays where it was written. Only
ink pushed past the paper's foot, by typed text growing above it, moves on to the next page.

## pages/&lt;pageId&gt;.json

```json
{
  "block": {
    "f1": {"id":"f1","r":4,"type":"frame","page":"p1","x":2000,"y":2000,"w":17000,"h":9000,"kids":["t1","t2","m1"]},
    "t1": {"id":"t1","r":2,"type":"text","parent":"f1","role":"h2","indent":0,"md":"Newton's laws"},
    "t2": {"id":"t2","r":3,"type":"text","parent":"f1","role":"p","indent":0,"md":"An object at rest stays at rest unless a **force** acts on it."},
    "m1": {"id":"m1","r":4,"type":"math","parent":"f1","tex":"F = ma"},
    "g1": {"id":"g1","r":9,"type":"image","page":"p1","x":11000,"y":12000,"w":8000,"h":6000,"asset":"a91f","alt":"Free-body diagram of a block on a slope"},
    "k1": {"id":"k1","r":12,"type":"ink","page":"p1","x":2500,"y":19000,"w":6000,"h":1500,"strokes":[{"pts":[0,700,128,5800,700,128],"color":"red","width":"m","straight":true}]}
  }
}
```

The file holds every block on the page: the free blocks in stacking order, each frame followed by its children. A free block is on the page it names. A child block is on the page of its frame. Each block is stored in exactly one page file. `r` on a block is the `rev` of the change that last touched it.

The block types and their fields are defined in [packages/core/src/schema/doc.ts](../packages/core/src/schema/doc.ts).

## Writing

- **The same document always gives the same bytes.** Fields are written in schema order, and map entries are one per line. Zip entries carry a fixed timestamp. Files then change only where the document did, which suits sync tools and diffs.
- **Geometry is whole numbers** of 0.01 mm. There are no floats in a file.
- **Text is UTF-8** with no byte-order mark, and holds no broken characters (half of an emoji).
- **Images are stored as they are,** without compression, since PNG and JPEG are compressed already.
- **Every image an image block uses must have its bytes,** or saving fails. An asset no block uses may be kept without bytes, so that undo can bring an image back.

## Reading

1. Read `doc.json`, then the file of each page listed in `pages`.
2. Migrate an older `v`. Refuse a newer one with `too_new`: the app needs updating.
3. Check the whole document: the shape of every field, and the structure. Every block must be listed exactly once, every reference must point at the right kind of thing, and continuation frames must form simple chains.
4. Check each block is stored with its own page, and only once.
5. A byte-order mark that a text editor added is tolerated.

Errors are `ValidationError`s with a hint that says what is wrong, such as "Block gi is stored in pages/w1.json, but it is on page w2."

Limits, from the sizes the zip declares: 100,000 entries, 64 MiB per JSON file, 1 GiB in total. A note holds at most
50,000 blocks: a file with more is refused before its blocks are checked, and `apply` adds none to a note that is full.

## Saving only what changed

In the folder form, a save rewrites only the page files whose text changed: compare the output of `toFiles` with what was written last time. A zip is always written whole. That is fine for version 1; the per-page split pays off in the folder form and keeps each save small there.

## Assets

An asset is keyed by the **SHA-256** hash of its bytes, written as 64 lowercase hex digits. `hashBytes` in [packages/core/src/io/hash.ts](../packages/core/src/io/hash.ts) computes it. Because the key comes from the bytes, the same picture added twice is stored once, and a key that does not match its bytes shows the file was damaged.

An image block can carry two kinds of words:

| Field | What it is | Shown |
|---|---|---|
| `alt` | A plain description of the picture, for screen readers and the AI. | No |
| `caption` | Inline Markdown, with the same marks as a text block, such as `**bold**`. | Under the picture |

An empty caption is removed rather than stored as `""`.

## Versions

| Version | Since | Change |
|---|---|---|
| 1 | 9 October 2026 | The first. |
| 3 | 13 October 2026 | The pen: a stroke may have a pen kind, a colour code, the widths `xs` and `xl`, tilt and a snapped shape; a note may hold its own pen switches, `pen`. Nothing in version 2 changes meaning. |
| 4 | 25 October 2026 | Other programs written beside: `programs` on the document, each with its file and title and the words of each place seen; a stroke may keep its moment beside one (`pm`: which program, when, its place, and a small picture). Nothing in version 3 changes meaning. |
| 5 | 15 November 2026 | A note may say what it is for (`kind`), how its pages are shown (`view`) and which picture is its cover (`cover`). A note without them is a mixed note shown as pages, as before. Nothing in version 4 changes meaning. |
| 6 | 16 November 2026 | The board: a kind of note with one endless page; `node` blocks, each with the nodes it points to (`to`); ink that belongs to a node (`on`). Nothing in version 5 changes meaning. |
| 7 | 28 November 2026 | A board's areas: `area` blocks, each a named rectangle on the board's page that prints as one page (see Boards). Nothing in version 6 changes meaning. |
| 8 | 6 December 2026 | A note's one endless sheet: a long page (`long`, and `wide` for one that grows every way), `break` blocks where a new page starts, and `above` on a block in a frame (see Endless sheets). Nothing in version 7 changes meaning. |
| 9 | 23 December 2026 | A thing on an endless sheet may be fastened to a text's words, and goes where they go (`tie`, see Endless sheets). Nothing in version 8 changes meaning. |
| 10 | 23 December 2026 | A table may hold its rows' heights and room at its left (`heights`, `left`, see Tables); a picture in a text its width and the side it stands on (`width`, `wrap`), and one on a page whether it lies under the words or stays in its place (`behind`, `fixed`, see Pictures). Nothing in version 9 changes meaning. |
| 11 | 23 December 2026 | Canvases: a board of cards, groups and arrows (`"canvas": true`, see Canvases), with `embed` blocks for its notes and files. And a flowchart's step may hold the name it has in the flowchart's code (`name`, see Boards). Nothing in version 10 changes meaning. |
| 12 | 28 December 2026 | On a note's pages too, what lies over words may be fastened to them (`tie`, see Things fastened to words). Nothing in version 11 changes meaning. |
| 2 | 10 October 2026 | Words may be underlined, `[words]{.underline}`; written small below or above the line, `H[2]{.sub}O`, `x[2]{.sup}`; or given a size or font of their own, `[words]{size=l}`, `[words]{font=lora}` (Pandoc's span form). A table may hold its column widths, its width and its look (`cols`, `width`, `look`). |

Opening a file of an older version moves it to the current one in memory (`migrate` in [packages/core/src/schema/migrate.ts](../packages/core/src/schema/migrate.ts)). A note is saved as the lowest version from 6 that holds everything in it (`writtenVersion` in [packages/core/src/schema/doc.ts](../packages/core/src/schema/doc.ts)): 7 only for a board with areas, 8 only for a note with an endless sheet, its page breaks or room above a block, 9 only for an endless sheet with something fastened to words, 10 only for one with the table and picture fields of version 10, 11 only for a canvas or a board whose steps have names of their own, 12 only for a note of pages with something fastened to words; so an app of version 6 on another device still opens every other note. From 1 to 2, text that only looked like one of the new spans, which version 1 read as plain text, is written again with its brackets escaped, so it still reads as text; all other text keeps its exact form. An app refuses a file of a newer version than its own, saying to update the app.

## Words on a block

A text block's `md`, a caption, and a table's cell hold one line of inline Markdown: `**bold**`, `*italic*`, `` `code` ``, `~~strike~~`, `==highlight==`, `[a link](https://example.com)`, `$x^2$`, coloured words `[words]{color=red}`, and from version 2 the spans above. A size on words is `s`, `m`, `l` or `xl`; a font is a font style (`sans`, `serif`, `mono`, `hand`) or a library font's id. People set these; the AI sets size and font on whole blocks. No HTML.

## Colours

A colour, on a block (`style.color`) or on words (`[words]{color=red}`), is one of the eight named colours (`ink`, `gray`, `red`, `orange`, `yellow`, `green`, `blue`, `purple`) or a colour a person picked, written as a code: `#` and six lowercase hex digits, such as `#e0563a`. The app draws a named colour from its theme, so it can follow dark mode, and a code as it is. The AI picks named colours only.

## Tables

A table block sits in a frame and holds its cells row by row:

```json
{"id":"tb","r":14,"type":"table","parent":"f1","rows":[["Name","Age"],["**Ann**","31"]],"head":true,"caption":"Ages"}
```

| Field | Meaning |
|---|---|
| `rows` | The cells, row by row. Every row has the same number of cells. Each cell is inline Markdown, like a text block's `md`, on one line. |
| `head` | Present and `true` when the first row is a header. |
| `alt`, `caption` | As on a picture. |
| `cols` | From version 2. Each column's share of the table's width, in thousandths: whole numbers, one for each column, adding up to 1000, such as `[500, 300, 200]`. Missing: equal columns. |
| `width` | From version 2. The table's width as a share of its frame's, in thousandths, from 200 to 1000. Missing: the frame's whole width. |
| `look` | From version 2. `lines` (lines between rows only), `banded` (every other row shaded) or `header` (the first row filled). Missing: a grid. |
| `heights` | From version 10. Each row's least height in 0.01 mm: whole numbers, one for each row, 0 for a row as tall as its words, such as `[0, 1200, 0]`. A row whose words need more is taller. Missing: every row as tall as its words. |
| `left` | From version 10. The room at the table's left as a share of its frame's width, in thousandths, from 1 to 800; `left` and `width` together are at most 1000. Missing: none. |

When rows are added or taken away with no word of `heights`, those that stayed at the top and at the foot keep theirs, and the new ones are as tall as their words. People size a table and choose its look; the AI does not. A table's width is `width`, not `w`, which on a block placed on a page is a size in 0.01 mm.

The Markdown export writes a table as a pipe table, the same form a model writes one in; widths and looks have no Markdown form and are left out.

## Pictures

A picture (an `image` block) shows an asset (`asset`), with a hidden description (`alt`) and a caption (`caption`). It sits in a frame, on a line of its own among the words, or lies on a page at `x`, `y`, `w` by `h`. From version 10 it may also hold:

| Field | Where | Meaning |
|---|---|---|
| `width` | In a frame | Its width as a share of the frame's, in thousandths, from 50 to 1000. Missing: its own size, at most as wide as the frame. |
| `wrap` | In a frame | `left` or `right`: the side it stands on, with the words after it running beside it. Missing: on a line of its own. |
| `behind` | On a page | Present and `true` when it is drawn under the words. |
| `fixed` | On a page | Present and `true` when it stays in its place on the page: it is fastened to no words, so it has no `tie`. |

Moved from a frame to a page, a picture leaves `width` and `wrap` behind; moved into a frame, `behind` and `fixed`.

## Boards

A board (version 6) is a note of kind `board`. It has one page, and that page is endless:

```json
"p1": {"id":"p1","endless":true,"bg":"dots","free":["n1","n2","k1"]}
```

An endless page has no `w` and no `h`. Blocks lie on it at any whole number of 0.01 mm, below zero too, and nothing on it is ever moved to a next page. Only a board has an endless page, a board has no second page, and a note never changes to or from a board.

A flowchart on a board is made of `node` blocks. A node is placed on the page like a picture, and holds a shape, its words, and the nodes it points to:

```json
"n1": {"id":"n1","r":1,"type":"node","page":"p1","x":0,"y":0,"w":4000,"h":1600,"shape":"pill","md":"Start","to":[{"node":"n2"}]},
"n2": {"id":"n2","r":2,"type":"node","page":"p1","x":-500,"y":2600,"w":5000,"h":2800,"shape":"diamond","md":"Passed?","color":"blue","to":[{"node":"n3","label":"yes"},{"node":"n1","label":"no","path":"curved"}]}
```

| Field | Meaning |
|---|---|
| `shape` | One of the fourteen shapes a Mermaid flowchart writes with brackets: `box`, `round`, `pill`, `subroutine`, `cylinder`, `circle`, `double-circle`, `flag`, `diamond`, `hexagon`, `slant`, `slant-back`, `trapezoid`, `trapezoid-down`. |
| `md` | The node's words: inline Markdown, as a text block's. |
| `color` | Only when set: a named colour or a colour code, as on text. |
| `name` | From version 11. Only when it has one: its name in the flowchart's code, `A` in `A[Start] --> B`. Letters, digits and `_`, which a hyphen or a dot may join, at most 64 characters. Two nodes may hold the same name (made on two devices); the code gives the second another. |
| `to` | Only when the node points somewhere: its links, at most 64. Each names a `node` of the same page, never the node itself, and each node once. |

A link is kept on the node it leaves, so it has no id of its own: it is named by its two nodes. Besides `node` it may hold `label` (its words: one line, at most 200 characters), `path` (`straight` or `curved`; missing: in right angles), `line` (`dotted` or `thick`; missing: a plain line) and `head` (`none`; missing: an arrow). The path itself is never stored: it is drawn from the two nodes each time, so a node that moves brings its links.

No operation is special to a board. A node is added, moved and removed like any block placed on a page; its words are spliced like a paragraph's; a link is made or taken away by an `update` of its node's `to`. Removing a node also takes the links other nodes had to it and the ink written on it, and undo puts them back.

An ink block on a board may hold `on`, the id of the node it was written on: it moves with that node and goes when the node does. Everything else on a board is a block as on any page: a box of text is a frame with its paragraphs, a drawing is ink, a picture is a picture.

From version 7, a board may hold areas, each a named rectangle that prints as one page:

```json
"a1": {"id":"a1","r":5,"type":"area","page":"p1","x":-2000,"y":-1000,"w":30000,"h":21000,"name":"Week 1"}
```

An area holds nothing and joins nothing: what lies inside it is what it prints, and moving it never moves that. Its `name` is one line of at most 80 characters, and it has a width and a height.

## Canvases

From version 11, a board may be made a canvas: `"canvas": true` in `doc.json`, beside `"kind": "board"`. A canvas stays one. It holds cards, groups and arrows, where any other board holds steps and links; it has no `node` blocks.

A card is any block placed on the page but ink: a `frame` with its words, an `image`, a `math` or `diagram` block, or an `embed`. A group is an `area`: a named box round cards, which prints as no page of its own. What a group holds is never written down: it is what lies wholly inside it, and moving it by its name takes that along.

```json
"f1": {"id":"f1","r":2,"type":"frame","page":"p1","x":0,"y":0,"w":6500,"h":2400,"kids":["t1"],"least":2000,"color":"red","to":[{"node":"i1","label":"looks like","from":"right","at":"left"}]},
"g1": {"id":"g1","r":1,"type":"area","page":"p1","x":-500,"y":-1500,"w":16000,"h":9000,"name":"Before we go","color":"green"},
"e1": {"id":"e1","r":5,"type":"embed","page":"p1","x":0,"y":5000,"w":6500,"h":2300,"note":"ph1","name":"Hotel notes"},
"e2": {"id":"e2","r":6,"type":"embed","page":"p1","x":24000,"y":5000,"w":9000,"h":12000,"asset":"9f2c…","name":"tickets.pdf"}
```

| Field | On | Meaning |
|---|---|---|
| `color` | cards and groups | Only when set: a named colour or a colour code. |
| `to` | cards and groups | Only when an arrow leaves it: its arrows, as a node's links are kept. Each names a card or a group of the same page, never itself, and each one once. |
| `least` | a `frame` | Only when set: how tall the card is at least. `h` is that, or as tall as its words when they need more. |
| `note` | an `embed` | The id of the note it shows, as it is now: never a copy of it. |
| `asset` | an `embed` | The file it shows, one of the note's assets, a PDF or any other. An `embed` has a `note` or an `asset`, never both. |
| `name` | an `embed` | The note's title when it was put there, or the file's name: one line, at most 200 characters. |

An arrow is a link, and may say four things more: `from` and `at`, the sides it leaves and comes to (`top`, `right`, `bottom`, `left`; missing: the sides nearest each other); `both`, `true` for an arrow at both its ends; and `color`. It is a curve unless `path` is `straight`. These, and `color`, `to` and `least` above, are only for a canvas.

Ink written on a card holds the card's id in `on`, as ink on a step does. Removing a card or a group takes the arrows to it and the ink on it; what lies inside a group stays. A picture moved into a card's words leaves its colour and its arrows behind.

## Endless sheets

From version 8, a note may be one endless sheet in place of its pages. Its one page is long:

```json
"p1": {"id":"p1","w":21000,"h":29700,"bg":"blank","free":["f1","k1"],"long":true}
```

A long page's `w` and `h` are the paper it prints on, never its size on the screen: it is drawn as long as what lies on it, with room below to go on writing, and never shorter than its paper. With `"wide": true` as well, it grows every way: as wide as what lies on it, with room beside the furthest left and the furthest right, and a block may lie left of the paper's edge, below zero. Only a note's one page is long, nothing on it ever moves to another page, and a frame on it never continues on another (`next`).

Its pages are worked out from it whenever they are wanted, to print it or to make it pages again, and are never stored. Each page ends where its paper does, or higher, so that nothing lies across its end: a paragraph is cut between two of its lines, a line of handwriting goes on the page that holds most of it, and only what is taller than a page is cut. A sheet wider than its paper prints at one size, its furthest left and right across the paper (`cutPages` in [packages/core/src/pages/cut.ts](../packages/core/src/pages/cut.ts)).

A `break` block starts a new page at its height, on paper of another size or style when it gives one:

```json
"b2": {"id":"b2","r":7,"type":"break","page":"p1","x":0,"y":27700,"w":21000,"h":0,"paper":{"w":14800,"h":21000},"bg":"ruled"}
```

A break shows nothing on the sheet. It lies across it at its height (`x` 0, `h` 0), so it moves down with what lies below a text that grows. `above`, on a block in a frame, is room kept above that block, as where a page's foot was when a note's pages were joined into one sheet.

A note of pages becomes one sheet with its pages one below another and nothing on them moved: the empty margins between two pages go, a text that ran from one page to the next becomes one text, and a page that began afresh starts with a break (`joinPages`). A sheet made pages again is cut as it prints (`splitLong`): what lies over words stays fastened to them, and what lay beside or below them is fastened to nothing any more. Either is one change of the note.

## Things fastened to words

A thing on an endless sheet may be fastened to the words it was put at, and then goes where they go: handwriting, a picture, a formula, a diagram or another text. On a note's pages only what lies over words is, and never a text or a picture under the words; everything else there stays where it was put. On a board and in a sketch, nothing is. Its `tie` says to what, and where it lies from there:

```json
"k1": {"id":"k1","r":9,"type":"ink","page":"p1","x":5210,"y":3180,"w":1900,"h":700,"strokes":[…],"tie":{"text":"t3","at":"over","char":10,"word":"fox","dx":-150,"dy":-60}}
```

| Field | What it is |
|---|---|
| `text` | The block it is fastened to, one in a frame on the same sheet, or on pages in any frame: a paragraph, or a table, a picture, a formula or a diagram there. |
| `at` | `over`: on a word. `beside`: level with a line, at any distance from it. `below`: under the paragraph. On pages, `over` only. |
| `char` | Not with `below`. The letter its word begins with, counted from 0 in the paragraph's words as they are shown, with no Markdown marks. |
| `word` | Not with `below`. The word itself, at most its first 40 letters, to find it again when two devices changed the note apart. |
| `dx`, `dy` | Where its top left corner lies from there: `dx` from the word's left edge (`over`) or from the text's left edge, `dy` from the top of the line, or from the paragraph's foot (`below`). |

A fastened thing's `x` and `y` are where that came to on the device that last wrote the note. Each app that draws the note works them out again from its own words (`fastenedPlaces` in [packages/core/src/tie/place.ts](../packages/core/src/tie/place.ts)), so a circle round a word is round it on every device, whatever its fonts; two notes that differ only there are the same note. Whatever reads a note without drawing it may take `x` and `y` as they stand.

On pages its `page` is the one its word is on. When the word goes to another page, so does the thing: that is a change of the note, made with the one that moved the word (`pageOps` there). A thing moved to another page by itself is fastened to nothing.

The fastening follows its letter as the note changes (`carried` in [packages/core/src/tie/carry.ts](../packages/core/src/tie/carry.ts)): it goes along when letters are typed before it, to the new paragraph when its own is split, and stays between the letters left when its word is taken out. When its paragraph is taken out it is fastened to the nearest words left in that text, and to nothing when none are left; on pages, to nothing at once. A text fastened to words is never fastened, in the end, to its own.

## Ink

An ink block is placed on a page and holds pen strokes, in drawing order. Its `x`, `y`, `w` and `h` are the box around them; the strokes' points are relative to its top-left corner.

```json
{"pts":[0,700,128, 5800,700,131],"color":"#e0563a","width":"m","tool":"pencil","tilt":[30,32],"straight":true,"shape":{"kind":"line","key":[0,700,5800,700]}}
```

| Field | Meaning |
|---|---|
| `pts` | x, y and pressure, repeated: x and y in 0.01 mm from the block's corner, pressure from 0 to 255. The pressure is the width at that point: 128 draws the stroke at its width, 255 at twice it, 64 at half, never thinner than a quarter. The app records it relative to how hard the person usually presses, so a note looks the same on every device; a mouse and a finger record 128. |
| `color` | A named colour or, from version 3, a colour code, as on text. |
| `width` | `xs`, `s`, `m`, `l` or `xl` (`xs` and `xl` from version 3); the pen kind turns it into a size. |
| `tool` | From version 3. `pencil`, `fountain`, `marker` or `highlighter`. Missing: the plain pen. A highlighter is drawn see-through, under ink. |
| `tilt` | From version 3, pencil only: how far the pen leant at each point, 0 (upright) to 90 degrees, one value per point. |
| `straight` | The stroke was straightened. |
| `shape` | From version 3. A stroke snapped to a shape keeps what it is (`kind`: line, arrow, arc, curve, triangle, rect, square, rhombus, polygon, star, ellipse, circle, heart, cloud or bubble; or a symbol neatened as the pen lifted: paren, bracket, brace, comma or at) and its key points (`key`, whole numbers in the stroke's units), so it can be changed as that shape. A symbol's key is its box, `x, y, w, h`, and for paren, bracket and brace a fifth number: 0 when it opens, as `(`, 1 when it closes. Its `pts` still hold the shape drawn out, so any app can show it. |

An ink block's `text`, when there, is what the handwriting says: what the AI and search read in place of the strokes.

The pen switches (`pen` on the document, from version 3) are `penOnly` (`auto`, `always`, `off`), `lines` (`off`, `hold`, `auto`), `shapes` (`off`, `hold`), `smoothing` (0 to 3), `neaten` (`off`; `demand`, only with the Tidy button; `word`, each word as the next one starts, added on 17 October 2026 before version 3 left this branch; `line`, each line levelled as well), `anchor` (the line a finished line's words are put on: `first`, its first word's; `most`, the one most of its words sit on; `last`, its last word's) and `wordGap` (the gap they are spaced to: `usual`, the line's usual gap; `first`, its first gap; `tighter`; `wider`; `written`, as written), both added on 17 October 2026 before version 3 left this branch, `toText` (`off`, `demand`, `live`), `scratch` and `circleLasso` (`true` or `false`), `symbols` (the symbols neatened as the pen lifts, any of `paren`, `bracket`, `brace`, `comma`, `at`; an empty list for none) and `pressure` (`off`, an even width, added on 16 October 2026 before version 3 left this branch; `soft`, `normal`, `firm`). A note holds only those it sets; the rest are each person's own, kept in their app.

**Videos beside a note** (version 3):

- `media` on the document: the note's videos, each `{ "id", "kind": "youtube", "video": "<11-character YouTube id>", "title"? }` (played in YouTube's own player, never stored) or `{ "id", "kind": "file", "asset": "<hash>", "name"?, "crop"? }` (a video file of the person's own, its bytes kept in `assets/<hash>` like a picture's; `crop` in thousandths of its width and height: `x`, `y`, `w`, `h`).
- `transcript` on a video, either kind (added the same day): its lines in time order, each `{ "t": <tenths of a second>, "text" }`, pasted by the person (from YouTube's own "Show transcript", or a subtitle file).
- `clips` on the document: parts of those videos marked in the note, each `{ "id", "media", "from", "to", "page", "x", "y", "note"? }`, `from` and `to` in tenths of a second, `x` and `y` in the page's units.
- `vt` on a stroke: `{ "m": "<media id>", "t": <tenths of a second>, "e"?: <tenths of a second> }`, which video the stroke was written beside, where it was as the pen went down, and, when later, where it was as the pen lifted (`e`, added the same day).

Their ids are new to the document, like a block's. A file video's asset must be in the note; a clip's video and page must be too.

## Sync

A library kept in a folder that a cloud service copies between devices adds one small file to each note, `sync.json`. It lets a device tell "the other device saw all I wrote, and wrote more" from "we both wrote apart", with no server. A file without it opens as any note does, and a reader that does not know it skips it.

```json
{"v":1,"by":"k3J9x2Qa","at":1794300000000,"id":"5f2c9a0e41b7d3886a10c2e4f7b95d03","seen":{"Zp01mN7c":8,"k3J9x2Qa":12},"base":{"seen":{"Zp01mN7c":8},"rev":9}}
```

| Field | Meaning |
|---|---|
| `by` | The device that wrote this version: a random id it made for this library. It names nothing else. |
| `at` | When that device last changed the note, in milliseconds since 1970. |
| `id` | A fingerprint of the note's content, without `rev` and each block's `r`: two versions that hold the same have the same one. |
| `seen` | The latest change of each device this version includes: the device's own `rev` of the note when it wrote that change. |
| `base` | The last version this device took from another device or merged: what that one had seen, and this device's `rev` just after. Blocks whose `r` is above it are this device's own changes since. |
| `put` | When the note was last put where it is: moved, deleted or brought back. Of two files of one note in two places, the one put later says where the note belongs. |

Given two versions: when one has seen everything the other has, it is the newer and is taken as it is. When each has changes the other has not seen, they are merged block by block (`merge` in [packages/core/src/sync/merge.ts](../packages/core/src/sync/merge.ts)): a block changed on one device is taken from it, an edit stands against a removal, text changed in different words is merged, and a paragraph whose same words both changed is kept twice, one after the other. A file saved with Save, to share or keep, has no `sync.json`.

## Not stored in the file

- **The edit log** is kept on the device beside the document, never inside it, so sharing a note does not share its prompt history.
- **Undo history** lives in memory only.
