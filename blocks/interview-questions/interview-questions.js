/**
 * interview-questions block
 *
 * Authored by solution experts in the DA solution doc. Each row is one
 * discovery question. The assessment review reads them with the rest of the
 * solution's plain.html whenever this solution is in scope; the chat intake does
 * not ask them one by one. On the solution page itself we render them as a
 * titled list.
 *
 * Authored structure (one question per row):
 *   | Interview Questions |
 *   | Is the storefront headless or traditional (EDS/PWA)? |
 *   | Catalog size and monthly order volume? |
 */
export default function decorate(block) {
  const questions = [...block.children]
    .map((row) => row.textContent.trim())
    .filter(Boolean);
  block.textContent = '';

  const inner = document.createElement('section');
  inner.className = 'interview-questions-inner';
  inner.id = 'interview-questions';

  const heading = document.createElement('h2');
  heading.className = 'interview-questions-title';
  heading.textContent = 'Interview questions';

  const list = document.createElement('ol');
  list.className = 'interview-questions-list';
  questions.forEach((q) => {
    const li = document.createElement('li');
    li.className = 'interview-questions-item';
    const num = document.createElement('span');
    num.className = 'interview-questions-num';
    num.setAttribute('aria-hidden', 'true');
    num.textContent = '└';
    const text = document.createElement('span');
    text.className = 'interview-questions-text';
    text.textContent = q;
    li.append(num, text);
    list.append(li);
  });

  inner.append(heading, list);
  block.append(inner);

  document.dispatchEvent(new CustomEvent('nash:interview-questions-ready', { bubbles: true }));
}
