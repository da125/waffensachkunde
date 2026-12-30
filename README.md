# Waffensachkunde – Sachkundeprüfung Quiz

Fully client-side quiz application for the German firearms competency exam (Sachkundeprüfung nach § 7 WaffG).

No backend is required. Everything runs in the browser. No data (including any Gemini API key) is ever sent to or stored on the server.

## Features
- Three modes: Alle Fragen (mixed), Nur Freitext, Signalwaffen & Seefahrt
- Multiple-choice + free-text questions
- Fuzzy matching for free-text answers (case, spacing, small differences)
- Optional Gemini API key for semantic validation of free-text answers
- Keyboard shortcuts, postpone, timer, detailed results
- Official-style explanations (when available)

## Privacy
All processing (validation, scoring, optional Gemini calls) happens exclusively in your browser.  
Nothing is saved on the hosting infrastructure. An optionally entered Gemini API key stays only in memory for the current session and is never transmitted to this project’s server.

## Running locally
Just open `index.html` in a browser (or serve the folder with any static server).

```bash
# Example with Python
python3 -m http.server 8000
# then open http://localhost:8000
```

## Deploying to Cloudflare Pages
1. Push this repository to GitHub.
2. In Cloudflare Pages, connect the repository.
3. Build settings:
   - Framework preset: None
   - Build command: (leave empty)
   - Build output directory: `/` (or `public` if you keep the files there)
4. Deploy.

## Optional Gemini API Key
On the start screen you can paste your own Google Gemini API key.  
- Without a key: free-text answers are checked with fuzzy matching only.  
- With a key: the app also asks Gemini whether the answer is semantically correct when fuzzy matching fails.

The key is only used in your browser and is never stored or sent to any server of this project.

## Files
- `index.html` – start screen + quiz UI
- `quiz-main.js` – all logic (validation, scoring, navigation)
- `style.css` – styles
- `questions.json` – question catalog
- `favicon.png` – app icon (optional)

## Version
4.0.1 – privacy notice + favicon
