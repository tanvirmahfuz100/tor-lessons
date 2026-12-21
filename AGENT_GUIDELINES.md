# Guidelines for converting sources into TOR learning packs

These rules apply to any agent or editor turning a PDF, book, lecture, or other source into a TOR JSON or CSV deck.

## Evidence and citations

- Ground every factual claim in the supplied source. Do not invent, extrapolate, or silently repair claims.
- Attach a citation to every card. JSON citations must include `title`, `author`, `year`, and `section`; add `page` when the source provides a stable page reference.
- If a fact or page cannot be verified in the source, label it explicitly as `UNVERIFIED` in the note or citation. Never present an uncertain page as exact.
- Keep quotation marks for exact quotations only. Prefer a concise, accurate paraphrase.
- Preserve qualifications and scope from the source; do not turn an example or a debated claim into an unqualified universal fact.

## Pack shape

- Use unique, stable, lowercase kebab-case IDs for the pack, each chapter, and every card.
- A pack has `id`, `title`, `subject`, `description`, and a non-empty `chapters` array. Each chapter has `id`, `title`, and a non-empty `cards` array.
- Each card has `id`, `hook`, `body`, `question`, `options` (at least two), integer `answerIndex`, `explanation`, and a complete `citation`.
- `answerIndex` is zero-based and must be at least `0` and less than `options.length`.
- Keep the body to one short micro-reading: normally 1–3 sentences, one idea, plain language. The hook should invite attention without adding unsupported claims.
- Wrong answer choices should be plausible but clearly incorrect according to the cited source. The explanation should clarify the distinction, not introduce a new uncited claim.

## CSV format and review

- CSV decks are flat UTF-8 files with this exact header set: `chapter,hook,body,question,option_a,option_b,option_c,option_d,answer,explanation,citation`.
- `answer` must exactly match an option or use its zero-based index (0–3). Citation cells use `title | author | year | section`; add a page to the final section text if relevant.
- Quote fields containing commas, line breaks, or quotation marks using standard CSV quoting; escape an embedded quote as `""`.
- Validate the finished pack, inspect every cited passage, check unique IDs and answer bounds, and explicitly flag facts/pages that could not be verified before saving.
