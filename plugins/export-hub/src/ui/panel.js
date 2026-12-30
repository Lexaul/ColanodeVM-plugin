(function () {
  'use strict';

  var STRINGS = {
    en: {
      title: 'Export & Transfer Hub',
      refresh: 'Refresh',
      tabExport: 'Export',
      tabImport: 'Import',
      formatLabel: 'Export format',
      fmtMd: 'Markdown + Attachments (.zip)',
      fmtPdf: 'PDF Document (.pdf)',
      fmtTransfer: 'Colanode Transfer (.colanode.json)',
      scopeLabel: 'Export scope',
      allSpaces: 'All accessible Spaces ({pages} pages)',
      currentPage: 'Current page (+ subpages)',
      spaceOption: 'Space: {name} ({pages} pages)',
      frontmatter: 'Include YAML frontmatter',
      toc: 'Include Table of Contents (multi-page PDF)',
      attachments: 'Include images & attachments',
      exportBtnMd: 'Download Markdown ZIP',
      exportBtnPdf: 'Generate & Download PDF',
      exportBtnTransfer: 'Download .colanode.json',
      exporting: 'Generating export...',
      exportDone: 'Downloaded {filename} ({pages} pages, {files} attachments, {size}).',
      spacesHeading: 'Accessible Spaces',
      loadingSpaces: 'Loading accessible Spaces...',
      noSpaces: 'No accessible Spaces found.',
      pagesUnit: '{n} pages',
      targetSpaceLabel: 'Target Space',
      importFileLabel: 'Select .colanode.json transfer file',
      previewText: 'Ready to import "{name}": {nodes} page(s), {files} attachment(s).',
      invalidFile: 'Invalid .colanode.json file.',
      importBtn: 'Import into Space',
      importing: 'Importing pages & attachments...',
      importDone: 'Imported {nodes} page(s) and {files} attachment(s).',
      importNoWrite: 'Import requires pages:write scope in conf.d/export-hub.json.',
      openImported: 'Open imported page',
      footerMeta: 'Markdown ZIP · CJK Typst PDF · Lossless .colanode.json',
    },
    'zh-TW': {
      title: '匯出與轉移中心',
      refresh: '重新整理',
      tabExport: '匯出',
      tabImport: '匯入',
      formatLabel: '匯出格式',
      fmtMd: 'Markdown + 附件（.zip，相容 Obsidian）',
      fmtPdf: 'PDF 文件（.pdf，支援繁中與嵌圖）',
      fmtTransfer: 'Colanode 無損轉移檔（.colanode.json）',
      scopeLabel: '匯出範圍',
      allSpaces: '全部有權限的 Space（共 {pages} 頁）',
      currentPage: '目前頁面（含子頁面）',
      spaceOption: 'Space：{name}（{pages} 頁）',
      frontmatter: '包含 YAML Frontmatter',
      toc: '多頁 PDF 自動產生目錄（TOC）',
      attachments: '一併打包圖片與附件',
      exportBtnMd: '下載 Markdown ZIP',
      exportBtnPdf: '產生並下載 PDF',
      exportBtnTransfer: '下載 .colanode.json 轉移檔',
      exporting: '正在產生匯出檔案...',
      exportDone: '已下載 {filename}（{pages} 頁、{files} 個附件、{size}）。',
      spacesHeading: '可存取的 Space',
      loadingSpaces: '正在載入 Space 清單...',
      noSpaces: '找不到可存取的 Space。',
      pagesUnit: '{n} 頁',
      targetSpaceLabel: '匯入目標 Space',
      importFileLabel: '選擇 .colanode.json 轉移檔',
      previewText: '準備匯入「{name}」：{nodes} 個頁面、{files} 個附件。',
      invalidFile: '無效的 .colanode.json 檔案格式。',
      importBtn: '匯入至選取的 Space',
      importing: '正在匯入頁面與附件...',
      importDone: '已匯入 {nodes} 個頁面與 {files} 個附件。',
      importNoWrite: '匯入功能需在 conf.d/export-hub.json 核准 pages:write 權限。',
      openImported: '開啟匯入的頁面',
      footerMeta: 'Markdown ZIP · 繁中 Typst PDF · 無損 .colanode.json 搬遷',
    },
  };

  var metaLocale = document.querySelector('meta[name="colanode-locale"]');
  var metaActive = document.querySelector('meta[name="colanode-active-node-id"]');

  var state = {
    locale: normalizeLocale(metaLocale ? metaLocale.content : 'en'),
    activeNodeId: metaActive && metaActive.content ? metaActive.content : null,
    activeTab: 'export',
    format: 'markdown',
    selectedScope: 'workspace',
    overview: null,
    loadingOverview: false,
    busy: false,
    exportStatus: null,
    importStatus: null,
    parsedBundle: null,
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
  var elBtnRefresh = document.getElementById('btn-refresh');
  var elTabExport = document.getElementById('tab-export');
  var elTabImport = document.getElementById('tab-import');
  var elPaneExport = document.getElementById('pane-export');
  var elPaneImport = document.getElementById('pane-import');
  var elFormatSelect = document.getElementById('format-select');
  var elScopeSelect = document.getElementById('scope-select');
  var elRowFrontmatter = document.getElementById('row-frontmatter');
  var elRowToc = document.getElementById('row-toc');
  var elChkFrontmatter = document.getElementById('chk-frontmatter');
  var elChkToc = document.getElementById('chk-toc');
  var elChkAttachments = document.getElementById('chk-attachments');
  var elBtnExport = document.getElementById('btn-export');
  var elExportStatus = document.getElementById('export-status');
  var elSpacesList = document.getElementById('spaces-list');
  var elTargetSpace = document.getElementById('target-space-select');
  var elImportFile = document.getElementById('import-file');
  var elImportPreview = document.getElementById('import-preview');
  var elBtnImport = document.getElementById('btn-import');
  var elImportStatus = document.getElementById('import-status');
  var elFooter = document.getElementById('footer-meta');

  function applyStrings() {
    elTitle.textContent = t('title');
    elBtnRefresh.textContent = t('refresh');
    elTabExport.textContent = t('tabExport');
    elTabImport.textContent = t('tabImport');
    document.getElementById('label-format').textContent = t('formatLabel');
    document.getElementById('opt-fmt-md').textContent = t('fmtMd');
    document.getElementById('opt-fmt-pdf').textContent = t('fmtPdf');
    document.getElementById('opt-fmt-transfer').textContent = t('fmtTransfer');
    document.getElementById('label-scope').textContent = t('scopeLabel');
    document.getElementById('label-frontmatter').textContent = t('frontmatter');
    document.getElementById('label-toc').textContent = t('toc');
    document.getElementById('label-attachments').textContent = t('attachments');
    document.getElementById('spaces-heading').textContent = t('spacesHeading');
    document.getElementById('label-target-space').textContent = t('targetSpaceLabel');
    document.getElementById('label-import-file').textContent = t('importFileLabel');
    elFooter.textContent = t('footerMeta');
    renderControls();
    renderSpaces();
  }

  function renderControls() {
    elPaneExport.style.display = state.activeTab === 'export' ? 'flex' : 'none';
    elPaneImport.style.display = state.activeTab === 'import' ? 'flex' : 'none';
    elTabExport.classList.toggle('active', state.activeTab === 'export');
    elTabImport.classList.toggle('active', state.activeTab === 'import');

    elRowFrontmatter.style.display = state.format === 'markdown' ? 'flex' : 'none';
    elRowToc.style.display = state.format === 'pdf' ? 'flex' : 'none';

    var prevScope = state.selectedScope;
    while (elScopeSelect.firstChild) elScopeSelect.removeChild(elScopeSelect.firstChild);
    var totalPages = state.overview ? state.overview.totalPages : 0;

    var optAll = document.createElement('option');
    optAll.value = 'workspace';
    optAll.textContent = t('allSpaces').replace('{pages}', String(totalPages));
    elScopeSelect.appendChild(optAll);

    if (state.activeNodeId) {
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

    var found = false;
    for (var j = 0; j < elScopeSelect.options.length; j += 1) {
      if (elScopeSelect.options[j].value === prevScope) {
        found = true;
        break;
      }
    }
    state.selectedScope = found ? prevScope : 'workspace';
    elScopeSelect.value = state.selectedScope;

    var prevTarget = elTargetSpace.value;
    while (elTargetSpace.firstChild) elTargetSpace.removeChild(elTargetSpace.firstChild);
    for (var k = 0; k < spaces.length; k += 1) {
      var tsp = spaces[k];
      var topt = document.createElement('option');
      topt.value = tsp.id;
      topt.textContent = tsp.name;
      elTargetSpace.appendChild(topt);
    }
    if (prevTarget) elTargetSpace.value = prevTarget;

    var btnKey =
      state.format === 'pdf'
        ? 'exportBtnPdf'
        : state.format === 'transfer'
          ? 'exportBtnTransfer'
          : 'exportBtnMd';
    elBtnExport.textContent = state.busy ? t('exporting') : t(btnKey);
    elBtnExport.disabled = state.busy || state.loadingOverview;

    var canWrite = !state.overview || state.overview.canWrite !== false;
    elBtnImport.textContent = state.busy ? t('importing') : t('importBtn');
    elBtnImport.disabled =
      state.busy || !state.parsedBundle || !elTargetSpace.value || !canWrite;
    if (state.overview && state.overview.canWrite === false && !state.importStatus) {
      state.importStatus = { kind: 'error', message: t('importNoWrite') };
      renderStatus(elImportStatus, state.importStatus);
    }
  }

  function renderStatus(container, st) {
    while (container.firstChild) container.removeChild(container.firstChild);
    if (!st) return;
    var box = document.createElement('div');
    box.className = 'status-banner status-' + st.kind;
    var row = document.createElement('div');
    row.className = 'status-row';
    if (st.kind === 'info') {
      var spin = document.createElement('span');
      spin.className = 'spinner';
      row.appendChild(spin);
    }
    var txt = document.createElement('span');
    txt.textContent = st.message;
    row.appendChild(txt);
    box.appendChild(row);

    if (st.navigateNodeId) {
      var navBtn = document.createElement('button');
      navBtn.type = 'button';
      navBtn.textContent = t('openImported');
      navBtn.addEventListener('click', function () {
        window.parent.postMessage(
          { type: 'colanode:navigate', nodeId: st.navigateNodeId },
          '*'
        );
      });
      box.appendChild(navBtn);
    }
    container.appendChild(box);
  }

  function renderSpaces() {
    while (elSpacesList.firstChild) elSpacesList.removeChild(elSpacesList.firstChild);
    if (state.loadingOverview) {
      var l = document.createElement('div');
      l.textContent = t('loadingSpaces');
      elSpacesList.appendChild(l);
      return;
    }
    var spaces = (state.overview && state.overview.spaces) || [];
    if (spaces.length === 0) {
      var e = document.createElement('div');
      e.textContent = t('noSpaces');
      elSpacesList.appendChild(e);
      return;
    }
    for (var i = 0; i < spaces.length; i += 1) {
      var sp = spaces[i];
      var row = document.createElement('div');
      row.className = 'space-row';
      var n = document.createElement('span');
      n.textContent = sp.name;
      var c = document.createElement('span');
      c.className = 'space-count';
      c.textContent = t('pagesUnit').replace('{n}', String(sp.pageCount));
      row.appendChild(n);
      row.appendChild(c);
      elSpacesList.appendChild(row);
    }
  }

  function fetchOverview() {
    state.loadingOverview = true;
    renderControls();
    renderSpaces();
    fetch('./api/overview', { method: 'GET', headers: { accept: 'application/json' } })
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      })
      .then(function (data) {
        state.overview = data;
        state.loadingOverview = false;
        renderControls();
        renderSpaces();
      })
      .catch(function (err) {
        state.loadingOverview = false;
        state.exportStatus = { kind: 'error', message: String(err.message || err) };
        renderControls();
        renderSpaces();
        renderStatus(elExportStatus, state.exportStatus);
      });
  }

  function parseDownloadFilename(disp, fallback) {
    var utf8 = /filename\*=UTF-8''([^;]+)/i.exec(disp || '');
    if (utf8) {
      try { return decodeURIComponent(utf8[1]); } catch (e) {}
    }
    var plain = /filename="([^"]+)"/i.exec(disp || '');
    return plain ? plain[1] : fallback;
  }

  function runExport() {
    if (state.busy) return;
    state.busy = true;
    state.exportStatus = { kind: 'info', message: t('exporting') };
    renderControls();
    renderStatus(elExportStatus, state.exportStatus);

    var endpoint =
      state.format === 'pdf'
        ? './api/export/pdf'
        : state.format === 'transfer'
          ? './api/export/transfer'
          : './api/export/markdown';

    var payload = {
      scope: 'workspace',
      includeFrontmatter: elChkFrontmatter.checked,
      includeToc: elChkToc.checked,
      includeAttachments: elChkAttachments.checked,
      includeImages: elChkAttachments.checked,
    };

    if (state.selectedScope === 'page' && state.activeNodeId) {
      payload.scope = 'page';
      payload.pageId = state.activeNodeId;
    } else if (state.selectedScope.indexOf('space:') === 0) {
      payload.scope = 'space';
      payload.spaceId = state.selectedScope.slice(6);
    }

    fetch(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    })
      .then(function (resp) {
        if (!resp.ok) {
          return resp.json().catch(function () { return {}; }).then(function (j) {
            throw new Error(j.error || ('HTTP ' + resp.status));
          });
        }
        var fallbackName =
          state.format === 'pdf'
            ? 'colanode-export.pdf'
            : state.format === 'transfer'
              ? 'export.colanode.json'
              : 'colanode-markdown-export.zip';
        var filename = parseDownloadFilename(resp.headers.get('content-disposition'), fallbackName);
        var pages = resp.headers.get('x-export-pages') || '0';
        var files = resp.headers.get('x-export-attachments') || '0';
        return resp.blob().then(function (blob) {
          return { blob: blob, filename: filename, pages: pages, files: files };
        });
      })
      .then(function (res) {
        var url = URL.createObjectURL(res.blob);
        var a = document.createElement('a');
        a.href = url;
        a.download = res.filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 5000);

        state.exportStatus = {
          kind: 'success',
          message: t('exportDone')
            .replace('{filename}', res.filename)
            .replace('{pages}', String(res.pages))
            .replace('{files}', String(res.files))
            .replace('{size}', formatBytes(res.blob.size)),
        };
        state.busy = false;
        renderControls();
        renderStatus(elExportStatus, state.exportStatus);
      })
      .catch(function (err) {
        state.busy = false;
        state.exportStatus = { kind: 'error', message: String(err.message || err) };
        renderControls();
        renderStatus(elExportStatus, state.exportStatus);
      });
  }

  function runImport() {
    if (state.busy || !state.parsedBundle || !elTargetSpace.value) return;
    state.busy = true;
    state.importStatus = { kind: 'info', message: t('importing') };
    renderControls();
    renderStatus(elImportStatus, state.importStatus);

    fetch('./api/import/transfer', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        targetParentId: elTargetSpace.value,
        bundle: state.parsedBundle,
      }),
    })
      .then(function (resp) {
        if (!resp.ok) {
          return resp.json().catch(function () { return {}; }).then(function (j) {
            throw new Error(j.error || ('HTTP ' + resp.status));
          });
        }
        return resp.json();
      })
      .then(function (res) {
        state.busy = false;
        state.importStatus = {
          kind: 'success',
          message: t('importDone')
            .replace('{nodes}', String(res.importedNodes))
            .replace('{files}', String(res.importedFiles)),
          navigateNodeId: res.rootNodeId || null,
        };
        renderControls();
        renderStatus(elImportStatus, state.importStatus);
        fetchOverview();
      })
      .catch(function (err) {
        state.busy = false;
        state.importStatus = { kind: 'error', message: String(err.message || err) };
        renderControls();
        renderStatus(elImportStatus, state.importStatus);
      });
  }

  elTabExport.addEventListener('click', function () {
    state.activeTab = 'export';
    renderControls();
  });
  elTabImport.addEventListener('click', function () {
    state.activeTab = 'import';
    renderControls();
  });
  elFormatSelect.addEventListener('change', function () {
    state.format = elFormatSelect.value;
    renderControls();
  });
  elScopeSelect.addEventListener('change', function () {
    state.selectedScope = elScopeSelect.value;
  });
  elBtnRefresh.addEventListener('click', fetchOverview);
  elBtnExport.addEventListener('click', runExport);
  elBtnImport.addEventListener('click', runImport);

  elImportFile.addEventListener('change', function () {
    var file = elImportFile.files && elImportFile.files[0];
    state.parsedBundle = null;
    state.importStatus = null;
    elImportPreview.style.display = 'none';
    renderStatus(elImportStatus, null);
    if (!file) {
      renderControls();
      return;
    }
    file.text().then(function (txt) {
      var parsed = JSON.parse(txt);
      if (
        !parsed ||
        parsed.format !== 'colanode-transfer' ||
        parsed.version !== 1 ||
        !Array.isArray(parsed.nodes)
      ) {
        throw new Error(t('invalidFile'));
      }
      state.parsedBundle = parsed;
      elImportPreview.textContent = t('previewText')
        .replace('{name}', parsed.rootName || file.name)
        .replace('{nodes}', String(parsed.nodes.length))
        .replace('{files}', String((parsed.files && parsed.files.length) || 0));
      elImportPreview.style.display = 'block';
      renderControls();
    }).catch(function () {
      state.parsedBundle = null;
      state.importStatus = { kind: 'error', message: t('invalidFile') };
      renderStatus(elImportStatus, state.importStatus);
      renderControls();
    });
  });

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
        applyStrings();
      }
    }
    var nextNodeId =
      typeof data.activeNodeId === 'string' && data.activeNodeId.length > 0
        ? data.activeNodeId
        : null;
    if (nextNodeId !== state.activeNodeId) {
      state.activeNodeId = nextNodeId;
      renderControls();
    }
  });

  applyStrings();
  window.parent.postMessage({ type: 'colanode:ready' }, '*');
  fetchOverview();
})();
