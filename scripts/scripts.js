import {
  buildBlock,
  decorateBlock,
  loadBlock,
  decorateIcons,
  decorateSections,
  decorateBlocks,
  decorateTemplateAndTheme,
  waitForFirstImage,
  loadSection,
  loadSections,
  loadCSS,
} from './aem.js';
import { handleRedirectCallback } from './nash-auth.js';

/**
 * Builds hero block and prepends to main in a new section.
 * @param {Element} main The container element
 */
function buildHeroBlock(main) {
  const h1 = main.querySelector('h1');
  const picture = main.querySelector('picture');
  // eslint-disable-next-line no-bitwise
  if (h1 && picture && (h1.compareDocumentPosition(picture) & Node.DOCUMENT_POSITION_PRECEDING)) {
    // Check if h1 or picture is already inside a hero block
    if (h1.closest('.hero') || picture.closest('.hero')) {
      return; // Don't create a duplicate hero block
    }
    const section = document.createElement('div');
    section.append(buildBlock('hero', { elems: [picture, h1] }));
    main.prepend(section);
  }
}

/**
 * load fonts.css and set a session storage flag
 */
async function loadFonts() {
  await loadCSS(`${window.hlx.codeBasePath}/styles/fonts.css`);
  try {
    if (!window.location.hostname.includes('localhost')) sessionStorage.setItem('fonts-loaded', 'true');
  } catch (e) {
    // do nothing
  }
}

/**
 * Builds all synthetic blocks in a container element.
 * @param {Element} main The container element
 */
function buildAutoBlocks(main) {
  try {
    // auto load `*/fragments/*` references
    const fragments = [...main.querySelectorAll('a[href*="/fragments/"]')].filter((f) => !f.closest('.fragment'));
    if (fragments.length > 0) {
      // eslint-disable-next-line import/no-cycle
      import('../blocks/fragment/fragment.js').then(({ loadFragment }) => {
        fragments.forEach(async (fragment) => {
          try {
            const { pathname } = new URL(fragment.href);
            const frag = await loadFragment(pathname);
            fragment.parentElement.replaceWith(...frag.children);
          } catch (error) {
            // eslint-disable-next-line no-console
            console.error('Fragment loading failed', error);
          }
        });
      });
    }

    buildHeroBlock(main);
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error('Auto Blocking failed', error);
  }
}

/**
 * Decorates formatted links to style them as buttons.
 * @param {HTMLElement} main The main container element
 */
function decorateButtons(main) {
  main.querySelectorAll('p a[href]').forEach((a) => {
    a.title = a.title || a.textContent;
    const p = a.closest('p');
    const text = a.textContent.trim();

    // quick structural checks
    if (a.querySelector('img') || p.textContent.trim() !== text) return;

    // skip URL display links
    try {
      if (new URL(a.href).href === new URL(text, window.location).href) return;
    } catch { /* continue */ }

    // require authored formatting for buttonization
    const strong = a.closest('strong');
    const em = a.closest('em');
    if (!strong && !em) return;

    p.className = 'button-wrapper';
    a.className = 'button';
    if (strong && em) { // high-impact call-to-action
      a.classList.add('accent');
      const outer = strong.contains(em) ? strong : em;
      outer.replaceWith(a);
    } else if (strong) {
      a.classList.add('primary');
      strong.replaceWith(a);
    } else {
      a.classList.add('secondary');
      em.replaceWith(a);
    }
  });
}

/**
 * Decorates the main element.
 * @param {Element} main The main element
 */
// eslint-disable-next-line import/prefer-default-export
export function decorateMain(main) {
  decorateIcons(main);
  buildAutoBlocks(main);
  decorateSections(main);
  decorateBlocks(main);
  decorateButtons(main);
}

let appRouteInProgress = false;
let currentRoutePath = `${window.location.pathname}${window.location.search}`;

async function navigateAppMain(url, pushState = true) {
  if (appRouteInProgress) return;
  const target = new URL(url, window.location.href);
  if (target.origin !== window.location.origin) {
    window.location.href = target.href;
    return;
  }

  const beforeRoute = new CustomEvent('nash:before-route', {
    detail: { url: target.href },
    cancelable: true,
  });
  if (!document.dispatchEvent(beforeRoute)) return;

  if (target.pathname === window.location.pathname
    && target.pathname.replace(/\/$/, '') === '/indextest') {
    if (pushState) window.history.pushState({ nashRoute: true }, '', target);
    currentRoutePath = `${target.pathname}${target.search}`;
    document.dispatchEvent(new CustomEvent('nash:session-route', {
      detail: { url: target.href },
    }));
    document.dispatchEvent(new CustomEvent('nash:route-complete', {
      detail: { url: target.href },
    }));
    return;
  }

  appRouteInProgress = true;
  document.body.classList.add('nash-route-loading');
  try {
    const response = await fetch(`${target.pathname}${target.search}`);
    if (!response.ok) throw new Error(`Route request failed with ${response.status}`);
    const nextDocument = new DOMParser().parseFromString(await response.text(), 'text/html');
    const nextMain = nextDocument.querySelector('main');
    const currentMain = document.querySelector('main');
    if (!nextMain || !currentMain) throw new Error('Route response did not contain main content');

    if (pushState) window.history.pushState({ nashRoute: true }, '', target);
    currentRoutePath = `${target.pathname}${target.search}`;
    currentMain.replaceWith(nextMain);
    decorateMain(nextMain);
    await loadSections(nextMain);
    if (nextDocument.title) document.title = nextDocument.title;
    window.scrollTo({ top: 0, behavior: 'instant' });
    document.dispatchEvent(new CustomEvent('nash:route-complete', {
      detail: { url: target.href },
    }));
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error('Nash in-app navigation failed', error);
    window.location.href = target.href;
  } finally {
    appRouteInProgress = false;
    document.body.classList.remove('nash-route-loading');
  }
}

/**
 * Loads everything needed to get to LCP.
 * @param {Element} doc The container element
 */
async function loadEager(doc) {
  document.documentElement.lang = 'en';
  decorateTemplateAndTheme();
  const path = window.location.pathname;
  const isNashApp = path !== '/login'
    && !path.startsWith('/login/')
    && !path.startsWith('/aibootcamp/');
  document.body.classList.toggle('nash-app-page', isNashApp);
  const main = doc.querySelector('main');
  if (main) {
    decorateMain(main);
    document.body.classList.add('appear');
    await loadSection(main.querySelector('.section'), waitForFirstImage);
  }

  try {
    /* if desktop (proxy for fast connection) or fonts already loaded, load fonts.css */
    if (window.innerWidth >= 900 || sessionStorage.getItem('fonts-loaded')) {
      loadFonts();
    }
  } catch (e) {
    // do nothing
  }
}

/** Returns true if the user has a valid Nash session — Okta (FluffyJaws) or passcode. */
function isAuthenticated() {
  try {
    const fj = JSON.parse(localStorage.getItem('nash-fj-auth') || 'null');
    if (fj && fj.accessToken && Date.now() < fj.expires) return true;
    const auth = JSON.parse(localStorage.getItem('nash-auth') || 'null');
    return auth && Date.now() < auth.expires;
  } catch {
    return false;
  }
}

/**
 * Redirects unauthenticated users to /login.
 * No-ops when already on /login or when authenticated.
 */
function enforceAuth() {
  const path = window.location.pathname;
  const onLogin = path === '/login' || path.startsWith('/login/');
  const isPublic = path.startsWith('/aibootcamp/');
  if (!onLogin && !isPublic && !isAuthenticated()) {
    window.location.href = '/login';
  }
}

/**
 * Injects the Nash sidebar <nav> before <main> and loads the block.
 * @param {Element} main The main element
 */
async function loadNashSidebar(main) {
  const nav = document.createElement('nav');
  nav.className = 'nash-app-nav';
  nav.setAttribute('aria-label', 'Nash sidebar');
  const block = buildBlock('nash-sidebar', [['']]);
  nav.append(block);
  main.before(nav);
  decorateBlock(block);
  return loadBlock(block);
}

/**
 * Loads everything that doesn't need to be delayed.
 * @param {Element} doc The container element
 */
async function loadLazy(doc) {
  const main = doc.querySelector('main');
  const path = window.location.pathname;
  const onLogin = path === '/login' || path.startsWith('/login/');
  const isPublic = path.startsWith('/aibootcamp/');

  if (!onLogin && !isPublic) {
    loadNashSidebar(main);
    document.addEventListener('nash:route', (event) => {
      if (!event.detail?.url) return;
      navigateAppMain(event.detail.url);
    });
    window.addEventListener('popstate', () => {
      const nextPath = `${window.location.pathname}${window.location.search}`;
      if (nextPath === currentRoutePath) return;
      navigateAppMain(window.location.href, false);
    });
  }

  await loadSections(main);

  if (!onLogin && !isPublic && isAuthenticated()) {
    import('./nash-whats-new.js').then((mod) => mod.default()).catch(() => {});
  }

  const { hash } = window.location;
  const element = hash ? doc.getElementById(hash.substring(1)) : false;
  if (hash && element) element.scrollIntoView();

  loadCSS(`${window.hlx.codeBasePath}/styles/lazy-styles.css`);
  loadFonts();
  const loadQuickEdit = async (...args) => {
    // eslint-disable-next-line import/no-cycle
    const { default: initQuickEdit } = await import('../tools/quick-edit/quick-edit.js');
    initQuickEdit(...args);
  };

  const addSidekickListeners = (sk) => {
    sk.addEventListener('custom:quick-edit', loadQuickEdit);
  };

  const sk = document.querySelector('aem-sidekick');
  if (sk) {
    addSidekickListeners(sk);
  } else {
    // wait for sidekick to be loaded
    document.addEventListener('sidekick-ready', () => {
    // sidekick now loaded
      addSidekickListeners(document.querySelector('aem-sidekick'));
    }, { once: true });
  }
}

(() => {
  const hasQE = new URL(window.location.href).searchParams.has('quick-edit');
  // eslint-disable-next-line import/no-cycle
  if (hasQE) import('../tools/quick-edit/quick-edit.js').then((mod) => mod.default());
})();

/**
 * Loads everything that happens a lot later,
 * without impacting the user experience.
 */
function loadDelayed() {
  // eslint-disable-next-line import/no-cycle
  window.setTimeout(() => import('./delayed.js'), 3000);
  // load anything that can be postponed to the latest here
}

export async function loadPage() {
  // Complete a FluffyJaws Okta login if returning with ?code, before auth gating.
  await handleRedirectCallback();
  enforceAuth();
  await loadEager(document);
  await loadLazy(document);
  loadDelayed();
}

loadPage();

(() => {
  const hasQE = new URL(window.location.href).searchParams.has('quick-edit');
  // eslint-disable-next-line import/no-cycle
  if (hasQE) import('../tools/quick-edit/quick-edit.js').then((mod) => mod.default());
})();
