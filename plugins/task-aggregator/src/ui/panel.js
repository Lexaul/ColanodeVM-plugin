(function () {
  'use strict';

  var STRINGS = {
    en: {
      title: 'Task Aggregator',
      readOnly: 'Read-Only',
      refresh: 'Refresh',
      copy: 'Copy MD',
      copied: 'Copied!',
      open: 'Open',
      done: 'Done',
      all: 'All',
      pages: 'Pages',
      allSpaces: 'All accessible Spaces',
      currentPage: 'Current page only',
      searchPlaceholder: 'Filter tasks by keyword or page...',
      loading: 'Scanning accessible notes for tasks...',
      emptyNoTasks: 'No checklist tasks ([ ] / [x]) found in this scope.',
      emptyFilter: 'No tasks match the current filter.',
      loadError: 'Failed to load tasks.',
      retry: 'Retry',
      footerSummary: 'Showing {shown} of {total} tasks across {pages} scanned pages',
    },
    'zh-TW': {
      title: '跨 Space 待辦總管',
      readOnly: '唯讀',
      refresh: '重新整理',
      copy: '複製 MD',
      copied: '已複製',
      open: '未完成',
      done: '已完成',
      all: '全部',
      pages: '掃描頁面',
      allSpaces: '全部有權限的 Space',
      currentPage: '僅目前頁面',
      searchPlaceholder: '依關鍵字或頁面名稱篩選待辦...',
      loading: '正在掃描有權限的筆記待辦事項...',
      emptyNoTasks: '此範圍內找不到任何待辦清單（[ ] / [x]）。',
      emptyFilter: '沒有符合目前篩選條件的待辦事項。',
      loadError: '載入待辦事項失敗。',
      retry: '重試',
      footerSummary: '顯示 {shown} / {total} 筆待辦（共掃描 {pages} 頁）',
    },
  };

  var metaLocale = document.querySelector('meta[name="colanode-locale"]');
  var metaActive = document.querySelector('meta[name="colanode-active-node-id"]');

  var state = {
    locale: normalizeLocale(metaLocale ? metaLocale.content : 'en'),
    activePageId: metaActive && metaActive.content ? metaActive.content : null,
    statusFilter: 'open',
    spaceFilter: '__all__',
    searchQuery: '',
    loading: false,
    error: null,
    data: null,
  };

  function normalizeLocale(raw) {
    if (!raw) return 'en';
    var lower = String(raw).toLowerCase();
    if (lower.startsWith('zh')) return 'zh-TW';
    return 'en';
  }

  function t(key) {
    var dict = STRINGS[state.locale] || STRINGS.en;
    return dict[key] || STRINGS.en[key] || key;
  }

  function setTheme(theme) {
    if (theme === 'dark') {
      document.documentElement.setAttribute('data-theme', 'dark');
    } else {
      document.documentElement.removeAttribute('data-theme');
    }
  }

  var elTitle = document.getElementById('title');
  var elBadge = document.getElementById('badge-readonly');
  var elBtnCopy = document.getElementById('btn-copy');
  var elBtnRefresh = document.getElementById('btn-refresh');
  var elStatOpenLabel = document.getElementById('stat-open-label');
  var elStatDoneLabel = document.getElementById('stat-done-label');
  var elStatPagesLabel = document.getElementById('stat-pages-label');
  var elStatOpenVal = document.getElementById('stat-open-val');
  var elStatDoneVal = document.getElementById('stat-done-val');
  var elStatPagesVal = document.getElementById('stat-pages-val');
  var elTabOpen = document.getElementById('tab-open');
  var elTabDone = document.getElementById('tab-done');
  var elTabAll = document.getElementById('tab-all');
  var elSpaceSelect = document.getElementById('space-select');
  var elSearchInput = document.getElementById('search-input');
  var elContent = document.getElementById('content');
  var elFooter = document.getElementById('footer-meta');

  function applyStaticStrings() {
    elTitle.textContent = t('title');
    elBadge.textContent = t('readOnly');
    elBtnRefresh.textContent = t('refresh');
    elBtnCopy.textContent = t('copy');
    elStatOpenLabel.textContent = t('open');
    elStatDoneLabel.textContent = t('done');
    elStatPagesLabel.textContent = t('pages');
    elTabOpen.textContent = t('open');
    elTabDone.textContent = t('done');
    elTabAll.textContent = t('all');
    elSearchInput.placeholder = t('searchPlaceholder');
    rebuildSpaceOptions();
  }

  function rebuildSpaceOptions() {
    var current = state.spaceFilter;
    while (elSpaceSelect.firstChild) {
      elSpaceSelect.removeChild(elSpaceSelect.firstChild);
    }

    var optAll = document.createElement('option');
    optAll.value = '__all__';
    optAll.textContent = t('allSpaces');
    elSpaceSelect.appendChild(optAll);

    if (state.activePageId) {
      var optCurrent = document.createElement('option');
      optCurrent.value = '__page__';
      optCurrent.textContent = t('currentPage');
      elSpaceSelect.appendChild(optCurrent);
    }

    var spaces = (state.data && state.data.spaces) || [];
    for (var i = 0; i < spaces.length; i += 1) {
      var sp = spaces[i];
      var opt = document.createElement('option');
      opt.value = sp.id;
      opt.textContent = sp.name + ' (' + sp.openCount + '/' + sp.totalCount + ')';
      elSpaceSelect.appendChild(opt);
    }

    var found = false;
    for (var j = 0; j < elSpaceSelect.options.length; j += 1) {
      if (elSpaceSelect.options[j].value === current) {
        found = true;
        break;
      }
    }
    state.spaceFilter = found ? current : '__all__';
    elSpaceSelect.value = state.spaceFilter;
  }

  function getFilteredTasks() {
    if (!state.data || !Array.isArray(state.data.tasks)) {
      return [];
    }
    var q = state.searchQuery.trim().toLowerCase();
    return state.data.tasks.filter(function (task) {
      if (state.statusFilter === 'open' && task.checked) return false;
      if (state.statusFilter === 'completed' && !task.checked) return false;
      if (
        state.spaceFilter !== '__all__' &&
        state.spaceFilter !== '__page__' &&
        task.spaceId !== state.spaceFilter
      ) {
        return false;
      }
      if (q.length > 0) {
        var hay = (task.text + ' ' + task.pageTitle + ' ' + task.spaceName).toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });
  }

  function render() {
    while (elContent.firstChild) {
      elContent.removeChild(elContent.firstChild);
    }

    var stats = (state.data && state.data.stats) || { open: 0, completed: 0, total: 0 };
    elStatOpenVal.textContent = String(stats.open);
    elStatDoneVal.textContent = String(stats.completed);
    elStatPagesVal.textContent = String((state.data && state.data.scannedPages) || 0);

    if (state.loading) {
      elBtnCopy.disabled = true;
      var loadBox = document.createElement('div');
      loadBox.className = 'state-box';
      var spinner = document.createElement('div');
      spinner.className = 'spinner';
      var label = document.createElement('div');
      label.textContent = t('loading');
      loadBox.appendChild(spinner);
      loadBox.appendChild(label);
      elContent.appendChild(loadBox);
      elFooter.textContent = '';
      return;
    }

    if (state.error) {
      elBtnCopy.disabled = true;
      var errBox = document.createElement('div');
      errBox.className = 'state-box state-error';
      var msg = document.createElement('div');
      msg.textContent = state.error;
      var retry = document.createElement('button');
      retry.type = 'button';
      retry.textContent = t('retry');
      retry.addEventListener('click', fetchTasks);
      errBox.appendChild(msg);
      errBox.appendChild(retry);
      elContent.appendChild(errBox);
      elFooter.textContent = '';
      return;
    }

    var filtered = getFilteredTasks();
    elBtnCopy.disabled = filtered.length === 0;

    if (!state.data || state.data.tasks.length === 0) {
      var empty = document.createElement('div');
      empty.className = 'state-box';
      empty.textContent = t('emptyNoTasks');
      elContent.appendChild(empty);
    } else if (filtered.length === 0) {
      var emptyF = document.createElement('div');
      emptyF.className = 'state-box';
      emptyF.textContent = t('emptyFilter');
      elContent.appendChild(emptyF);
    } else {
      var groups = new Map();
      for (var i = 0; i < filtered.length; i += 1) {
        var item = filtered[i];
        var g = groups.get(item.pageId);
        if (!g) {
          g = {
            pageId: item.pageId,
            pageTitle: item.pageTitle,
            spaceName: item.spaceName,
            items: [],
          };
          groups.set(item.pageId, g);
        }
        g.items.push(item);
      }

      groups.forEach(function (group) {
        var card = document.createElement('section');
        card.className = 'group-card';

        var hdr = document.createElement('div');
        hdr.className = 'group-header';
        var titleSpan = document.createElement('span');
        titleSpan.className = 'group-title';
        titleSpan.style.cursor = 'pointer';
        titleSpan.textContent = group.pageTitle;
        (function (pid) {
          titleSpan.addEventListener('click', function () {
            window.parent.postMessage({ type: 'colanode:navigate', nodeId: pid }, '*');
          });
        })(group.pageId);
        var spSpan = document.createElement('span');
        spSpan.className = 'group-space';
        spSpan.textContent = group.spaceName;
        hdr.appendChild(titleSpan);
        hdr.appendChild(spSpan);
        card.appendChild(hdr);

        var ul = document.createElement('ul');
        ul.className = 'task-list';
        for (var k = 0; k < group.items.length; k += 1) {
          var task = group.items[k];
          var li = document.createElement('li');
          li.className = task.checked ? 'task-item done' : 'task-item';

          var box = document.createElement('span');
          box.className = 'task-box';
          box.textContent = task.checked ? '✓' : '';

          var txt = document.createElement('span');
          txt.className = 'task-text';
          txt.textContent = task.text;

          li.appendChild(box);
          li.appendChild(txt);
          ul.appendChild(li);
        }
        card.appendChild(ul);
        elContent.appendChild(card);
      });
    }

    elFooter.textContent = t('footerSummary')
      .replace('{shown}', String(filtered.length))
      .replace('{total}', String(stats.total))
      .replace('{pages}', String((state.data && state.data.scannedPages) || 0));
  }

  function fetchTasks() {
    state.loading = true;
    state.error = null;
    render();

    var query = './api/tasks';
    if (state.spaceFilter === '__page__' && state.activePageId) {
      query += '?scope=page&pageId=' + encodeURIComponent(state.activePageId);
    } else {
      query += '?scope=workspace';
    }

    fetch(query, { method: 'GET', headers: { accept: 'application/json' } })
      .then(function (resp) {
        if (!resp.ok) {
          return resp.json().catch(function () { return {}; }).then(function (j) {
            throw new Error(j.error || (t('loadError') + ' (HTTP ' + resp.status + ')'));
          });
        }
        return resp.json();
      })
      .then(function (data) {
        state.data = data;
        state.loading = false;
        rebuildSpaceOptions();
        render();
      })
      .catch(function (err) {
        state.loading = false;
        state.error = err && err.message ? err.message : t('loadError');
        render();
      });
  }

  var segBtns = document.querySelectorAll('.seg-btn');
  for (var i = 0; i < segBtns.length; i += 1) {
    segBtns[i].addEventListener('click', function (ev) {
      var btn = ev.currentTarget;
      var status = btn.getAttribute('data-status') || 'open';
      state.statusFilter = status;
      for (var j = 0; j < segBtns.length; j += 1) {
        segBtns[j].classList.toggle('active', segBtns[j] === btn);
      }
      render();
    });
  }

  elSpaceSelect.addEventListener('change', function () {
    var prev = state.spaceFilter;
    state.spaceFilter = elSpaceSelect.value;
    if (prev === '__page__' || state.spaceFilter === '__page__') {
      fetchTasks();
    } else {
      render();
    }
  });

  elSearchInput.addEventListener('input', function () {
    state.searchQuery = elSearchInput.value;
    render();
  });

  elBtnRefresh.addEventListener('click', fetchTasks);

  elBtnCopy.addEventListener('click', function () {
    var items = getFilteredTasks();
    if (items.length === 0) return;
    var lines = items.map(function (item) {
      var mark = item.checked ? 'x' : ' ';
      return '- [' + mark + '] ' + item.text + ' (' + item.spaceName + ' / ' + item.pageTitle + ')';
    });
    var text = lines.join('\n');
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () {
        elBtnCopy.textContent = t('copied');
        setTimeout(function () {
          elBtnCopy.textContent = t('copy');
        }, 1500);
      }).catch(function () {});
    }
  });

  window.addEventListener('message', function (event) {
    var data = event.data;
    if (!data || typeof data !== 'object' || data.type !== 'colanode:context') {
      return;
    }
    if (data.theme === 'dark' || data.theme === 'light') {
      setTheme(data.theme);
    }
    var localeChanged = false;
    if (typeof data.locale === 'string') {
      var nextLocale = normalizeLocale(data.locale);
      if (nextLocale !== state.locale) {
        state.locale = nextLocale;
        localeChanged = true;
      }
    }
    var rawNodeId = data.activeNodeId || data.activePageId;
    var nextPageId = typeof rawNodeId === 'string' && rawNodeId.length > 0 ? rawNodeId : null;
    var pageChanged = nextPageId !== state.activePageId;
    state.activePageId = nextPageId;

    if (localeChanged) {
      applyStaticStrings();
    } else if (pageChanged) {
      rebuildSpaceOptions();
    }

    if (pageChanged && state.spaceFilter === '__page__') {
      fetchTasks();
    } else {
      render();
    }
  });

  applyStaticStrings();
  window.parent.postMessage({ type: 'colanode:ready' }, '*');
  fetchTasks();
})();
