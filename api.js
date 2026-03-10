/**
 * api.js — Frontend API client
 * ==============================
 * All calls to the Flask backend go through here.
 * This keeps the API base URL in one place and makes it easy to swap backends.
 *
 * Usage:
 *   import { API } from './api.js';
 *   const { papers } = await API.getFeed();
 */

// Change this to your deployed backend URL when hosting
const BASE_URL = 'http://localhost:5000/api';

/**
 * Wrapper for fetch() that adds error handling and JSON parsing.
 * @param {string} path - API path (e.g. '/feed')
 * @param {object} options - fetch options (method, body, etc.)
 */
async function request(path, options = {}) {
  const defaults = {
    headers: { 'Content-Type': 'application/json' },
  };
  const mergedOptions = { ...defaults, ...options };

  // Stringify body if it's an object
  if (mergedOptions.body && typeof mergedOptions.body === 'object') {
    mergedOptions.body = JSON.stringify(mergedOptions.body);
  }

  try {
    const response = await fetch(`${BASE_URL}${path}`, mergedOptions);
    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || `HTTP ${response.status}`);
    }

    return data;
  } catch (err) {
    // If the backend isn't running, return mock data so the UI still works
    if (err instanceof TypeError && err.message.includes('fetch')) {
      console.warn('Backend not reachable — using mock data');
      return getMockData(path);
    }
    throw err;
  }
}

// ── Public API object ──────────────────────────────────────────────────────

export const API = {

  /** Check if backend is running */
  health: () => request('/health'),

  /**
   * Complete onboarding with selected topics.
   * @param {string[]} topics - list of interest topics
   */
  onboard: (topics) => request('/onboarding', {
    method: 'POST',
    body: { topics },
  }),

  /**
   * Fetch the next batch of papers for the feed.
   * @param {number} n - number of papers to fetch
   */
  getFeed: (n = 20) => request(`/feed?n=${n}`),

  /**
   * Record a user interaction with a paper.
   * @param {string} paperId
   * @param {'skip'|'save'|'expand'|'read'|'dislike'} action
   */
  interact: (paperId, action) => request('/interact', {
    method: 'POST',
    body: { paper_id: paperId, action },
  }),

  /** Get all saved papers */
  getSaved: () => request('/saved'),

  /** Remove a paper from saved */
  unsave: (paperId) => request(`/saved/${paperId}`, { method: 'DELETE' }),

  /** Get a single paper by ID */
  getPaper: (paperId) => request(`/paper/${paperId}`),

  /**
   * Ask the AI to explain a selected text passage.
   * @param {string} text - the selected text from the paper
   * @param {string} question - optional user question
   */
  explain: (text, question = '') => request('/explain', {
    method: 'POST',
    body: { text, question },
  }),

  /** Get the user's current interest profile */
  getProfile: () => request('/profile'),
};


// ── Mock data (shown when backend isn't running) ─────────────────────────

/**
 * Returns plausible-looking demo data so the frontend UI can be previewed
 * without running the Python backend. In production this code never runs.
 */
function getMockData(path) {
  if (path.startsWith('/feed')) {
    return { papers: MOCK_PAPERS };
  }
  if (path.startsWith('/saved')) {
    return { papers: MOCK_PAPERS.slice(0, 2) };
  }
  if (path.startsWith('/health')) {
    return { status: 'mock', has_ai: false };
  }
  if (path.startsWith('/profile')) {
    return {
      topics: ['machine learning', 'neuroscience'],
      top_interests: [
        { term: 'neural', weight: 0.8 },
        { term: 'learning', weight: 0.7 },
        { term: 'model', weight: 0.6 },
      ],
    };
  }
  if (path.startsWith('/explain')) {
    return { explanation: 'This is a placeholder AI explanation. Connect the backend to get real explanations.' };
  }
  return {};
}

const MOCK_PAPERS = [
  {
    id: 'mock_1',
    source: 'arxiv',
    title: 'Attention Is All You Need',
    authors: ['Ashish Vaswani', 'Noam Shazeer', 'Niki Parmar'],
    abstract: 'The dominant sequence transduction models are based on complex recurrent or convolutional neural networks that include an encoder and a decoder. The best performing models also connect the encoder and decoder through an attention mechanism. We propose a new simple network architecture, the Transformer, based solely on attention mechanisms, dispensing with recurrence and convolutions entirely.',
    summary: 'Researchers built a new type of AI architecture called the Transformer — now the foundation of ChatGPT and most modern AI — that processes language by paying "attention" to relationships between all words at once, instead of reading left-to-right like earlier systems. It was dramatically faster to train and more accurate.',
    url: 'https://arxiv.org/abs/1706.03762',
    pdf_url: 'https://arxiv.org/pdf/1706.03762',
    year: 2017,
    topics: ['cs.LG', 'cs.CL'],
  },
  {
    id: 'mock_2',
    source: 'semantic_scholar',
    title: 'A Survey of Large Language Models',
    authors: ['Wayne Xin Zhao', 'Kun Zhou', 'Junyi Li'],
    abstract: 'Language is essentially a complex, intricate system of human expressions governed by grammatical rules. It poses a significant challenge to develop capable AI algorithms for comprehending and grasping a language. As a major approach, language modeling has been widely studied for language understanding and generation, evolving from statistical language models to neural language models.',
    summary: 'A comprehensive overview of large language models — the AI systems like GPT and Claude that can write, reason, and converse. It covers how they evolved from simple statistical methods, how they\'re trained at massive scale, and what challenges remain in making them truly reliable.',
    url: 'https://arxiv.org/abs/2303.18223',
    pdf_url: null,
    year: 2023,
    topics: ['Artificial Intelligence', 'Natural Language Processing'],
  },
  {
    id: 'mock_3',
    source: 'crossref',
    title: 'Deep Learning for Real-Time Atari Game Play Using Offline Monte-Carlo Tree Search Planning',
    authors: ['Xiaoxiao Guo', 'Satinder Singh', 'Honglak Lee'],
    abstract: 'We use Monte-Carlo Tree Search (MCTS) to generate training data for a deep neural network that learns to play Atari games in real-time at human-competitive levels. Our approach trains a deep convolutional neural network to predict the outcome of MCTS rollouts.',
    summary: 'Scientists trained an AI to master Atari video games at human-level speed by having it learn from thousands of practice runs where it could "look ahead" and plan moves — similar to how chess engines think several steps ahead, but now applied to fast-moving games.',
    url: 'https://example.com/paper3',
    pdf_url: null,
    year: 2014,
    topics: ['Computer Science', 'Reinforcement Learning'],
  },
];
