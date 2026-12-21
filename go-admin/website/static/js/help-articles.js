(function () {
  'use strict';

  var config = window.APP_CONFIG || {};
  var apiBase = typeof config.apiBaseUrl === 'string' ? config.apiBaseUrl.trim().replace(/\/+$/, '') : '';
  var container = document.querySelector('.news-content');
  var category = container.dataset.articleCategory || '';
  var detailLabel = container.dataset.articleLabel || '帮助中心';
  var pageSize = Number(container.dataset.pageSize) || 13;
  var listPanel = document.getElementById('help-list-panel');
  var list = document.getElementById('help-article-list');
  var pagination = document.getElementById('help-pagination');
  var detailPanel = document.getElementById('help-detail-panel');
  var status = document.getElementById('help-article-status');
  var activeRequest;
  var originalTitle = document.title;

  function readPage() {
    var value = Number(new URLSearchParams(location.search).get('page'));
    return Number.isSafeInteger(value) && value > 0 ? value : 1;
  }

  function pageURL(page, id) {
    var url = new URL(location.href);
    url.searchParams.set('page', page);
    if (id !== undefined) url.searchParams.set('id', id);
    else url.searchParams.delete('id');
    return url.pathname + url.search;
  }

  function formatDate(value) {
    var date = new Date(value);
    if (!value || Number.isNaN(date.getTime())) return '';
    return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0') + '-' + String(date.getDate()).padStart(2, '0');
  }

  function setStatus(message, retry) {
    status.replaceChildren();
    status.hidden = !message;
    status.appendChild(document.createTextNode(message || ''));
    if (retry) {
      var link = document.createElement('a');
      link.href = location.pathname + location.search;
      link.textContent = '重试';
      link.dataset.helpRetry = 'true';
      status.appendChild(document.createTextNode(' '));
      status.appendChild(link);
    }
  }

  async function request(path, controller) {
    var response = await fetch(apiBase + '/api/articles' + path, { signal: controller.signal, credentials: 'omit' });
    var body;
    try { body = await response.json(); } catch (_) { throw new Error('服务器返回格式错误'); }
    if (!response.ok || body.code !== 0) {
      if (response.status === 404) throw new Error('文章不存在或尚未发布');
      throw new Error(body.msg || '文章加载失败');
    }
    return body.data;
  }

  async function loadSortedList(controller) {
    var query = '&category=' + encodeURIComponent(category);
    var first = await request('?page=1&pageSize=200' + query, controller);
    if (!first || !Array.isArray(first.list) || !Number.isInteger(first.pageSize) || first.pageSize < 1) {
      throw new Error('服务器返回格式错误');
    }
    var articles = first.list.slice();
    for (var nextPage = 2; nextPage <= Math.ceil(first.total / first.pageSize); nextPage++) {
      var next = await request('?page=' + nextPage + '&pageSize=200' + query, controller);
      if (!next || !Array.isArray(next.list)) throw new Error('服务器返回格式错误');
      articles.push.apply(articles, next.list);
    }
    articles.sort(function (a, b) {
      return Number(a.sort) - Number(b.sort) || Number(b.id) - Number(a.id);
    });
    var currentPage = readPage();
    return {
      list: articles.slice((currentPage - 1) * pageSize, currentPage * pageSize),
      total: articles.length,
      page: currentPage,
      pageSize: pageSize
    };
  }

  function renderList(data) {
    if (!data || !Array.isArray(data.list) || !Number.isFinite(data.total) || data.total < 0 || !Number.isInteger(data.page) || data.page < 1 || !Number.isInteger(data.pageSize) || data.pageSize < 1) {
      throw new Error('服务器返回格式错误');
    }
    list.replaceChildren();
    data.list.forEach(function (article) {
      var li = document.createElement('li');
      var heading = document.createElement('h3');
      var link = document.createElement('a');
      link.href = pageURL(data.page, article.id);
      link.dataset.helpArticle = String(article.id);
      link.textContent = article.title || '';
      heading.appendChild(link);
      var date = document.createElement('span');
      date.textContent = formatDate(article.createdAt);
      li.appendChild(heading);
      li.appendChild(date);
      list.appendChild(li);
    });
    var pages = Math.max(1, Math.ceil(data.total / data.pageSize));
    pagination.replaceChildren(document.createTextNode('当前为' + data.page + '/' + pages + '页  共' + data.total + '条记录\u00a0\u00a0'));
    [['首页', 1], ['上一页', data.page - 1], ['下一页', data.page + 1], ['尾页', pages]].forEach(function (item, index) {
      var disabled = index < 2 ? data.page <= 1 : data.page >= pages;
      var control = document.createElement(disabled ? 'span' : 'a');
      control.textContent = item[0];
      if (!disabled) {
        control.href = pageURL(item[1]);
        control.dataset.helpPage = String(item[1]);
      } else control.setAttribute('aria-disabled', 'true');
      pagination.appendChild(control);
      pagination.appendChild(document.createTextNode('\u00a0\u00a0'));
    });
    setStatus(data.list.length ? '' : '暂无文章');
  }

  function renderDetail(article) {
    if (!article || typeof article.content !== 'string' || !window.DOMPurify) throw new Error('文章内容加载失败');
    if (category && article.category !== category) throw new Error('该文章不属于当前分类');
    document.getElementById('help-article-title').textContent = article.title || '';
    document.getElementById('help-article-date').textContent = '发布时间：' + formatDate(article.createdAt);
    document.getElementById('help-article-content').innerHTML = window.DOMPurify.sanitize(article.content, { USE_PROFILES: { html: true }, FORBID_TAGS: ['form', 'input', 'button', 'style'] });
    document.getElementById('help-back-link').href = pageURL(readPage());
    document.title = (article.title || '文章详情') + ' - ' + detailLabel;
    detailPanel.hidden = false;
    setStatus('');
  }

  async function load() {
    if (activeRequest) activeRequest.abort();
    var controller = new AbortController();
    activeRequest = controller;
    var timeout = setTimeout(function () { controller.abort(); }, 15000);
    var id = new URLSearchParams(location.search).get('id');
    detailPanel.hidden = true;
    listPanel.hidden = id !== null;
    document.title = originalTitle;
    setStatus('文章加载中…');
    try {
      if (id !== null && (!/^\d+$/.test(id) || !Number.isSafeInteger(Number(id)) || Number(id) < 1)) throw new Error('文章编号无效');
      var data = id !== null
        ? await request('/' + encodeURIComponent(id), controller)
        : await loadSortedList(controller);
      if (activeRequest !== controller) return;
      if (id !== null) renderDetail(data);
      else renderList(data);
    } catch (error) {
      if (activeRequest !== controller) return;
      setStatus(error.name === 'AbortError' ? '请求超时，请重试。' : error.message || '文章加载失败，请重试。', true);
      if (id !== null) {
        var back = document.createElement('a');
        back.href = pageURL(readPage());
        back.dataset.helpPage = String(readPage());
        back.textContent = '返回列表';
        status.appendChild(document.createTextNode(' '));
        status.appendChild(back);
      }
    } finally { clearTimeout(timeout); }
  }

  container.addEventListener('click', function (event) {
    var link = event.target.closest('a[data-help-page], a[data-help-article], a[data-help-retry], #help-back-link');
    if (!link || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (!link.dataset.helpRetry) history.pushState(null, '', link.href);
    load();
  });
  window.addEventListener('popstate', load);
  load();
})();
