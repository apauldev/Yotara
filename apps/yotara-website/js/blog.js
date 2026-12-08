function getHashSlug() {
  if (!window.location.hash) return '';
  const raw = window.location.hash.slice(1);
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

function redirectLegacyHash() {
  const slug = getHashSlug();
  if (!slug) return false;

  const container = document.getElementById('blog-container');
  if (!container) return false;

  const card = container.querySelector(`[data-slug="${CSS.escape(slug)}"]`);
  if (!card) return false;

  window.location.replace(`/blog/${encodeURIComponent(slug)}`);
  return true;
}

function bindShareLinks() {
  document.querySelectorAll('.blog-share-link').forEach((btn) => {
    let resetTimer = null;
    btn.addEventListener('click', () => {
      const url = btn.dataset.url || window.location.href;
      const label = btn.querySelector('span:last-child');
      const showFeedback = (text) => {
        if (!label) return;
        label.textContent = text;
        clearTimeout(resetTimer);
        resetTimer = setTimeout(() => {
          label.textContent = 'Copy link';
        }, 1500);
      };
      if (!navigator.clipboard?.writeText) {
        showFeedback('Copy unavailable');
        return;
      }
      navigator.clipboard
        .writeText(url)
        .then(() => showFeedback('Link copied'))
        .catch(() => showFeedback('Copy failed'));
    });
  });
}

function initBlog() {
  if (redirectLegacyHash()) return;
  bindShareLinks();
}

window.addEventListener('hashchange', redirectLegacyHash);
document.addEventListener('DOMContentLoaded', initBlog);
