/**
 * utils.js — Shared utility functions
 * =====================================
 * Toast notifications and other helpers used across modules.
 */

/**
 * Show a brief toast notification at the bottom of the screen.
 * @param {string} message - text to show
 * @param {number} duration - how long to show it (ms)
 */
export function showToast(message, duration = 2000) {
  let container = document.querySelector('.toast-container');
  if (!container) {
    container = document.createElement('div');
    container.className = 'toast-container';
    document.body.appendChild(container);
  }

  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.textContent = message;
  container.appendChild(toast);

  // Auto-dismiss
  setTimeout(() => {
    toast.classList.add('hide');
    setTimeout(() => toast.remove(), 300);
  }, duration);
}

/**
 * Format a list of author names into a short readable string.
 * E.g. ["Alice", "Bob", "Carol"] → "Alice, Bob et al."
 */
export function formatAuthors(authors = [], maxShown = 2) {
  if (!authors.length) return 'Unknown authors';
  const shown = authors.slice(0, maxShown).join(', ');
  return authors.length > maxShown ? `${shown} et al.` : shown;
}

/**
 * Truncate text to a max number of characters, ending at a word boundary.
 */
export function truncate(text = '', maxLen = 200) {
  if (text.length <= maxLen) return text;
  const cut = text.lastIndexOf(' ', maxLen);
  return text.slice(0, cut > 0 ? cut : maxLen) + '…';
}

/**
 * Debounce a function — only calls it after `wait` ms of silence.
 */
export function debounce(fn, wait = 200) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), wait);
  };
}
