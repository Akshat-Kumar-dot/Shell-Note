# A flowchart as code

Every flowchart on a board can be shown as code, beside the chart or in its place: the three buttons at the top right of
the board choose. Type in the code and the chart is drawn again a moment after you stop; change the chart and the code
says so. A mistake is marked where it is, and the chart stays as it was until the code reads again. Ctrl+Z in the code
takes back what you typed.

Steps already on the board stay where you put them. New ones are placed after the step they follow, never over anything.
To have the whole chart laid out again, press Tidy, or change the way it runs in the first line.

The switch over the code chooses between two languages.

## Mermaid

The flowchart as [Mermaid](https://mermaid.js.org/syntax/flowchart.html) writes it, so it can be pasted into any program
that reads Mermaid, and pasted from one:

```mermaid
flowchart TD
  A[Hard edge] -->|Link text| B(Round edge)
  B --> C{Decision}
  C -->|One| D[Result one]
  C -->|Two| E[Result two]
```

- The first line says the way it runs: `TD` down, `LR` right, `BT` up, `RL` left.
- A step is a name and its words in brackets, which say its shape: `[box]`, `(rounded)`, `([pill])`, `{diamond}`,
  `{{hexagon}}`, `((circle))`, `(((double circle)))`, `[(cylinder)]`, `[[subroutine]]`, `[/slant/]`, `[\slant back\]`,
  `[/trapezoid\]`, `[\upside down/]`, `>flag]`. Mermaid's longer form, `A@{ shape: diamond, label: "Passed?" }`, is read
  too. Words with brackets or quotes of their own go in quotes: `A["f(x) = [1, 2]"]`.
- A link is `-->`, `---` without an arrow, `-.->` dotted or `==>` thick, with its words as `-->|words|` or
  `-- words -->`. `A & B --> C` draws two links, and `A --> B --> C` a chain.

What Mermaid can say and a board does not keep: groups (`subgraph`), styles and classes, and web links on steps. They
stay in the code while it is open, and the line under it says so. Comments (`%%`, on a line of their own) do too.

## ShellNote's own code

What Mermaid cannot say, it says as well: where each step lies, its size and colour, how a link bends, and the areas that
print. One thing on each line, in millimetres:

```
flowchart down
step A "Hard edge" box at 20,10 size 34x15
step B "Round edge" round at 20,41 size 34x15 color blue
link A -> B "Link text" dotted curved
area "Page 1" at 0,0 size 210x297
```

| Line | Says |
|---|---|
| `flowchart down` | the way it runs: `down`, `right`, `up` or `left` |
| `step A "Words" box` | a step, its name, its words and its shape: `box`, `round`, `pill`, `diamond`, `hexagon`, `circle`, `double-circle`, `cylinder`, `subroutine`, `slant`, `slant-back`, `trapezoid`, `trapezoid-down` or `flag` |
| … `at 20,10` | where its top left corner lies: across, then down |
| … `size 34x15` | its width and height |
| … `color blue` | `gray`, `red`, `orange`, `yellow`, `green`, `blue`, `purple`, `ink`, or a code such as `#e0563a` |
| `link A -> B "Words"` | a link and its words; `--` in place of `->` for one without an arrow |
| … `dotted`, `thick`, `curved`, `straight` | how it is drawn; without them, a plain line in right angles |
| `area "Name" at 0,0 size 210x297` | an area that prints as one page |
| `# words` | a comment |

A step without `at` or `size` is placed, or sized for its words, by the app. A quote inside words is written twice:
`"say ""hello"""`.

A board of more than 2,000 steps is not read from its code.
