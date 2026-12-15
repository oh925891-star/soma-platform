/**
 * Independent Frosted Glass Feedback Bar Module
 * - Designed for 1:1 reuse between web center camera bottom bar and Meta Ray-Ban Display 600x600 card.
 * - WCAG 1.4.1 compliant: never relies on color alone (always pairs iconography + semantic kicker + cue).
 * - Centralized debounced aria-live="polite" announcer to prevent 30fps screen-reader spam.
 */

const ICONS = {
  guide: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2.2" fill="currentColor" stroke="none"/></svg>`,
  good: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5 9.8 17.3 19 8"/></svg>`,
  fault: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 7l10 10M17 7 7 17"/></svg>`,
};

export function createFeedbackBar(containerEl, options = {}) {
  if (!containerEl) throw new Error('createFeedbackBar requires a container element');
  const variant = options.variant || 'studio';
  const announceDelayMs = options.announceDelayMs ?? 380;

  containerEl.innerHTML = '';

  const bar = document.createElement('div');
  bar.className = `fb-bar fb-variant-${variant}`;
  bar.dataset.state = 'guide';

  const iconEl = document.createElement('div');
  iconEl.className = 'fb-icon';
  iconEl.innerHTML = ICONS.guide;

  const copyEl = document.createElement('div');
  copyEl.className = 'fb-copy';

  const kickerEl = document.createElement('div');
  kickerEl.className = 'fb-kicker';

  const cueEl = document.createElement('div');
  cueEl.className = 'fb-cue';

  copyEl.append(kickerEl, cueEl);
  bar.append(iconEl, copyEl);

  const liveEl = document.createElement('p');
  liveEl.className = 'visually-hidden';
  liveEl.setAttribute('aria-live', 'polite');
  liveEl.setAttribute('aria-atomic', 'true');

  containerEl.append(bar, liveEl);

  let lastSignature = '';
  let announceTimer = null;

  function update({ state = 'guide', kicker = '', cue = '' } = {}) {
    const safeState = state === 'good' || state === 'fault' ? state : 'guide';
    const sig = `${safeState}|${kicker}|${cue}`;
    if (sig === lastSignature) return;
    lastSignature = sig;

    bar.dataset.state = safeState;
    iconEl.innerHTML = ICONS[safeState];
    kickerEl.textContent = kicker;
    cueEl.textContent = cue;

    // Trigger subtle opt-in entrance pulse on meaningful state change
    bar.classList.remove('is-entering');
    void bar.offsetWidth;
    bar.classList.add('is-entering');

    // Debounced live-region update
    if (announceTimer) clearTimeout(announceTimer);
    announceTimer = setTimeout(() => {
      liveEl.textContent = kicker ? `${kicker}. ${cue}` : cue;
    }, announceDelayMs);
  }

  function destroy() {
    if (announceTimer) clearTimeout(announceTimer);
    containerEl.innerHTML = '';
  }

  return { update, destroy, element: bar };
}
