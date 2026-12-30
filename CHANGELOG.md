# Changelog - Sachkundeprüfung App

## [4.0.0] - 2026-12-30

### Changed - Major: Fully Client-Side
- **No backend required.** The app now runs entirely in the browser.
- Questions are loaded from `questions.json` (static file).
- Free-text validation is performed client-side:
  - Fuzzy matching (case-insensitive, ignores extra spaces/punctuation, Levenshtein similarity)
  - Existing special-case rules (Q163, Q560, Q184, Q533, Q418, etc.) are preserved
  - Optional Gemini API key: if the user provides one at the start, the app calls the Gemini REST API directly from the browser when fuzzy matching fails
- Scoring is calculated entirely in the browser on submit / finish early.
- Removed all `/api/*` calls.

### Added
- Optional Gemini API key input on the start screen.
- Clear explanation that without a key only fuzzy matching is used; with a key semantic checking is also available.

### Removed
- Express backend dependency for quiz functionality
- Server-side Gemini key requirement

## [3.13.1] - 2026-10-11
... (previous entries unchanged)
