(function () {
  'use strict';

  var STRINGS = {
    en: {
      title: 'Markdown Exporter',
      readOnly: 'Read-Only',
      subtitle: 'Export accessible notes as Obsidian-ready .md files and attachments.',
      refresh: 'Refresh',
      scopeLabel: 'Export scope',
      allSpaces: 'All accessible Spaces ({pages} pages)',
      currentPage: 'Current page only',
      spaceOption: 'Space: {name} ({pages} pages)',
      frontmatter: 'Include YAML frontmatter (title, space, timestamps)',
      attachments: 'Bundle images & attachments (16 MB ZIP budget)',
      exportBtn: 'Download Markdown ZIP',
      exportingBtn: 'Building ZIP archive...',
      exportingStatus: 'Fetching notes and building ZIP archive...',
      exportDone: 'Downloaded {filename} ({pages} pages, {files} attachments, {size}).',
      exportDoneSkipped: 'Downloaded {filename} ({pages} pages, {files} attachments, {skipped} skipped due to 16 MB limit, {size}).',
      spacesHeading: 'Accessible Spaces',
      loadingSpaces: 'Loading accessible Spaces...',
      noSpaces: 'No accessible Spaces found.',
      pagesUnit: '{n} pages',
      loadError: 'Failed to load workspace overview.',
      exportError: 'Export failed.',
      footerMeta: 'Obsidian & GitHub-Flavored Markdown compatible (.zip)',
    },
    'zh-TW': {
      title: '批次 Markdown 匯出器',
      readOnly: '唯讀',
      subtitle: '將有權限的筆記與附件一鍵打包成標準 .md ZIP（相容 Obsidian / Git）。',
      refresh: '重新整理',
      scopeLabel: '匯出範圍',
      allSpaces: '全部有權限的 Space（共 {pages} 頁）',
      currentPage: '僅匯出目前頁面',
      spaceOption: 'Space：{name}（{pages} 頁）',
      frontmatter: '包含 YAML Frontmatter（標題、Space、建立與更新時間）',
      attachments: '一併打包圖片與附件（上限 16 MB）',
      exportBtn: '下載 Markdown ZIP',
      exportingBtn: '正在打包 ZIP...',
      exportingStatus: '正在讀取筆記與附件並壓縮為 ZIP...',
      exportDone: '已下載 {filename}（{pages} 頁、{files} 個附件、{size}）。',
      exportDoneSkipped: '已下載 {filename}（{pages} 頁、{files} 個附件，{skipped} 個因超過 16 MB 上限略過，共 {size}）。',
      spacesHeading: '可匯出的 Space',
      loadingSpaces: '正在載入 Space 清單...',
      noSpaces: '找不到可存取的 Space。',
      pagesUnit: '{n} 頁',
      loadError: '載入工作區概覽失敗。',
      exportError: '匯出失敗。',
      footerMeta: '標準 UTF-8 ZIP，相容 Obsidian 與 GitHub Flavored Markdown',
    },
  };

  var metaLocale = document.querySelector('meta[name="colanode-locale"]');
  var metaActive = document.querySelector('meta[name="colanode-active-node-id"]');

  var state = {
    locale: normalizeLocale(metaLocale ? metaLocale.content : 'en'),
    activePageId: metaActive && metaActive.content ? metaActive.content : null,
    overview: null,
    selectedScope: 'workspace',
    loadingOverview: false,
    exporting: false,
    status: null,
  };

  function normalizeLocale(raw) {
    if (!raw) return 'en';
    return String(raw).toLowerCase().startsWith('zh') ? 'zh-TW' : 'en';
  }

  function t(key) {
    var dict = STRINGS[state.locale] || STRINGS.en;
    return dict[key] || STRINGS.en[key] || key;
  }

  function formatBytes(bytes) {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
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
  var elSubtitle = document.getElementById('subtitle');
  var elBtnRefresh = document.getElementById('btn-refresh');
  var elLabelScope = document.getElementById('label-scope');
  var elScopeSelect = document.getElementById('scope-select');
  var elChkFrontmatter = document.getElementById('chk-frontmatter');
  var elChkAttachments = document.getElementById('chk-attachments');
  var elLabelFrontmatter = document.getElementById('label-frontmatter');
  var elLabelAttachments = document.getElementById('label-attachments');
  var elBtnExport = document.getElementById('btn-export');
  var elStatusArea = document.getElementById('status-area');
  var elSpacesHeading = document.getElementById('spaces-heading');
  var elSpacesList = document.getElementById('spaces-list');
  var elFooter = document.getElementById('footer-meta');

  function applyStaticStrings() {
    elTitle.textContent = t('title');
    elBadge.textContent = t('readOnly');
    elSubtitle.textContent = t('subtitle');
    elBtnRefresh.textContent = t('refresh');
    elLabelScope.textContent = t('scopeLabel');
    elLabelFrontmatter.textContent = t('frontmatter');
    elLabelAttachments.textContent = t('attachments');
    elSpacesHeading.textContent = t('spacesHeading');
    elFooter.textContent = t('footerMeta');
    renderControls();
    renderSpaces();
  }

  function renderControls() {
    var prev = state.selectedScope;
    while (elScopeSelect.firstChild) {
      elScopeSelect.removeChild(elScopeSelect.firstChild);
    }

    var totalPages = state.overview ? state.overview.totalPages : 0;
    var optAll = document.createElement('option');
    optAll.value = 'workspace';
    optAll.textContent = t('allSpaces').replace('{pages}', String(totalPages));
    elScopeSelect.appendChild(optAll);

    if (state.activePageId) {
      var optPage = document.createElement('option');
      optPage.value = 'page';
      optPage.textContent = t('currentPage');
      elScopeSelect.appendChild(optPage);
    }

    var spaces = (state.overview && state.overview.spaces) || [];
    for (var i = 0; i < spaces.length; i += 1) {
      var sp = spaces[i];
      var opt = document.createElement('option');
      opt.value = 'space:' + sp.id;
      opt.textContent = t('spaceOption')
        .replace('{name}', sp.name)
        .replace('{pages}', String(sp.pageCount));
      elScopeSelect.appendChild(opt);
    }

    var exists = false;
    for (var j = 0; j < elScopeSelect.options.length; j += 1) {
      if (elScopeSelect.options[j].value === prev) {
        exists = true;
        break;
      }
    }
    state.selectedScope = exists ? prev : 'workspace';
    elScopeSelect.value = state.selectedScope;

    elBtnExport.disabled = state.exporting || state.loadingOverview;
    elBtnExport.textContent = state.exporting ? t('exportingBtn') : t('exportBtn');
  }

  function renderStatus() {
    while (elStatusArea.firstChild) {
      elStatusArea.removeChild(elStatusArea.firstChild);
    }
    if (!state.status) {
      return;
    }
    var banner = document.createElement('div');
    banner.className = 'status-banner status-' + state.status.kind;
    if (state.status.kind === 'info') {
      var spin = document.createElement('span');
      spin.className = 'spinner';
      banner.appendChild(spin);
    }
    var text = document.createElement('span');
    text.textContent = state.status.message;
    banner.appendChild(text);
    elStatusArea.appendChild(banner);
  }

  function renderSpaces() {
    while (elSpacesList.firstChild) {
      elSpacesList.removeChild(elSpacesList.firstChild);
    }
    if (state.loadingOverview) {
      var loading = document.createElement('div');
      loading.textContent = t('loadingSpaces');
      elSpacesList.appendChild(loading);
      return;
    }
    var spaces = (state.overview && state.overview.spaces) || [];
    if (spaces.length === 0) {
      var empty = document.createElement('div');
      empty.textContent = t('noSpaces');
      elSpacesList.appendChild(empty);
      return;
    }
    for (var i = 0; i < spaces.length; i += 1) {
      var sp = spaces[i];
      var row = document.createElement('div');
      row.className = 'space-row';
      var name = document.createElement('span');
      name.textContent = sp.name;
      var count = document.createElement('span');
      count.className = 'space-count';
      count.textContent = t('pagesUnit').replace('{n}', String(sp.pageCount));
      row.appendChild(name);
      row.appendChild(count);
      elSpacesList.appendChild(row);
    }
  }

  function fetchOverview() {
    state.loadingOverview = true;
    renderControls();
    renderSpaces();

    fetch('./api/overview', { method: 'GET', headers: { accept: 'application/json' } })
      .then(function (resp) {
        if (!resp.ok) {
          throw new Error(t('loadError') + ' (HTTP ' + resp.status + ')');
        }
        return resp.json();
      })
      .then(function (data) {
        state.overview = data;
        state.loadingOverview = false;
        renderControls();
        renderSpaces();
      })
      .catch(function (err) {
        state.loadingOverview = false;
        state.status = {
          kind: 'error',
          message: err && err.message ? err.message : t('loadError'),
        };
        renderControls();
        renderSpaces();
        renderStatus();
      });
  }

  function runExport() {
    if (state.exporting) return;
    state.exporting = true;
    state.status = { kind: 'info', message: t('exportingStatus') };
    renderControls();
    renderStatus();

    var payload = {
      scope: 'workspace',
      includeFrontmatter: elChkFrontmatter.checked,
      includeAttachments: elChkAttachments.checked,
    };

    if (state.selectedScope === 'page' && state.activePageId) {
      payload.scope = 'page';
      payload.pageId = state.activePageId;
    } else if (state.selectedScope.indexOf('space:') === 0) {
      payload.scope = 'space';
      payload.spaceId = state.selectedScope.slice(6);
    }

    fetch('./api/export', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    })
      .then(function (resp) {
        if (!resp.ok) {
          return resp.json().catch(function () { return {}; }).then(function (j) {
            throw new Error(j.error || (t('exportError') + ' (HTTP ' + resp.status + ')'));
          });
        }
        var disp = resp.headers.get('content-disposition') || '';
        var match = /filename="([^"]+)"/.exec(disp);
        var filename = match ? match[1] : 'colanode-markdown-export.zip';
        var pages = resp.headers.get('x-export-pages') || '0';
        var files = resp.headers.get('x-export-attachments') || '0';
        var skipped = Number(resp.headers.get('x-export-skipped-attachments') || '0');
        return resp.blob().then(function (blob) {
          return { blob: blob, filename: filename, pages: pages, files: files, skipped: skipped };
        });
      })
      .then(function (result) {
        var url = URL.createObjectURL(result.blob);
        var a = document.createElement('a');
        a.href = url;
        a.download = result.filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(function () {
          URL.revokeObjectURL(url);
        }, 5000);

        var tpl = result.skipped > 0 ? t('exportDoneSkipped') : t('exportDone');
        state.status = {
          kind: 'success',
          message: tpl
            .replace('{filename}', result.filename)
            .replace('{pages}', String(result.pages))
            .replace('{files}', String(result.files))
            .replace('{skipped}', String(result.skipped))
            .replace('{size}', formatBytes(result.blob.size)),
        };
        state.exporting = false;
        renderControls();
        renderStatus();
      })
      .catch(function (err) {
        state.exporting = false;
        state.status = {
          kind: 'error',
          message: err && err.message ? err.message : t('exportError'),
        };
        renderControls();
        renderStatus();
      });
  }

  elScopeSelect.addEventListener('change', function () {
    state.selectedScope = elScopeSelect.value;
  });

  elBtnRefresh.addEventListener('click', fetchOverview);
  elBtnExport.addEventListener('click', runExport);

  window.addEventListener('message', function (event) {
    var data = event.data;
    if (!data || typeof data !== 'object' || data.type !== 'colanode:context') {
      return;
    }
    if (data.theme === 'dark' || data.theme === 'light') {
      setTheme(data.theme);
    }
    if (typeof data.locale === 'string') {
      var nextLocale = normalizeLocale(data.locale);
      if (nextLocale !== state.locale) {
        state.locale = nextLocale;
        applyStaticStrings();
      }
    }
    var nextPageId =
      typeof data.activePageId === 'string' && data.activePageId.length > 0
        ? data.activePageId
        : null;
    if (nextPageId !== state.activePageId) {
      state.activePageId = nextPageId;
      renderControls();
    }
  });

  applyStaticStrings();
  fetchOverview();
})();
