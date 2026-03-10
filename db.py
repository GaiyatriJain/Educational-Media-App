"""
db.py — Database setup and helpers
====================================
Uses SQLite so there's zero setup needed. The database file is auto-created
at ../data/scholr.db on first run. All user state lives here: interaction
history, saved papers, and the interest profile vector.
"""

import sqlite3
import json
import os

# Path to the SQLite database file (one level up from backend/)
DB_PATH = os.path.join(os.path.dirname(__file__), '..', 'data', 'scholr.db')


def get_connection():
    """Return a database connection with row_factory set so rows behave like dicts."""
    os.makedirs(os.path.dirname(DB_PATH), exist_ok=True)
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row   # lets you do row["column_name"] instead of row[0]
    return conn


def init_db():
    """
    Create all tables if they don't exist yet.
    Call this once at app startup (app.py does this).
    """
    conn = get_connection()
    c = conn.cursor()

    # papers — cached paper metadata from external APIs
    c.execute("""
        CREATE TABLE IF NOT EXISTS papers (
            id          TEXT PRIMARY KEY,   -- Semantic Scholar paperId or arXiv ID
            source      TEXT,               -- 'semantic_scholar', 'arxiv', 'crossref'
            title       TEXT,
            authors     TEXT,               -- JSON list of author name strings
            abstract    TEXT,               -- original abstract
            summary     TEXT,               -- AI plain-language summary (may be null)
            url         TEXT,               -- link to the paper
            pdf_url     TEXT,               -- direct PDF link if available
            year        INTEGER,
            topics      TEXT,               -- JSON list of topic/field-of-study strings
            fetched_at  TEXT DEFAULT (datetime('now'))
        )
    """)

    # interactions — every user action on a card (used to train the algorithm)
    c.execute("""
        CREATE TABLE IF NOT EXISTS interactions (
            id          INTEGER PRIMARY KEY AUTOINCREMENT,
            paper_id    TEXT,
            action      TEXT,   -- 'skip', 'save', 'expand', 'read', 'dislike'
            weight      REAL,   -- numeric signal strength (see algorithm.py)
            created_at  TEXT DEFAULT (datetime('now'))
        )
    """)

    # saved_papers — papers the user bookmarked
    c.execute("""
        CREATE TABLE IF NOT EXISTS saved_papers (
            paper_id    TEXT PRIMARY KEY,
            saved_at    TEXT DEFAULT (datetime('now'))
        )
    """)

    # interest_profile — the user's topic preference vector, stored as JSON
    # There's only ever one row in this table (the current user's profile).
    c.execute("""
        CREATE TABLE IF NOT EXISTS interest_profile (
            id          INTEGER PRIMARY KEY CHECK (id = 1),   -- enforce single row
            topics      TEXT,   -- JSON list of seed topics from onboarding
            vector      TEXT,   -- JSON dict of {term: weight} representing interests
            updated_at  TEXT DEFAULT (datetime('now'))
        )
    """)

    conn.commit()
    conn.close()


# ── Paper helpers ────────────────────────────────────────────────────────────

def upsert_paper(paper: dict):
    """Insert or update a paper record. `paper` must have at least 'id'."""
    conn = get_connection()
    conn.execute("""
        INSERT INTO papers (id, source, title, authors, abstract, summary, url, pdf_url, year, topics)
        VALUES (:id, :source, :title, :authors, :abstract, :summary, :url, :pdf_url, :year, :topics)
        ON CONFLICT(id) DO UPDATE SET
            summary = excluded.summary,
            topics  = excluded.topics
    """, {
        'id':       paper.get('id'),
        'source':   paper.get('source'),
        'title':    paper.get('title'),
        'authors':  json.dumps(paper.get('authors', [])),
        'abstract': paper.get('abstract'),
        'summary':  paper.get('summary'),
        'url':      paper.get('url'),
        'pdf_url':  paper.get('pdf_url'),
        'year':     paper.get('year'),
        'topics':   json.dumps(paper.get('topics', [])),
    })
    conn.commit()
    conn.close()


def get_paper(paper_id: str) -> dict | None:
    """Fetch a single paper by ID. Returns a dict or None."""
    conn = get_connection()
    row = conn.execute("SELECT * FROM papers WHERE id = ?", (paper_id,)).fetchone()
    conn.close()
    if row is None:
        return None
    return _paper_row_to_dict(row)


def get_all_papers() -> list[dict]:
    """Return all cached papers as a list of dicts."""
    conn = get_connection()
    rows = conn.execute("SELECT * FROM papers ORDER BY fetched_at DESC").fetchall()
    conn.close()
    return [_paper_row_to_dict(r) for r in rows]


def _paper_row_to_dict(row) -> dict:
    """Convert a sqlite3.Row from the papers table into a plain dict."""
    d = dict(row)
    d['authors'] = json.loads(d['authors'] or '[]')
    d['topics']  = json.loads(d['topics']  or '[]')
    return d


# ── Interaction helpers ───────────────────────────────────────────────────────

def log_interaction(paper_id: str, action: str):
    """
    Record that the user did `action` on `paper_id`.
    Weights are used by the algorithm to weight each signal type differently.
    """
    weights = {
        'skip':    -0.1,   # mild negative: not interested
        'dislike': -0.5,   # strong negative: really not interested
        'save':     1.0,   # strong positive: want to read this
        'expand':   0.5,   # medium positive: curious enough to tap
        'read':     0.8,   # strong positive: actually read it
    }
    weight = weights.get(action, 0.0)
    conn = get_connection()
    conn.execute(
        "INSERT INTO interactions (paper_id, action, weight) VALUES (?, ?, ?)",
        (paper_id, action, weight)
    )
    conn.commit()
    conn.close()


def get_interactions() -> list[dict]:
    """Return all interaction records as a list of dicts."""
    conn = get_connection()
    rows = conn.execute("SELECT * FROM interactions ORDER BY created_at DESC").fetchall()
    conn.close()
    return [dict(r) for r in rows]


def get_seen_paper_ids() -> set[str]:
    """Return the set of paper IDs the user has already interacted with."""
    conn = get_connection()
    rows = conn.execute("SELECT DISTINCT paper_id FROM interactions").fetchall()
    conn.close()
    return {r['paper_id'] for r in rows}


# ── Saved papers helpers ──────────────────────────────────────────────────────

def save_paper(paper_id: str):
    conn = get_connection()
    conn.execute(
        "INSERT OR IGNORE INTO saved_papers (paper_id) VALUES (?)", (paper_id,)
    )
    conn.commit()
    conn.close()


def unsave_paper(paper_id: str):
    conn = get_connection()
    conn.execute("DELETE FROM saved_papers WHERE paper_id = ?", (paper_id,))
    conn.commit()
    conn.close()


def get_saved_papers() -> list[dict]:
    """Return full paper dicts for all saved papers, newest first."""
    conn = get_connection()
    rows = conn.execute("""
        SELECT p.* FROM papers p
        JOIN saved_papers s ON s.paper_id = p.id
        ORDER BY s.saved_at DESC
    """).fetchall()
    conn.close()
    return [_paper_row_to_dict(r) for r in rows]


# ── Interest profile helpers ──────────────────────────────────────────────────

def get_interest_profile() -> dict:
    """
    Return the user's interest profile as a dict with keys:
      - topics: list of seed topic strings from onboarding
      - vector: dict of {term: weight} representing learned interests
    Returns empty defaults if not yet set.
    """
    conn = get_connection()
    row = conn.execute("SELECT * FROM interest_profile WHERE id = 1").fetchone()
    conn.close()
    if row is None:
        return {'topics': [], 'vector': {}}
    return {
        'topics': json.loads(row['topics'] or '[]'),
        'vector': json.loads(row['vector'] or '{}'),
    }


def save_interest_profile(topics: list, vector: dict):
    """Upsert the user's interest profile."""
    conn = get_connection()
    conn.execute("""
        INSERT INTO interest_profile (id, topics, vector, updated_at)
        VALUES (1, ?, ?, datetime('now'))
        ON CONFLICT(id) DO UPDATE SET
            topics     = excluded.topics,
            vector     = excluded.vector,
            updated_at = excluded.updated_at
    """, (json.dumps(topics), json.dumps(vector)))
    conn.commit()
    conn.close()
