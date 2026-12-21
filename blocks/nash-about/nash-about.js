/**
 * nash-about block
 *
 * Content model — each row: [type] | [col2] | [col3]
 *
 *   headline  | More or less everything about Nash.
 *   lead      | Nash helps sales teams...
 *   sub       | Built because...
 *   builder   | Max        | Co-creator  | #eb1000
 *   stat      | 27         | pages in his PhD dissertation, 1950
 *   section   | Why the name Nash?
 *   quote     | "Given what..." | Nash Equilibrium, simplified
 *   text      | Every AEM deal is a game...
 *   fact      | 01 | Title of fact | Body text of fact
 *   step      | 1  | Ingest        | Upload RFI, RFP...
 *   stack     | AEM EDS | Document Authoring | Claude
 *
 * @param {Element} block
 */

function cell(row, idx) {
  return row.children[idx]?.innerHTML.trim() || '';
}

function text(row, idx) {
  return row.children[idx]?.textContent.trim() || '';
}

function getAlienAvatar(name) {
  const key = (name || '').trim().toLowerCase();

  // Max — crimson retro invader with twin antennae & pixel beard
  if (key.includes('max')) {
    return `
      <svg class="nash-about__alien" viewBox="0 0 11 10" shape-rendering="crispEdges" aria-hidden="true">
        <rect x="2" y="0" width="1" height="1" fill="#eb1000"/>
        <rect x="8" y="0" width="1" height="1" fill="#eb1000"/>
        <rect x="3" y="1" width="1" height="1" fill="#eb1000"/>
        <rect x="7" y="1" width="1" height="1" fill="#eb1000"/>
        <rect x="2" y="2" width="7" height="1" fill="#eb1000"/>
        <rect x="1" y="3" width="9" height="1" fill="#eb1000"/>
        <rect x="0" y="4" width="11" height="2" fill="#eb1000"/>
        <rect x="3" y="3" width="1" height="1" fill="#ffffff"/>
        <rect x="7" y="3" width="1" height="1" fill="#ffffff"/>
        <rect x="1" y="6" width="9" height="1" fill="#b91c1c"/>
        <rect x="2" y="7" width="7" height="1" fill="#b91c1c"/>
        <rect x="3" y="8" width="5" height="1" fill="#991b1b"/>
        <rect x="4" y="9" width="3" height="1" fill="#991b1b"/>
      </svg>
    `;
  }

  // Paul — wide chunky cobalt boss invader
  if (key.includes('paul')) {
    return `
      <svg class="nash-about__alien" viewBox="0 0 13 10" shape-rendering="crispEdges" aria-hidden="true">
        <rect x="4" y="0" width="5" height="1" fill="#2563eb"/>
        <rect x="2" y="1" width="9" height="1" fill="#2563eb"/>
        <rect x="1" y="2" width="11" height="2" fill="#3b82f6"/>
        <rect x="0" y="4" width="13" height="3" fill="#3b82f6"/>
        <rect x="3" y="3" width="2" height="1" fill="#ffffff"/>
        <rect x="8" y="3" width="2" height="1" fill="#ffffff"/>
        <rect x="5" y="5" width="3" height="1" fill="#1d4ed8"/>
        <rect x="1" y="7" width="2" height="2" fill="#2563eb"/>
        <rect x="5" y="7" width="3" height="2" fill="#2563eb"/>
        <rect x="10" y="7" width="2" height="2" fill="#2563eb"/>
        <rect x="0" y="9" width="2" height="1" fill="#1d4ed8"/>
        <rect x="11" y="9" width="2" height="1" fill="#1d4ed8"/>
      </svg>
    `;
  }

  // Vitor — sleek emerald cyber-visor alien
  if (key.includes('vitor')) {
    return `
      <svg class="nash-about__alien" viewBox="0 0 11 10" shape-rendering="crispEdges" aria-hidden="true">
        <rect x="5" y="0" width="1" height="1" fill="#34d399"/>
        <rect x="3" y="1" width="5" height="1" fill="#10b981"/>
        <rect x="2" y="2" width="7" height="1" fill="#10b981"/>
        <rect x="1" y="3" width="9" height="3" fill="#10b981"/>
        <rect x="2" y="4" width="7" height="1" fill="#064e3b"/>
        <rect x="3" y="4" width="2" height="1" fill="#ffffff"/>
        <rect x="6" y="4" width="2" height="1" fill="#ffffff"/>
        <rect x="2" y="6" width="7" height="1" fill="#059669"/>
        <rect x="1" y="7" width="2" height="1" fill="#10b981"/>
        <rect x="4" y="7" width="3" height="1" fill="#10b981"/>
        <rect x="8" y="7" width="2" height="1" fill="#10b981"/>
        <rect x="0" y="8" width="2" height="1" fill="#059669"/>
        <rect x="9" y="8" width="2" height="1" fill="#059669"/>
      </svg>
    `;
  }

  return `
    <svg class="nash-about__alien" viewBox="0 0 11 10" shape-rendering="crispEdges" aria-hidden="true">
      <rect x="2" y="0" width="1" height="1" fill="#eb1000"/>
      <rect x="8" y="0" width="1" height="1" fill="#eb1000"/>
      <rect x="3" y="1" width="5" height="1" fill="#eb1000"/>
      <rect x="2" y="2" width="7" height="4" fill="#eb1000"/>
      <rect x="3" y="3" width="1" height="1" fill="#ffffff"/>
      <rect x="7" y="3" width="1" height="1" fill="#ffffff"/>
      <rect x="1" y="6" width="2" height="2" fill="#eb1000"/>
      <rect x="8" y="6" width="2" height="2" fill="#eb1000"/>
    </svg>
  `;
}

export default async function decorate(block) {
  const rows = [...block.querySelectorAll(':scope > div')];

  const data = {
    headline: '',
    lead: '',
    sub: '',
    builders: [],
    stats: [],
    sections: [],
    stack: [],
  };

  let currentSection = null;

  rows.forEach((row) => {
    const type = text(row, 0).toLowerCase();

    if (type === 'headline') {
      data.headline = cell(row, 1);
    } else if (type === 'lead') {
      data.lead = cell(row, 1);
    } else if (type === 'sub') {
      data.sub = cell(row, 1);
    } else if (type === 'builder') {
      data.builders.push({
        name: text(row, 1),
        role: text(row, 2),
        color: text(row, 3) || '',
      });
    } else if (type === 'stat') {
      data.stats.push({ num: text(row, 1), label: cell(row, 2) });
    } else if (type === 'section') {
      currentSection = { title: cell(row, 1), items: [] };
      data.sections.push(currentSection);
    } else if (type === 'quote' && currentSection) {
      currentSection.items.push({ kind: 'quote', quote: cell(row, 1), cite: text(row, 2) });
    } else if (type === 'text' && currentSection) {
      currentSection.items.push({ kind: 'text', html: cell(row, 1) });
    } else if (type === 'fact' && currentSection) {
      currentSection.items.push({
        kind: 'fact', idx: text(row, 1), title: cell(row, 2), body: cell(row, 3),
      });
    } else if (type === 'step' && currentSection) {
      currentSection.items.push({
        kind: 'step', num: text(row, 1), title: cell(row, 2), body: cell(row, 3),
      });
    } else if (type === 'stack') {
      data.stack = [...row.children].slice(1).map((c) => c.textContent.trim()).filter(Boolean);
    }
  });

  function renderItems(items) {
    return items.map((item) => {
      if (item.kind === 'quote') {
        return `
          <blockquote class="nash-about__quote">
            <div class="nash-about__quote-text">${item.quote}</div>
            ${item.cite ? `<cite class="nash-about__quote-cite">${item.cite}</cite>` : ''}
          </blockquote>
        `;
      }
      if (item.kind === 'text') {
        return `<p class="nash-about__prose">${item.html}</p>`;
      }
      if (item.kind === 'fact') {
        return `
          <article class="nash-about__fact">
            <span class="nash-about__fact-idx">${item.idx}</span>
            <div class="nash-about__fact-body">
              <h3>${item.title}</h3>
              <p>${item.body}</p>
            </div>
          </article>
        `;
      }
      if (item.kind === 'step') {
        return `
          <article class="nash-about__step">
            <span class="nash-about__step-num">${String(item.num).padStart(2, '0')}</span>
            <div class="nash-about__step-body">
              <h3>${item.title}</h3>
              <p>${item.body}</p>
            </div>
          </article>
        `;
      }
      return '';
    }).join('');
  }

  const stackHtml = data.stack.length ? `
    <div class="nash-about__stack">
      <span class="nash-about__credit-kicker">Made with</span>
      <div class="nash-about__stack-list">
        ${data.stack.map((c) => `<span class="nash-about__chip">${c}</span>`).join('')}
      </div>
    </div>
  ` : '';

  block.innerHTML = `
    <div class="nash-about__topbar">
      <nav class="nash-about__crumb" aria-label="Breadcrumb">
        <span>Reference</span>
        <span class="nash-about__crumb-sep" aria-hidden="true">/</span>
        <span class="nash-about__crumb-cur">About Nash</span>
      </nav>
      <a class="nash-about__da-link" href="https://da.live/edit#/vidobe/nash/about-nash" target="_blank" rel="noopener">Edit in DA ↗</a>
    </div>

    <div class="nash-about__article">
      <div class="nash-about__masthead">
        <p class="nash-about__eyebrow">Field notes · Named after a legend</p>
        <h1 class="nash-about__headline">${data.headline}</h1>
        ${data.lead ? `<p class="nash-about__lead">${data.lead}</p>` : ''}
        ${data.sub ? `<p class="nash-about__sub">${data.sub}</p>` : ''}
        ${data.builders.length ? `
          <div class="nash-about__credit-block">
            <span class="nash-about__credit-kicker">Created by</span>
            <div class="nash-about__creators">
              ${data.builders.map((b) => `
                <div class="nash-about__creator">
                  <span class="nash-about__alien-wrap">${getAlienAvatar(b.name)}</span>
                  <div>
                    <div class="nash-about__lead-name">${b.name}</div>
                    <div class="nash-about__lead-role">${b.role || 'Co-creator'}</div>
                  </div>
                </div>
              `).join('')}
            </div>
          </div>
        ` : ''}
      </div>

      ${data.stats.length ? `
        <div class="nash-about__stats">
          ${data.stats.map((s) => `
            <div class="nash-about__stat">
              <span class="nash-about__stat-num">${s.num}</span>
              <span class="nash-about__stat-label">${s.label}</span>
            </div>
          `).join('')}
        </div>
      ` : ''}

      ${data.sections.map((s, idx) => `
        <section class="nash-about__section">
          <div class="nash-about__section-head">
            <span class="nash-about__section-num">${String(idx + 1).padStart(2, '0')}</span>
            <h2>${s.title}</h2>
          </div>
          <div class="nash-about__section-body">
            ${renderItems(s.items)}
          </div>
        </section>
      `).join('')}

      ${stackHtml}
    </div>
  `;

  document.dispatchEvent(new CustomEvent('nash:page-title', { detail: { title: 'About Nash' }, bubbles: true }));
}
