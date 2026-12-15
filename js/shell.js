const NAV_ITEMS = [
  { id: 'home', label: '홈', href: 'index.html' },
  { id: 'workout', label: '운동', href: 'workout.html' },
  { id: 'meals', label: '식사', href: 'meals.html' },
  { id: 'history', label: '기록', href: 'history.html' },
];

export function renderShell({ activeNav = 'home', pageTitle = 'SOMA.', attribution = 'SOMA. 통합 자세·근육·식단 플랫폼', overlayHero = false } = {}) {
  if (pageTitle) document.title = pageTitle;
  document.body.classList.toggle('has-hero-overlay', Boolean(overlayHero));

  const headerHost = document.getElementById('baro-header-host');
  if (headerHost) {
    const navHtml = NAV_ITEMS.map((item) => {
      const current = item.id === activeNav ? ' aria-current="page"' : '';
      return `<a class="baro-nav-link" href="${item.href}"${current}>${item.label}</a>`;
    }).join('');
    const profileCurrent = activeNav === 'profile' ? ' aria-current="page"' : '';
    headerHost.innerHTML = `
      <header class="baro-header">
        <div class="baro-header-inner">
          <div class="baro-header-left">
            <a class="baro-brand" href="index.html" aria-label="SOMA 홈">SOMA<span class="baro-brand-dot" aria-hidden="true">.</span></a>
          </div>
          <div class="baro-nav-cluster spatial-glass">
            <nav class="baro-nav" aria-label="주요 메뉴">${navHtml}</nav>
            <span class="baro-nav-sep" aria-hidden="true"></span>
            <a class="baro-profile-link" href="profile.html"${profileCurrent}>프로필</a>
          </div>
        </div>
      </header>
    `;

    if (!overlayHero) {
      const headerEl = headerHost.querySelector('.baro-header');
      const syncScroll = () => {
        if (headerEl) headerEl.classList.toggle('is-scrolled', window.scrollY > 16);
      };
      syncScroll();
      window.addEventListener('scroll', syncScroll, { passive: true });
    }
  }

  const footerHost = document.getElementById('baro-footer-host');
  if (footerHost) {
    footerHost.innerHTML = `
      <footer class="baro-footer">
        <div class="baro-footer-inner">
          <span id="footer-brand" class="baro-footer-brand">SOMA<span class="baro-brand-dot">.</span></span>
          <span id="footer-attribution" class="baro-footer-attribution"></span>
        </div>
      </footer>
    `;
    setFooterAttribution(attribution);
  }
}

export function setFooterAttribution(text) {
  const el = document.getElementById('footer-attribution');
  if (el) el.textContent = text || '';
}

export function initDialogs(root = document) {
  const dialogs = root.querySelectorAll('dialog');

  for (const dialog of dialogs) {
    if (dialog.dataset.baroDialogInit === '1') continue;
    dialog.dataset.baroDialogInit = '1';

    let downOutside = null;

    dialog.addEventListener('close', () => {
      dialog.returnValue = '';
      downOutside = null;
    });

    if (dialog.getAttribute('closedby') === 'any') {
      const isOutside = (e) => {
        const r = dialog.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      dialog.addEventListener('pointerdown', (e) => {
        downOutside = e.target === dialog && isOutside(e);
      });
      dialog.addEventListener('click', (e) => {
        const wasOutside = downOutside;
        downOutside = null;
        if (!dialog.open || e.target !== dialog) return;
        if (wasOutside === false) return;
        if (e.detail === 0 && e.clientX === 0 && e.clientY === 0) return;
        if (isOutside(e)) {
          dialog.close('backdrop');
        }
      });
    }
  }
}

let announcerEl = null;
let announceTimer = null;
let announcedField = null;

function ensureAnnouncer() {
  if (announcerEl) return announcerEl;
  announcerEl = document.createElement('div');
  announcerEl.setAttribute('aria-live', 'polite');
  announcerEl.className = 'visually-hidden';
  document.body.appendChild(announcerEl);
  return announcerEl;
}

export function initAccessibleForms(root = document) {
  const announcer = ensureAnnouncer();
  const supportsUserInvalid = typeof CSS !== 'undefined' && CSS.supports?.('selector(:user-invalid)');
  const dirtyState = new WeakMap();
  const flagged = new WeakSet();
  const announced = new WeakSet();

  const linkError = (el, shown) => {
    const errorId = el.dataset?.error;
    if (!errorId) return;
    const ids = (el.getAttribute('aria-describedby') || '')
      .split(/\s+/)
      .filter((id) => id && id !== errorId);
    if (shown) ids.push(errorId);
    if (ids.length) el.setAttribute('aria-describedby', ids.join(' '));
    else el.removeAttribute('aria-describedby');
  };

  const announceError = (el) => {
    const errorEl = el.dataset?.error ? document.getElementById(el.dataset.error) : null;
    if (!errorEl) return;
    const label = el.labels?.[0]?.textContent?.trim() ? `${el.labels[0].textContent.trim()}: ` : '';
    clearTimeout(announceTimer);
    announcer.textContent = '';
    announcedField = el;
    announceTimer = setTimeout(() => {
      announcer.textContent = label + errorEl.textContent.replace(/\s+/g, ' ').trim();
    }, 450);
  };

  const syncAria = (el, allowAnnounce = false) => {
    if (!el?.matches?.('input, select, textarea')) return;
    const invalid = supportsUserInvalid
      ? el.matches(':user-invalid') || !el.validity.valid && el.classList.contains('user-invalid-fallback')
      : el.classList.contains('user-invalid-fallback');

    if (invalid) {
      if (allowAnnounce && !announced.has(el)) {
        announceError(el);
        announced.add(el);
      }
      el.setAttribute('aria-invalid', 'true');
      linkError(el, true);
      flagged.add(el);
    } else if (flagged.has(el) || el.getAttribute('aria-invalid') !== 'true') {
      el.setAttribute('aria-invalid', 'false');
      linkError(el, false);
      flagged.delete(el);
      announced.delete(el);
      if (announcedField === el) {
        clearTimeout(announceTimer);
        announcer.textContent = '';
      }
    }
  };

  root.querySelectorAll('input, select, textarea').forEach((el) => {
    if (!el.hasAttribute('aria-invalid')) el.setAttribute('aria-invalid', 'false');
  });

  const handleFallback = (event) => {
    if (supportsUserInvalid) return;
    const el = event.target;
    if (!el?.checkValidity) return;
    if (event.type === 'invalid') {
      dirtyState.set(el, { hasInteracted: true, hasBlurred: true });
      el.classList.toggle('user-invalid-fallback', !el.validity.valid);
      return;
    }
    const st = dirtyState.get(el) || { hasInteracted: false, hasBlurred: false };
    if (event.type === 'input' || event.type === 'change') {
      st.hasInteracted = true;
      dirtyState.set(el, st);
      if (st.hasBlurred) el.classList.toggle('user-invalid-fallback', !el.validity.valid);
    } else if (event.type === 'blur') {
      st.hasBlurred = true;
      dirtyState.set(el, st);
      if (st.hasInteracted) el.classList.toggle('user-invalid-fallback', !el.validity.valid);
    }
  };

  root.addEventListener('blur', (e) => {
    handleFallback(e);
    syncAria(e.target, true);
  }, true);

  root.addEventListener('input', (e) => {
    handleFallback(e);
    if (e.target?.hasAttribute?.('aria-invalid')) syncAria(e.target, false);
  });

  root.addEventListener('change', (e) => {
    handleFallback(e);
    syncAria(e.target, true);
  }, true);

  root.addEventListener('invalid', (e) => {
    handleFallback(e);
    announced.add(e.target);
    syncAria(e.target, false);
  }, true);
}

let toastTimer = null;
export function showToast(message, tone = 'info') {
  let el = document.getElementById('baro-global-toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'baro-global-toast';
    el.className = 'baro-toast';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    document.body.appendChild(el);
  }
  clearTimeout(toastTimer);
  el.textContent = message;
  el.dataset.tone = tone;
  el.hidden = false;
  toastTimer = setTimeout(() => {
    el.hidden = true;
  }, 3600);
}
