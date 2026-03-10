"""
algorithm.py — Recommendation engine
======================================
Ranks papers for the user's feed using a combination of:
  1. Interest vector similarity (TF-IDF cosine similarity)
  2. Interaction history (weighted positive/negative signals)
  3. Recency bonus (newer papers rank slightly higher)
  4. Exploration noise (20% of feed = papers outside comfort zone)

HOW IT WORKS (plain English):
  - Your "interest vector" is a bag-of-words representation of topics
    you've shown interest in. It starts from your onboarding choices and
    evolves with every swipe/save.
  - Each paper also has a vector (from its title + abstract).
  - We score each paper by how "close" its vector is to yours (cosine similarity).
  - Papers you've already seen are excluded.
  - We mix in 20% random exploration so you discover new things.
"""

import math
import random
import logging
import re
from collections import defaultdict

import db  # our local db.py

logger = logging.getLogger(__name__)

# ── Constants ─────────────────────────────────────────────────────────────────

EXPLORE_FRACTION = 0.20     # 20% of feed slots go to exploration papers
RECENCY_BONUS_MAX = 0.15    # up to 0.15 added to score for very recent papers
INTERACTION_DECAY = 0.95    # older interactions count slightly less (applied per day)

# Stop words to ignore when building term vectors
STOP_WORDS = {
    'the','a','an','and','or','but','in','on','at','to','for','of','with',
    'is','are','was','were','be','been','being','have','has','had','do',
    'does','did','will','would','could','should','may','might','this','that',
    'these','those','we','our','their','its','which','who','what','how',
    'also','from','by','as','it','not','no','can','all','more','than','into',
    'such','using','used','based','results','result','show','shows','shown',
    'study','studies','paper','research','method','methods','approach',
    'proposed','present','data','analysis','model','models',
}


# ── Text vectorization ────────────────────────────────────────────────────────

def _tokenize(text: str) -> list[str]:
    """Lowercase, strip punctuation, split into words, remove stop words."""
    words = re.findall(r'[a-z]+', text.lower())
    return [w for w in words if w not in STOP_WORDS and len(w) > 2]


def _term_frequencies(tokens: list[str]) -> dict[str, float]:
    """Compute raw term frequency for a token list."""
    freq = defaultdict(float)
    for t in tokens:
        freq[t] += 1.0
    # Normalize by document length
    total = sum(freq.values()) or 1
    return {t: c / total for t, c in freq.items()}


def _cosine_similarity(vec_a: dict, vec_b: dict) -> float:
    """
    Cosine similarity between two sparse term-frequency dicts.
    Returns a value between 0 (no overlap) and 1 (identical).
    """
    if not vec_a or not vec_b:
        return 0.0

    dot = sum(vec_a.get(t, 0) * vec_b.get(t, 0) for t in vec_b)
    mag_a = math.sqrt(sum(v * v for v in vec_a.values()))
    mag_b = math.sqrt(sum(v * v for v in vec_b.values()))

    if mag_a == 0 or mag_b == 0:
        return 0.0
    return dot / (mag_a * mag_b)


def _paper_vector(paper: dict) -> dict[str, float]:
    """Build a term-frequency vector for a paper from its title + abstract."""
    text = f"{paper.get('title', '')} {paper.get('abstract', '')}"
    # Weight title terms 3x — the title is a strong signal for topic
    title_tokens = _tokenize(paper.get('title', '')) * 3
    abstract_tokens = _tokenize(paper.get('abstract', ''))
    return _term_frequencies(title_tokens + abstract_tokens)


# ── Interest profile update ───────────────────────────────────────────────────

def update_interest_profile(paper_id: str, action: str):
    """
    Called whenever the user interacts with a paper.
    Adjusts the interest vector toward or away from the paper's topics.
    """
    paper = db.get_paper(paper_id)
    if not paper:
        return

    profile = db.get_interest_profile()
    vector = profile.get('vector', {})

    # How much to shift the interest vector
    shift_amounts = {
        'save':    +0.8,
        'read':    +0.6,
        'expand':  +0.3,
        'skip':    -0.05,
        'dislike': -0.3,
    }
    shift = shift_amounts.get(action, 0)
    if shift == 0:
        return

    paper_vec = _paper_vector(paper)

    # Nudge every term in the paper's vector toward/away from the user's interest
    for term, weight in paper_vec.items():
        current = vector.get(term, 0.0)
        vector[term] = current + shift * weight

    # Prune very small/negative values to keep the vector from bloating
    vector = {t: v for t, v in vector.items() if v > 0.01}

    # Save updated profile
    db.save_interest_profile(profile.get('topics', []), vector)
    logger.debug(f"Interest profile updated for action={action} on paper={paper_id}")


def initialize_interest_profile(topics: list[str]):
    """
    Called once during onboarding to seed the interest vector from
    a list of human-readable topic strings (e.g. ["machine learning", "climate"]).
    """
    vector = {}
    for topic in topics:
        tokens = _tokenize(topic)
        for token in tokens:
            vector[token] = vector.get(token, 0) + 1.0

    db.save_interest_profile(topics, vector)
    logger.info(f"Interest profile initialized with topics: {topics}")


# ── Scoring ───────────────────────────────────────────────────────────────────

def _recency_bonus(year: int | None) -> float:
    """Give papers published in the last 2 years a small score bonus."""
    if not year:
        return 0.0
    current_year = 2025  # update this or use datetime.now().year
    age = current_year - year
    if age <= 0:
        return RECENCY_BONUS_MAX
    elif age <= 2:
        return RECENCY_BONUS_MAX * (1 - age / 2)
    return 0.0


def _score_paper(paper: dict, interest_vector: dict) -> float:
    """Compute overall recommendation score for a single paper."""
    paper_vec = _paper_vector(paper)
    similarity = _cosine_similarity(interest_vector, paper_vec)
    recency = _recency_bonus(paper.get('year'))
    return similarity + recency


# ── Main ranking function ─────────────────────────────────────────────────────

def get_ranked_feed(n: int = 20) -> list[dict]:
    """
    Return up to `n` papers ranked for the current user's feed.
    Excludes papers the user has already interacted with.
    Mixes in exploration papers.
    """
    all_papers = db.get_all_papers()
    seen_ids = db.get_seen_paper_ids()
    profile = db.get_interest_profile()
    interest_vector = profile.get('vector', {})

    # Split into unseen papers and exploratory pool
    unseen = [p for p in all_papers if p['id'] not in seen_ids]

    if not unseen:
        # All papers seen — reset so we can show them again
        # (In production you'd fetch fresh ones from the APIs instead)
        unseen = all_papers

    # Score each paper
    scored = [(paper, _score_paper(paper, interest_vector)) for paper in unseen]

    # Sort by score descending
    scored.sort(key=lambda x: x[1], reverse=True)

    # Determine how many exploration slots to use
    n_explore = max(1, int(n * EXPLORE_FRACTION))
    n_main = n - n_explore

    # Top-scored papers for main feed
    main_feed = [p for p, _ in scored[:n_main]]

    # Random exploration papers from the lower half of scores
    explore_pool = [p for p, _ in scored[n_main:]]
    explore = random.sample(explore_pool, min(n_explore, len(explore_pool)))

    # Interleave: every 5th card is an exploration card
    feed = []
    explore_iter = iter(explore)
    main_iter = iter(main_feed)
    for i in range(n):
        if (i + 1) % 5 == 0:
            card = next(explore_iter, None) or next(main_iter, None)
        else:
            card = next(main_iter, None) or next(explore_iter, None)
        if card:
            feed.append(card)

    return feed
