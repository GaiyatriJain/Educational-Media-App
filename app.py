"""
app.py — Main Flask backend
=============================
Runs the API server that the frontend talks to.
All routes are prefixed with /api/.

Start with: python app.py
Server runs at http://localhost:5000
"""

import os
import logging
from flask import Flask, request, jsonify
from flask_cors import CORS
from dotenv import load_dotenv

# Load .env file before importing our modules (they read env vars at import time)
load_dotenv()

import db
import algorithm
import paper_fetcher
import summarizer

# ── App setup ─────────────────────────────────────────────────────────────────

app = Flask(__name__)
CORS(app)   # allow the frontend (on a different port) to call our API

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)


# ── Startup ───────────────────────────────────────────────────────────────────

@app.before_request
def _setup():
    """Ensure the database is initialized on the very first request."""
    db.init_db()
    app.before_request_funcs[None].remove(_setup)   # run only once


# ── Health check ──────────────────────────────────────────────────────────────

@app.route('/api/health')
def health():
    """Quick endpoint to verify the server is running."""
    return jsonify({'status': 'ok', 'has_ai': bool(os.getenv('OPENAI_API_KEY'))})


# ── Onboarding ────────────────────────────────────────────────────────────────

@app.route('/api/onboarding', methods=['POST'])
def onboarding():
    """
    Called once when the user completes onboarding.
    Body: { "topics": ["machine learning", "neuroscience", ...] }
    Seeds the interest profile and kicks off the first paper fetch.
    """
    data = request.get_json()
    topics = data.get('topics', [])

    if not topics:
        return jsonify({'error': 'Please select at least one topic.'}), 400

    # Seed the interest profile
    algorithm.initialize_interest_profile(topics)

    # Fetch initial batch of papers in the background (synchronous for now)
    papers = paper_fetcher.fetch_papers_for_topics(topics, per_source=8)
    papers = summarizer.summarize_batch(papers)
    for paper in papers:
        db.upsert_paper(paper)

    logger.info(f"Onboarding complete. {len(papers)} papers fetched for topics: {topics}")
    return jsonify({'status': 'ok', 'papers_fetched': len(papers)})


# ── Feed ──────────────────────────────────────────────────────────────────────

@app.route('/api/feed')
def feed():
    """
    Returns the next batch of papers for the card feed.
    Query params:
      n (int) — number of papers to return (default 20)
    """
    n = int(request.args.get('n', 20))
    papers = algorithm.get_ranked_feed(n=n)

    # If we're running low on unseen papers, fetch more in the background
    # (In a real app this would be async/a background job)
    if len(papers) < 5:
        profile = db.get_interest_profile()
        topics = profile.get('topics', ['science'])
        new_papers = paper_fetcher.fetch_papers_for_topics(topics, per_source=5)
        new_papers = summarizer.summarize_batch(new_papers)
        for p in new_papers:
            db.upsert_paper(p)
        papers = algorithm.get_ranked_feed(n=n)

    return jsonify({'papers': papers})


# ── Interactions ──────────────────────────────────────────────────────────────

@app.route('/api/interact', methods=['POST'])
def interact():
    """
    Record a user interaction with a paper. Triggers an interest profile update.
    Body: { "paper_id": "ss_abc123", "action": "save" }
    Valid actions: skip, save, expand, read, dislike
    """
    data = request.get_json()
    paper_id = data.get('paper_id')
    action = data.get('action')

    if not paper_id or not action:
        return jsonify({'error': 'paper_id and action are required'}), 400

    valid_actions = {'skip', 'save', 'expand', 'read', 'dislike'}
    if action not in valid_actions:
        return jsonify({'error': f'action must be one of {valid_actions}'}), 400

    # Log the interaction and update the recommendation model
    db.log_interaction(paper_id, action)
    algorithm.update_interest_profile(paper_id, action)

    # If saving, add to saved papers list
    if action == 'save':
        db.save_paper(paper_id)

    return jsonify({'status': 'ok'})


# ── Saved papers ──────────────────────────────────────────────────────────────

@app.route('/api/saved')
def saved():
    """Return all papers the user has saved/bookmarked."""
    papers = db.get_saved_papers()
    return jsonify({'papers': papers})


@app.route('/api/saved/<paper_id>', methods=['DELETE'])
def unsave(paper_id):
    """Remove a paper from the saved list."""
    db.unsave_paper(paper_id)
    return jsonify({'status': 'ok'})


# ── Individual paper ──────────────────────────────────────────────────────────

@app.route('/api/paper/<paper_id>')
def get_paper(paper_id):
    """Fetch full details for a single paper (used by reader view)."""
    paper = db.get_paper(paper_id)
    if not paper:
        return jsonify({'error': 'Paper not found'}), 404
    return jsonify(paper)


# ── AI explainer (reader view assistant) ─────────────────────────────────────

@app.route('/api/explain', methods=['POST'])
def explain():
    """
    Explain a selected section of text from a paper.
    Body: { "text": "...", "question": "what does ablation study mean?" }
    """
    data = request.get_json()
    text = data.get('text', '')
    question = data.get('question', '')

    if not text:
        return jsonify({'error': 'text is required'}), 400

    explanation = summarizer.explain_section(text, question)
    return jsonify({'explanation': explanation})


# ── Interest profile ──────────────────────────────────────────────────────────

@app.route('/api/profile')
def get_profile():
    """Return the user's current interest profile (topics + vector stats)."""
    profile = db.get_interest_profile()
    # Return top terms from the vector so the frontend can show the user what it's learned
    vector = profile.get('vector', {})
    top_terms = sorted(vector.items(), key=lambda x: x[1], reverse=True)[:20]
    return jsonify({
        'topics': profile.get('topics', []),
        'top_interests': [{'term': t, 'weight': round(w, 3)} for t, w in top_terms],
    })


# ── Run ───────────────────────────────────────────────────────────────────────

if __name__ == '__main__':
    db.init_db()   # ensure DB exists before first request
    logger.info("Scholr backend starting on http://localhost:5000")
    app.run(debug=True, port=5000)
