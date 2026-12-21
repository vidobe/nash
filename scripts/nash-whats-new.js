import { loadCSS } from './aem.js';

const RELEASE_ID = 'v2.0-2026-12';
const STORAGE_KEY = 'nash-whats-new-seen';

const HIGHLIGHTS = [
  {
    num: '01',
    title: 'All 41 Adobe CX Enterprise solutions',
    text: 'Every solution across Brand Visibility, Customer Engagement & Content Supply Chain now has its own qualification skill file.',
  },
  {
    num: '02',
    title: 'Editorial redesign',
    text: 'A calmer light & dark reading view across Summary, Architecture, Use cases, Competition, Scorecard & Sources.',
  },
  {
    num: '03',
    title: 'My Opportunities folders',
    text: 'Group linked assessments by customer in the sidebar and hit + on any folder to start the next assessment.',
  },
  {
    num: '04',
    title: 'Document-first onboarding',
    text: 'Drop RFPs, spreadsheets, or call notes first — Fluffy maps solutions and only asks what’s still missing.',
  },
  {
    num: '05',
    title: 'Team collaboration',
    text: 'Copy a concise solution rationale for Slack/Teams, or right-click any assessment → Manage team to share with colleagues.',
  },
  {
    num: '06',
    title: 'Live Fluffy updates',
    text: 'Open the Fluffy panel on any report to update sections or apply SC overrides in place without starting over.',
  },
];

function markSeen() {
  try {
    localStorage.setItem(STORAGE_KEY, RELEASE_ID);
  } catch {
    // ignore storage failures
  }
}

function hasSeen() {
  try {
    return localStorage.getItem(STORAGE_KEY) === RELEASE_ID;
  } catch {
    return false;
  }
}

export default async function maybeShowWhatsNew() {
  const path = window.location.pathname.replace(/\/$/, '') || '/';
  const forceShow = new URLSearchParams(window.location.search).get('whatsnew') === '1';

  if (path === '/release-notes') {
    markSeen();
    return;
  }

  if (!forceShow && hasSeen()) return;
  if (document.querySelector('.nash-wn-backdrop')) return;

  await loadCSS(`${window.hlx.codeBasePath}/styles/nash-whats-new.css`);

  const backdrop = document.createElement('div');
  backdrop.className = 'nash-wn-backdrop';
  backdrop.innerHTML = `
    <div class="nash-wn-modal" role="dialog" aria-modal="true" aria-labelledby="nash-wn-title">
      <button type="button" class="nash-wn-close" aria-label="Close">&times;</button>
      <p class="nash-wn-eyebrow">What’s new &middot; v2.0</p>
      <h2 class="nash-wn-title" id="nash-wn-title">Nash just grew <em>up</em>.</h2>
      <p class="nash-wn-sub">Here’s a quick summary of what’s new since your last visit:</p>

      <ul class="nash-wn-list">
        ${HIGHLIGHTS.map((item) => `
          <li class="nash-wn-item">
            <span class="nash-wn-num" aria-hidden="true">└</span>
            <div class="nash-wn-copy">
              <strong>${item.title}</strong>
              <span>${item.text}</span>
            </div>
          </li>
        `).join('')}
      </ul>

      <div class="nash-wn-actions">
        <button type="button" class="nash-wn-btn nash-wn-btn--primary">Got it</button>
        <a class="nash-wn-link" href="/release-notes">Read full Release Notes &rarr;</a>
      </div>
    </div>
  `;

  let onKeyDown;
  const close = () => {
    markSeen();
    if (onKeyDown) document.removeEventListener('keydown', onKeyDown);
    backdrop.remove();
  };

  onKeyDown = (e) => {
    if (e.key === 'Escape') close();
  };

  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) close();
  });
  backdrop.querySelector('.nash-wn-close').addEventListener('click', close);
  backdrop.querySelector('.nash-wn-btn--primary').addEventListener('click', close);
  backdrop.querySelector('.nash-wn-link').addEventListener('click', (e) => {
    e.preventDefault();
    close();
    document.dispatchEvent(new CustomEvent('nash:route', {
      detail: { url: new URL('/release-notes', window.location.origin).href },
    }));
  });

  document.addEventListener('keydown', onKeyDown);
  document.body.append(backdrop);
  backdrop.querySelector('.nash-wn-btn--primary').focus();
}
