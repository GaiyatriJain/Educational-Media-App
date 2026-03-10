"""
summarizer.py — Plain-language abstract summarizer
====================================================
Takes a dense academic abstract and rewrites it so a curious non-expert
can understand what the paper is actually about in 2–3 sentences.

Uses OpenAI's API if a key is set; otherwise falls back to a simple
extractive approach (just returns the first 2 sentences cleaned up).

To enable AI summaries: set OPENAI_API_KEY in your .env file.
"""

import os
import logging
import re

logger = logging.getLogger(__name__)

# Only import openai if the key is available — keeps the app functional without it
_openai_client = None
if os.getenv('OPENAI_API_KEY'):
    try:
        from openai import OpenAI
        _openai_client = OpenAI()
    except ImportError:
        logger.warning("openai package not installed. Run: pip install openai")


# ── Main summarizer ───────────────────────────────────────────────────────────

def summarize(abstract: str, title: str = '') -> str:
    """
    Return a plain-language summary of `abstract`.
    Tries AI first, falls back to extractive summary.
    """
    if not abstract:
        return ''

    if _openai_client:
        return _ai_summary(abstract, title)
    else:
        return _extractive_summary(abstract)


def _ai_summary(abstract: str, title: str) -> str:
    """
    Use GPT-4o-mini to rewrite the abstract in plain English.
    GPT-4o-mini is cheap (~$0.0001 per summary) and fast.
    """
    prompt = f"""You are summarizing academic papers for a curious general audience.
Rewrite this abstract in 2-3 SHORT sentences of plain English.
- No jargon. If you must use a technical term, explain it in parentheses.
- Lead with WHAT they found or did, not background.
- Make it interesting — why should someone care?
- Keep it under 80 words total.

Paper title: {title}

Abstract:
{abstract}

Plain-language summary (2-3 sentences, under 80 words):"""

    try:
        response = _openai_client.chat.completions.create(
            model="gpt-4o-mini",
            messages=[{"role": "user", "content": prompt}],
            max_tokens=150,
            temperature=0.7,
        )
        return response.choices[0].message.content.strip()
    except Exception as e:
        logger.error(f"OpenAI summarization failed: {e}")
        return _extractive_summary(abstract)   # graceful fallback


def _extractive_summary(abstract: str) -> str:
    """
    Fallback: extract and clean the first 2 sentences from the abstract.
    Not as good as AI rewriting, but works with zero dependencies.
    """
    # Split on sentence boundaries (period + space + capital letter)
    sentences = re.split(r'(?<=[.!?])\s+(?=[A-Z])', abstract.strip())
    # Take up to first 2 sentences, rejecting very short ones
    good_sentences = [s for s in sentences if len(s) > 30]
    summary = ' '.join(good_sentences[:2])
    # Truncate if still too long
    if len(summary) > 400:
        summary = summary[:400].rsplit(' ', 1)[0] + '…'
    return summary


# ── Batch summarizer (for pre-caching) ───────────────────────────────────────

def summarize_batch(papers: list[dict]) -> list[dict]:
    """
    Given a list of paper dicts, fill in the 'summary' field for any that
    don't have one yet. Returns the updated list.
    """
    for paper in papers:
        if not paper.get('summary') and paper.get('abstract'):
            paper['summary'] = summarize(paper['abstract'], paper.get('title', ''))
    return papers


# ── "Help me understand" explainer (used in reader view) ─────────────────────

def explain_section(text: str, question: str = '') -> str:
    """
    Given a chunk of text from a paper and an optional user question,
    return a plain-language explanation. Used by the in-app AI assistant.
    """
    if not _openai_client:
        return "AI explanations require an OpenAI API key. See README for setup."

    if question:
        prompt = f"""A user is reading an academic paper and highlighted this section:

"{text}"

They asked: "{question}"

Answer their question clearly and simply, in plain English. Under 150 words."""
    else:
        prompt = f"""A user is reading an academic paper and highlighted this section:

"{text}"

Explain what this means in simple plain English, as if talking to a smart friend who isn't an expert in this field. Under 100 words."""

    try:
        response = _openai_client.chat.completions.create(
            model="gpt-4o-mini",
            messages=[{"role": "user", "content": prompt}],
            max_tokens=200,
            temperature=0.5,
        )
        return response.choices[0].message.content.strip()
    except Exception as e:
        logger.error(f"OpenAI explanation failed: {e}")
        return "Sorry, couldn't generate an explanation right now."
