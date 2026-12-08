document.addEventListener('DOMContentLoaded', () => {
  const yearEl = document.querySelector('.copyright-year');
  if (yearEl) yearEl.textContent = new Date().getFullYear();

  const menuBtn = document.querySelector('.mobile-menu-btn');
  const navLinks = document.querySelector('.nav-links');
  const navWrapper = document.querySelector('.nav-wrapper');
  const nav = document.querySelector('nav');
  const menuIcon = menuBtn?.querySelector('.material-symbols-outlined');

  // Mobile overlay classes applied when menu opens
  const OVERLAY_CLASSES = [
    'flex',
    'flex-col',
    'absolute',
    'left-0',
    'top-full',
    'w-full',
    'bg-surface',
    'p-8',
    'shadow-lg',
    'mt-2',
    'rounded-2xl',
    'border',
    'border-outline-variant/20',
    'z-50',
  ];

  if (menuBtn && navLinks && navWrapper) {
    // Clone the desktop CTA into mobile nav
    // Use [class*="btn-primary"] because the element always has class "hidden"
    const desktopCta = document.querySelector('[class*="btn-primary"][href*="beta"]');
    const mobileCta = navLinks.querySelector('.btn-primary-mobile');

    if (desktopCta && !mobileCta) {
      const clone = desktopCta.cloneNode(true);
      clone.classList.remove('hidden', 'md:inline-block');
      clone.classList.add(
        'btn-primary-mobile',
        'md:hidden',
        'block',
        'w-full',
        'text-center',
        'mt-6',
        'py-3',
        'px-6',
        'rounded-2xl',
        'font-medium',
        'tracking-wide',
      );
      clone.href = desktopCta.href;
      navLinks.appendChild(clone);
    }

    function openMenu() {
      navLinks.classList.remove('hidden');
      navLinks.classList.add('open', ...OVERLAY_CLASSES);
      menuBtn.setAttribute('aria-expanded', 'true');
      if (menuIcon) menuIcon.textContent = 'close';
      document.body.style.overflow = 'hidden';
    }

    function closeMenu() {
      navLinks.classList.remove('open', ...OVERLAY_CLASSES);
      navLinks.classList.add('hidden');
      menuBtn.setAttribute('aria-expanded', 'false');
      if (menuIcon) menuIcon.textContent = 'menu';
      document.body.style.overflow = '';
    }

    menuBtn.addEventListener('click', () => {
      if (navLinks.classList.contains('open')) {
        closeMenu();
      } else {
        openMenu();
      }
    });

    // Close mobile menu when a nav link is tapped
    navLinks.querySelectorAll('a').forEach((link) => {
      link.addEventListener('click', () => {
        if (window.innerWidth < 768 && navLinks.classList.contains('open')) {
          closeMenu();
        }
      });
    });

    // Close on backdrop tap
    document.addEventListener('click', (e) => {
      if (window.innerWidth >= 768) return;
      if (!navLinks.classList.contains('open')) return;
      if (nav.contains(e.target)) return;
      closeMenu();
    });

    const handleResize = () => {
      if (window.innerWidth >= 768) {
        navLinks.classList.remove('open', ...OVERLAY_CLASSES);
        navLinks.classList.add('flex');
        menuBtn.setAttribute('aria-expanded', 'false');
        if (menuIcon) menuIcon.textContent = 'menu';
        document.body.style.overflow = '';
      } else if (!navLinks.classList.contains('open')) {
        navLinks.classList.add('hidden');
      }
    };

    handleResize();
    window.addEventListener('resize', handleResize);
  }

  let lastScroll = 0;
  let scrollTimeout;

  if (nav) {
    window.addEventListener('scroll', () => {
      const currentScroll = window.pageYOffset;

      if (currentScroll <= 50) {
        nav.classList.remove('nav-hidden');
        nav.classList.add('nav-visible');
        return;
      }

      clearTimeout(scrollTimeout);
      scrollTimeout = setTimeout(() => {
        if (currentScroll > lastScroll && currentScroll > 100) {
          nav.classList.add('nav-hidden');
          nav.classList.remove('nav-visible');
        } else {
          nav.classList.remove('nav-hidden');
          nav.classList.add('nav-visible');
        }
        lastScroll = currentScroll;
      }, 50);
    });
  }

  const prefersReducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const revealTargets = document.querySelectorAll(
    '.animate-in, .animate-in-left, .animate-in-right',
  );
  const staggerContainers = document.querySelectorAll('.stagger-container');

  if ('IntersectionObserver' in window && !prefersReducedMotion) {
    const isInViewport = (el) => el.getBoundingClientRect().top < window.innerHeight;

    revealTargets.forEach((el) => {
      if (isInViewport(el)) el.classList.add('visible');
    });
    staggerContainers.forEach((el) => {
      if (isInViewport(el)) {
        el.querySelectorAll('.stagger-item').forEach((item) => item.classList.add('visible'));
      }
    });

    document.documentElement.classList.add('js-reveal');

    const observerOptions = {
      threshold: 0.1,
      rootMargin: '0px 0px -50px 0px',
    };

    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add('visible');
          observer.unobserve(entry.target);
        }
      });
    }, observerOptions);

    revealTargets.forEach((el) => {
      if (!el.classList.contains('visible')) observer.observe(el);
    });

    const staggerObserver = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          const items = entry.target.querySelectorAll('.stagger-item:not(.visible)');
          items.forEach((item, i) => {
            setTimeout(() => {
              item.classList.add('visible');
            }, i * 100);
          });
          staggerObserver.unobserve(entry.target);
        }
      });
    }, observerOptions);

    staggerContainers.forEach((el) => {
      if (el.querySelector('.stagger-item:not(.visible)')) {
        staggerObserver.observe(el);
      }
    });

    document.querySelectorAll('.hero-fade-in').forEach((el) => {
      observer.observe(el);
    });
  } else {
    revealTargets.forEach((el) => el.classList.add('visible'));
    document.querySelectorAll('.stagger-item').forEach((el) => el.classList.add('visible'));
  }

  // GitHub star count (tab-scoped cache only, no cookies or localStorage)
  const starEl = document.querySelector('.github-star-count');
  if (starEl) {
    const cached = sessionStorage.getItem('gh-stars');
    if (cached) {
      starEl.textContent = cached;
      starEl.classList.remove('hidden');
    } else {
      fetch('/api/stars')
        .then((r) => r.json())
        .then((data) => {
          if (data.stargazers_count != null) {
            const text = data.stargazers_count.toLocaleString();
            sessionStorage.setItem('gh-stars', text);
            starEl.textContent = text;
            starEl.classList.remove('hidden');
          }
        })
        .catch(() => {});
    }
  }

  // Copy buttons on install.html with real clipboard status and manual-select fallback
  document.querySelectorAll('[data-copy-btn]').forEach((btn) => {
    const defaultLabel = btn.getAttribute('aria-label') || 'Copy to clipboard';
    let resetTimer = null;

    const showStatus = (iconName, label) => {
      const icon = btn.querySelector('.material-symbols-outlined');
      if (icon) icon.textContent = iconName;
      btn.setAttribute('aria-label', label);
      clearTimeout(resetTimer);
      resetTimer = setTimeout(() => {
        if (icon) icon.textContent = 'content_copy';
        btn.setAttribute('aria-label', defaultLabel);
      }, 1800);
    };

    const selectFallback = () => {
      const targetEl = btn.dataset.copyTarget
        ? document.getElementById(btn.dataset.copyTarget)
        : btn.closest('.rounded-2xl')?.querySelector('pre');
      if (targetEl && window.getSelection) {
        const range = document.createRange();
        range.selectNodeContents(targetEl);
        const sel = window.getSelection();
        sel?.removeAllRanges();
        sel?.addRange(range);
      }
      showStatus('close', 'Copy failed — select manually');
    };

    btn.addEventListener('click', () => {
      const targetEl = btn.dataset.copyTarget
        ? document.getElementById(btn.dataset.copyTarget)
        : null;
      const text = targetEl ? targetEl.innerText : btn.dataset.copyText || '';
      if (!navigator.clipboard?.writeText || !text) {
        selectFallback();
        return;
      }
      navigator.clipboard
        .writeText(text)
        .then(() => showStatus('check', 'Copied'))
        .catch(() => selectFallback());
    });
  });

  // Interactive 9-theme live preview on features.html
  const themePreview = document.getElementById('theme-preview-window');
  const themeSwatches = document.querySelectorAll('[data-theme-swatch]');
  if (themePreview && themeSwatches.length > 0) {
    const themeLabel = document.getElementById('theme-preview-name');
    const applyThemePreview = (card) => {
      themeSwatches.forEach((el) => {
        el.classList.remove('is-active');
        el.setAttribute('aria-pressed', 'false');
      });
      card.classList.add('is-active');
      card.setAttribute('aria-pressed', 'true');
      themePreview.style.setProperty('--tp-bg', card.dataset.bg || '#fcf9f0');
      themePreview.style.setProperty('--tp-surface', card.dataset.surface || '#ece7dd');
      themePreview.style.setProperty('--tp-primary', card.dataset.primary || '#0d2a1d');
      themePreview.style.setProperty('--tp-accent', card.dataset.accent || '#1d533b');
      themePreview.style.setProperty('--tp-chip', card.dataset.chip || '#dff0e7');
      themePreview.style.setProperty('--tp-text', card.dataset.text || '#1c1c17');
      themePreview.style.setProperty('--tp-muted', card.dataset.muted || '#5d5952');
      if (themeLabel) themeLabel.textContent = card.dataset.name || 'Light Forest';
    };
    themeSwatches.forEach((card) => {
      card.addEventListener('click', () => applyThemePreview(card));
    });
  }

  // Interactive capture-bar sandbox on features.html
  const captureInput = document.getElementById('capture-sandbox-input');
  const captureResult = document.getElementById('capture-sandbox-result');
  if (captureInput && captureResult) {
    const parsePreview = (raw) => {
      let text = raw.trim();
      const chips = [];

      const prioMatch = text.match(/(?:^|\s)!(high|med|medium|low|h|m|l)\b/i);
      if (prioMatch) {
        const val = prioMatch[1].toLowerCase();
        const label =
          val === 'h' || val === 'high'
            ? 'High priority'
            : val === 'm' || val === 'med' || val === 'medium'
              ? 'Medium priority'
              : 'Low priority';
        chips.push({ cls: 'capture-token-priority', text: label });
        text = text.replace(prioMatch[0], ' ');
      }

      const projMatch = text.match(/(?:^|\s)@([\w-]+)/);
      if (projMatch) {
        chips.push({ cls: 'capture-token-project', text: `Project: ${projMatch[1]}` });
        text = text.replace(projMatch[0], ' ');
      }

      for (const m of [...text.matchAll(/(?:^|\s)#([\w-]+)/g)]) {
        chips.push({ cls: 'capture-token-label', text: `#${m[1]}` });
        text = text.replace(m[0], ' ');
      }

      const dateMatch = text.match(
        /\b(today|tomorrow|next\s+(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)|(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)|in\s+\d+\s+days?)(?:\s+at\s+\d{1,2}(?::\d{2})?\s*(?:am|pm)|(?:\s+at\s+(?:noon|midnight)))?/i,
      );
      if (dateMatch) {
        chips.push({ cls: 'capture-token-date', text: `Due: ${dateMatch[0].trim()}` });
        text = text.replace(dateMatch[0], ' ');
      }

      const cleanTitle = text.replace(/\s+/g, ' ').trim();
      if (!cleanTitle && chips.length === 0) {
        captureResult.innerHTML =
          '<span class="text-sm text-on-surface-variant">Type a task above to see how Yotara reads it.</span>';
        return;
      }

      const titleEl = document.createElement('div');
      titleEl.className = 'font-semibold text-on-surface mb-2';
      titleEl.textContent = cleanTitle || '(task title)';

      const row = document.createElement('div');
      row.className = 'flex flex-wrap gap-2';
      if (chips.length === 0) {
        const inbox = document.createElement('span');
        inbox.className = 'capture-token-badge capture-token-date';
        inbox.textContent = 'Lands in Inbox (unfiled)';
        row.appendChild(inbox);
      } else {
        for (const c of chips) {
          const span = document.createElement('span');
          span.className = `capture-token-badge ${c.cls}`;
          span.textContent = c.text;
          row.appendChild(span);
        }
      }

      captureResult.replaceChildren(titleEl, row);
    };

    captureInput.addEventListener('input', () => parsePreview(captureInput.value));
    document.querySelectorAll('[data-capture-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        captureInput.value = btn.dataset.capturePreset || '';
        parsePreview(captureInput.value);
      });
    });
    parsePreview(captureInput.value);
  }
});
