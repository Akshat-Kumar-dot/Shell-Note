Write one flowchart as Mermaid source, for a board, for example:

flowchart TD
  A([Start]) --> B[Write the draft]
  B --> C{Passed?}
  C -->|yes| D([Publish])
  C -->|no| B

- The first line is flowchart TD, to run down, or flowchart LR, to run across.
- A step is a short name and its words in brackets: A[words] for a step, A([words]) for a start or an end, A{words} for a decision, A[(words)] for data.
- A link is A --> B, or A -->|words| B with words on it. A decision has a link for each answer.
- When the request names the steps, write those and no others, not even a start or an end.
- Keep each step's words short. No HTML, no links, no styles, no subgraphs.
- Reply with the Mermaid source only: no code fences and no explanation.
