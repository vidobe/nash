import { solutionGuidance } from '../../scripts/nash-assessment-guidance.js';

/**
 * nash-solution-config block
 *
 * Single-table content model — one Nash Solution Config block per page.
 * Row formats:
 *   [Section Name]           → section heading (first cell only, second empty)
 *   [Key] | [Value]          → key/value row inside current section
 *
 * Page metadata: title, description, status, version
 *
 * @param {Element} block
 */

function slugify(text, index) {
  const base = String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `section-${index}-${base || 'item'}`;
}

function buildSection(title, rows, id) {
  return `
    <section class="nash-config-section" id="${id}">
      <h2 class="nash-config-section-title"><span class="nash-config-branch" aria-hidden="true">└</span><span>${title}</span></h2>
      <div class="nash-config-entries">
        ${rows.map(([key, val]) => `
          <div class="nash-config-entry">
            <h3 class="nash-config-entry-title">${key}</h3>
            <div class="nash-config-entry-body">${val}</div>
          </div>
        `).join('')}
      </div>
    </section>
  `;
}

function guidanceEntries(slug) {
  return solutionGuidance([slug]).map(({ title, text }) => [title, `<p>${text}</p>`]);
}

function syncInterviewTocLink(tocList) {
  if (!tocList || tocList.querySelector('a[href="#interview-questions"]')) return;
  const iq = document.querySelector('#interview-questions');
  if (!iq) return;
  const li = document.createElement('li');
  li.className = 'nash-config-toc-item';
  const a = document.createElement('a');
  a.className = 'nash-config-toc-link';
  a.href = '#interview-questions';
  a.innerHTML = '<span class="nash-config-toc-branch" aria-hidden="true">└</span><span>Interview questions</span>';
  li.append(a);
  tocList.append(li);
}

function attachTocSpy(tocList) {
  const links = () => [...tocList.querySelectorAll('.nash-config-toc-link')];
  const setActive = (id) => {
    links().forEach((link) => {
      link.classList.toggle('is-active', link.getAttribute('href') === `#${id}`);
    });
  };

  tocList.addEventListener('click', (e) => {
    const link = e.target.closest('.nash-config-toc-link');
    if (!link) return;
    const id = link.getAttribute('href')?.replace(/^#/, '');
    const target = id ? document.getElementById(id) : null;
    if (!target) return;
    e.preventDefault();
    const top = target.getBoundingClientRect().top + window.scrollY - 76;
    window.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
    window.history.replaceState(null, '', `#${id}`);
    setActive(id);
  });

  if (typeof IntersectionObserver === 'undefined') return;
  const observer = new IntersectionObserver((entries) => {
    const visible = entries
      .filter((e) => e.isIntersecting)
      .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
    if (visible[0]?.target?.id) setActive(visible[0].target.id);
  }, { rootMargin: '-80px 0px -65% 0px', threshold: 0 });

  const observeAll = () => {
    links().forEach((link) => {
      const target = document.getElementById(link.getAttribute('href').slice(1));
      if (target) observer.observe(target);
    });
  };

  observeAll();
  const firstId = links()[0]?.getAttribute('href')?.slice(1);
  if (firstId) setActive(firstId);

  document.addEventListener('nash:interview-questions-ready', () => {
    syncInterviewTocLink(tocList);
    observeAll();
  });
}

export default async function decorate(block) {
  const metaEl = (name) => document.head.querySelector(`meta[name="${name}"]`)?.content || '';
  const rawTitle = (document.head.querySelector('meta[property="og:title"]')?.content || document.title || '')
    .replace(/\s*\|.*$/, '').trim();
  const solutionName = rawTitle || 'Solution';
  const description = metaEl('description') || '';
  const status = metaEl('status') || 'active';
  const version = metaEl('version') || '1';
  const daPath = window.location.pathname;
  const slug = daPath.split('/').filter(Boolean).pop()?.replace(/\.html$/, '') || '';

  // Parse rows: single-cell = section header, two-cell = key/value
  const parsedSections = [];
  let current = null;
  [...block.querySelectorAll(':scope > div')].forEach((row) => {
    const cells = [...row.querySelectorAll(':scope > div')];
    const key = cells[0]?.textContent.trim() || '';
    const val = cells[1]?.innerHTML.trim() || '';
    if (!val) {
      current = { title: key, rows: [] };
      parsedSections.push(current);
    } else if (current) {
      current.rows.push([key, val]);
    }
  });

  const sections = [
    { title: 'Shared assessment guidance', rows: guidanceEntries(slug) },
    ...parsedSections,
  ].map((s, i) => ({
    ...s,
    index: i + 1,
    id: slugify(s.title, i + 1),
  }));

  const statusClass = status.toLowerCase() === 'active' ? 'active' : 'beta';
  const statusLabel = status.charAt(0).toUpperCase() + status.slice(1).toLowerCase();

  block.innerHTML = `
    <div class="nash-config-topbar">
      <div class="nash-config-topbar-inner">
        <nav class="nash-config-breadcrumb" aria-label="Breadcrumb">
          <a class="nash-config-back" href="/solutions/">Solution Skills</a>
          <span class="nash-config-crumb-sep" aria-hidden="true">/</span>
          <span class="nash-config-crumb-current">${solutionName}</span>
        </nav>
        <a class="nash-config-edit-btn" href="https://da.live/edit#/vidobe/nash${daPath}" target="_blank" rel="noopener">
          Edit in DA
        </a>
      </div>
      <div class="nash-config-top-progress" aria-hidden="true"></div>
    </div>
    <div class="nash-config-layout">
      <aside class="nash-config-toc" aria-label="Contents">
        <div class="nash-config-toc-label">Contents</div>
        <ol class="nash-config-toc-list">
          ${sections.map((s) => `
            <li class="nash-config-toc-item">
              <a class="nash-config-toc-link" href="#${s.id}"><span class="nash-config-toc-branch" aria-hidden="true">└</span><span>${s.title}</span></a>
            </li>
          `).join('')}
        </ol>
      </aside>
      <article class="nash-config-article">
        <header class="nash-config-hero">
          <div class="nash-config-kicker">
            <span class="nash-config-badge ${statusClass}">${statusLabel}</span>
            <span aria-hidden="true">&middot;</span>
            <span class="nash-config-version">v${version}</span>
          </div>
          <h1 class="nash-config-name">${solutionName}</h1>
          ${description ? `<p class="nash-config-desc">${description}</p>` : ''}
        </header>
        <div class="nash-config-body">
          ${sections.map((s) => buildSection(s.title, s.rows, s.id)).join('')}
        </div>
      </article>
    </div>
  `;

  const tocList = block.querySelector('.nash-config-toc-list');
  syncInterviewTocLink(tocList);
  attachTocSpy(tocList);

  const topProgress = block.querySelector('.nash-config-top-progress');
  const updateScrollProgress = () => {
    if (!topProgress) return;
    const max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    const ratio = Math.max(0, Math.min(1, window.scrollY / max));
    topProgress.style.transform = `scaleX(${ratio})`;
  };
  window.addEventListener('scroll', updateScrollProgress, { passive: true });
  window.addEventListener('resize', updateScrollProgress, { passive: true });
  updateScrollProgress();

  document.dispatchEvent(new CustomEvent('nash:page-title', { detail: { title: solutionName }, bubbles: true }));
}
