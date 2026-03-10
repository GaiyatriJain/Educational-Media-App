/**
 * feed.js — Card feed swipe logic
 * =================================
 * Handles the swipeable card stack:
 *  - Renders cards from the paper queue
 *  - Tracks pointer/touch drag events
 *  - Triggers swipe animations + API calls
 *  - Fetches more papers when the queue runs low
 *
 * Actions:
 *  - Swipe RIGHT (or ✓ button) → SAVE
 *  - Swipe LEFT (or ✗ button) → SKIP
 *  - Tap card / UP button → EXPAND (opens reader)
 */

import { API } from './api.js';
import { showReader } from './reader.js';
import { showToast } from './utils.js';

// ── State ─────────────────────────────────────────────────────────────────

let paperQueue = [];        // papers waiting to be shown
let currentIndex = 0;       // index into paperQueue of the top card
let isAnimating = false;    // prevent multiple swipes at once
let isFetching = false;     // prevent duplicate API fetches

// Swipe tracking state
const drag = {
  active: false,
  startX: 0,
  startY: 0,
  currentX: 0,
  currentY: 0,
  cardEl: null,
};

// ── Init ──────────────────────────────────────────────────────────────────

/**
 * Called once when the feed view is shown.
 * Fetches the first batch of papers and renders the card stack.
 */
export async function initFeed() {
  renderLoadingState();

  try {
    const { papers } = await API.getFeed(20);
    paperQueue = papers;
    currentIndex = 0;
    renderCardStack();
  } catch (err) {
    console.error('Failed to load feed:', err);
    renderErrorState();
  }
}

// ── Rendering ─────────────────────────────────────────────────────────────

function renderLoadingState() {
  const container = document.getElementById('card-stack');
  container.innerHTML = `
    <div class="loading-state">
      <div class="spinner"></div>
      <p>Finding papers for you…</p>
    </div>
  `;
}

function renderErrorState() {
  const container = document.getElementById('card-stack');
  container.innerHTML = `
    <div class="empty-state">
      <div class="icon">⚠️</div>
      <h3>Couldn't load papers</h3>
      <p>Make sure the backend is running on localhost:5000</p>
      <button class="btn btn-ghost" onclick="initFeed()">Try again</button>
    </div>
  `;
}

function renderEmptyState() {
  const container = document.getElementById('card-stack');
  container.innerHTML = `
    <div class="empty-state">
      <div class="icon">🎉</div>
      <h3>You're all caught up</h3>
      <p>Check back later for new papers, or explore your saved list.</p>
    </div>
  `;
}

/**
 * Renders up to 3 cards (a visible stack) starting from currentIndex.
 * Only the top card is interactive; cards behind it show a depth effect.
 */
function renderCardStack() {
  const container = document.getElementById('card-stack');
  container.innerHTML = '';

  if (currentIndex >= paperQueue.length) {
    renderEmptyState();
    return;
  }

  // Render up to 3 cards, back-to-front (so top card renders last = on top)
  const visibleCount = Math.min(3, paperQueue.length - currentIndex);

  for (let i = visibleCount - 1; i >= 0; i--) {
    const paper = paperQueue[currentIndex + i];
    const cardEl = createCardElement(paper, i);
    container.appendChild(cardEl);
  }

  // Attach swipe/tap handlers to the top card only
  const topCard = container.querySelector('.paper-card.top');
  if (topCard) {
    attachSwipeHandlers(topCard);
  }

  // Fetch more papers in the background if queue is getting short
  const remaining = paperQueue.length - currentIndex;
  if (remaining < 5 && !isFetching) {
    fetchMorePapers();
  }
}

/**
 * Build the DOM for a single paper card.
 * @param {object} paper - paper data dict from API
 * @param {number} depth - 0 = top card, 1 = second, 2 = third
 */
function createCardElement(paper, depth) {
  const card = document.createElement('article');
  card.className = `paper-card ${depth === 0 ? 'top' : `depth-${depth}`}`;
  card.dataset.paperId = paper.id;

  // Format authors (show up to 2, then "et al.")
  const authorStr = formatAuthors(paper.authors);

  // Topics (show up to 3)
  const topicsHtml = (paper.topics || []).slice(0, 3)
    .map(t => `<span class="topic-chip">${escapeHtml(t)}</span>`)
    .join('');

  // The text to display — prefer AI summary, fall back to truncated abstract
  const displayText = paper.summary || truncateText(paper.abstract, 280);

  // Source label
  const sourceLabel = {
    'semantic_scholar': 'Semantic Scholar',
    'arxiv': 'arXiv',
    'crossref': 'CrossRef',
  }[paper.source] || paper.source;

  card.innerHTML = `
    <!-- Swipe direction indicators (visible while dragging) -->
    <div class="swipe-indicator save-indicator">Save ✓</div>
    <div class="swipe-indicator skip-indicator">Skip ✗</div>

    <!-- Top meta row: source + year -->
    <header class="card-header">
      <div class="card-source">
        <span class="source-dot"></span>
        ${escapeHtml(sourceLabel)}
      </div>
      ${paper.year ? `<span class="card-year">${paper.year}</span>` : ''}
    </header>

    <!-- Topic chips -->
    ${topicsHtml ? `<div class="card-topics">${topicsHtml}</div>` : ''}

    <!-- Main content area -->
    <div class="card-body">
      <h2 class="card-title">${escapeHtml(paper.title)}</h2>
      <p class="card-summary">${escapeHtml(displayText)}</p>
      <p class="card-authors">By ${escapeHtml(authorStr)}</p>
    </div>

    <!-- Action buttons (alternative to swiping) -->
    <div class="card-actions">
      <button class="action-btn skip" data-action="skip" title="Skip">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
        </svg>
        Skip
      </button>
      <button class="action-btn expand" data-action="expand" title="Read more">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <polyline points="18 15 12 9 6 15"/>
        </svg>
        Read
      </button>
      <button class="action-btn save" data-action="save" title="Save for later">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/>
        </svg>
        Save
      </button>
    </div>
  `;

  // Wire up button clicks
  card.querySelectorAll('[data-action]').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();   // don't bubble to card (would trigger expand)
      handleCardAction(paper, btn.dataset.action, card);
    });
  });

  return card;
}

// ── Swipe gesture handlers ────────────────────────────────────────────────

/**
 * Attach pointer/touch event listeners to the top card.
 * Works for both mouse drag and touch swipe.
 */
function attachSwipeHandlers(cardEl) {
  // Use pointer events (works for both mouse and touch)
  cardEl.addEventListener('pointerdown', onDragStart, { passive: true });
  cardEl.addEventListener('pointermove', onDragMove, { passive: true });
  cardEl.addEventListener('pointerup', onDragEnd);
  cardEl.addEventListener('pointercancel', onDragEnd);
}

function onDragStart(e) {
  if (isAnimating) return;
  drag.active = true;
  drag.startX = e.clientX;
  drag.startY = e.clientY;
  drag.currentX = e.clientX;
  drag.currentY = e.clientY;
  drag.cardEl = e.currentTarget;
  drag.cardEl.setPointerCapture(e.pointerId);   // keep events even when cursor leaves element
}

function onDragMove(e) {
  if (!drag.active) return;
  drag.currentX = e.clientX;
  drag.currentY = e.clientY;

  const dx = drag.currentX - drag.startX;
  const dy = drag.currentY - drag.startY;

  // Apply transform: rotate slightly based on horizontal drag distance
  const rotation = dx * 0.08;   // max ~8 degrees per 100px drag
  drag.cardEl.style.transform = `translateX(${dx}px) translateY(${dy * 0.3}px) rotate(${rotation}deg)`;
  drag.cardEl.style.transition = 'none';

  // Show swipe indicators based on direction
  const saveIndicator = drag.cardEl.querySelector('.save-indicator');
  const skipIndicator = drag.cardEl.querySelector('.skip-indicator');
  const threshold = 40;   // pixels needed to show the indicator label

  if (dx > threshold) {
    saveIndicator.style.opacity = Math.min(1, (dx - threshold) / 80);
    skipIndicator.style.opacity = 0;
    drag.cardEl.classList.add('swiping-right');
    drag.cardEl.classList.remove('swiping-left');
  } else if (dx < -threshold) {
    skipIndicator.style.opacity = Math.min(1, (-dx - threshold) / 80);
    saveIndicator.style.opacity = 0;
    drag.cardEl.classList.add('swiping-left');
    drag.cardEl.classList.remove('swiping-right');
  } else {
    saveIndicator.style.opacity = 0;
    skipIndicator.style.opacity = 0;
    drag.cardEl.classList.remove('swiping-right', 'swiping-left');
  }
}

function onDragEnd(e) {
  if (!drag.active) return;
  drag.active = false;

  const dx = drag.currentX - drag.startX;
  const dy = drag.currentY - drag.startY;
  const paper = paperQueue[currentIndex];

  // Reset transition for snap-back
  drag.cardEl.style.transition = '';

  // Determine if this counts as a swipe (threshold: 100px horizontal)
  const SWIPE_THRESHOLD = 100;
  const UP_THRESHOLD = -80;    // swipe up to read

  if (dx > SWIPE_THRESHOLD) {
    handleCardAction(paper, 'save', drag.cardEl);
  } else if (dx < -SWIPE_THRESHOLD) {
    handleCardAction(paper, 'skip', drag.cardEl);
  } else if (dy < UP_THRESHOLD && Math.abs(dx) < 60) {
    handleCardAction(paper, 'expand', drag.cardEl);
  } else {
    // Didn't cross threshold — snap back to center
    drag.cardEl.style.transform = '';
    drag.cardEl.classList.remove('swiping-right', 'swiping-left');
  }

  drag.cardEl = null;
}

// ── Action handling ───────────────────────────────────────────────────────

/**
 * Handle any card action (swipe or button press).
 * Plays animation, calls API, advances the card stack.
 */
async function handleCardAction(paper, action, cardEl) {
  if (isAnimating) return;
  isAnimating = true;

  // Map action to animation class
  const animClass = { save: 'fly-right', skip: 'fly-left', expand: 'fly-up' }[action];

  // Play exit animation
  cardEl.style.transform = '';   // clear any mid-swipe transform first
  cardEl.classList.add(animClass);

  // Feedback toast
  if (action === 'save') showToast('📚 Saved!');
  if (action === 'skip') showToast('Skipped');

  // Fire API call (non-blocking — don't await)
  API.interact(paper.id, action).catch(console.error);

  // If expanding, open reader view
  if (action === 'expand') {
    showReader(paper);
  }

  // Wait for animation to finish, then advance the stack
  await sleep(400);

  currentIndex++;
  isAnimating = false;
  renderCardStack();
}

// ── Background paper fetching ─────────────────────────────────────────────

async function fetchMorePapers() {
  isFetching = true;
  try {
    const { papers } = await API.getFeed(15);
    // Append new papers (avoiding duplicates by ID)
    const existingIds = new Set(paperQueue.map(p => p.id));
    const newPapers = papers.filter(p => !existingIds.has(p.id));
    paperQueue = paperQueue.concat(newPapers);
  } catch (err) {
    console.warn('Background fetch failed:', err);
  } finally {
    isFetching = false;
  }
}

// ── Utilities ─────────────────────────────────────────────────────────────

function formatAuthors(authors = []) {
  if (!authors.length) return 'Unknown authors';
  if (authors.length === 1) return authors[0];
  if (authors.length === 2) return authors.join(' & ');
  return `${authors[0]} et al.`;
}

function truncateText(text = '', maxLen = 280) {
  if (text.length <= maxLen) return text;
  return text.slice(0, maxLen).rsplit?.(' ', 1)?.[0] + '…' || text.slice(0, maxLen) + '…';
}

function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}
