# Il Notiziario
App web installabile (PWA) in `docs/`. Ogni mattina `scripts/generate.mjs` (GitHub Actions) raccoglie le notizie da fonti gratuite
e usa l'API gratuita di Google Gemini per scrivere articoli originali in italiano; il risultato è `docs/articles.json`.
Serve il segreto `GEMINI_API_KEY` e GitHub Pages attivo su `main` / cartella `/docs`.
