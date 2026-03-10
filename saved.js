/**
 * saved.js — Saved papers list
 * ==============================
 * Renders the user's bookmarked papers and handles unsaving.
 */

import { API } from './api.js';
import { showReader } from './reader.js';
import { showToast } from './utils.js';

export async function initSaved() {
  const container = document.getElementById('saved-list');

  // Show loading
  container.innerHTML = `<div class="loading-state"><div class="spinner"></div></div>`;

  try {
    const { papers } = await API.getSaved();

    if (!papers.length) {
      container.innerHTML = `
        <div class="empty-state">
          <div class="icon">📚</div>
          <h3>Nothing saved yet</h3>
          <p>Swipe right or hit Save on any paper to bookmark it here.</p>
        </div>
      `;
      return;
    }

    container.innerHTML = '';
    papers.forEach(paper => {
      container.appendChild(createSavedCard(paper));
    });

  } catch (err) {
    container.innerHTML = `
      <div class="empty-state">
        <div class="icon">⚠️</div>
        <h3>Couldn't load saved papers</h3>
        <p>Make sure the backend is running.</p>
      </div>
    `;
  }
}

function createSavedCard(paper) {
  const card = document.createElement('div');
  card.className = 'saved-card';
  card.dataset.paperId = paper.id;

  const authorStr = paper.authors?.slice(0, 2).join(', ') || 'Unknown';
  const sourceLabel = { semantic_scholar: 'S2', arxiv: 'arXiv', crossref: 'CrossRef' }[paper.source] || '?';

  card.innerHTML = `
    <div class="saved-card-inner">
      <div class="saved-card-meta">
        <span class="saved-source">${sourceLabel}</span>
        ${paper.year ? `<span class="saved-year">${paper.year}</span>` : ''}
      </div>
      <h3 class="saved-title">${escapeHtml(paper.title)}</h3>
      <p class="saved-authors">${escapeHtml(authorStr)}</p>
    </div>
    <div class="saved-card-actions">
      <button class="saved-read-btn" title="Read paper">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/>
          <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/>
        </svg>
      </button>
      <button class="saved-remove-btn" title="Remove">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <polyline points="3 6 5 6 21 6"/>
          <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>
          <path d="M10 11v6M14 11v6"/>
        </svg>
      </button>
    </div>
  `;

  card.querySelector('.saved-read-btn').addEventListener('click', () => showReader(paper));
  card.querySelector('.saved-card-inner').addEventListener('click', () => showReader(paper));

  card.querySelector('.saved-remove-btn').addEventListener('click', async (e) => {
    e.stopPropagation();
    await API.unsave(paper.id).catch(console.error);
    card.style.transition = 'opacity 0.3s, transform 0.3s';
    card.style.opacity = '0';
    card.style.transform = 'translateX(30px)';
    setTimeout(() => card.remove(), 350);
    showToast('Removed from saved');
  });

  return card;
}

function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}
