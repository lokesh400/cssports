(function () {
  if (window.__csToastInitialized) return;
  window.__csToastInitialized = true;

  // Conditionally load popover polyfill only when native support is missing
  if (!Object.hasOwn(HTMLElement.prototype, 'popover')) {
    const polyfillScript = document.createElement('script');
    polyfillScript.src = 'https://unpkg.com/@oddbird/popover-polyfill@latest/dist/popover.min.js';
    polyfillScript.async = true;
    document.head?.appendChild(polyfillScript);
  }

  const TITLES = {
    success: 'Success',
    error: 'Action Needed',
    warning: 'Attention',
    info: 'Notice',
  };

  const ICONS = {
    success: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>',
    error: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>',
    warning: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg>',
    info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/></svg>',
  };

  const MAX_VISIBLE = 4;
  let queuedModalToasts = [];
  let supportsDisplayTransition;

  function canTransitionDisplay() {
    if (supportsDisplayTransition !== undefined) return supportsDisplayTransition;
    if (!window.CSS?.supports?.('transition-behavior', 'allow-discrete') || !document.body) {
      return false;
    }
    const probe = document.createElement('div');
    probe.style.cssText = 'transition: display 1s allow-discrete !important; display: block;';
    document.body.appendChild(probe);
    getComputedStyle(probe).display;
    probe.style.display = 'none';
    supportsDisplayTransition = getComputedStyle(probe).display === 'block';
    probe.remove();
    return supportsDisplayTransition;
  }

  function supportsTopLayerExit() {
    return window.CSS?.supports?.('overlay', 'auto') && canTransitionDisplay();
  }

  function ensureLiveRegions() {
    if (!document.body) return null;
    let label = document.getElementById('cs-toast-sr-label');
    let live = document.getElementById('cs-toast-live');
    if (!label) {
      label = document.createElement('p');
      label.id = 'cs-toast-sr-label';
      label.className = 'cs-visually-hidden';
      label.textContent = 'Screen reader notifications';
      document.body.appendChild(label);
    }
    if (!live) {
      live = document.createElement('div');
      live.id = 'cs-toast-live';
      live.className = 'cs-visually-hidden';
      live.setAttribute('aria-live', 'polite');
      live.setAttribute('aria-atomic', 'true');
      document.body.appendChild(live);
    }
    return live;
  }

  function ensureRegion() {
    if (!document.body) return null;
    let region = document.getElementById('cs-toast-region');
    if (!region) {
      region = document.createElement('div');
      region.id = 'cs-toast-region';
      region.setAttribute('popover', 'manual');
      region.setAttribute('role', 'region');
      region.setAttribute('aria-label', 'Notifications');
      document.body.appendChild(region);
    } else {
      if (!region.hasAttribute('popover')) region.setAttribute('popover', 'manual');
      if (!region.hasAttribute('role')) region.setAttribute('role', 'region');
      if (!region.hasAttribute('aria-label')) region.setAttribute('aria-label', 'Notifications');
    }
    ensureLiveRegions();
    return region;
  }

  function openRegion(region) {
    if (!region) return;
    try {
      if (typeof region.showPopover === 'function') {
        if (!region.matches(':popover-open')) {
          region.showPopover();
        }
        return;
      }
    } catch (_) {
      // Fallback below if popover API is unavailable or blocked
    }
    region.classList.add('is-open');
  }

  function closeRegionIfEmpty(region) {
    if (!region || region.children.length > 0) return;
    try {
      if (typeof region.hidePopover === 'function' && region.matches(':popover-open')) {
        region.hidePopover();
      }
    } catch (_) {
      // Ignore fallback
    }
    region.classList.remove('is-open');
  }

  function announceToast(text, hasAction) {
    const announcement = hasAction ? `${text} Actions available.` : text;
    if (typeof document.ariaNotify === 'function') {
      try {
        document.ariaNotify(announcement);
        return;
      } catch (_) {}
    }
    const live = ensureLiveRegions();
    if (!live) return;
    live.textContent = '';
    setTimeout(() => {
      live.textContent = announcement;
    }, 30);
  }

  function hasOpenModalDialog() {
    return Boolean(document.querySelector('dialog:modal'));
  }

  function dismissToast(toast, region, options = {}) {
    if (!toast || toast.dataset.dismissing === '1') return;
    toast.dataset.dismissing = '1';

    if (toast._clearTimer) toast._clearTimer();

    const wasFocused = toast.contains(document.activeElement);
    const priorFocus = toast._priorFocus;
    const nextToast = toast.nextElementSibling || toast.previousElementSibling;

    toast.classList.add('cs-toast-leaving');

    const finalize = () => {
      toast.remove();
      closeRegionIfEmpty(region);
      if (options.restoreFocus && wasFocused) {
        if (nextToast) {
          const nextClose = nextToast.querySelector('.cs-toast-close');
          nextClose?.focus();
        } else if (priorFocus && typeof priorFocus.focus === 'function' && document.contains(priorFocus)) {
          priorFocus.focus();
        }
      }
    };

    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion) {
      setTimeout(finalize, 110);
      return;
    }

    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      finalize();
    };
    toast.addEventListener('transitionend', done, { once: true });
    setTimeout(done, 320);
  }

  function createToastElement(opts, region) {
    const type = ['success', 'error', 'warning', 'info'].includes(opts.type) ? opts.type : 'info';
    const duration = typeof opts.duration === 'number'
      ? opts.duration
      : (type === 'error' ? 5200 : 3800);

    const toast = document.createElement('div');
    toast.className = 'cs-toast';
    toast.setAttribute('data-type', type);
    toast._priorFocus = document.activeElement;

    if (duration > 0) {
      toast.style.setProperty('--cs-toast-duration', `${duration}ms`);
    }

    const iconWrap = document.createElement('div');
    iconWrap.className = 'cs-toast-icon';
    iconWrap.innerHTML = ICONS[type];

    const body = document.createElement('div');
    body.className = 'cs-toast-body';

    const titleEl = document.createElement('div');
    titleEl.className = 'cs-toast-title';
    titleEl.textContent = opts.title || TITLES[type];
    body.appendChild(titleEl);

    const msgEl = document.createElement('div');
    msgEl.className = 'cs-toast-message';
    msgEl.textContent = String(opts.message || '');
    body.appendChild(msgEl);

    const hasAction = Boolean(opts.action && opts.action.label);
    if (hasAction) {
      const actionsWrap = document.createElement('div');
      actionsWrap.className = 'cs-toast-actions';
      let actionEl;
      if (opts.action.href) {
        actionEl = document.createElement('a');
        actionEl.href = opts.action.href;
      } else {
        actionEl = document.createElement('button');
        actionEl.type = 'button';
      }
      actionEl.className = 'cs-toast-action-btn';
      actionEl.textContent = opts.action.label;
      if (typeof opts.action.onClick === 'function') {
        actionEl.addEventListener('click', (e) => {
          opts.action.onClick(e);
          if (opts.action.dismissOnClick !== false) {
            dismissToast(toast, region, { restoreFocus: true });
          }
        });
      }
      actionsWrap.appendChild(actionEl);
      body.appendChild(actionsWrap);
    }

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'cs-toast-close';
    closeBtn.setAttribute('aria-label', 'Dismiss notification');
    closeBtn.innerHTML = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';
    closeBtn.addEventListener('click', () => {
      dismissToast(toast, region, { restoreFocus: true });
    });

    toast.appendChild(iconWrap);
    toast.appendChild(body);
    toast.appendChild(closeBtn);

    if (duration > 0) {
      const progress = document.createElement('div');
      progress.className = 'cs-toast-progress';
      const bar = document.createElement('div');
      bar.className = 'cs-toast-progress-bar';
      progress.appendChild(bar);
      toast.appendChild(progress);

      let remaining = duration;
      let startedAt = Date.now();
      let timerId = null;
      let isHovered = false;
      let isFocused = false;

      const schedule = () => {
        if (timerId || isHovered || isFocused) return;
        startedAt = Date.now();
        timerId = setTimeout(() => {
          // Guard against dismissing while focused
          if (toast.contains(document.activeElement)) {
            isFocused = true;
            timerId = null;
            return;
          }
          dismissToast(toast, region, { restoreFocus: false });
        }, Math.max(remaining, 0));
      };

      const pause = () => {
        if (timerId) {
          clearTimeout(timerId);
          timerId = null;
          remaining = Math.max(0, remaining - (Date.now() - startedAt));
        }
      };

      toast._clearTimer = () => {
        if (timerId) {
          clearTimeout(timerId);
          timerId = null;
        }
      };

      toast.addEventListener('mouseenter', () => {
        isHovered = true;
        pause();
      });
      toast.addEventListener('mouseleave', () => {
        isHovered = false;
        schedule();
      });
      toast.addEventListener('focusin', () => {
        isFocused = true;
        pause();
      });
      toast.addEventListener('focusout', (e) => {
        if (!toast.contains(e.relatedTarget)) {
          isFocused = false;
          schedule();
        }
      });

      schedule();
    }

    return { toast, announcement: `${titleEl.textContent}: ${msgEl.textContent}`, hasAction };
  }

  window.showToast = function (messageOrOptions, type = 'success', extraOptions = {}) {
    const opts = typeof messageOrOptions === 'object' && messageOrOptions !== null
      ? { ...messageOrOptions }
      : { message: messageOrOptions, type, ...extraOptions };

    if (!opts.message) return null;

    if (!document.body) {
      document.addEventListener('DOMContentLoaded', () => window.showToast(opts), { once: true });
      return null;
    }

    if (hasOpenModalDialog()) {
      queuedModalToasts.push(opts);
      return null;
    }

    const region = ensureRegion();
    if (!region) return null;

    while (region.children.length >= MAX_VISIBLE) {
      const oldest = region.firstElementChild;
      if (oldest) oldest.remove();
    }

    const { toast, announcement, hasAction } = createToastElement(opts, region);
    region.appendChild(toast);
    openRegion(region);
    announceToast(announcement, hasAction);
    return toast;
  };

  window.csToast = {
    show: (opts) => window.showToast(opts),
    success: (message, opts = {}) => window.showToast(message, 'success', opts),
    error: (message, opts = {}) => window.showToast(message, 'error', opts),
    warning: (message, opts = {}) => window.showToast(message, 'warning', opts),
    info: (message, opts = {}) => window.showToast(message, 'info', opts),
  };

  function flushModalToastQueue() {
    if (!hasOpenModalDialog() && queuedModalToasts.length > 0) {
      const pending = queuedModalToasts.splice(0);
      pending.forEach((opts) => window.showToast(opts));
    }
  }

  // Native <dialog> Confirmation Modal
  let activeConfirmResolve = null;

  function ensureConfirmDialog() {
    let dialog = document.getElementById('cs-confirm-dialog');
    if (dialog) return dialog;

    dialog = document.createElement('dialog');
    dialog.id = 'cs-confirm-dialog';
    dialog.className = 'cs-confirm-dialog';
    dialog.setAttribute('closedby', 'any');
    dialog.setAttribute('aria-labelledby', 'cs-confirm-title');
    dialog.setAttribute('aria-describedby', 'cs-confirm-desc');

    dialog.innerHTML = `
      <form method="dialog" class="cs-confirm-inner">
        <div class="cs-confirm-header">
          <div class="cs-confirm-badge" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
              <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/>
              <path d="M12 9v4"/>
              <path d="M12 17h.01"/>
            </svg>
          </div>
          <h1 id="cs-confirm-title" class="cs-confirm-title">Confirm Action</h1>
        </div>
        <p id="cs-confirm-desc" class="cs-confirm-desc"></p>
        <div class="cs-confirm-actions">
          <button type="submit" value="cancel" class="cs-confirm-btn cs-confirm-btn-cancel" autofocus>Cancel</button>
          <button type="submit" value="confirm" class="cs-confirm-btn cs-confirm-btn-danger">Confirm</button>
        </div>
      </form>
    `;

    document.body.appendChild(dialog);

    async function closeTopLayerDialog(el) {
      if (!supportsTopLayerExit()) {
        el.setAttribute('data-closing', '');
        const animations = el.getAnimations ? el.getAnimations({ subtree: true }) : [];
        if (animations.length > 0) {
          await Promise.race([
            Promise.allSettled(animations.map((a) => a.finished)),
            new Promise((r) => setTimeout(r, 400)),
          ]);
        }
        if (!el.hasAttribute('data-closing')) return;
        el.removeAttribute('data-closing');
      }
      el.close();
    }

    dialog.addEventListener('cancel', (event) => {
      event.preventDefault();
      dialog.returnValue = 'cancel';
      closeTopLayerDialog(dialog);
    });

    // Click-outside fallback when closedby isn't natively supported
    if (!('closedBy' in HTMLDialogElement.prototype)) {
      const outside = (e) => {
        const r = dialog.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      let pressedOutside = false;
      dialog.addEventListener('pointerdown', (e) => {
        pressedOutside = outside(e);
      });
      dialog.addEventListener('pointerup', (e) => {
        if (pressedOutside && outside(e)) {
          dialog.returnValue = 'cancel';
          closeTopLayerDialog(dialog);
        }
      });
    }

    dialog.addEventListener('close', () => {
      const confirmed = dialog.returnValue === 'confirm';
      dialog.returnValue = '';
      if (activeConfirmResolve) {
        const resolve = activeConfirmResolve;
        activeConfirmResolve = null;
        resolve(confirmed);
      }
      flushModalToastQueue();
    });

    return dialog;
  }

  window.showConfirm = function (options = {}) {
    const opts = typeof options === 'string' ? { message: options } : options;
    return new Promise((resolve) => {
      if (!document.body) {
        resolve(false);
        return;
      }
      const dialog = ensureConfirmDialog();
      dialog.setAttribute('data-variant', opts.variant || 'danger');
      dialog.querySelector('#cs-confirm-title').textContent = opts.title || 'Confirm Action';
      dialog.querySelector('#cs-confirm-desc').textContent = opts.message || 'Are you sure you want to continue?';
      dialog.querySelector('.cs-confirm-btn-cancel').textContent = opts.cancelText || 'Cancel';
      dialog.querySelector('.cs-confirm-btn-danger').textContent = opts.confirmText || 'Confirm';

      if (activeConfirmResolve) {
        activeConfirmResolve(false);
      }
      activeConfirmResolve = resolve;
      dialog.returnValue = '';
      dialog.showModal();
    });
  };

  function hydrateServerFlashes() {
    ensureRegion();

    const flashNode = document.getElementById('cs-flash-data');
    if (flashNode) {
      try {
        const data = JSON.parse(flashNode.textContent || '{}');
        const emitList = (arr, type) => {
          if (!Array.isArray(arr)) return;
          arr.forEach((msg) => {
            if (msg && String(msg).trim()) {
              window.showToast(String(msg).trim(), type);
            }
          });
        };
        emitList(data.success, 'success');
        emitList(data.error, 'error');
        emitList(data.warning, 'warning');
        emitList(data.info, 'info');
      } catch (_) {}
      flashNode.remove();
    }

    // Bind declarative confirm forms (data-confirm="...")
    document.addEventListener('submit', async (e) => {
      const form = e.target;
      if (!(form instanceof HTMLFormElement)) return;
      const confirmMsg = form.dataset.confirm;
      if (!confirmMsg || form.dataset.confirmed === 'true') return;

      e.preventDefault();
      const confirmed = await window.showConfirm({
        title: form.dataset.confirmTitle || 'Confirm Deletion',
        message: confirmMsg,
        confirmText: form.dataset.confirmButton || 'Delete',
        cancelText: 'Cancel',
        variant: form.dataset.confirmVariant || 'danger',
      });
      if (confirmed) {
        form.dataset.confirmed = 'true';
        form.submit();
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', hydrateServerFlashes);
  } else {
    hydrateServerFlashes();
  }
})();
