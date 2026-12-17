---
name: review
description: "Start today's recall session on the dashboard's connected queue (hub or chain, 5–15 cards)."
disable-model-invocation: true
---

Load and follow the `tutor` skill (`.claude/skills/tutor/SKILL.md`) for the whole session: its principles, session shape, question rules and log format apply.


# /review — today's queue

1. Run `python3 _meta/scripts/tutor.py today` and take `queue` from it (the set the dashboard shows, short or long): `structure` (hub or chain), the ordered `cards` (each with `why`: due/new/refresh, `role`, the card it `links_from` and their `shared_courses`). If the state is stale or missing, say so in one line and build a small connected set yourself from the due cards and their `related` links.
2. Start the log: `python3 _meta/scripts/tutor.py start queue "Queue" --structure <hub|chain> --cards "A|B|C…"`.
3. Read every card (`Topics/<card>.md`) and skim the lecture notes each one was introduced in. For each link, work out the **real relation** between the two cards (mechanism, cause → effect, method → application, part → whole, or the same idea in another course or degree). That relation is the backbone of the session.
4. Teach by the structure:
   - **hub**: start with the hub card's core truths (retrieval first). For each spoke: first ask how it relates to the hub, then recall the spoke itself. Use the hub as the anchor whenever the student struggles.
   - **chain**: go strictly in order; after each card, bridge to the next with a question about how this one leads to, explains or depends on the next.
   - For **new** cards (never reviewed), first remind them in two sentences where the student met it (`## Where I met it`), then still try retrieval before re-teaching.
5. Feynman round on the hub or on the chain's key link; interleaved round across all cards; finish with a synthesis question that needs the hub plus two spokes, or the first and last card of the chain.
6. Score each card with `tutor.py review … --session`, then `tutor.py finish`.
