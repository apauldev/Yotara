document.addEventListener('DOMContentLoaded', () => {
  const searchRoot = document.querySelector('[data-help-search]');
  if (!searchRoot) return;
  const input = searchRoot.querySelector('[data-help-search-input]');
  const resultsEl = searchRoot.querySelector('[data-help-search-results]');
  if (!input || !resultsEl) return;

  let indexPromise = null;
  let results = [];
  let activeIndex = -1;
  let searchToken = 0;

  function loadIndex() {
    if (indexPromise) return indexPromise;
    indexPromise = (async () => {
      if (!window.MiniSearch) {
        throw new Error('Search library unavailable');
      }
      const response = await fetch('/help/search-index.json');
      if (!response.ok) {
        throw new Error(`Search index request failed (${response.status})`);
      }
      const data = await response.json();
      const miniSearch = new window.MiniSearch({
        idField: 'slug',
        fields: ['title', 'description', 'headings', 'text'],
        storeFields: ['path', 'title', 'categoryTitle', 'description'],
        searchOptions: {
          boost: { title: 3, description: 2, headings: 1.5 },
          prefix: true,
          fuzzy: 0.2,
        },
      });
      miniSearch.addAll(data.pages);
      return miniSearch;
    })().catch((error) => {
      indexPromise = null;
      throw error;
    });
    return indexPromise;
  }

  function optionId(i) {
    return `help-search-option-${i}`;
  }

  function closeResults() {
    activeIndex = -1;
    results = [];
    resultsEl.hidden = true;
    resultsEl.textContent = '';
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
  }

  function setActive(nextIndex) {
    activeIndex = nextIndex;
    resultsEl.querySelectorAll('[role="option"]').forEach((item, idx) => {
      const active = idx === activeIndex;
      item.classList.toggle('help-search-result-active', active);
      item.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    if (activeIndex >= 0) {
      input.setAttribute('aria-activedescendant', optionId(activeIndex));
    } else {
      input.removeAttribute('aria-activedescendant');
    }
  }

  function renderMessage(text) {
    results = [];
    resultsEl.textContent = '';
    const li = document.createElement('li');
    li.className = 'help-search-empty';
    li.setAttribute('role', 'presentation');
    li.textContent = text;
    resultsEl.appendChild(li);
    resultsEl.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    setActive(-1);
  }

  function renderResults(matches) {
    results = matches;
    resultsEl.textContent = '';
    if (matches.length === 0) {
      renderMessage(`No guides match "${input.value.trim()}".`);
      return;
    }
    resultsEl.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    matches.forEach((match, i) => {
      const li = document.createElement('li');
      li.className = 'help-search-result';
      li.setAttribute('role', 'presentation');

      const link = document.createElement('a');
      link.id = optionId(i);
      link.className = 'help-search-result-link';
      link.href = match.path;
      link.setAttribute('role', 'option');
      link.setAttribute('aria-selected', 'false');

      const title = document.createElement('span');
      title.className = 'help-search-result-title';
      title.textContent = match.title;

      const category = document.createElement('span');
      category.className = 'help-search-result-category';
      category.textContent = match.categoryTitle || '';

      const desc = document.createElement('span');
      desc.className = 'help-search-result-desc';
      desc.textContent = match.description || '';

      link.append(title, category, desc);
      li.appendChild(link);
      resultsEl.appendChild(li);
    });
    setActive(-1);
  }

  async function runSearch() {
    const query = input.value.trim();
    const token = ++searchToken;
    if (!query) {
      closeResults();
      return;
    }
    try {
      const miniSearch = await loadIndex();
      if (token !== searchToken) return;
      renderResults(miniSearch.search(query).slice(0, 8));
    } catch (error) {
      if (token !== searchToken) return;
      renderMessage('Search is unavailable right now.');
    }
  }

  input.addEventListener('input', () => {
    runSearch();
  });

  input.addEventListener('focus', () => {
    if (input.value.trim()) runSearch();
  });

  input.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      closeResults();
      return;
    }
    if (resultsEl.hidden || results.length === 0) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActive((activeIndex + 1) % results.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive(activeIndex <= 0 ? results.length - 1 : activeIndex - 1);
    } else if (event.key === 'Enter' && activeIndex >= 0) {
      event.preventDefault();
      const target = resultsEl.querySelectorAll('a[role="option"]')[activeIndex];
      if (target) window.location.assign(target.getAttribute('href'));
    }
  });

  document.addEventListener('click', (event) => {
    if (!searchRoot.contains(event.target)) closeResults();
  });
});
