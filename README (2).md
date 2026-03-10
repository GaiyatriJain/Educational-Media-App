# 📚 Scholr

> Academic papers, served like a feed. Swipe, save, understand.

Scholr is a mobile-first web app that turns academic paper discovery into something you'd actually *want* to do. Think Instagram Reels, but every card teaches you something real. Papers are surfaced from open academic APIs, summarized in plain English, and refined to your interests over time.

---

## ✨ Features

- **Swipe-style card feed** — swipe right to skip, left to save, tap to expand
- **Plain-language abstracts** — AI rewrites dense abstracts into readable summaries
- **Interest-based algorithm** — learns what you like and surfaces more of it
- **Save for later** — bookmark papers to a personal reading list
- **Paper reader view** — opens papers in-app with an AI "help me understand this" assistant
- **Source integration** — pulls from Semantic Scholar, arXiv, and CrossRef (free APIs, no login needed to start)

---

## 🗂️ Project Structure

```
scholr/
│
├── backend/                        # Python Flask API server
│   ├── app.py                      # Main Flask app — routes, startup
│   ├── algorithm.py                # Recommendation engine (TF-IDF + interest scoring)
│   ├── paper_fetcher.py            # Fetches papers from external APIs
│   ├── summarizer.py               # Plain-language summary generator
│   ├── db.py                       # SQLite database setup and helpers
│   └── requirements.txt            # Python dependencies
│
├── frontend/                       # Vanilla HTML/CSS/JS frontend
│   ├── index.html                  # Main app shell (card feed)
│   ├── reader.html                 # Paper reader view with AI assistant
│   ├── saved.html                  # Saved/bookmarked papers list
│   ├── onboarding.html             # Interest selection on first launch
│   ├── css/
│   │   ├── main.css                # Global styles, variables, typography
│   │   ├── cards.css               # Swipeable card component styles
│   │   └── reader.css              # Reader view styles
│   └── js/
│       ├── feed.js                 # Card feed logic, swipe gestures
│       ├── api.js                  # All calls to the Flask backend
│       ├── reader.js               # Reader view + AI assistant logic
│       └── saved.js                # Saved papers list logic
│
├── data/
│   └── scholr.db                   # SQLite database (auto-created on first run)
│
└── README.md
```

---

## 🚀 Getting Started

### 1. Clone the repo

```bash
git clone https://github.com/yourusername/scholr.git
cd scholr
```

### 2. Set up the Python backend

```bash
cd backend
python -m venv venv
source venv/bin/activate        # Windows: venv\Scripts\activate
pip install -r requirements.txt
```

### 3. Configure environment variables

Create a `.env` file in `/backend`:

```env
# Required for AI-powered summaries (get one free at platform.openai.com)
OPENAI_API_KEY=your_key_here

# Optional: Semantic Scholar API key (improves rate limits)
SEMANTIC_SCHOLAR_API_KEY=your_key_here

# Flask secret key (any random string)
SECRET_KEY=change_me_in_production
```

> **Note:** The app works without an OpenAI key — it will fall back to showing the original abstract. Summaries just won't be AI-rewritten.

### 4. Run the backend

```bash
python app.py
# Server starts at http://localhost:5000
```

### 5. Open the frontend

Open `frontend/index.html` in your browser, or serve it with any static server:

```bash
cd ../frontend
npx serve .        # or: python -m http.server 8080
```

---

## 🧠 How the Algorithm Works

See `backend/algorithm.py` for full comments. Short version:

1. **Interest profile** — When you onboard, you pick topic tags. These seed your profile.
2. **Interaction signals** — Every swipe, save, tap-to-expand, and read sends a signal back to the backend.
3. **TF-IDF scoring** — Papers are vectorized from their titles + abstracts. Your interest profile is also a vector.
4. **Cosine similarity** — Papers closest to your interest vector score highest.
5. **Exploration bonus** — 20% of cards shown are "outside your comfort zone" to help you discover new areas.
6. **Decay** — Older interactions count less, so your feed evolves as your interests shift.

---

## 🔌 Paper Sources

| Source | What it provides | API Docs |
|---|---|---|
| Semantic Scholar | 200M+ papers, abstracts, citations | [api.semanticscholar.org](https://api.semanticscholar.org) |
| arXiv | Preprints in STEM | [arxiv.org/help/api](https://arxiv.org/help/api) |
| CrossRef | DOI metadata, journal papers | [api.crossref.org](https://api.crossref.org) |

All three are **free with no login required** for reasonable usage. No scraping needed.

---

## 🗺️ Roadmap

- [ ] User accounts + cloud sync
- [ ] Social layer — see what friends are reading
- [ ] Citation graph explorer
- [ ] Export to Zotero / Mendeley
- [ ] Native mobile app (React Native)
- [ ] Full-text PDF rendering in-app
- [ ] Collaborative reading lists

---

## 🤝 Contributing

PRs welcome! Please open an issue first for big changes.

---

## 📄 License

MIT
