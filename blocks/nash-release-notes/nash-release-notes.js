/**
 * nash-release-notes block
 *
 * Content model — each row: [type] | [col2] | [col3] | [col4] | [col5]
 *
 *   headline | What's new in <strong>Nash</strong>.
 *   lead     | A running log of what we've shipped...
 *   release  | v2.0 | December 2026 | Nash just grew up.
 *   intro    | Optional release intro paragraph
 *   item     | 01 | Portfolio Coverage | Heading | Body copy | Optional screenshot
 *   feedback | Kicker | Heading | Body copy | mailto:...
 *
 * @param {Element} block
 */

function cellHtml(row, idx) {
  return row.children[idx]?.innerHTML.trim() || '';
}

function cellText(row, idx) {
  return row.children[idx]?.textContent.trim() || '';
}

function extractMedia(row, idx, alt = '') {
  const cell = row.children[idx];
  if (!cell) return '';
  const pic = cell.querySelector('picture, img');
  if (pic) return pic.outerHTML;
  const raw = cell.textContent.trim();
  if (/^(\/|https?:\/\/).+\.(webp|png|jpe?g|gif|avif)$/i.test(raw)) {
    const safeAlt = alt.replace(/"/g, '&quot;');
    return `<img src="${raw}" alt="${safeAlt}" loading="lazy" />`;
  }
  return '';
}

export default async function decorate(block) {
  const rows = [...block.children];
  const data = {
    headline: 'What’s new in <strong>Nash</strong>.',
    lead: '',
    releases: [],
    feedback: null,
  };

  let curRelease = null;

  rows.forEach((row) => {
    const type = cellText(row, 0).toLowerCase();
    if (!type) return;

    if (type === 'headline') {
      data.headline = cellHtml(row, 1);
    } else if (type === 'lead') {
      data.lead = cellHtml(row, 1);
    } else if (type === 'release') {
      curRelease = {
        version: cellText(row, 1),
        date: cellText(row, 2),
        title: cellHtml(row, 3),
        intros: [],
        items: [],
      };
      data.releases.push(curRelease);
    } else if (type === 'intro' && curRelease) {
      curRelease.intros.push(cellHtml(row, 1));
    } else if (type === 'item' && curRelease) {
      const kicker = cellText(row, 2);
      curRelease.items.push({
        num: cellText(row, 1),
        kicker,
        title: cellHtml(row, 3),
        body: cellHtml(row, 4),
        media: extractMedia(row, 5, kicker),
      });
    } else if (type === 'feedback') {
      data.feedback = {
        kicker: cellText(row, 1),
        title: cellHtml(row, 2),
        body: cellHtml(row, 3),
        href: cellText(row, 4) || 'mailto:vgabriel@adobe.com?subject=Nash%20Feedback',
      };
    }
  });

  const releasesHtml = data.releases.map((rel) => `
    <section class="nash-rn__release">
      <div class="nash-rn__release-meta">
        ${rel.version ? `<span class="nash-rn__version">${rel.version}</span>` : ''}
        ${rel.date ? `<span class="nash-rn__date">${rel.date}</span>` : ''}
      </div>
      ${rel.title ? `<h2 class="nash-rn__release-title">${rel.title}</h2>` : ''}
      ${rel.intros.map((p) => `<p class="nash-rn__intro">${p}</p>`).join('')}

      <div class="nash-rn__items">
        ${rel.items.map((item) => `
          <article class="nash-rn__item">
            <div class="nash-rn__item-head">
              ${item.num ? `<span class="nash-rn__item-num">${item.num}</span>` : ''}
              ${item.kicker ? `<span class="nash-rn__item-kicker">${item.kicker}</span>` : ''}
            </div>
            <h3 class="nash-rn__item-title">${item.title}</h3>
            <div class="nash-rn__item-body">${item.body}</div>
            ${item.media ? `<figure class="nash-rn__figure">${item.media}</figure>` : ''}
          </article>
        `).join('')}
      </div>
    </section>
  `).join('');

  const feedbackHtml = data.feedback ? `
    <section class="nash-rn__feedback" aria-label="Share your feedback">
      ${data.feedback.kicker ? `<p class="nash-rn__feedback-kicker">${data.feedback.kicker}</p>` : ''}
      <h2 class="nash-rn__feedback-title">${data.feedback.title}</h2>
      <div class="nash-rn__feedback-body">${data.feedback.body}</div>
      <div class="nash-rn__feedback-actions">
        <a class="nash-rn__btn nash-rn__btn--primary" href="${data.feedback.href}">Share your feedback &rarr;</a>
        <span class="nash-rn__feedback-hint">Or use <strong>Send feedback</strong> in the bottom-left menu inside Nash.</span>
      </div>
    </section>
  ` : '';

  block.innerHTML = `
    <div class="nash-rn__topbar">
      <nav class="nash-rn__crumb" aria-label="Breadcrumb">
        <span>Nash</span>
        <span class="nash-rn__crumb-sep" aria-hidden="true">/</span>
        <span class="nash-rn__crumb-cur">Release Notes</span>
      </nav>
      <a class="nash-rn__da-link" href="https://da.live/edit#/vidobe/nash/release-notes" target="_blank" rel="noopener">Edit in DA &nearr;</a>
    </div>

    <div class="nash-rn__article">
      <div class="nash-rn__masthead">
        <p class="nash-rn__eyebrow">Changelog &middot; Always up to date</p>
        <h1 class="nash-rn__headline">${data.headline}</h1>
        ${data.lead ? `<div class="nash-rn__lead">${data.lead}</div>` : ''}
      </div>

      ${releasesHtml}
      ${feedbackHtml}
    </div>
  `;
}
