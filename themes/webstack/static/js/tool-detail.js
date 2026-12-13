/**
 * tool-detail.js — 课中互动详情遮罩层
 * 模式 1（默认 / 仅 wechatLink）：展示卡片原有信息 + 工具链接与二维码 + 微信公众号链接与二维码
 * 模式 2（配置 detailImage）：展示作品详情图，点击大图直接打开工具，点击空白处退出遮罩；
 *        若同时配置 wechatLink，右上角悬浮展示同款 #authorCard 展开样式二维码卡片（支持拖动与四角缩放）
 * 依赖: qrcode-lite.js (window.QRCodeLite)
 */
(function (window, document) {
  'use strict';

  var SITE_ORIGIN = (window.location && window.location.origin && /^https?:/i.test(window.location.origin))
    ? (window.location.origin.replace(/\/+$/, '') + '/')
    : 'https://edui123.com/';
  var DETAIL_IMG_BASE = '/images/details/';
  var LQIP_DATA_URL = '/data/detail-lqip.json';
  var CATE_LABELS = {
    syds: '数与代数',
    txjh: '图形与几何',
    tjgl: '统计与概率',
    zhsj: '综合与实践',
    sxyx: '游戏',
    houke: '候课',
    xiti: '习题',
    other: '其它',
    '1a': '一上', '1b': '一下',
    '2a': '二上', '2b': '二下',
    '3a': '三上', '3b': '三下',
    '4a': '四上', '4b': '四下',
    '5a': '五上', '5b': '五下',
    '6a': '六上', '6b': '六下'
  };
  var GRADE_SET = {
    '1a': true, '1b': true, '2a': true, '2b': true,
    '3a': true, '3b': true, '4a': true, '4b': true,
    '5a': true, '5b': true, '6a': true, '6b': true
  };

  var itemByKey = Object.create(null);
  var itemBySlug = Object.create(null);
  var dataLoaded = false;
  var dataLoading = false;
  var lqipMap = Object.create(null);
  var lqipLoaded = false;
  var lqipLoading = false;
  var lqipCallbacks = [];
  var pendingOpenKey = null;
  var modalEl = null;
  var suppressOverlayClickUntil = 0;

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function normalizeCate(cate) {
    if (!cate) return [];
    if (Array.isArray(cate)) return cate.map(String);
    return [String(cate)];
  }

  function resolveToolUrl(siteLink) {
    var link = String(siteLink || '').trim();
    if (!link) return SITE_ORIGIN;
    if (/^https?:\/\//i.test(link)) return link;
    return SITE_ORIGIN + link.replace(/^\/+/, '');
  }

  function resolveDetailImage(img) {
    var val = String(img || '').trim();
    if (!val) return '';
    if (/^https?:\/\//i.test(val) || val.charAt(0) === '/') return val;
    return DETAIL_IMG_BASE + val.replace(/^\.?\//, '');
  }

  function extractDetailImageName(img) {
    var val = String(img || '').trim();
    if (!val) return '';
    var parts = val.split('/');
    return parts[parts.length - 1] || '';
  }

  function makeSlug(siteLink) {
    var link = String(siteLink || '').trim();
    if (!link) return '';
    if (!/^https?:\/\//i.test(link)) {
      return link.replace(/^\/+|\/+$/g, '');
    }
    return link.replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  }

  function formatDisplayUrl(url) {
    return String(url || '').replace(/^https?:\/\//i, '').replace(/\/$/, '');
  }

  function indexData(data) {
    itemByKey = Object.create(null);
    itemBySlug = Object.create(null);
    if (!data || !Array.isArray(data.list)) return;

    data.list.forEach(function (group) {
      if (!Array.isArray(group.sub)) return;
      group.sub.forEach(function (sub) {
        if (sub.tag !== '课中互动' || !Array.isArray(sub.item)) return;
        sub.item.forEach(function (raw) {
          var item = {
            siteName: raw.siteName || '',
            description: raw.description || '',
            siteLink: raw.siteLink || '',
            fullUrl: resolveToolUrl(raw.siteLink),
            slug: makeSlug(raw.siteLink),
            siteSnip: raw.siteSnip || '',
            siteCate: normalizeCate(raw.siteCate),
            wechatLink: (raw.wechatLink || '').trim(),
            detailImage: resolveDetailImage(raw.detailImage),
            detailImageName: extractDetailImageName(raw.detailImage)
          };
          if (item.siteLink) itemByKey[item.siteLink] = item;
          if (item.slug) itemBySlug[item.slug] = item;
          if (item.fullUrl) itemByKey[item.fullUrl] = item;
        });
      });
    });
    dataLoaded = true;
  }

  function ensureData(callback) {
    if (dataLoaded) {
      if (callback) callback();
      return;
    }
    if (window.__eduiLinksData) {
      indexData(window.__eduiLinksData);
      if (callback) callback();
      return;
    }
    if (dataLoading) {
      var check = setInterval(function () {
        if (dataLoaded) {
          clearInterval(check);
          if (callback) callback();
        }
      }, 40);
      return;
    }
    dataLoading = true;
    var xhr = new XMLHttpRequest();
    xhr.open('GET', '/data/links.json', true);
    xhr.onload = function () {
      dataLoading = false;
      if (xhr.status >= 200 && xhr.status < 400) {
        try {
          var parsed = JSON.parse(xhr.responseText);
          window.__eduiLinksData = parsed;
          indexData(parsed);
        } catch (e) {
          console.error('解析 links.json 失败', e);
        }
      }
      if (callback) callback();
    };
    xhr.onerror = function () {
      dataLoading = false;
      if (callback) callback();
    };
    xhr.send();
  }

  function ensureLqip(callback) {
    if (lqipLoaded) {
      if (callback) callback(lqipMap);
      return;
    }
    if (callback) lqipCallbacks.push(callback);
    if (lqipLoading) return;
    lqipLoading = true;
    var xhr = new XMLHttpRequest();
    xhr.open('GET', LQIP_DATA_URL, true);
    xhr.onload = function () {
      lqipLoading = false;
      lqipLoaded = true;
      if (xhr.status >= 200 && xhr.status < 400) {
        try {
          var parsed = JSON.parse(xhr.responseText);
          if (parsed && typeof parsed === 'object') {
            lqipMap = parsed;
          }
        } catch (e) {}
      }
      var cbs = lqipCallbacks.slice();
      lqipCallbacks = [];
      cbs.forEach(function (fn) { fn(lqipMap); });
    };
    xhr.onerror = function () {
      lqipLoading = false;
      lqipLoaded = true;
      var cbs = lqipCallbacks.slice();
      lqipCallbacks = [];
      cbs.forEach(function (fn) { fn(lqipMap); });
    };
    xhr.send();
  }

  function findItem(key) {
    if (!key) return null;
    var k = String(key).trim();
    if (itemByKey[k]) return itemByKey[k];
    var slug = makeSlug(k);
    if (itemBySlug[slug]) return itemBySlug[slug];
    try {
      var decoded = decodeURIComponent(k);
      if (itemByKey[decoded]) return itemByKey[decoded];
      var dSlug = makeSlug(decoded);
      if (itemBySlug[dSlug]) return itemBySlug[dSlug];
    } catch (e) {}
    return null;
  }

  function clearLingeringTooltips() {
    document.querySelectorAll('.tooltip').forEach(function (tip) {
      if (tip.parentNode) tip.parentNode.removeChild(tip);
    });
  }

  function ensureModalDOM() {
    if (modalEl) return modalEl;
    modalEl = document.getElementById('toolDetailModal');
    if (!modalEl) {
      modalEl = document.createElement('div');
      modalEl.id = 'toolDetailModal';
      modalEl.className = 'td-overlay';
      modalEl.setAttribute('role', 'dialog');
      modalEl.setAttribute('aria-modal', 'true');
      modalEl.setAttribute('aria-hidden', 'true');
      modalEl.innerHTML =
        '<div class="td-dialog" id="tdDialog">' +
          '<div class="td-scroll" id="tdBody"></div>' +
        '</div>' +
        '<div id="tdFloatSlot"></div>';
      document.body.appendChild(modalEl);
    }

    modalEl.addEventListener('click', function (ev) {
      if (Date.now() < suppressOverlayClickUntil) return;
      if (ev.target === modalEl) {
        closeModal();
      }
    });

    return modalEl;
  }

  function renderDefaultMode(item) {
    var hasWechat = Boolean(item.wechatLink);
    var cateHtml = item.siteCate.map(function (c) {
      var label = CATE_LABELS[c] || c;
      var cls = GRADE_SET[c] ? 'td-tag td-tag-grade' : 'td-tag';
      return '<span class="' + cls + '">' + escapeHtml(label) + '</span>';
    }).join('');

    var heroHtml = item.siteSnip
      ? '<div class="td-hero"><img src="' + escapeHtml(item.siteSnip) + '" alt="' + escapeHtml(item.siteName) + '"></div>'
      : '';

    var qrGridClass = hasWechat ? 'td-qr-grid td-qr-grid-two' : 'td-qr-grid td-qr-grid-one';

    var toolQrHtml =
      '<div class="td-qr-item">' +
        '<div class="td-qr-box"><canvas id="tdToolQrCanvas"></canvas></div>' +
        '<div class="td-qr-meta">' +
          '<span class="td-qr-badge">工具链接</span>' +
          '<a class="td-qr-link" id="tdOpenToolLink" href="' + escapeHtml(item.siteLink || item.fullUrl) + '" target="_blank" rel="noopener">' +
            escapeHtml(formatDisplayUrl(item.fullUrl)) +
          '</a>' +
        '</div>' +
      '</div>';

    var wechatQrHtml = hasWechat
      ? '<div class="td-qr-item td-qr-item-wx">' +
          '<div class="td-qr-box"><canvas id="tdWechatQrCanvas"></canvas></div>' +
          '<div class="td-qr-meta">' +
            '<span class="td-qr-badge td-qr-badge-wx">公众号文章</span>' +
            '<a class="td-qr-link td-qr-link-wx" href="' + escapeHtml(item.wechatLink) + '" target="_blank" rel="noopener">查看使用文章</a>' +
          '</div>' +
        '</div>'
      : '';

    var dialog = document.getElementById('tdDialog');
    dialog.classList.remove('td-dialog-poster');
    document.getElementById('tdFloatSlot').innerHTML = '';

    var body = document.getElementById('tdBody');
    body.innerHTML =
      heroHtml +
      '<div class="td-content">' +
        '<div class="td-head">' +
          '<h3 class="td-title">' + escapeHtml(item.siteName) + '</h3>' +
          (cateHtml ? '<div class="td-tags">' + cateHtml + '</div>' : '') +
        '</div>' +
        (item.description ? '<p class="td-desc">' + escapeHtml(item.description) + '</p>' : '') +
        '<div class="' + qrGridClass + '">' +
          toolQrHtml +
          wechatQrHtml +
        '</div>' +
      '</div>';

    body.scrollTop = 0;

    if (window.QRCodeLite) {
      var toolCanvas = document.getElementById('tdToolQrCanvas');
      if (toolCanvas) {
        window.QRCodeLite.renderToCanvas(toolCanvas, item.fullUrl, { size: 132, margin: 2 });
      }
      if (hasWechat) {
        var wxCanvas = document.getElementById('tdWechatQrCanvas');
        if (wxCanvas) {
          window.QRCodeLite.renderToCanvas(wxCanvas, item.wechatLink, { size: 132, margin: 2, dark: '#14532d' });
        }
      }
    }

    var openLink = document.getElementById('tdOpenToolLink');
    if (openLink) {
      openLink.addEventListener('click', function () {
        if (typeof window.__eduiSaveHistory === 'function' && item.siteLink) {
          window.__eduiSaveHistory(item.siteLink);
        }
      });
    }
  }

  function initWxFloatInteractions(el) {
    if (!el) return;
    var MIN_WIDTH = 160;
    var MARGIN = 10;
    var baseWidth = el.getBoundingClientRect().width || 230;
    var state = null;
    var suppressLinkClick = false;

    function clamp(val, min, max) {
      return Math.max(min, Math.min(max, val));
    }

    function onPointerDown(ev) {
      if (ev.button !== undefined && ev.button !== 0) return;

      var handle = ev.target.closest('.td-wx-resize-handle');
      var rect = el.getBoundingClientRect();

      if (handle) {
        ev.preventDefault();
        ev.stopPropagation();
        var dir = handle.getAttribute('data-dir') || 'sw';
        el.style.left = rect.left + 'px';
        el.style.top = rect.top + 'px';
        el.style.right = 'auto';
        el.style.bottom = 'auto';
        el.style.width = rect.width + 'px';
        state = {
          mode: 'resize',
          dir: dir,
          pointerId: ev.pointerId,
          startX: ev.clientX,
          startY: ev.clientY,
          startLeft: rect.left,
          startTop: rect.top,
          startRight: rect.right,
          startBottom: rect.bottom,
          startWidth: rect.width,
          startHeight: rect.height,
          aspect: rect.height / (rect.width || 1),
          moved: true
        };
        el.classList.add('is-resizing');
        try { el.setPointerCapture(ev.pointerId); } catch (e) {}
        return;
      }

      // 拖动卡片整体移动位置（移动超过 4px 才进入拖动，确保单击「查看使用文章」直接跳转微信文章）
      state = {
        mode: 'drag',
        pointerId: ev.pointerId,
        startX: ev.clientX,
        startY: ev.clientY,
        startLeft: rect.left,
        startTop: rect.top,
        width: rect.width,
        height: rect.height,
        moved: false
      };
      window.addEventListener('pointermove', onPointerMove);
      window.addEventListener('pointerup', onPointerEnd);
      window.addEventListener('pointercancel', onPointerEnd);
    }

    function onPointerMove(ev) {
      if (!state || ev.pointerId !== state.pointerId) return;

      var dx = ev.clientX - state.startX;
      var dy = ev.clientY - state.startY;

      if (state.mode === 'drag') {
        if (!state.moved && Math.hypot(dx, dy) < 4) return;
        if (!state.moved) {
          state.moved = true;
          el.classList.add('is-dragging');
          el.style.right = 'auto';
          el.style.bottom = 'auto';
          try { el.setPointerCapture(ev.pointerId); } catch (e) {}
        }
        ev.preventDefault();
        var curW = el.offsetWidth;
        var curH = el.offsetHeight;
        var maxLeft = Math.max(MARGIN, window.innerWidth - curW - MARGIN);
        var maxTop = Math.max(MARGIN, window.innerHeight - curH - MARGIN);
        var nextLeft = clamp(state.startLeft + dx, MARGIN, maxLeft);
        var nextTop = clamp(state.startTop + dy, MARGIN, maxTop);
        el.style.left = nextLeft + 'px';
        el.style.top = nextTop + 'px';
        return;
      }

      if (state.mode === 'resize') {
        ev.preventDefault();
        var dir = state.dir;
        var aspect = state.aspect || 1.15;

        // 计算相对锚点角的等比缩放目标宽度
        var candWFromX = (dir === 'sw' || dir === 'nw') ? (state.startWidth - dx) : (state.startWidth + dx);
        var candHFromY = (dir === 'nw' || dir === 'ne') ? (state.startHeight - dy) : (state.startHeight + dy);
        var candWFromY = candHFromY / aspect;

        // 按水平/垂直中变化幅度更大的一侧决定等比缩放尺寸
        var deltaWFromX = candWFromX - state.startWidth;
        var deltaWFromY = candWFromY - state.startWidth;
        var targetW = Math.abs(deltaWFromX) >= Math.abs(deltaWFromY) ? candWFromX : candWFromY;

        // 同时受视口宽高边界约束，确保严格等比且不超出视口
        var maxWByX = (dir === 'sw' || dir === 'nw')
          ? (state.startRight - MARGIN)
          : (window.innerWidth - MARGIN - state.startLeft);
        var maxHByY = (dir === 'nw' || dir === 'ne')
          ? (state.startBottom - MARGIN)
          : (window.innerHeight - MARGIN - state.startTop);
        var maxW = Math.min(520, maxWByX, maxHByY / aspect);
        var nextW = clamp(targetW, Math.min(MIN_WIDTH, maxW), Math.max(MIN_WIDTH, maxW));

        el.style.width = nextW + 'px';
        el.style.setProperty('--wx-scale', (nextW / baseWidth).toFixed(4));

        var actualW = el.offsetWidth;
        var actualH = el.offsetHeight;
        if (dir === 'sw' || dir === 'nw') {
          el.style.left = clamp(state.startRight - actualW, MARGIN, window.innerWidth - actualW - MARGIN) + 'px';
        } else {
          el.style.left = clamp(state.startLeft, MARGIN, window.innerWidth - actualW - MARGIN) + 'px';
        }
        if (dir === 'nw' || dir === 'ne') {
          el.style.top = clamp(state.startBottom - actualH, MARGIN, window.innerHeight - actualH - MARGIN) + 'px';
        } else {
          el.style.top = clamp(state.startTop, MARGIN, window.innerHeight - actualH - MARGIN) + 'px';
        }
      }
    }

    function onPointerEnd(ev) {
      if (!state || ev.pointerId !== state.pointerId) return;
      var hadMoved = state.moved;
      el.classList.remove('is-dragging', 'is-resizing');
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerEnd);
      window.removeEventListener('pointercancel', onPointerEnd);
      try {
        if (el.hasPointerCapture && el.hasPointerCapture(ev.pointerId)) {
          el.releasePointerCapture(ev.pointerId);
        }
      } catch (e) {}
      state = null;
      if (hadMoved) {
        suppressLinkClick = true;
        suppressOverlayClickUntil = Date.now() + 260;
        setTimeout(function () { suppressLinkClick = false; }, 120);
      }
    }

    el.addEventListener('pointerdown', onPointerDown);
    el.addEventListener('pointermove', onPointerMove);
    el.addEventListener('pointerup', onPointerEnd);
    el.addEventListener('pointercancel', onPointerEnd);

    el.addEventListener('click', function (ev) {
      ev.stopPropagation();
      if (suppressLinkClick) {
        ev.preventDefault();
      }
    });
  }

  function renderPosterMode(item) {
    var hasWechat = Boolean(item.wechatLink);
    var dialog = document.getElementById('tdDialog');
    dialog.classList.add('td-dialog-poster');

    var lqipSrc = (item.detailImageName && lqipMap[item.detailImageName]) || '';

    var body = document.getElementById('tdBody');
    body.innerHTML =
      '<div class="td-poster-wrap">' +
        '<a class="td-poster-link" id="tdPosterOpenLink" href="' + escapeHtml(item.siteLink || item.fullUrl) + '" target="_blank" rel="noopener" title="点击打开工具">' +
          '<div class="td-poster-stage" id="tdPosterStage">' +
            '<img class="td-poster-lqip" id="tdPosterLqip" src="' + escapeHtml(lqipSrc) + '" alt="" aria-hidden="true">' +
            '<img class="td-poster-img" id="tdPosterImg" src="' + escapeHtml(item.detailImage) + '" alt="' + escapeHtml(item.siteName) + '作品详情" decoding="async">' +
          '</div>' +
        '</a>' +
      '</div>';
    body.scrollTop = 0;

    var stageEl = document.getElementById('tdPosterStage');
    var lqipEl = document.getElementById('tdPosterLqip');
    var imgEl = document.getElementById('tdPosterImg');
    var revealFull = function () {
      if (stageEl) stageEl.classList.add('is-loaded');
    };

    if (imgEl) {
      if (imgEl.complete && imgEl.naturalWidth > 0) {
        revealFull();
      } else {
        imgEl.addEventListener('load', function () {
          if (typeof imgEl.decode === 'function') {
            imgEl.decode().then(revealFull, revealFull);
          } else {
            revealFull();
          }
        }, { once: true });
        imgEl.addEventListener('error', revealFull, { once: true });
      }
    }

    if (!lqipSrc && !lqipLoaded && item.detailImageName) {
      ensureLqip(function (map) {
        if (lqipEl && stageEl && !stageEl.classList.contains('is-loaded') && map[item.detailImageName]) {
          lqipEl.src = map[item.detailImageName];
        }
      });
    }

    var posterLink = document.getElementById('tdPosterOpenLink');
    if (posterLink) {
      posterLink.addEventListener('click', function () {
        if (typeof window.__eduiSaveHistory === 'function' && item.siteLink) {
          window.__eduiSaveHistory(item.siteLink);
        }
      });
    }

    var floatSlot = document.getElementById('tdFloatSlot');
    if (hasWechat) {
      floatSlot.innerHTML =
        '<div class="td-wx-float" id="tdWxFloat">' +
          '<div class="td-wx-float-qr"><canvas id="tdPosterWxCanvas"></canvas></div>' +
          '<a class="td-wx-float-link" href="' + escapeHtml(item.wechatLink) + '" target="_blank" rel="noopener">' +
            '<small class="td-wx-float-badge">公众号</small>' +
            '<span>查看使用文章</span>' +
          '</a>' +
          '<span class="td-wx-resize-handle td-wx-resize-nw" data-dir="nw" aria-hidden="true"></span>' +
          '<span class="td-wx-resize-handle td-wx-resize-ne" data-dir="ne" aria-hidden="true"></span>' +
          '<span class="td-wx-resize-handle td-wx-resize-sw" data-dir="sw" aria-hidden="true" title="拖动等比缩放"></span>' +
          '<span class="td-wx-resize-handle td-wx-resize-se" data-dir="se" aria-hidden="true" title="拖动等比缩放"></span>' +
        '</div>';

      if (window.QRCodeLite) {
        var canvas = document.getElementById('tdPosterWxCanvas');
        if (canvas) {
          window.QRCodeLite.renderToCanvas(canvas, item.wechatLink, { size: 320, margin: 2, dark: '#14532d' });
          canvas.style.width = '100%';
          canvas.style.height = 'auto';
        }
      }

      initWxFloatInteractions(document.getElementById('tdWxFloat'));
    } else {
      floatSlot.innerHTML = '';
    }
  }

  function renderModal(item) {
    ensureModalDOM();
    if (item.detailImage) {
      renderPosterMode(item);
    } else {
      renderDefaultMode(item);
    }

    clearLingeringTooltips();
    modalEl.classList.add('open');
    modalEl.setAttribute('aria-hidden', 'false');
    document.body.classList.add('td-modal-open');

    if (item.slug && window.history && window.history.replaceState) {
      var targetHash = '#detail=' + encodeURIComponent(item.slug);
      if (window.location.hash !== targetHash) {
        window.history.replaceState(null, '', targetHash);
      }
    }
  }

  function closeModal() {
    if (!modalEl || !modalEl.classList.contains('open')) return;
    modalEl.classList.remove('open');
    modalEl.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('td-modal-open');

    if (window.location.hash.indexOf('#detail=') === 0 && window.history && window.history.replaceState) {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    }
  }

  function openToolDetail(key) {
    if (!key) return;
    if (!dataLoaded) {
      pendingOpenKey = key;
      ensureData(function () {
        if (pendingOpenKey) {
          var k = pendingOpenKey;
          pendingOpenKey = null;
          openToolDetail(k);
        }
      });
      return;
    }
    var item = findItem(key);
    if (item) renderModal(item);
  }

  function checkHashAndOpen() {
    var hash = window.location.hash || '';
    if (hash.indexOf('#detail=') === 0) {
      var slug = hash.slice('#detail='.length);
      if (slug) openToolDetail(slug);
    }
  }

  document.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape' && modalEl && modalEl.classList.contains('open')) {
      closeModal();
    }
  });

  window.addEventListener('hashchange', checkHashAndOpen);

  document.addEventListener('DOMContentLoaded', function () {
    ensureModalDOM();
    ensureData(function () {
      checkHashAndOpen();
    });
    var preloadLqip = function () { ensureLqip(); };
    if (typeof window.requestIdleCallback === 'function') {
      window.requestIdleCallback(preloadLqip, { timeout: 1500 });
    } else {
      setTimeout(preloadLqip, 300);
    }
  });

  window.openToolDetail = openToolDetail;
  window.closeToolDetail = closeModal;
})(window, document);
