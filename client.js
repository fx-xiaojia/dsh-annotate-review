/* dsh-annotate-review — Client half. */
window.__ModuleLoader__.load({
  id: 'dsh-annotate-review',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    const MAX_ANNOTATIONS = 40
    const MAX_SHOTS = 6
    const SHOT_EDGE = 900
    const PLUGIN_VERSION = "0.3.1"
    const SHOT_MARGIN = 40

    function norm(url) {
      return String(url || '').split('#')[0]
    }

    function hostOf(url) {
      try { return new URL(url).host } catch (error) { return url }
    }

    // ---- store -------------------------------------------------------------
    // Annotations belong to one Session and one page: the built-in browser is
    // shared by every Session, so buckets must never leak across them.
    const store = { version: 0, byKey: new Map(), activeSessionId: null, activeUrl: null, webviews: 0, injected: 0, iframes: 0, injectError: '', persistError: false }
    const listeners = new Set()

    function emit() {
      store.version += 1
      for (const listener of listeners) {
        try { listener() } catch (error) { /* ignore */ }
      }
    }

    function subscribe(listener) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    }

    function keyOf(sessionId, url) {
      return String(sessionId || 'none') + '|' + String(url || '')
    }

    function listOf(sessionId, url) {
      return store.byKey.get(keyOf(sessionId, url)) || []
    }

    // One storage bucket per session + page URL.
    const STORAGE_PREFIX = 'dsh-annotate-review:v2:'
    const MAX_STORED_PAGES = 40

    function loadPersisted(sessionId, url) {
      try {
        const raw = localStorage.getItem(STORAGE_PREFIX + keyOf(sessionId, url))
        if (!raw) return []
        const parsed = JSON.parse(raw)
        if (Array.isArray(parsed)) return parsed
        return Array.isArray(parsed.items) ? parsed.items : []
      } catch (error) {
        return []
      }
    }

    function trimStorage() {
      try {
        const entries = []
        for (let index = 0; index < localStorage.length; index += 1) {
          const key = localStorage.key(index)
          if (!key || key.indexOf(STORAGE_PREFIX) !== 0) continue
          let at = 0
          try {
            const value = JSON.parse(localStorage.getItem(key) || 'null')
            if (value && typeof value.at === 'number') at = value.at
          } catch (error) { at = 0 }
          entries.push({ key, at })
        }
        if (entries.length <= MAX_STORED_PAGES) return
        entries.sort((left, right) => left.at - right.at)
        const overflow = entries.length - MAX_STORED_PAGES
        for (let index = 0; index < overflow; index += 1) localStorage.removeItem(entries[index].key)
      } catch (error) { /* ignore */ }
    }

    function persist(sessionId, url) {
      try {
        const slim = listOf(sessionId, url).map((item) => {
          const copy = {}
          for (const key of Object.keys(item)) {
            if (key === 'shotData' || key === '__pin') continue
            copy[key] = item[key]
          }
          return copy
        })
        localStorage.setItem(STORAGE_PREFIX + keyOf(sessionId, url), JSON.stringify({ at: Date.now(), items: slim }))
        store.persistError = false
        trimStorage()
      } catch (error) {
        store.persistError = true
      }
    }

    try {
      for (let index = localStorage.length - 1; index >= 0; index -= 1) {
        const key = localStorage.key(index)
        if (key && key.indexOf('dsh-annotate-review:v1:') === 0) localStorage.removeItem(key)
      }
      trimStorage()
    } catch (error) { /* ignore */ }

    function ensure(sessionId, url) {
      const key = keyOf(sessionId, url)
      if (!store.byKey.has(key)) store.byKey.set(key, loadPersisted(sessionId, url))
      return store.byKey.get(key)
    }

    function clearUrl(sessionId, url) {
      const key = keyOf(sessionId, url)
      store.byKey.delete(key)
      try { localStorage.removeItem(STORAGE_PREFIX + key) } catch (error) { /* ignore */ }
      emit()
    }

    function setActiveSession(sessionId) {
      const next = sessionId || null
      if (store.activeSessionId === next) return
      store.activeSessionId = next
      emit()
    }

    // ---- overlay source ----------------------------------------------------
    // The desktop shell runs on the dsh-app: protocol, so the overlay is
    // embedded into this bundle by scripts/build-client.mjs at build time.
    const OVERLAY_SOURCE = "/* dsh-annotate-review — page overlay (injected into the guest page). */\n(function () {\n  'use strict'\n\n  var VERSION = (window.__DSH_ANNO_BUILD_VERSION__ || 'dev')\n  if (window.__DSH_ANNO__ && window.__DSH_ANNO__.version === VERSION) return\n  if (window.__DSH_ANNO__) {\n    try { window.__DSH_ANNO__.destroy() } catch (error) { /* ignore */ }\n  }\n\n  var HOST_ATTR = 'data-dsh-anno-host'\n  var TRACKED = ['data-testid', 'data-test', 'data-cy', 'aria-label', 'name']\n  var mode = 'off' // off | pick | text\n  var annotations = []\n  var events = []\n  var seq = 0\n  var drag = null\n  var pending = null\n  var editorOpen = false\n  var passthrough = false\n  var rafScheduled = false\n\n  var host = document.createElement('div')\n  host.setAttribute(HOST_ATTR, '')\n  host.style.cssText = 'position:fixed;inset:0;width:0;height:0;z-index:2147483646;pointer-events:none;'\n  var shadow = host.attachShadow({ mode: 'open' })\n  shadow.innerHTML = [\n    '<style>',\n    ':host{all:initial}',\n    '.root,.root *{box-sizing:border-box;font-family:-apple-system,BlinkMacSystemFont,\"Segoe UI\",Roboto,\"Helvetica Neue\",Arial,sans-serif}',\n    '.catcher{position:fixed;inset:0;pointer-events:none;cursor:crosshair}',\n    '.catcher[data-on]{pointer-events:auto}',\n    '.catcher[data-passthrough]{pointer-events:none!important}',\n    '.hl{position:fixed;display:none;border:2px solid #4D6BFE;background:rgba(77,107,254,.12);border-radius:2px;pointer-events:none;z-index:2}',\n    '.hl-tag{position:fixed;display:none;background:#4D6BFE;color:#fff;font-size:11px;line-height:1;padding:3px 6px;border-radius:4px;pointer-events:none;white-space:nowrap;z-index:3}',\n    '.region{position:fixed;display:none;border:2px dashed #4D6BFE;background:rgba(77,107,254,.12);pointer-events:none;z-index:2}',\n    '.locate{position:fixed;display:none;border:2px solid #4D6BFE;background:rgba(77,107,254,.16);pointer-events:none;z-index:5;border-radius:3px;box-shadow:0 0 0 4px rgba(77,107,254,.18)}',\n    '.pins{position:fixed;inset:0;pointer-events:none;z-index:4}',\n    '.pin{position:fixed;width:22px;height:22px;margin:-11px 0 0 -11px;border-radius:999px;border:0;background:#4D6BFE;color:#fff;font-size:11px;font-weight:600;display:flex;align-items:center;justify-content:center;box-shadow:0 2px 8px rgba(0,0,0,.35);pointer-events:auto;cursor:pointer;padding:0}',\n    '.pin[data-stale]{background:#8a8f99}',\n    '.fab{position:fixed;right:16px;bottom:16px;width:40px;height:40px;border-radius:999px;border:0;background:#4D6BFE;color:#fff;font-size:18px;box-shadow:0 6px 20px rgba(0,0,0,.28);pointer-events:auto;cursor:pointer;display:flex;align-items:center;justify-content:center;z-index:6;padding:0}',\n    '.fab[data-open]{background:#2f3a6b}',\n    '.fab .badge{position:absolute;top:-4px;right:-4px;min-width:18px;height:18px;border-radius:9px;background:#111;color:#fff;font-size:10px;line-height:18px;padding:0 4px;display:none}',\n    '.fab .badge[data-show]{display:block}',\n    '.listbtn{position:fixed;right:64px;bottom:16px;height:40px;border-radius:999px;border:1px solid rgba(0,0,0,.12);background:#fff;color:#222;font-size:12px;padding:0 12px;box-shadow:0 6px 20px rgba(0,0,0,.18);pointer-events:auto;cursor:pointer;display:none;z-index:6}',\n    '.listbtn[data-show]{display:block}',\n    '.toolbar{position:fixed;top:10px;left:50%;transform:translateX(-50%);display:none;align-items:center;gap:4px;background:rgba(24,24,27,.94);color:#fff;padding:4px;border-radius:10px;box-shadow:0 6px 20px rgba(0,0,0,.25);pointer-events:auto;z-index:7}',\n    '.toolbar[data-show]{display:flex}',\n    '.mode{border:0;background:transparent;color:#cfcfcf;padding:5px 10px;border-radius:7px;cursor:pointer;font-size:12px;line-height:1;white-space:nowrap}',\n    '.mode[data-active]{background:#4D6BFE;color:#fff}',\n    '.hint{font-size:11px;color:#a9a9a9;padding:0 8px;white-space:nowrap}',\n    '.editor{position:fixed;display:none;width:300px;background:#fff;color:#111;border-radius:10px;box-shadow:0 10px 34px rgba(0,0,0,.3);padding:10px;pointer-events:auto;z-index:8}',\n    '.editor[data-show]{display:block}',\n    '.editor .title{font-size:11px;color:#666;margin:0 0 6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',\n    '.editor textarea{width:100%;height:64px;resize:vertical;border:1px solid #d9d9d9;border-radius:6px;padding:6px;font-size:13px;line-height:1.4;color:#111;background:#fff;outline:none}',\n    '.editor textarea:focus{border-color:#4D6BFE}',\n    '.row{display:flex;align-items:center;justify-content:space-between;gap:6px;margin-top:6px}',\n    '.note{font-size:11px;color:#999;white-space:nowrap}',\n    '.btn{border:1px solid #d9d9d9;background:#fff;color:#333;border-radius:6px;padding:4px 10px;font-size:12px;cursor:pointer;line-height:1.2}',\n    '.btn.primary{background:#4D6BFE;border-color:#4D6BFE;color:#fff}',\n    '.panel{position:fixed;right:16px;bottom:64px;width:320px;max-height:52vh;overflow:auto;background:#fff;color:#111;border-radius:10px;box-shadow:0 10px 34px rgba(0,0,0,.3);padding:8px;display:none;pointer-events:auto;z-index:7}',\n    '.panel[data-show]{display:block}',\n    '.item{display:flex;gap:6px;padding:6px 4px;border-bottom:1px solid #f0f0f0;font-size:12px;line-height:1.45}',\n    '.item:last-child{border-bottom:0}',\n    '.item .n{flex:none;width:18px;height:18px;border-radius:9px;background:#4D6BFE;color:#fff;display:flex;align-items:center;justify-content:center;font-size:10px;margin-top:1px}',\n    '.item .body{flex:1;min-width:0}',\n    '.item .kind{color:#888;font-size:11px}',\n    '.item .text{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#333}',\n    '.item .comment{color:#111;word-break:break-word}',\n    '.item .del{flex:none;border:0;background:transparent;color:#c33;cursor:pointer;font-size:11px;padding:0 2px}',\n    '.empty{padding:10px;color:#888;font-size:12px;text-align:center}',\n    '.toast{position:fixed;left:50%;bottom:76px;transform:translateX(-50%);background:rgba(20,20,24,.94);color:#fff;font-size:12px;line-height:1.4;padding:8px 12px;border-radius:8px;display:none;pointer-events:none;z-index:9;max-width:78%;text-align:center;box-shadow:0 6px 20px rgba(0,0,0,.3)}',\n    '.toast[data-show]{display:block}',\n    '</style>',\n    '<div class=\"root\">',\n    '  <div class=\"catcher\"></div>',\n    '  <div class=\"hl\"></div>',\n    '  <div class=\"hl-tag\"></div>',\n    '  <div class=\"region\"></div>',\n    '  <div class=\"locate\"></div>',\n    '  <div class=\"pins\"></div>',\n    '  <button class=\"fab\" type=\"button\" title=\"批注\">✎<span class=\"badge\"></span></button>',\n    '  <button class=\"listbtn\" type=\"button\">批注列表</button>',\n    '  <div class=\"toast\"></div>',\n    '  <div class=\"toolbar\">',\n    '    <button class=\"mode\" type=\"button\" data-mode=\"pick\">元素 / 区域</button>',\n    '    <span class=\"hint\">Esc 退出 · 按住 Space 操作网页</span>',\n    '  </div>',\n    '  <div class=\"editor\">',\n    '    <p class=\"title\"></p>',\n    '    <textarea placeholder=\"要改什么？\"></textarea>',\n    '    <div class=\"row\">',\n    '      <span class=\"note\">Ctrl+Enter 保存</span>',\n    '      <span>',\n    '        <button class=\"btn cancel\" type=\"button\">取消</button>',\n    '        <button class=\"btn primary save\" type=\"button\">保存</button>',\n    '      </span>',\n    '    </div>',\n    '  </div>',\n    '  <div class=\"panel\"><div class=\"list\"></div></div>',\n    '</div>',\n  ].join('')\n\n  var catcher = shadow.querySelector('.catcher')\n  var hl = shadow.querySelector('.hl')\n  var hlTag = shadow.querySelector('.hl-tag')\n  var regionEl = shadow.querySelector('.region')\n  var locateEl = shadow.querySelector('.locate')\n  var pinsEl = shadow.querySelector('.pins')\n  var fab = shadow.querySelector('.fab')\n  var badge = shadow.querySelector('.badge')\n  var listBtn = shadow.querySelector('.listbtn')\n  var toolbar = shadow.querySelector('.toolbar')\n  var editor = shadow.querySelector('.editor')\n  var editorTitle = shadow.querySelector('.title')\n  var textarea = shadow.querySelector('textarea')\n  var panel = shadow.querySelector('.panel')\n  var listEl = shadow.querySelector('.list')\n  var toastEl = shadow.querySelector('.toast')\n\n  // Entry mode: 'toolbar' hides the in-page floating buttons (the client put\n  // the entry in the browser toolbar); 'float' shows them as a fallback.\n  function setEntry(kind) {\n    if (kind === 'float') {\n      fab.style.display = 'flex'\n      listBtn.style.display = ''\n    } else {\n      fab.style.display = 'none'\n      listBtn.style.display = 'none'\n    }\n  }\n\n  var MAX_ANNOTATIONS = 40\n  var editingId = null\n  var toastTimer = 0\n  var locateTimer = 0\n\n  function showLocateBox(rect) {\n    if (!rect) return\n    locateEl.style.display = 'block'\n    locateEl.style.left = Math.max(0, rect.x) + 'px'\n    locateEl.style.top = Math.max(0, rect.y) + 'px'\n    locateEl.style.width = Math.max(2, rect.w) + 'px'\n    locateEl.style.height = Math.max(2, rect.h) + 'px'\n    if (locateTimer) clearTimeout(locateTimer)\n    locateTimer = setTimeout(function () { locateEl.style.display = 'none' }, 1800)\n  }\n\n  function showToast(text) {\n    toastEl.textContent = String(text || '')\n    toastEl.setAttribute('data-show', '')\n    if (toastTimer) clearTimeout(toastTimer)\n    toastTimer = setTimeout(function () { toastEl.removeAttribute('data-show') }, 2600)\n  }\n\n  function on(target, type, handler, options) {\n    target.addEventListener(type, handler, options)\n    return function () { target.removeEventListener(type, handler, options) }\n  }\n\n  function cssEscape(value) {\n    var text = String(value)\n    if (window.CSS && typeof window.CSS.escape === 'function') return window.CSS.escape(text)\n    return text.replace(/[^a-zA-Z0-9_-]/g, function (ch) { return '\\\\' + ch })\n  }\n\n  function rectOf(el) {\n    var r = el.getBoundingClientRect()\n    var x = Math.max(0, Math.min(Math.round(r.left), Math.max(0, window.innerWidth - 2)))\n    var y = Math.max(0, Math.min(Math.round(r.top), Math.max(0, window.innerHeight - 2)))\n    var w = Math.max(2, Math.min(Math.round(r.width), window.innerWidth - x))\n    var h = Math.max(2, Math.min(Math.round(r.height), window.innerHeight - y))\n    return { x: x, y: y, w: w, h: h }\n  }\n\n  function clampRect(r) {\n    var x = Math.max(0, Math.min(r.x, window.innerWidth - 2))\n    var y = Math.max(0, Math.min(r.y, window.innerHeight - 2))\n    var w = Math.max(2, Math.min(r.w, window.innerWidth - x))\n    var h = Math.max(2, Math.min(r.h, window.innerHeight - y))\n    return { x: x, y: y, w: w, h: h }\n  }\n\n  function anchorSelectorOf(node) {\n    try {\n      if (node.id && /^[A-Za-z][\\w-]*$/.test(node.id)) {\n        var idSelector = '#' + cssEscape(node.id)\n        if (document.querySelectorAll(idSelector).length === 1) return idSelector\n      }\n      for (var i = 0; i < TRACKED.length; i += 1) {\n        var value = node.getAttribute(TRACKED[i])\n        if (value) {\n          var attrSelector = '[' + TRACKED[i] + '=\"' + value.replace(/\"/g, '\\\\\"') + '\"]'\n          if (document.querySelectorAll(attrSelector).length === 1) return attrSelector\n        }\n      }\n    } catch (error) { /* ignore */ }\n    return ''\n  }\n\n  function pathSegmentOf(node) {\n    var tag = node.tagName.toLowerCase()\n    var index = 1\n    var sibling = node\n    while ((sibling = sibling.previousElementSibling)) {\n      if (sibling.tagName === node.tagName) index += 1\n    }\n    return tag + ':nth-of-type(' + index + ')'\n  }\n\n  function uniqueSelector(selector) {\n    if (!selector) return false\n    try { return document.querySelectorAll(selector).length === 1 } catch (error) { return false }\n  }\n\n  function domPathOf(el) {\n    var parts = []\n    var node = el\n    var depth = 0\n    while (node && node.nodeType === 1 && depth < 6) {\n      parts.unshift(pathSegmentOf(node))\n      node = node.parentElement\n      depth += 1\n    }\n    return parts.join(' > ')\n  }\n\n  function selectorFor(el) {\n    var own = anchorSelectorOf(el)\n    if (own) return own\n    var parts = []\n    var node = el\n    var depth = 0\n    var anchored = false\n    while (node && node.nodeType === 1 && depth < 6) {\n      var anchor = anchorSelectorOf(node)\n      if (anchor) {\n        parts.unshift(anchor)\n        anchored = true\n        break\n      }\n      parts.unshift(pathSegmentOf(node))\n      node = node.parentElement\n      depth += 1\n    }\n    var candidate = parts.join(' > ')\n    if (anchored && uniqueSelector(candidate)) return candidate\n    return domPathOf(el)\n  }\n\n  function textOf(el) {\n    var raw = ''\n    try { raw = el.innerText || el.textContent || '' } catch (error) { raw = '' }\n    return String(raw).replace(/\\s+/g, ' ').trim().slice(0, 140)\n  }\n\n  function sourceOf(el) {\n    try {\n      var keys = Object.keys(el)\n      for (var k = 0; k < keys.length; k += 1) {\n        if (!/^__reactFiber\\$|^__reactInternalInstance\\$/.test(keys[k])) continue\n        var fiber = el[keys[k]]\n        var components = []\n        var node = fiber\n        for (var i = 0; node && i < 8; i += 1) {\n          var type = node.type\n          var name = typeof type === 'function' ? (type.displayName || type.name || '') : ''\n          if (name && name.length > 2 && components.indexOf(name) === -1) components.push(name)\n          var src = node._debugSource\n          if (!src && node._debugOwner && node._debugOwner._debugSource) src = node._debugOwner._debugSource\n          if (!src && Array.isArray(node._debugInfo)) {\n            for (var d = 0; d < node._debugInfo.length; d += 1) {\n              var info = node._debugInfo[d]\n              if (info && info.fileName) { src = info; break }\n            }\n          }\n          if (src && src.fileName) {\n            return {\n              source: { file: String(src.fileName), line: src.lineNumber || 0 },\n              components: components.slice(0, 5),\n            }\n          }\n          node = node.return\n        }\n        return { source: null, components: components.slice(0, 5) }\n      }\n      var vue = el.__vueParentComponent\n      if (vue && vue.type && (vue.type.__file || vue.type.__name)) {\n        var chain = []\n        var cursor = vue\n        for (var v = 0; cursor && v < 6; v += 1) {\n          var vn = cursor.type && (cursor.type.__name || cursor.type.name)\n          if (vn && chain.indexOf(vn) === -1) chain.push(vn)\n          cursor = cursor.parent\n        }\n        var file = vue.type.__file ? String(vue.type.__file) : ''\n        return { source: file ? { file: file, line: 0 } : null, components: chain.slice(0, 5) }\n      }\n    } catch (error) { /* ignore */ }\n    return { source: null, components: [] }\n  }\n\n  function elementsAt(x, y) {\n    var list = []\n    try { list = document.elementsFromPoint(x, y) || [] } catch (error) { list = [] }\n    var out = []\n    for (var i = 0; i < list.length; i += 1) {\n      var el = list[i]\n      if (!el || el === host || host.contains(el)) continue\n      if (el === document.documentElement || el === document.body) continue\n      out.push(el)\n    }\n    return out\n  }\n\n  function showHighlight(el) {\n    if (!el) {\n      hl.style.display = 'none'\n      hlTag.style.display = 'none'\n      return\n    }\n    var r = el.getBoundingClientRect()\n    hl.style.display = 'block'\n    hl.style.left = r.left + 'px'\n    hl.style.top = r.top + 'px'\n    hl.style.width = r.width + 'px'\n    hl.style.height = r.height + 'px'\n    var label = el.tagName.toLowerCase()\n    if (el.id) label += '#' + el.id\n    else if (el.className && typeof el.className === 'string') {\n      var cls = el.className.trim().split(/\\s+/).slice(0, 2).join('.')\n      if (cls) label += '.' + cls\n    }\n    label += '  ' + Math.round(r.width) + '×' + Math.round(r.height)\n    hlTag.textContent = label\n    hlTag.style.display = 'block'\n    var top = r.top > 22 ? r.top - 20 : r.top + r.height + 2\n    hlTag.style.left = Math.max(2, r.left) + 'px'\n    hlTag.style.top = top + 'px'\n  }\n\n  function hideRegion() {\n    regionEl.style.display = 'none'\n  }\n\n  function selectionRect() {\n    var sel = window.getSelection()\n    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return null\n    var range = sel.getRangeAt(0)\n    var rect = range.getBoundingClientRect()\n    if (!rect || (!rect.width && !rect.height)) return null\n    return {\n      rect: {\n        x: Math.round(rect.left),\n        y: Math.round(rect.top),\n        w: Math.max(2, Math.round(rect.width)),\n        h: Math.max(2, Math.round(rect.height)),\n      },\n      text: sel.toString().replace(/\\s+/g, ' ').trim().slice(0, 400),\n      anchor: sel.anchorNode,\n    }\n  }\n\n  function contextualQuote(anchorNode, quoteLength) {\n    var node = anchorNode\n    if (!node) return { prefix: '', suffix: '' }\n    if (node.nodeType !== 3) node = node.firstChild\n    if (!node || node.nodeType !== 3) return { prefix: '', suffix: '' }\n    var data = String(node.data || '')\n    var sel = window.getSelection()\n    var range = sel && sel.rangeCount ? sel.getRangeAt(0) : null\n    var offset = 0\n    if (range && range.startContainer === node) offset = range.startOffset\n    var length = Math.max(0, quoteLength || 0)\n    return {\n      prefix: data.slice(Math.max(0, offset - 32), offset),\n      suffix: data.slice(offset + length, offset + length + 32),\n    }\n  }\n\n  function openEditor(target, anchor, existing) {\n    pending = target\n    editingId = existing ? existing.id : null\n    editorOpen = true\n    editorTitle.textContent = existing ? '编辑批注' : (target.summary || '批注')\n    textarea.value = existing ? String(existing.comment || '') : ''\n    var width = 300\n    var height = 132\n    var left = Math.max(8, Math.min(anchor.x, window.innerWidth - width - 8))\n    var top = anchor.y + 10\n    if (top + height > window.innerHeight - 8) top = Math.max(8, anchor.y - height - 10)\n    editor.style.left = left + 'px'\n    editor.style.top = top + 'px'\n    editor.setAttribute('data-show', '')\n    setTimeout(function () { try { textarea.focus() } catch (error) { /* ignore */ } }, 0)\n  }\n\n  function closeEditor() {\n    editorOpen = false\n    pending = null\n    editingId = null\n    editor.removeAttribute('data-show')\n    hideRegion()\n    locateEl.style.display = 'none'\n    hl.style.display = 'none'\n    hlTag.style.display = 'none'\n  }\n\n  function viewportRectOf(a) {\n    if (!a || !a.rect) return null\n    var top = typeof a.docY === 'number' ? a.docY - window.scrollY : a.rect.y\n    return { x: a.rect.x, y: top, w: a.rect.w, h: a.rect.h }\n  }\n\n  /** Outline the annotation being edited: dashed box for regions, element outline for elements. */\n  function showEditBox(a) {\n    if (a.kind === 'element' && a.selector) {\n      try {\n        var el = document.querySelector(a.selector)\n        if (el) {\n          var elRect = el.getBoundingClientRect()\n          if (elRect.top < 0 || elRect.bottom > window.innerHeight) {\n            el.scrollIntoView({ block: 'center', inline: 'nearest' })\n          }\n          showHighlight(el)\n          return rectOf(el)\n        }\n      } catch (error) { /* ignore */ }\n    }\n    var vr = viewportRectOf(a)\n    if (!vr) return null\n    if (vr.y < 0 || vr.y + vr.h > window.innerHeight) {\n      var docY = typeof a.docY === 'number' ? a.docY : a.rect.y + window.scrollY\n      window.scrollTo(0, Math.max(0, docY - window.innerHeight / 2 + vr.h / 2))\n      vr = viewportRectOf(a)\n      if (!vr) return null\n    }\n    if (a.kind === 'region') {\n      regionEl.style.display = 'block'\n      regionEl.style.left = Math.max(0, vr.x) + 'px'\n      regionEl.style.top = Math.max(0, vr.y) + 'px'\n      regionEl.style.width = Math.max(2, vr.w) + 'px'\n      regionEl.style.height = Math.max(2, vr.h) + 'px'\n    } else {\n      showLocateBox(vr)\n    }\n    return vr\n  }\n\n  function addPin(a, number) {\n    var pin = document.createElement('button')\n    pin.type = 'button'\n    pin.className = 'pin'\n    pin.textContent = String(number || (annotations.length))\n    pin.title = a.comment || a.text || a.quote || a.tag || ''\n    if (a.stale) pin.setAttribute('data-stale', '')\n    pin.style.left = a.rect.x + 'px'\n    pin.style.top = a.rect.y + 'px'\n    pin.addEventListener('click', function (event) {\n      event.stopPropagation()\n      openPanel()\n    })\n    pinsEl.appendChild(pin)\n    a.__pin = pin\n  }\n\n  function renderPins() {\n    while (pinsEl.firstChild) pinsEl.removeChild(pinsEl.firstChild)\n    for (var i = 0; i < annotations.length; i += 1) {\n      annotations[i].__pin = null\n      addPin(annotations[i], i + 1)\n    }\n    var count = annotations.length\n    badge.textContent = String(count)\n    if (count > 0) badge.setAttribute('data-show', '')\n    else badge.removeAttribute('data-show')\n    if (count > 0) listBtn.setAttribute('data-show', '')\n    else listBtn.removeAttribute('data-show')\n    renderPanel()\n  }\n\n  function renderPanel() {\n    while (listEl.firstChild) listEl.removeChild(listEl.firstChild)\n    if (annotations.length === 0) {\n      var empty = document.createElement('div')\n      empty.className = 'empty'\n      empty.textContent = '还没有批注'\n      listEl.appendChild(empty)\n      return\n    }\n    annotations.forEach(function (a, index) {\n      var item = document.createElement('div')\n      item.className = 'item'\n      var n = document.createElement('span')\n      n.className = 'n'\n      n.textContent = String(index + 1)\n      var body = document.createElement('div')\n      body.className = 'body'\n      var kind = document.createElement('div')\n      kind.className = 'kind'\n      kind.textContent = a.kind === 'region' ? '区域' : a.kind === 'text' ? '文字' : '元素'\n      var text = document.createElement('div')\n      text.className = 'text'\n      text.textContent = a.kind === 'region' ? '(' + a.rect.x + ', ' + a.rect.y + ')' : (a.quote || a.text || a.tag || '')\n      body.appendChild(kind)\n      body.appendChild(text)\n      if (a.comment) {\n        var comment = document.createElement('div')\n        comment.className = 'comment'\n        comment.textContent = a.comment\n        body.appendChild(comment)\n      }\n      var actions = document.createElement('div')\n      actions.style.cssText = 'flex:none;display:flex;gap:4px;align-items:flex-start'\n      var edit = document.createElement('button')\n      edit.type = 'button'\n      edit.className = 'del'\n      edit.style.color = '#4D6BFE'\n      edit.textContent = '编辑'\n      edit.title = '定位并编辑'\n      edit.addEventListener('click', function (event) {\n        event.stopPropagation()\n        editAnnotation(a.id)\n      })\n      var del = document.createElement('button')\n      del.type = 'button'\n      del.className = 'del'\n      del.textContent = '删除'\n      del.addEventListener('click', function (event) {\n        event.stopPropagation()\n        removeAnnotation(a.id)\n      })\n      actions.appendChild(edit)\n      actions.appendChild(del)\n      item.appendChild(n)\n      item.appendChild(body)\n      item.appendChild(actions)\n      listEl.appendChild(item)\n    })\n    var clear = document.createElement('button')\n    clear.type = 'button'\n    clear.className = 'btn'\n    clear.style.margin = '6px 0 2px'\n    clear.textContent = '清空全部'\n    clear.addEventListener('click', function () { clearAll() })\n    listEl.appendChild(clear)\n  }\n\n  function openPanel() {\n    panel.setAttribute('data-show', '')\n    renderPanel()\n  }\n\n  function closePanel() { panel.removeAttribute('data-show') }\n\n  function togglePanel() {\n    if (panel.hasAttribute('data-show')) closePanel()\n    else openPanel()\n  }\n\n  function removeAnnotation(id) {\n    var next = []\n    for (var i = 0; i < annotations.length; i += 1) {\n      if (annotations[i].id === id) events.push({ type: 'del', id: id })\n      else next.push(annotations[i])\n    }\n    annotations = next\n    renderPins()\n    if (annotations.length === 0) closePanel()\n  }\n\n  function resetSilent() {\n    events = []\n    annotations = []\n    closeEditor()\n    renderPins()\n    closePanel()\n    hideRegion()\n    hl.style.display = 'none'\n    hlTag.style.display = 'none'\n  }\n\n  function clearAll() {\n    annotations = []\n    events.push({ type: 'clear' })\n    renderPins()\n    closePanel()\n    hideRegion()\n    hl.style.display = 'none'\n    hlTag.style.display = 'none'\n  }\n\n  function saveAnnotation() {\n    if (!pending) return\n    if (!editingId && annotations.length >= MAX_ANNOTATIONS) {\n      showToast('本页最多 ' + MAX_ANNOTATIONS + ' 条批注，请先发送或删除')\n      return\n    }\n    var comment = textarea.value.trim()\n    if (editingId) {\n      var index = -1\n      for (var i = 0; i < annotations.length; i += 1) {\n        if (annotations[i].id === editingId) { index = i; break }\n      }\n      if (index !== -1) {\n        var updated = annotations[index]\n        updated.comment = comment\n        updated.updatedAt = Date.now()\n        events.push({ type: 'add', annotation: updated })\n      }\n      closeEditor()\n      renderPins()\n      openPanel()\n      return\n    }\n    var a = {\n      id: 'a' + (++seq),\n      url: location.href,\n      kind: pending.kind,\n      selector: pending.selector || '',\n      domPath: pending.domPath || '',\n      tag: pending.tag || '',\n      role: pending.role || '',\n      label: pending.label || '',\n      text: pending.text || '',\n      quote: pending.quote || '',\n      prefix: pending.prefix || '',\n      suffix: pending.suffix || '',\n      hits: pending.hits || [],\n      html: pending.html || '',\n      source: pending.source || null,\n      components: pending.components || [],\n      rect: pending.rect,\n      docY: typeof pending.docY === 'number' ? pending.docY : pending.rect.y + window.scrollY,\n      comment: comment,\n      createdAt: Date.now(),\n    }\n    annotations.push(a)\n    events.push({ type: 'add', annotation: a })\n    addPin(a, annotations.length)\n    closeEditor()\n    try { window.getSelection().removeAllRanges() } catch (error) { /* ignore */ }\n    hideRegion()\n    renderPins()\n    openPanel()\n  }\n\n  function editAnnotation(id) {\n    for (var i = 0; i < annotations.length; i += 1) {\n      if (annotations[i].id !== id) continue\n      var a = annotations[i]\n      var anchorRect = showEditBox(a)\n      openEditor({\n        kind: a.kind,\n        summary: a.kind === 'region' ? '区域' : (a.quote || a.text || a.tag || ''),\n      }, anchorRect\n        ? { x: anchorRect.x, y: anchorRect.y + anchorRect.h }\n        : { x: a.rect ? a.rect.x : 40, y: a.rect ? a.rect.y : 40 }, a)\n      return\n    }\n  }\n\n  function locateAnnotation(id) {\n    for (var i = 0; i < annotations.length; i += 1) {\n      var a = annotations[i]\n      if (a.id !== id) continue\n      if (a.kind === 'element' && a.selector) {\n        try {\n          var el = document.querySelector(a.selector)\n          if (el) {\n            el.scrollIntoView({ block: 'center', inline: 'nearest' })\n            showHighlight(el)\n            setTimeout(function () { hl.style.display = 'none'; hlTag.style.display = 'none' }, 1400)\n            a.docY = el.getBoundingClientRect().top + window.scrollY\n            scheduleReposition()\n            return\n          }\n        } catch (error) { /* ignore */ }\n      }\n      if (typeof a.docY === 'number' && a.rect) {\n        var locateY = a.docY - window.scrollY\n        if (locateY < 0 || locateY + a.rect.h > window.innerHeight) {\n          window.scrollTo(0, Math.max(0, a.docY - window.innerHeight / 2 + a.rect.h / 2))\n          locateY = a.docY - window.scrollY\n        }\n        showLocateBox({\n          x: a.rect.x,\n          y: Math.max(0, locateY),\n          w: a.rect.w,\n          h: Math.min(a.rect.h, window.innerHeight),\n        })\n        scheduleReposition()\n      }\n      return\n    }\n  }\n\n  function scheduleReposition() {\n    if (rafScheduled) return\n    rafScheduled = true\n    requestAnimationFrame(function () {\n      rafScheduled = false\n      for (var i = 0; i < annotations.length; i += 1) {\n        var a = annotations[i]\n        if (!a.__pin) continue\n        var rawTop = NaN\n        if (a.kind === 'element' && a.selector) {\n          try {\n            var el = document.querySelector(a.selector)\n            if (el) {\n              var raw = el.getBoundingClientRect()\n              // rectOf clamps to the viewport for drawing; the document\n              // coordinate must come from the unclamped rect.\n              a.rect = rectOf(el)\n              a.docY = Math.round(raw.top + window.scrollY)\n              rawTop = raw.top\n              a.stale = false\n              a.__pin.removeAttribute('data-stale')\n            } else {\n              a.stale = true\n              a.__pin.setAttribute('data-stale', '')\n            }\n          } catch (error) { /* ignore */ }\n        }\n        var top = isFinite(rawTop) ? rawTop : (typeof a.docY === 'number' ? a.docY - window.scrollY : (a.rect ? a.rect.y : 0))\n        if (top < -40 || top > window.innerHeight + 40) {\n          a.__pin.style.display = 'none'\n        } else {\n          a.__pin.style.display = 'flex'\n          a.__pin.style.top = top + 'px'\n          a.__pin.style.left = (a.rect ? a.rect.x : 0) + 'px'\n        }\n      }\n    })\n  }\n\n  function setMode(next) {\n    mode = next\n    var pick = next === 'pick'\n    var text = next === 'text'\n    if (pick) {\n      catcher.setAttribute('data-on', '')\n      catcher.removeAttribute('data-passthrough')\n      catcher.style.cursor = 'crosshair'\n    } else if (text) {\n      catcher.removeAttribute('data-on')\n      catcher.style.cursor = ''\n    } else {\n      catcher.removeAttribute('data-on')\n      catcher.style.cursor = ''\n      hl.style.display = 'none'\n      hlTag.style.display = 'none'\n      hideRegion()\n      closeEditor()\n    }\n    toolbar.setAttribute('data-show', '')\n    var modes = shadow.querySelectorAll('.mode')\n    for (var i = 0; i < modes.length; i += 1) {\n      if (modes[i].getAttribute('data-mode') === next) modes[i].setAttribute('data-active', '')\n      else modes[i].removeAttribute('data-active')\n    }\n    fab.setAttribute('data-open', '')\n  }\n\n  function enterMode(next) {\n    if (mode === next) { leaveMode(); return }\n    setMode(next)\n  }\n\n  function leaveMode() {\n    mode = 'off'\n    catcher.removeAttribute('data-on')\n    toolbar.removeAttribute('data-show')\n    fab.removeAttribute('data-open')\n    hl.style.display = 'none'\n    hlTag.style.display = 'none'\n    locateEl.style.display = 'none'\n    hideRegion()\n    closeEditor()\n    closePanel()\n  }\n\n  function beginElement(el, event) {\n    var rect = rectOf(el)\n    var info = sourceOf(el)\n    openEditor({\n      kind: 'element',\n      summary: '<' + el.tagName.toLowerCase() + '> ' + textOf(el).slice(0, 40),\n      selector: selectorFor(el),\n      domPath: domPathOf(el),\n      tag: el.tagName.toLowerCase(),\n      role: el.getAttribute('role') || '',\n      label: el.getAttribute('aria-label') || '',\n      text: textOf(el),\n      html: (el.outerHTML || '').slice(0, 700),\n      source: info.source,\n      components: info.components,\n      rect: rect,\n      docY: rect.y + window.scrollY,\n    }, { x: rect.x, y: rect.y + rect.h })\n    showHighlight(el)\n  }\n\n  function beginRegion(rect) {\n    var hits = []\n    var hitText = ''\n    var hitHtml = ''\n    try {\n      var found = elementsAt(rect.x + rect.w / 2, rect.y + rect.h / 2)\n      for (var i = 0; i < found.length && hits.length < 4; i += 1) {\n        var selector = selectorFor(found[i])\n        if (selector && hits.indexOf(selector) === -1) hits.push(selector)\n        if (!hitText) {\n          hitText = textOf(found[i])\n          hitHtml = (found[i].outerHTML || '').slice(0, 700)\n        }\n      }\n    } catch (error) { /* ignore */ }\n    openEditor({\n      kind: 'region',\n      summary: '区域 ' + rect.w + '×' + rect.h,\n      hits: hits,\n      text: hitText,\n      html: hitHtml,\n      rect: rect,\n      docY: rect.y + window.scrollY,\n    }, { x: rect.x, y: rect.y + rect.h })\n  }\n\n  function beginText(event) {\n    var selection = selectionRect()\n    if (!selection || !selection.text) return\n    var anchorEl = selection.anchor && (selection.anchor.nodeType === 1 ? selection.anchor : selection.anchor.parentElement)\n    var context = contextualQuote(selection.anchor, selection.text.length)\n    openEditor({\n      kind: 'text',\n      summary: '文字 ' + selection.text.slice(0, 40),\n      quote: selection.text,\n      selector: anchorEl ? selectorFor(anchorEl) : '',\n      text: selection.text,\n      prefix: context.prefix,\n      suffix: context.suffix,\n      rect: selection.rect,\n      docY: selection.rect.y + window.scrollY,\n    }, { x: selection.rect.x, y: selection.rect.y + selection.rect.h })\n  }\n\n  // Catcher gestures.\n  var offs = []\n  offs.push(on(catcher, 'mousedown', function (event) {\n    if (mode !== 'pick' || passthrough || editorOpen) return\n    event.preventDefault()\n    event.stopPropagation()\n    drag = { x: event.clientX, y: event.clientY, active: false }\n  }))\n  offs.push(on(catcher, 'mousemove', function (event) {\n    if (mode !== 'pick' || passthrough || editorOpen) return\n    if (drag) {\n      var dx = event.clientX - drag.x\n      var dy = event.clientY - drag.y\n      if (!drag.active && Math.abs(dx) + Math.abs(dy) > 6) drag.active = true\n      if (drag.active) {\n        var rect = {\n          x: Math.min(drag.x, event.clientX),\n          y: Math.min(drag.y, event.clientY),\n          w: Math.abs(dx),\n          h: Math.abs(dy),\n        }\n        var clamped = clampRect(rect)\n        regionEl.style.display = 'block'\n        regionEl.style.left = clamped.x + 'px'\n        regionEl.style.top = clamped.y + 'px'\n        regionEl.style.width = clamped.w + 'px'\n        regionEl.style.height = clamped.h + 'px'\n        event.preventDefault()\n        event.stopPropagation()\n        return\n      }\n    }\n    var el = elementsAt(event.clientX, event.clientY)[0]\n    showHighlight(el)\n  }))\n  offs.push(on(catcher, 'mouseup', function (event) {\n    if (mode !== 'pick' || passthrough || editorOpen) return\n    event.preventDefault()\n    event.stopPropagation()\n    if (drag && drag.active) {\n      var r = {\n        x: Math.min(drag.x, event.clientX),\n        y: Math.min(drag.y, event.clientY),\n        w: Math.abs(event.clientX - drag.x),\n        h: Math.abs(event.clientY - drag.y),\n      }\n      drag = null\n      if (r.w > 4 && r.h > 4) {\n        // Keep the dashed selection visible while the comment editor is open;\n        // it is hidden only after save or cancel.\n        var regionRect = clampRect(r)\n        regionEl.style.display = 'block'\n        regionEl.style.left = regionRect.x + 'px'\n        regionEl.style.top = regionRect.y + 'px'\n        regionEl.style.width = regionRect.w + 'px'\n        regionEl.style.height = regionRect.h + 'px'\n        beginRegion(regionRect)\n      } else {\n        hideRegion()\n      }\n      return\n    }\n    drag = null\n    var el = elementsAt(event.clientX, event.clientY)[0]\n    if (el) beginElement(el, event)\n  }))\n  offs.push(on(catcher, 'click', function (event) {\n    if (mode === 'pick' && !editorOpen) event.preventDefault()\n  }))\n  offs.push(on(catcher, 'contextmenu', function (event) {\n    if (mode === 'pick') event.preventDefault()\n  }))\n\n  // Text mode: native selection, annotate on release.\n  offs.push(on(window, 'mouseup', function () {\n    if (mode !== 'text' || editorOpen) return\n    setTimeout(function () {\n      if (mode !== 'text' || editorOpen) return\n      beginText()\n    }, 10)\n  }, true))\n\n  // Keyboard.\n  offs.push(on(window, 'keydown', function (event) {\n    var path = event.composedPath ? event.composedPath() : []\n    var inEditor = path.indexOf(editor) !== -1\n    if (event.key === 'Escape') {\n      if (editorOpen) { closeEditor(); event.preventDefault(); event.stopPropagation(); return }\n      if (mode !== 'off') { leaveMode(); event.preventDefault(); event.stopPropagation(); return }\n    }\n    if (event.key === ' ' && mode !== 'off' && !editorOpen) {\n      passthrough = true\n      catcher.setAttribute('data-passthrough', '')\n      return\n    }\n    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && editorOpen) {\n      event.preventDefault()\n      saveAnnotation()\n      return\n    }\n    if (inEditor) return\n  }, true))\n  offs.push(on(window, 'keyup', function (event) {\n    if (event.key === ' ') {\n      passthrough = false\n      catcher.removeAttribute('data-passthrough')\n    }\n  }, true))\n\n  // Toolbar / FAB / editor buttons.\n  offs.push(on(shadow.querySelector('.mode[data-mode=\"pick\"]'), 'click', function () { setMode('pick') }))\n  // Text-selection mode is intentionally not offered on web pages; it is kept\n  // in the code for the future document-annotation surface.\n  offs.push(on(fab, 'click', function () { if (mode === 'off') setMode('pick'); else leaveMode() }))\n  offs.push(on(listBtn, 'click', function () { togglePanel() }))\n  offs.push(on(shadow.querySelector('.save'), 'click', function () { saveAnnotation() }))\n  offs.push(on(shadow.querySelector('.cancel'), 'click', function () {\n    closeEditor()\n    try { window.getSelection().removeAllRanges() } catch (error) { /* ignore */ }\n    hideRegion()\n  }))\n  offs.push(on(panel, 'mousedown', function (event) { event.stopPropagation() }))\n\n  // Keep pins aligned through scrolling, resizing and SPA re-renders.\n  offs.push(on(window, 'scroll', scheduleReposition, true))\n  offs.push(on(window, 'resize', scheduleReposition))\n\n  function destroy() {\n    for (var i = 0; i < offs.length; i += 1) {\n      try { offs[i]() } catch (error) { /* ignore */ }\n    }\n    try { host.remove() } catch (error) { /* ignore */ }\n    if (window.__DSH_ANNO__) delete window.__DSH_ANNO__\n  }\n\n  window.__DSH_ANNO__ = {\n    version: VERSION,\n    drain: function () {\n      var plain = events.map(function (event) {\n        if (!event || event.type !== 'add' || !event.annotation) return event\n        var copy = {}\n        for (var key in event.annotation) {\n          if (key === '__pin') continue\n          if (Object.prototype.hasOwnProperty.call(event.annotation, key)) copy[key] = event.annotation[key]\n        }\n        return { type: 'add', annotation: copy }\n      })\n      var out = { url: location.href, count: annotations.length, mode: mode, events: plain }\n      events = []\n      return out\n    },\n    restore: function (items) {\n      if (!Array.isArray(items)) return\n      annotations = []\n      seq = 0\n      items.forEach(function (raw) {\n        if (!raw || typeof raw !== 'object') return\n        var a = {}\n        for (var key in raw) {\n          if (Object.prototype.hasOwnProperty.call(raw, key)) a[key] = raw[key]\n        }\n        a.id = a.id || 'a' + (++seq)\n        var match = /^a(\\d+)$/.exec(String(a.id))\n        if (match) seq = Math.max(seq, Number(match[1]))\n        a.rect = a.rect || { x: 0, y: 0, w: 2, h: 2 }\n        var found = null\n        if (a.selector) {\n          try { found = document.querySelector(a.selector) } catch (error) { found = null }\n        }\n        if (found && a.kind === 'element') {\n          var restoredRaw = found.getBoundingClientRect()\n          a.rect = rectOf(found)\n          a.docY = Math.round(restoredRaw.top + window.scrollY)\n          a.stale = false\n        } else if (a.kind === 'element' && a.selector) {\n          a.stale = true\n        } else {\n          // Region/text keep the persisted geometry: a text annotation's\n          // selector points at the anchor element, not the selected phrase,\n          // so recomputing docY here would move its pin to the paragraph top.\n          a.stale = false\n        }\n        annotations.push(a)\n      })\n      renderPins()\n    },\n    clear: clearAll,\n    reset: resetSilent,\n    locate: locateAnnotation,\n    edit: editAnnotation,\n    remove: removeAnnotation,\n    setEntry: setEntry,\n    toggle: function () {\n      if (mode === 'off') setMode('pick')\n      else leaveMode()\n    },\n    destroy: destroy,\n  }\n\n  document.documentElement.appendChild(host)\n  renderPins()\n})()\n"

    // ---- webviews ----------------------------------------------------------
    const meta = new WeakMap()
    let ticking = false

    function scanWebviews() {
      try { return Array.from(document.querySelectorAll('webview')) } catch (error) { return [] }
    }

    function isVisible(element) {
      try {
        const rect = element.getBoundingClientRect()
        if (rect.width < 8 || rect.height < 8) return false
        if (rect.bottom <= 0 || rect.top >= window.innerHeight) return false
        const style = getComputedStyle(element)
        return style.visibility !== 'hidden' && style.display !== 'none'
      } catch (error) {
        return false
      }
    }

    function urlOf(webview) {
      try {
        const url = webview.getURL && webview.getURL()
        return url ? norm(url) : ''
      } catch (error) {
        return ''
      }
    }

    function run(webview, code) {
      return new Promise((resolve, reject) => {
        let settled = false
        const timer = setTimeout(() => {
          if (settled) return
          settled = true
          reject(new Error('executeJavaScript timed out'))
        }, 4000)
        const finish = (fn, value) => {
          if (settled) return
          settled = true
          clearTimeout(timer)
          fn(value)
        }
        try {
          Promise.resolve(webview.executeJavaScript(code)).then(
            (value) => finish(resolve, value),
            (error) => finish(reject, error),
          )
        } catch (error) {
          finish(reject, error)
        }
      })
    }

    // ---- browser toolbar entry ---------------------------------------------
    // The sidebar browser toolbar exposes no plugin slot, so add a small
    // button to the form that owns the tab's webview. It is re-ensured on
    // every tick in case React re-renders the toolbar.
    const TOOLBAR_ATTR = 'data-dsh-anno-tool'

    function browserToolbarOf(webview) {
      let node = webview.parentElement
      for (let depth = 0; node && depth < 8; depth += 1) {
        try {
          const form = node.querySelector ? node.querySelector('form') : null
          if (form && form.querySelector('input')) return form
        } catch (error) { /* ignore */ }
        node = node.parentElement
      }
      return null
    }

    function toggleAnnotation(webview) {
      run(webview, 'window.__DSH_ANNO__ && window.__DSH_ANNO__.toggle && window.__DSH_ANNO__.toggle()').catch(() => {})
    }

    function updateToolbarButton(form, mode) {
      const button = form.querySelector('button[' + TOOLBAR_ATTR + ']')
      if (!button) return
      const active = Boolean(mode && mode !== 'off')
      if (active) button.setAttribute('data-active', '')
      else button.removeAttribute('data-active')
      button.setAttribute('aria-pressed', active ? 'true' : 'false')
      button.style.color = active ? 'var(--dsw-alias-brand-primary, #4D6BFE)' : ''
      button.style.background = active ? 'color-mix(in srgb, var(--dsw-alias-brand-primary, #4D6BFE) 12%, transparent)' : ''
    }

    function ensureToolbarButton(webview, mode) {
      const form = browserToolbarOf(webview)
      if (!form) return false
      let button = form.querySelector('button[' + TOOLBAR_ATTR + ']')
      if (!button) {
        button = document.createElement('button')
        button.type = 'button'
        button.setAttribute(TOOLBAR_ATTR, '')
        button.title = '批注'
        button.setAttribute('aria-label', '批注')
        button.innerHTML = '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M2.6 13.4l.8-3L11.2 2.6a1 1 0 011.4 0l.8.8a1 1 0 010 1.4L5.6 12.6l-3 .8z" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round" stroke-linecap="round"/></svg><span>批注</span>'
        const sample = form.querySelector('button')
        if (sample) button.className = sample.className
        button.style.cssText = 'width:auto;padding:0 8px;gap:4px;font-size:12px;line-height:1;white-space:nowrap'
        button.addEventListener('click', function (event) {
          event.preventDefault()
          event.stopPropagation()
          toggleAnnotation(webview)
        })
        const input = form.querySelector('input')
        const addressBox = input ? input.closest('div') : null
        if (addressBox && addressBox.parentElement === form) form.insertBefore(button, addressBox)
        else form.appendChild(button)
      }
      updateToolbarButton(form, mode)
      return true
    }

    async function restoreInto(webview, url, sessionId) {
      const items = listOf(sessionId, url)
      if (!items.length) return
      try {
        const payload = JSON.stringify(items.map(stripRuntime))
        await run(webview, 'window.__DSH_ANNO__ && window.__DSH_ANNO__.restore(' + payload + ')')
      } catch (error) { /* ignore */ }
    }

    function stripRuntime(annotation) {
      const out = {}
      for (const key of Object.keys(annotation)) {
        if (key === '__pin') continue
        out[key] = annotation[key]
      }
      return out
    }

    async function inject(webview, state) {
      const source = OVERLAY_SOURCE
      await run(webview, 'window.__DSH_ANNO_BUILD_VERSION__ = ' + JSON.stringify(PLUGIN_VERSION) + ';\n' + source + '\n//# sourceURL=dsh-annotate-review-overlay.js')
      state.injected = true
      state.nextTry = 0
      state.error = ''
      state.entry = ''
      state.mode = 'off'
      const url = urlOf(webview)
      if (url) {
        state.url = url
        state.sessionId = store.activeSessionId
        state.restoredKey = null
        await restoreInto(webview, url, state.sessionId)
        state.restoredKey = keyOf(state.sessionId, url)
      }
    }

    async function drain(webview, state) {
      if (state.draining) return
      state.draining = true
      try {
        const result = await run(webview, '(window.__DSH_ANNO__ && window.__DSH_ANNO__.drain) ? window.__DSH_ANNO__.drain() : null')
        if (!result || typeof result !== 'object') {
          state.injected = false
          state.restoredKey = null
          state.nextTry = 0
          return
        }
        const url = norm(result.url || state.url || urlOf(webview))
        if (!url) return
        state.mode = result.mode || 'off'
        const sessionId = state.sessionId || store.activeSessionId
        const urlChanged = Boolean(state.url) && state.url !== url
        state.url = url
        if (isVisible(webview)) store.activeUrl = url
        const events = Array.isArray(result.events) ? result.events : []
        if (urlChanged) {
          // Events queued by the previous page must not land in the new page's
          // bucket, and the overlay's old pins belong to that page.
          state.restoredKey = null
          try {
            await run(webview, 'window.__DSH_ANNO__ && window.__DSH_ANNO__.reset && window.__DSH_ANNO__.reset()')
          } catch (error) { /* ignore */ }
        } else if (events.length) {
          handleEvents(webview, url, sessionId, events)
        }
        const key = keyOf(sessionId, url)
        if (state.restoredKey !== key) {
          state.restoredKey = key
          await restoreInto(webview, url, sessionId)
        }
      } finally {
        state.draining = false
      }
    }

    function handleEvents(webview, url, sessionId, events) {
      const items = ensure(sessionId, url)
      let changed = false
      for (const event of events) {
        if (!event || typeof event !== 'object') continue
        if (event.type === 'add' && event.annotation) {
          const annotation = event.annotation
          annotation.url = norm(annotation.url || url)
          const index = items.findIndex((item) => item.id === annotation.id)
          if (index === -1) {
            if (items.length >= MAX_ANNOTATIONS) continue
            items.push(annotation)
          } else {
            items[index] = Object.assign({}, items[index], annotation)
          }
          changed = true
          queueShot(webview, sessionId, url, annotation.id)
        } else if (event.type === 'del' && event.id) {
          const index = items.findIndex((item) => item.id === event.id)
          if (index !== -1) { items.splice(index, 1); changed = true }
        } else if (event.type === 'clear') {
          items.length = 0
          changed = true
        }
      }
      if (changed) {
        persist(sessionId, url)
        if (isVisible(webview)) store.activeUrl = url
        emit()
      }
    }

    function loadImage(src) {
      return new Promise((resolve, reject) => {
        const image = new Image()
        image.onload = () => resolve(image)
        image.onerror = () => reject(new Error('image-load-failed'))
        image.src = src
      })
    }

    function delay(ms) {
      return new Promise((resolve) => setTimeout(resolve, ms))
    }

    async function cropToJpeg(dataUrl, box) {
      const image = await loadImage(dataUrl)
      const scaleX = image.naturalWidth / box.viewportW
      const scaleY = image.naturalHeight / box.viewportH
      const sx = Math.max(0, (box.x - SHOT_MARGIN) * scaleX)
      const sy = Math.max(0, (box.y - SHOT_MARGIN) * scaleY)
      const sw = Math.min(image.naturalWidth - sx, (box.w + SHOT_MARGIN * 2) * scaleX)
      const sh = Math.min(image.naturalHeight - sy, (box.h + SHOT_MARGIN * 2) * scaleY)
      if (sw < 6 || sh < 6) throw new Error('crop-too-small')
      const ratio = Math.min(1, SHOT_EDGE / Math.max(sw, sh))
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(sw * ratio))
      canvas.height = Math.max(1, Math.round(sh * ratio))
      const context = canvas.getContext('2d')
      context.fillStyle = '#ffffff'
      context.fillRect(0, 0, canvas.width, canvas.height)
      context.drawImage(image, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height)
      return canvas.toDataURL('image/jpeg', 0.85)
    }

    let shotQueue = Promise.resolve()

    function queueShot(webview, sessionId, url, id) {
      shotQueue = shotQueue
        .then(() => captureShot(webview, sessionId, url, id))
        .catch(() => { /* one failure must not stall the queue */ })
    }

    async function captureShot(webview, sessionId, url, id) {
      const items = listOf(sessionId, url)
      const annotation = items.find((item) => item.id === id)
      if (!annotation || annotation.shotData || annotation.shotError) return
      // Element and text annotations carry a selector, so the agent can locate
      // them without a picture; only regions (or targets without a selector)
      // get a screenshot.
      if (annotation.kind !== 'region' && annotation.selector) return
      if (items.filter((item) => item.shotData).length >= MAX_SHOTS) {
        annotation.shotError = 'over-limit'
        emit()
        return
      }
      if (typeof webview.capturePage !== 'function') {
        annotation.shotError = 'no-capture'
        emit()
        return
      }
      const rect = annotation.rect
      const docY = typeof annotation.docY === 'number' ? annotation.docY : (rect ? rect.y : NaN)
      if (!rect || rect.w < 4 || rect.h < 4 || !isFinite(docY)) {
        annotation.shotError = 'no-geometry'
        emit()
        return
      }
      let previousScroll = 0
      try {
        const viewport = await run(webview, '({ w: window.innerWidth, h: window.innerHeight, y: window.scrollY })')
        if (!viewport || !viewport.w || !viewport.h) throw new Error('no-viewport')
        previousScroll = viewport.y || 0
        const target = Math.max(0, docY - viewport.h / 2 + rect.h / 2)
        await run(webview, 'window.scrollTo(0, ' + Math.round(target) + ')')
        await delay(320)
        const current = await run(webview, '({ y: window.scrollY })')
        const scrollY = current && typeof current.y === 'number' ? current.y : target
        const image = await webview.capturePage()
        if (!image || typeof image.toDataURL !== 'function') throw new Error('capture-empty')
        const dataUrl = image.toDataURL()
        if (!dataUrl || dataUrl.length < 64) throw new Error('capture-empty')
        annotation.shotData = await cropToJpeg(dataUrl, {
          x: rect.x, y: docY - scrollY, w: rect.w, h: rect.h,
          viewportW: viewport.w, viewportH: viewport.h,
        })
        annotation.shot = 'inline'
        annotation.shotError = ''
      } catch (error) {
        annotation.shotError = String((error && error.message) || error).slice(0, 60)
      } finally {
        try {
          await run(webview, 'window.scrollTo(0, ' + Math.round(previousScroll) + ')')
        } catch (error) { /* ignore */ }
        emit()
      }
    }

    async function tick() {
      if (ticking) return
      ticking = true
      try {
        const list = scanWebviews()
        for (const webview of list) {
          let state = meta.get(webview)
          if (!state) {
            state = { injected: false, url: '', sessionId: null, restoredKey: null, draining: false, nextTry: 0, error: '', mode: 'off', entry: '' }
            meta.set(webview, state)
          }
          if (!state.injected && Date.now() >= state.nextTry) {
            try {
              await inject(webview, state)
            } catch (error) {
              state.error = String((error && error.message) || error)
              state.nextTry = Date.now() + 3000
            }
          }
          const hasToolbar = ensureToolbarButton(webview, state.mode)
          if (state.injected && store.activeSessionId && state.sessionId !== store.activeSessionId) {
            try {
              await run(webview, 'window.__DSH_ANNO__ && window.__DSH_ANNO__.reset && window.__DSH_ANNO__.reset()')
            } catch (error) { /* ignore */ }
            state.sessionId = store.activeSessionId
            state.restoredKey = null
          }
          if (state.injected) {
            try {
              await drain(webview, state)
              ensureToolbarButton(webview, state.mode)
              const entry = hasToolbar ? 'toolbar' : 'float'
              if (state.entry !== entry) {
                state.entry = entry
                await run(webview, 'window.__DSH_ANNO__ && window.__DSH_ANNO__.setEntry && window.__DSH_ANNO__.setEntry(' + JSON.stringify(entry) + ')')
              }
            } catch (error) {
              state.injected = false
              state.nextTry = Date.now() + 1000
            }
          }
        }
        const nextWebviews = list.length
        let nextInjected = 0
        let nextError = ''
        for (const webview of list) {
          const state = meta.get(webview)
          if (state && state.injected) nextInjected += 1
          else if (state && state.error && !nextError) nextError = state.error
        }
        let nextFrames = 0
        try {
          for (const frame of document.querySelectorAll('iframe')) {
            if (!/^https?:/i.test(frame.src || '')) continue
            const rect = frame.getBoundingClientRect()
            if (rect.width > 8 && rect.height > 8 && rect.bottom > 0 && rect.top < window.innerHeight) nextFrames += 1
          }
        } catch (error) { nextFrames = 0 }
        if (store.webviews !== nextWebviews || store.injected !== nextInjected || store.iframes !== nextFrames || store.injectError !== nextError) {
          store.webviews = nextWebviews
          store.injected = nextInjected
          store.iframes = nextFrames
          store.injectError = nextError
          emit()
        }
      } finally {
        ticking = false
      }
    }

    async function clearPages() {
      for (const webview of scanWebviews()) {
        try { await run(webview, 'window.__DSH_ANNO__ && window.__DSH_ANNO__.clear && window.__DSH_ANNO__.clear()') } catch (error) { /* ignore */ }
      }
    }

    // ---- formatting --------------------------------------------------------
    function oneLine(text, limit) {
      return String(text || '').replace(/\s+/g, ' ').trim().slice(0, limit || 240)
    }

    function shortFile(file) {
      const text = String(file || '').split('?')[0].split('#')[0]
      const at = text.indexOf('/src/')
      if (at !== -1) return text.slice(at + 1)
      const parts = text.split('/')
      return parts.length > 3 ? parts.slice(-3).join('/') : text
    }

    function formatBatch(url, items, includeShots) {
      const lines = []
      lines.push('# 批注（' + items.length + ' 处）')
      lines.push('页面：' + url)
      const withShots = includeShots ? items.filter((item) => item.shotData).length : 0
      if (withShots) lines.push('截图：' + withShots + ' 张（随消息按编号顺序作为图片附件发送）')
      else if (items.some((item) => item.shotData)) lines.push('截图：未能附加，仅发送文字')
      lines.push('')
      const imageIndex = new Map()
      if (includeShots) {
        let imageNo = 0
        for (const item of items) {
          if (item.shotData) imageIndex.set(item.id, ++imageNo)
        }
      }
      items.forEach((item, index) => {
        const number = index + 1
        let title
        if (item.kind === 'region') {
          const regionY = typeof item.docY === 'number' ? Math.round(item.docY) : item.rect.y
          title = '区域 (' + item.rect.x + ', ' + regionY + ', ' + item.rect.w + ', ' + item.rect.h + ')'
        } else if (item.kind === 'text') {
          title = '「' + oneLine(item.quote || item.text, 80) + '」'
        } else {
          const label = oneLine(item.text, 60)
          title = label ? '「' + label + '」' : '<' + (item.tag || 'element') + '>'
          if (item.tag) title += ' <' + item.tag + '>'
        }
        lines.push(number + '. ' + title)
        if (item.selector) lines.push('   selector: ' + item.selector)
        if (item.kind === 'region' && Array.isArray(item.hits) && item.hits.length) {
          lines.push('   命中: ' + item.hits.slice(0, 4).join(' | '))
        }
        if (item.kind === 'region' && item.text) lines.push('   命中文本: ' + oneLine(item.text, 100))
        if (item.kind === 'text' && item.prefix) lines.push('   上下文: …' + oneLine(item.prefix, 40) + '[' + oneLine(item.quote, 120) + ']' + oneLine(item.suffix, 40) + '…')
        if (item.source && item.source.file) lines.push('   源码: ' + shortFile(item.source.file) + (item.source.line ? ':' + item.source.line : ''))
        if (Array.isArray(item.components) && item.components.length) lines.push('   组件: ' + item.components.slice(0, 4).join(' > '))
        if (item.comment) lines.push('   评论: ' + oneLine(item.comment, 2000))
        if (includeShots && item.shotData) lines.push('   截图: 随附图片 #' + imageIndex.get(item.id))
        if (item.shotError) lines.push('   截图: 未附（' + item.shotError + '）')
        lines.push('')
      })
      lines.push('请逐条回应（用 [批注 N] 标注），说明要改的文件与位置；只改批注涉及的部分，不要动其他内容。')
      return lines.join('\n')
    }

    // ---- dock UI -----------------------------------------------------------
    const zh = (navigator.language || '').toLowerCase().indexOf('zh') === 0
    const T = zh ? {
      title: '批注',
      count: '条',
      insert: '插入输入框',
      clear: '清空',
      del: '删除',
      inserted: '已插入输入框',
      failed: '插入失败',
      working: '正在插入…',
      noActions: '插入失败：输入框动作不可用',
      connecting: '已找到内置浏览器页面，正在注入…',
      iframeOnly: '当前预览是跨域 iframe，暂不支持注入',
      injectFailed: '注入失败：',
      retry: '重试',
      edit: '编辑',
      persistFailed: '批注未能保存，刷新后会丢失',
    } : {
      title: 'Browser annotations',
      count: 'items',
      insert: 'Insert into composer',
      clear: 'Clear',
      del: 'Delete',
      inserted: 'Inserted into composer',
      failed: 'Insert failed',
      working: 'Inserting…',
      noActions: 'Insert failed: composer actions unavailable',
      connecting: 'Found the built-in browser page, injecting…',
      iframeOnly: 'The preview is a cross-origin iframe; injection is unavailable',
      injectFailed: 'Injection failed: ',
      retry: 'Retry',
      edit: 'Edit',
      persistFailed: 'Annotations could not be saved; they will be lost after a reload',
    }

    function useStore() {
      const snapshot = React.useSyncExternalStore
        ? React.useSyncExternalStore(subscribe, () => store.version, () => store.version)
        : (() => {
          const [value, setValue] = React.useState(store.version)
          React.useEffect(() => subscribe(() => setValue(store.version)), [])
          return value
        })()
      return snapshot
    }

    function badgeStyle(primary) {
      return {
        border: '1px solid ' + (primary ? 'var(--dsw-alias-brand-primary)' : 'var(--dsw-alias-border-l1)'),
        background: primary ? 'var(--dsw-alias-brand-primary)' : 'var(--dsw-alias-bg-layer-1)',
        color: primary ? '#fff' : 'var(--dsw-alias-label-primary)',
        borderRadius: 6,
        padding: '3px 10px',
        fontSize: 12,
        lineHeight: 1.3,
        cursor: 'pointer',
      }
    }

    function dataUrlToFile(dataUrl, name) {
      const match = /^data:(image\/[a-z+.-]+);base64,/.exec(dataUrl)
      const type = match ? match[1] : 'image/png'
      const ext = type === 'image/jpeg' ? '.jpg' : type === 'image/webp' ? '.webp' : '.png'
      const comma = dataUrl.indexOf(',')
      const binary = atob(dataUrl.slice(comma + 1))
      const bytes = new Uint8Array(binary.length)
      for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
      return new File([bytes], String(name || 'annotation').replace(/\.(png|jpe?g|webp)$/i, '') + ext, { type })
    }

    function visibleWebview() {
      for (const webview of scanWebviews()) {
        if (isVisible(webview)) return webview
      }
      return null
    }

    function retryInjection() {
      for (const webview of scanWebviews()) {
        const state = meta.get(webview)
        if (!state) continue
        state.injected = false
        state.nextTry = 0
        state.error = ''
      }
      tick()
    }

    function editAnnotation(id) {
      const webview = visibleWebview()
      if (!webview) return
      run(webview, 'window.__DSH_ANNO__ && window.__DSH_ANNO__.edit && window.__DSH_ANNO__.edit(' + JSON.stringify(id) + ')').catch(() => {})
    }

    function DockBar(props) {
      useStore()
      const sessionId = props.sessionId || null
      React.useEffect(() => { setActiveSession(sessionId) }, [sessionId])
      const draft = props.useInput ? props.useInput((state) => state.draft) : ''
      const [open, setOpen] = React.useState(false)
      const [notice, setNotice] = React.useState('')
      const url = store.activeUrl
      const items = url && sessionId ? listOf(sessionId, url) : []
      if (!items.length) {
        if (store.webviews === 0 && store.iframes === 0) return null
        // Healthy connection stays quiet until there is something to send; only
        // a cross-origin iframe or a failing injection needs a visible notice.
        if (store.webviews > 0 && store.injected > 0) return null
        let label = T.iframeOnly
        let retry = false
        if (store.webviews > 0) {
          label = store.injectError ? T.injectFailed + store.injectError : T.connecting
          retry = true
        }
        return h('div', {
          style: {
            margin: '0 0 6px',
            padding: '4px 10px',
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            border: '1px solid var(--dsw-alias-border-l1)',
            borderRadius: 8,
            background: 'var(--dsw-alias-bg-layer-2)',
            color: 'var(--dsw-alias-label-secondary)',
            fontSize: 11,
          },
        }, [
          h('span', { key: 'icon', style: { color: 'var(--dsw-alias-brand-primary)' } }, '✎'),
          h('span', { key: 'text', style: { flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, label),
          retry ? h('button', { key: 'retry', type: 'button', onClick: retryInjection, style: badgeStyle(false) }, T.retry) : null,
        ])
      }

      const insert = () => {
        setNotice(T.working)
        try {
          doInsert()
        } catch (error) {
          setNotice(T.failed + '：' + String((error && error.message) || error))
        }
      }

      const doInsert = () => {
        const actions = props.inputActions
        if (!actions) { setNotice(T.noActions); return }
        let attached = 0
        const shotItems = items.filter((item) => item.shotData)
        let conversation = null
        try {
          conversation = props.hostCtx ? props.hostCtx.conversation : null
        } catch (error) {
          conversation = null
        }
        if (shotItems.length && conversation && props.sessionId) {
          try {
            const files = shotItems.map((item) => dataUrlToFile(item.shotData, 'annotation-' + item.id + '.png'))
            const drafts = conversation.createDrafts(props.sessionId, files, false)
            const ids = drafts.map((draftItem) => draftItem.id)
            if (ids.length && actions.addAttachments(ids)) attached = ids.length
          } catch (error) {
            attached = 0
          }
        }
        const includeShots = attached > 0 && attached === shotItems.length
        const block = formatBatch(url, items, includeShots)
        let ok = false
        let reason = ''
        try {
          const prefix = draft ? draft.replace(/\s+$/, '') + '\n\n' : ''
          actions.setDraft(prefix + block)
          ok = true
        } catch (error) {
          reason = String((error && error.message) || error)
        }
        if (!ok) {
          try {
            actions.insertQuote(block)
            ok = true
          } catch (error) {
            reason = reason || String((error && error.message) || error)
          }
        }
        if (ok) {
          clearUrl(sessionId, url)
          clearPages()
          setNotice(T.inserted)
          setOpen(false)
        } else {
          setNotice(T.failed + (reason ? '：' + reason : ''))
        }
      }

      const remove = (id) => {
        const next = items.filter((item) => item.id !== id)
        const key = keyOf(sessionId, url)
        if (next.length === 0) {
          store.byKey.delete(key)
          try { localStorage.removeItem(STORAGE_PREFIX + key) } catch (error) { /* ignore */ }
        } else {
          store.byKey.set(key, next)
          persist(sessionId, url)
        }
        emit()
        const webview = visibleWebview()
        if (webview) {
          run(webview, 'window.__DSH_ANNO__ && window.__DSH_ANNO__.remove && window.__DSH_ANNO__.remove(' + JSON.stringify(id) + ')').catch(() => {})
        }
      }

      const rows = items.map((item, index) => h('div', {
        key: item.id,
        style: {
          display: 'flex', gap: 6, alignItems: 'flex-start',
          padding: '4px 0', borderTop: index === 0 ? 'none' : '1px solid var(--dsw-alias-border-l1)',
          fontSize: 12, lineHeight: 1.45,
        },
      }, [
        h('span', {
          key: 'n',
          style: {
            flex: 'none', width: 18, height: 18, borderRadius: 9, marginTop: 1,
            background: 'var(--dsw-alias-brand-primary)', color: '#fff',
            display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10,
          },
        }, String(index + 1)),
        h('div', { key: 'body', style: { flex: 1, minWidth: 0 } }, [
          h('div', { key: 't', style: { color: 'var(--dsw-alias-label-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } },
            item.kind === 'region'
              ? '区域 (' + item.rect.x + ', ' + item.rect.y + ')'
              : (item.quote || item.text || item.tag || '')),
          item.comment ? h('div', { key: 'c', style: { color: 'var(--dsw-alias-label-primary)', wordBreak: 'break-word' } }, item.comment) : null,
        ]),
        h('button', {
          key: 'edit', type: 'button', title: T.edit,
          onClick: () => editAnnotation(item.id),
          style: { flex: 'none', border: 0, background: 'transparent', color: 'var(--dsw-alias-brand-primary)', fontSize: 11, cursor: 'pointer', padding: '0 2px' },
        }, T.edit),
        h('button', {
          key: 'del', type: 'button', title: T.del,
          onClick: () => remove(item.id),
          style: { flex: 'none', border: 0, background: 'transparent', color: 'var(--dsw-alias-state-error-primary, #c33)', fontSize: 11, cursor: 'pointer', padding: '0 2px' },
        }, '×'),
      ]))

      return h('div', {
        style: {
          margin: '0 0 6px',
          padding: '6px 10px',
          border: '1px solid var(--dsw-alias-border-l1)',
          borderRadius: 10,
          background: 'var(--dsw-alias-bg-layer-2)',
          color: 'var(--dsw-alias-label-primary)',
          fontSize: 12,
        },
      }, [
        h('div', { key: 'bar', style: { display: 'flex', alignItems: 'center', gap: 8 } }, [
          h('span', { key: 'icon', style: { color: 'var(--dsw-alias-brand-primary)', fontWeight: 600 } }, '✎'),
          h('span', { key: 'label', style: { fontWeight: 600 } }, T.title + ' · ' + items.length + ' ' + T.count),
          h('span', { key: 'host', style: { color: 'var(--dsw-alias-label-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 } }, hostOf(url)),
          h('button', { key: 'toggle', type: 'button', onClick: () => setOpen(!open), style: badgeStyle(false) }, open ? '收起' : '查看'),
          h('button', { key: 'insert', type: 'button', onClick: insert, style: badgeStyle(true) }, T.insert),
          h('button', { key: 'clear', type: 'button', onClick: () => { clearUrl(sessionId, url); clearPages(); setOpen(false) }, style: badgeStyle(false) }, T.clear),
        ]),
        notice ? h('div', { key: 'notice', style: { marginTop: 4, color: 'var(--dsw-alias-label-secondary)' } }, notice) : null,
        store.persistError ? h('div', { key: 'persist', style: { marginTop: 4, color: 'var(--dsw-alias-state-warn-primary, #a66)' } }, T.persistFailed) : null,
        open ? h('div', { key: 'list', style: { marginTop: 6, maxHeight: 180, overflow: 'auto' } }, rows) : null,
      ])
    }

    return {
      inject: ['slots', 'conversation'],
      apply(ctx) {
        const BoundDock = (props) => h(DockBar, Object.assign({}, props, { hostCtx: ctx }))
        ctx.slots.inject('conversation.input.dock', () => ctx.slots.register({
          name: 'conversation.input.dock',
          id: 'dsh-annotate-review',
          order: 5,
        }, BoundDock))

        ctx.effect(() => {
          const timer = setInterval(tick, 700)
          tick()
          return () => clearInterval(timer)
        })
      },
    }
  },
})
