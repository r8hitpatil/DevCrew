# Slugify

Implement `slugify(text)` in `src/slugify.js`.

## Requirements
- Export a named ES module function `slugify(text)`.
- Convert the input string to lowercase.
- Trim leading and trailing whitespace.
- Replace spaces and punctuation with single hyphens (`-`).
- Collapse consecutive hyphens into a single hyphen.
- Strip leading and trailing hyphens.
- Return `""` for empty or whitespace-only strings.

## Examples
- `slugify("Hello World")` → `"hello-world"`
- `slugify("  Clean, URLs!! 2026  ")` → `"clean-urls-2026"`
- `slugify("   ")` → `""`

## Rules
- Only edit files inside `src/`.
- Do not add npm dependencies.
- Acceptance tests in `tests/acceptance/` are read-only and decide pass or fail.
