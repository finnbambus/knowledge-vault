# Processing a lecture into topic cards

How `/process` turns one lecture note (or an assignment's deliverable) into topic cards. Tools: `python3 _meta/scripts/note_tool.py` (`packet <course>`, `topics`, `slides`, `apply`, `check`) and `python3 _meta/scripts/connect.py relate`. Result JSON files go to `_meta/process/work/<note name>.json`; the format is documented at the top of `note_tool.py`. A processed note gets `processed: true` and `processed_on: <date>`.

## Per lecture

Read the note completely. Then read the **full** slide text of every deck in its `slides` list with
`python3 _meta/scripts/note_tool.py slides <pdf>`, except decks that `packet` marks "textbook, not digested"
(listed in `_meta/process/textbooks.json`): never read or digest textbooks; decks over ~120 pages can be read in ranges. When several lectures share one deck, find the
part that belongs to this lecture from dates, titles and the notes, but read enough to be sure. Base
everything on the notes and slides; for general facts, only use what you are sure of.

Write one JSON with:

- **topics / cards**: the 3–9 concepts the lecture is really about, at concept level (e.g. "Hardy-Weinberg
  equilibrium", not "Lecture 3 content"). Titles are in English; add the terms the student's notes use (German or
  English) as aliases. Reuse existing cards by exact title. A new card needs `one_line` and 2–5 `core_truths`:
  short, unconditional facts from which the rest can be derived, grounded in the slides. For existing cards,
  add `related`, and add `add_truths` only for a genuinely new fundamental fact. Mark `introduced_here` when
  this lecture is where the concept is first taught properly.
- **key_terms**: [topic title, the term exactly as it appears in the notes], one per topic.
- **definition lines**: a line in their notes with an `=` outside an equation (`Term = meaning`, also in a bullet) is a definition the student wrote down. Each goes to the card for that term: as a core truth (or the one-liner of a new card), with their term as an alias if it differs from the title. Check it against the slides; a wrong one is fixed through `corrections`.
- **digest**: 5–12 bullets covering the whole relevant slide content in order. Each bullet names what the
  slides cover and ends with a page link `({p:N-M})`; use `{p:File.pdf:N-M}` for a second deck. Write it in
  English.
- **ai_summary**: required when `summary_source` is `none` or the note is thin (`notes_words` < 150, or the
  notes clearly miss most of the slide content). Write 120–250 words in the note's language, as a
  self-contained summary of the lecture from the slides (and the notes if any), with 1–3 page links. The tool
  marks it as AI-generated and keeps any original summary below it. Otherwise set it to `null`.
- **corrections**: check every factual statement in the student's Summary, Notes and Seed cards against the slides
  and solid knowledge. Correct clear errors only: wrong facts, wrong terms, wrong mechanisms, wrong numbers
  or units, and gaps marked "???" that the slides answer. Don't correct style, spelling or German grammar
  unless the meaning changes. Each correction is
  `{section, old, new, why}`:
  - `old` is the exact text copied from the note, long enough to occur once.
  - `new` keeps the student's wording and language, and changes only what is wrong.
  - `why` is one sentence, with a page link when the slides show it.
  - Fix the same error everywhere it occurs, e.g. also in the seed cards.

Then run `python3 _meta/scripts/note_tool.py apply _meta/process/work/<note>.json`. If it reports an error (text not found, card missing
fields), fix the JSON and run it again. Nothing is written until everything validates.

## Rules

- Lecture notes of the current semester (source: obsidian) carry `status: draft` until the student marks them finished in the dashboard; skip drafts (`apply` refuses them).

- Never change the student's text except through `corrections`. Don't delete or reorder their notes.
- Don't invent slide content. If a deck has little usable text (OCR noise), say so in the digest and rely on
  the notes.
- Don't touch other lectures, except for merging into existing topic cards.
