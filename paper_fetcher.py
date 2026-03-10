"""
paper_fetcher.py — External API integrations
=============================================
Pulls papers from three free, no-scraping APIs:
  1. Semantic Scholar  (200M+ papers across all fields)
  2. arXiv            (preprints, especially STEM)
  3. CrossRef         (DOI metadata, journal coverage)

Each fetcher returns a list of normalized paper dicts with the same schema
so the rest of the app doesn't need to care which source a paper came from.

Paper dict schema:
  {
    'id':       str,        # unique ID (prefixed with source to avoid collisions)
    'source':   str,        # 'semantic_scholar' | 'arxiv' | 'crossref'
    'title':    str,
    'authors':  list[str],  # ["First Last", ...]
    'abstract': str,
    'summary':  str | None, # AI plain-language summary (filled in by summarizer.py)
    'url':      str,        # link to paper page
    'pdf_url':  str | None,
    'year':     int | None,
    'topics':   list[str],  # field-of-study / keyword tags
  }
"""

import requests
import feedparser   # for arXiv Atom feed
import os
import logging

logger = logging.getLogger(__name__)

# Optional: set SEMANTIC_SCHOLAR_API_KEY in .env to get higher rate limits
SEMANTIC_SCHOLAR_HEADERS = {}
_ss_key = os.getenv('SEMANTIC_SCHOLAR_API_KEY')
if _ss_key:
    SEMANTIC_SCHOLAR_HEADERS['x-api-key'] = _ss_key


# ── Semantic Scholar ──────────────────────────────────────────────────────────

def fetch_semantic_scholar(query: str, limit: int = 20) -> list[dict]:
    """
    Search Semantic Scholar for papers matching `query`.
    Docs: https://api.semanticscholar.org/graph/v1
    Free tier: 100 requests/5 min without key, 1 req/sec with key.
    """
    url = "https://api.semanticscholar.org/graph/v1/paper/search"
    params = {
        'query': query,
        'limit': limit,
        # Request only the fields we actually use (keeps response small)
        'fields': 'paperId,title,authors,abstract,year,url,openAccessPdf,fieldsOfStudy',
    }

    try:
        resp = requests.get(url, params=params, headers=SEMANTIC_SCHOLAR_HEADERS, timeout=10)
        resp.raise_for_status()
        data = resp.json()
    except Exception as e:
        logger.error(f"Semantic Scholar fetch failed: {e}")
        return []

    papers = []
    for item in data.get('data', []):
        abstract = item.get('abstract') or ''
        if not abstract:
            continue   # skip papers with no abstract — nothing to show

        papers.append({
            'id':       f"ss_{item['paperId']}",
            'source':   'semantic_scholar',
            'title':    item.get('title', 'Untitled'),
            'authors':  [a['name'] for a in item.get('authors', [])],
            'abstract': abstract,
            'summary':  None,   # filled later by summarizer.py
            'url':      item.get('url', f"https://www.semanticscholar.org/paper/{item['paperId']}"),
            'pdf_url':  (item.get('openAccessPdf') or {}).get('url'),
            'year':     item.get('year'),
            'topics':   item.get('fieldsOfStudy') or [],
        })

    return papers


# ── arXiv ─────────────────────────────────────────────────────────────────────

def fetch_arxiv(query: str, limit: int = 20) -> list[dict]:
    """
    Search arXiv using their public Atom feed API.
    Docs: https://arxiv.org/help/api/
    No key needed, rate limit: 3 req/sec max.
    """
    url = "http://export.arxiv.org/api/query"
    params = {
        'search_query': f'all:{query}',
        'start':        0,
        'max_results':  limit,
        'sortBy':       'relevance',
        'sortOrder':    'descending',
    }

    try:
        resp = requests.get(url, params=params, timeout=10)
        resp.raise_for_status()
        feed = feedparser.parse(resp.text)
    except Exception as e:
        logger.error(f"arXiv fetch failed: {e}")
        return []

    papers = []
    for entry in feed.entries:
        abstract = entry.get('summary', '').replace('\n', ' ').strip()
        if not abstract:
            continue

        # arXiv IDs look like "http://arxiv.org/abs/2301.12345v1" — extract just the numeric part
        arxiv_id = entry.get('id', '').split('/abs/')[-1].split('v')[0]

        # Find the PDF link from the list of links
        pdf_url = None
        for link in entry.get('links', []):
            if link.get('type') == 'application/pdf':
                pdf_url = link.get('href')
                break

        # Authors
        authors = [a.get('name', '') for a in entry.get('authors', [])]

        # Topics from arXiv category tags (e.g. "cs.LG", "stat.ML")
        topics = [t.get('term', '') for t in entry.get('tags', [])]

        papers.append({
            'id':       f"arxiv_{arxiv_id}",
            'source':   'arxiv',
            'title':    entry.get('title', 'Untitled').replace('\n', ' '),
            'authors':  authors,
            'abstract': abstract,
            'summary':  None,
            'url':      f"https://arxiv.org/abs/{arxiv_id}",
            'pdf_url':  pdf_url,
            'year':     _parse_arxiv_year(entry),
            'topics':   topics,
        })

    return papers


def _parse_arxiv_year(entry) -> int | None:
    """Extract publication year from an arXiv feed entry."""
    try:
        published = entry.get('published', '')
        return int(published[:4])
    except Exception:
        return None


# ── CrossRef ──────────────────────────────────────────────────────────────────

def fetch_crossref(query: str, limit: int = 20) -> list[dict]:
    """
    Search CrossRef for DOI-registered papers.
    Docs: https://api.crossref.org/swagger-ui/index.html
    Free, no auth needed. Polite pool: add your email to get better rate limits.
    """
    url = "https://api.crossref.org/works"
    params = {
        'query': query,
        'rows':  limit,
        'select': 'DOI,title,author,abstract,published,URL,subject',
        # Identify yourself to get into the "polite pool" (better reliability)
        'mailto': 'scholr-app@example.com',
    }

    try:
        resp = requests.get(url, params=params, timeout=10)
        resp.raise_for_status()
        data = resp.json()
    except Exception as e:
        logger.error(f"CrossRef fetch failed: {e}")
        return []

    papers = []
    for item in data.get('message', {}).get('items', []):
        abstract = item.get('abstract', '').strip()
        # CrossRef abstracts often have JATS XML tags like <jats:p> — strip them
        abstract = _strip_jats(abstract)
        if not abstract:
            continue

        title_list = item.get('title', [])
        title = title_list[0] if title_list else 'Untitled'

        authors = []
        for a in item.get('author', []):
            name = f"{a.get('given', '')} {a.get('family', '')}".strip()
            if name:
                authors.append(name)

        doi = item.get('DOI', '')
        year = None
        published = item.get('published', {}).get('date-parts', [[None]])
        if published and published[0]:
            year = published[0][0]

        papers.append({
            'id':       f"cr_{doi.replace('/', '_')}",
            'source':   'crossref',
            'title':    title,
            'authors':  authors,
            'abstract': abstract,
            'summary':  None,
            'url':      item.get('URL', f"https://doi.org/{doi}"),
            'pdf_url':  None,   # CrossRef doesn't provide direct PDF links
            'year':     year,
            'topics':   item.get('subject', []),
        })

    return papers


def _strip_jats(text: str) -> str:
    """Remove JATS XML tags that CrossRef sometimes includes in abstracts."""
    import re
    return re.sub(r'<[^>]+>', '', text).strip()


# ── Unified fetch ─────────────────────────────────────────────────────────────

def fetch_papers_for_topics(topics: list[str], per_source: int = 10) -> list[dict]:
    """
    Main entry point: given a list of topic strings, fetch papers from
    all three sources and return a combined, deduplicated list.
    """
    all_papers = []
    seen_titles = set()   # deduplicate by normalized title

    # Use the first 3 topics to spread out queries (avoid hammering APIs)
    query_topics = topics[:3] if topics else ['machine learning']

    for topic in query_topics:
        for fetch_fn in [fetch_semantic_scholar, fetch_arxiv, fetch_crossref]:
            papers = fetch_fn(topic, limit=per_source)
            for p in papers:
                norm_title = p['title'].lower().strip()
                if norm_title not in seen_titles:
                    seen_titles.add(norm_title)
                    all_papers.append(p)

    return all_papers
