/**
 * reader.js — Paper reader view + AI assistant
 * ==============================================
 * Manages the full-screen reader that slides up when you tap a card.
 * Includes:
 *  - Paper metadata, AI summary, original abstract
 *  - Links to external sources (arXiv, Semantic Scholar, DOI page)
 *  - AI assistant panel for asking questions about the paper
 */

import { API } from './api.js';
import { showToast } from './utils.js';

// ── State ─────────────────────────────────────────────────────────────────

let currentPaper = null;      // paper object currently open in reader
let aiPanelOpen = false;      // whether the AI assistant drawer is open
let isSaved = false;          // whether this paper is bookmarked

// ── Show / hide reader ────────────────────────────────────────────────────

/**
 * Open the reader view for a given paper.
 * Called from feed.js when user taps a card or hits the Read button.
 * @param {object} paper - full paper data object
 */
export function showReader(paper) {
  currentPaper = paper;
  isSaved = false;   // we'd check actual saved state here in a fuller implementation

  const readerEl = document.getElementById('reader-view');
  renderReader(paper);
  readerEl.classList.add('visible');
  document.body.style.overflow = 'hidden';   // prevent background scroll

  // Tell the backend the user is reading this paper (positive signal)
  API.interact(paper.id, 'read').catch(console.error);
}

export function hideReader() {
  const readerEl = document.getElementById('reader-view');
  readerEl.classList.remove('visible');
  document.body.style.overflow = '';
  closeAIPanel();
  currentPaper = null;
}

// ── Render reader content ─────────────────────────────────────────────────

function renderReader(paper) {
  const readerEl = document.getElementById('reader-view');

  const authorStr = paper.authors?.join(', ') || 'Unknown authors';
  const sourceLabel = {
    'semantic_scholar': 'Semantic Scholar',
    'arxiv': 'arXiv',
    'crossref': 'CrossRef',
  }[paper.source] || paper.source;

  const topicsHtml = (paper.topics || []).slice(0, 5)
    .map(t => `<span class="tag">${escapeHtml(t)}</span>`)
    .join('');

  // Build external link buttons based on what's available
  const linksHtml = buildLinksHtml(paper);

  readerEl.innerHTML = `
    <!-- ── Toolbar ── -->
    <div class="reader-toolbar">
      <button class="reader-back-btn" id="reader-back-btn">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <polyline points="15 18 9 12 15 6"/>
        </svg>
        Back to feed
      </button>
      <div class="reader-toolbar-actions">
        <button class="reader-action-btn" id="reader-save-btn" title="Save paper">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/>
          </svg>
          Save
        </button>
        <button class="reader-action-btn" id="reader-ai-btn" title="Ask AI to explain">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <circle cx="12" cy="12" r="10"/>
            <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/>
            <line x1="12" y1="17" x2="12.01" y2="17"/>
          </svg>
          Ask AI
        </button>
      </div>
    </div>

    <!-- ── Main content ── -->
    <div class="reader-content">
      <!-- Meta row: source badge + year -->
      <div class="reader-meta">
        <span class="reader-source-badge">${escapeHtml(sourceLabel)}</span>
        ${paper.year ? `<span class="reader-year">${paper.year}</span>` : ''}
      </div>

      <!-- Title -->
      <h1 class="reader-title">${escapeHtml(paper.title)}</h1>

      <!-- Authors -->
      <p class="reader-authors">${escapeHtml(authorStr)}</p>

      <!-- Topic tags -->
      ${topicsHtml ? `<div class="reader-topics">${topicsHtml}</div>` : ''}

      <!-- AI plain-language summary -->
      ${paper.summary ? `
        <div class="reader-summary-block">
          <p class="reader-section-label">Plain-language summary</p>
          <p>${escapeHtml(paper.summary)}</p>
        </div>
      ` : ''}

      <!-- Original abstract -->
      <p class="reader-section-label">Abstract</p>
      <p class="reader-abstract">${escapeHtml(paper.abstract)}</p>

      <!-- External links -->
      ${linksHtml}
    </div>

    <!-- ── AI Assistant panel (slides up from bottom) ── -->
    <div class="ai-assistant" id="ai-assistant">
      <div class="ai-assistant-header">
        <div class="ai-assistant-title">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <circle cx="12" cy="12" r="10"/>
            <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/>
            <line x1="12" y1="17" x2="12.01" y2="17"/>
          </svg>
          AI Assistant
        </div>
        <button class="ai-close-btn" id="ai-close-btn">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
          </svg>
        </button>
      </div>

      <!-- Message history -->
      <div class="ai-messages" id="ai-messages">
        <div class="ai-message assistant">
          👋 Hi! I can help you understand this paper. Ask me anything, or try one of the quick questions below.
        </div>
      </div>

      <!-- Quick question chips -->
      <div class="ai-quick-questions">
        <button class="quick-q-btn" data-q="What's the main contribution of this paper?">Main contribution?</button>
        <button class="quick-q-btn" data-q="What methods did they use?">Methods used?</button>
        <button class="quick-q-btn" data-q="What are the limitations of this work?">Limitations?</button>
        <button class="quick-q-btn" data-q="Why does this matter for the real world?">Real-world impact?</button>
      </div>

      <!-- Free-text input -->
      <div class="ai-input-row">
        <textarea
          class="ai-input"
          id="ai-input"
          placeholder="Ask anything about this paper…"
          rows="1"
        ></textarea>
        <button class="ai-send-btn" id="ai-send-btn">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <line x1="22" y1="2" x2="11" y2="13"/>
            <polygon points="22 2 15 22 11 13 2 9 22 2"/>
          </svg>
        </button>
      </div>
    </div>
  `;

  // Wire up event handlers
  document.getElementById('reader-back-btn').addEventListener('click', hideReader);
  document.getElementById('reader-save-btn').addEventListener('click', handleSaveToggle);
  document.getElementById('reader-ai-btn').addEventListener('click', toggleAIPanel);
  document.getElementById('ai-close-btn').addEventListener('click', closeAIPanel);
  document.getElementById('ai-send-btn').addEventListener('click', handleAIQuestion);

  // Quick question chips
  readerEl.querySelectorAll('.quick-q-btn').forEach(btn => {
    btn.addEventListener('click', () => handleAIQuestion(null, btn.dataset.q));
  });

  // Auto-resize textarea + Enter to send
  const aiInput = document.getElementById('ai-input');
  aiInput.addEventListener('input', () => {
    aiInput.style.height = 'auto';
    aiInput.style.height = aiInput.scrollHeight + 'px';
  });
  aiInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleAIQuestion();
    }
  });
}

function buildLinksHtml(paper) {
  const links = [];

  if (paper.url) {
    links.push(`
      <a href="${escapeHtml(paper.url)}" target="_blank" rel="noopener" class="reader-link-btn">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>
          <polyline points="15 3 21 3 21 9"/>
          <line x1="10" y1="14" x2="21" y2="3"/>
        </svg>
        View on ${paper.source === 'arxiv' ? 'arXiv' : 'publisher site'}
      </a>
    `);
  }

  if (paper.pdf_url) {
    links.push(`
      <a href="${escapeHtml(paper.pdf_url)}" target="_blank" rel="noopener" class="reader-link-btn">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
          <polyline points="14 2 14 8 20 8"/>
          <line x1="16" y1="13" x2="8" y2="13"/>
          <line x1="16" y1="17" x2="8" y2="17"/>
          <polyline points="10 9 9 9 8 9"/>
        </svg>
        Download PDF
      </a>
    `);
  }

  if (!links.length) return '';

  return `
    <p class="reader-section-label">Access paper</p>
    <div class="reader-links">${links.join('')}</div>
  `;
}

// ── Save toggle ───────────────────────────────────────────────────────────

async function handleSaveToggle() {
  const saveBtn = document.getElementById('reader-save-btn');
  isSaved = !isSaved;

  if (isSaved) {
    saveBtn.classList.add('active');
    saveBtn.querySelector('svg').setAttribute('fill', 'currentColor');
    await API.interact(currentPaper.id, 'save').catch(console.error);
    showToast('📚 Saved!');
  } else {
    saveBtn.classList.remove('active');
    saveBtn.querySelector('svg').setAttribute('fill', 'none');
    await API.unsave(currentPaper.id).catch(console.error);
    showToast('Removed from saved');
  }
}

// ── AI assistant panel ────────────────────────────────────────────────────

function toggleAIPanel() {
  if (aiPanelOpen) {
    closeAIPanel();
  } else {
    openAIPanel();
  }
}

function openAIPanel() {
  aiPanelOpen = true;
  document.getElementById('ai-assistant').classList.add('open');
  document.getElementById('reader-ai-btn').classList.add('active');
  // Scroll to bottom so input is visible
  setTimeout(() => {
    document.getElementById('ai-input')?.focus();
  }, 350);
}

function closeAIPanel() {
  aiPanelOpen = false;
  document.getElementById('ai-assistant')?.classList.remove('open');
  document.getElementById('reader-ai-btn')?.classList.remove('active');
}

/**
 * Send a question to the AI about the current paper.
 * @param {Event|null} e - click event (can be null)
 * @param {string} overrideQuestion - pre-filled question (from quick-q chips)
 */
async function handleAIQuestion(e, overrideQuestion = null) {
  const input = document.getElementById('ai-input');
  const question = overrideQuestion || input?.value?.trim();

  if (!question) return;

  const messagesEl = document.getElementById('ai-messages');
  const sendBtn = document.getElementById('ai-send-btn');

  // Clear input
  if (input) {
    input.value = '';
    input.style.height = 'auto';
  }

  // Disable send button while waiting
  if (sendBtn) sendBtn.disabled = true;

  // Show user's question
  addAIMessage(messagesEl, question, 'user');

  // Show loading indicator
  const loadingEl = addAIMessage(messagesEl, '…', 'assistant');

  try {
    // Include the abstract as context so the AI can answer about this specific paper
    const contextText = `Title: ${currentPaper.title}\n\nAbstract: ${currentPaper.abstract}`;
    const { explanation } = await API.explain(contextText, question);

    // Replace loading message with real response
    loadingEl.textContent = explanation;
  } catch (err) {
    loadingEl.textContent = 'Sorry, I couldn\'t get a response right now. Is the backend running?';
  } finally {
    if (sendBtn) sendBtn.disabled = false;
    // Scroll to bottom of messages
    messagesEl.scrollTop = messagesEl.scrollHeight;
  }
}

function addAIMessage(container, text, role) {
  const el = document.createElement('div');
  el.className = `ai-message ${role}`;
  el.textContent = text;
  container.appendChild(el);
  container.scrollTop = container.scrollHeight;
  return el;
}

// ── Util ─────────────────────────────────────────────────────────────────

function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
