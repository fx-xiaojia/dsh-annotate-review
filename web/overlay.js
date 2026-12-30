/* dsh-annotate-review — page overlay (injected into the guest page). */
(function () {
  'use strict'

  var VERSION = (window.__DSH_ANNO_BUILD_VERSION__ || 'dev')
  if (window.__DSH_ANNO__ && window.__DSH_ANNO__.version === VERSION) return
  if (window.__DSH_ANNO__) {
    try { window.__DSH_ANNO__.destroy() } catch (error) { /* ignore */ }
  }

  var HOST_ATTR = 'data-dsh-anno-host'
  var TRACKED = ['data-testid', 'data-test', 'data-cy', 'aria-label', 'name']
  var mode = 'off' // off | pick | text
  var annotations = []
  var events = []
  var seq = 0
  var drag = null
  var pending = null
  var editorOpen = false
  var passthrough = false
  var rafScheduled = false

  var host = document.createElement('div')
  host.setAttribute(HOST_ATTR, '')
  host.style.cssText = 'position:fixed;inset:0;width:0;height:0;z-index:2147483646;pointer-events:none;'
  var shadow = host.attachShadow({ mode: 'open' })
  shadow.innerHTML = [
    '<style>',
    ':host{all:initial}',
    '.root,.root *{box-sizing:border-box;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif}',
    '.catcher{position:fixed;inset:0;pointer-events:none;cursor:crosshair}',
    '.catcher[data-on]{pointer-events:auto}',
    '.catcher[data-passthrough]{pointer-events:none!important}',
    '.hl{position:fixed;display:none;border:2px solid #4D6BFE;background:rgba(77,107,254,.12);border-radius:2px;pointer-events:none;z-index:2}',
    '.hl-tag{position:fixed;display:none;background:#4D6BFE;color:#fff;font-size:11px;line-height:1;padding:3px 6px;border-radius:4px;pointer-events:none;white-space:nowrap;z-index:3}',
    '.region{position:fixed;display:none;border:2px dashed #4D6BFE;background:rgba(77,107,254,.12);pointer-events:none;z-index:2}',
    '.locate{position:fixed;display:none;border:2px solid #4D6BFE;background:rgba(77,107,254,.16);pointer-events:none;z-index:5;border-radius:3px;box-shadow:0 0 0 4px rgba(77,107,254,.18)}',
    '.pins{position:fixed;inset:0;pointer-events:none;z-index:4}',
    '.pin{position:fixed;width:22px;height:22px;margin:-11px 0 0 -11px;border-radius:999px;border:0;background:#4D6BFE;color:#fff;font-size:11px;font-weight:600;display:flex;align-items:center;justify-content:center;box-shadow:0 2px 8px rgba(0,0,0,.35);pointer-events:auto;cursor:pointer;padding:0}',
    '.pin[data-stale]{background:#8a8f99}',
    '.fab{position:fixed;right:16px;bottom:16px;width:40px;height:40px;border-radius:999px;border:0;background:#4D6BFE;color:#fff;font-size:18px;box-shadow:0 6px 20px rgba(0,0,0,.28);pointer-events:auto;cursor:pointer;display:flex;align-items:center;justify-content:center;z-index:6;padding:0}',
    '.fab[data-open]{background:#2f3a6b}',
    '.fab .badge{position:absolute;top:-4px;right:-4px;min-width:18px;height:18px;border-radius:9px;background:#111;color:#fff;font-size:10px;line-height:18px;padding:0 4px;display:none}',
    '.fab .badge[data-show]{display:block}',
    '.listbtn{position:fixed;right:64px;bottom:16px;height:40px;border-radius:999px;border:1px solid rgba(0,0,0,.12);background:#fff;color:#222;font-size:12px;padding:0 12px;box-shadow:0 6px 20px rgba(0,0,0,.18);pointer-events:auto;cursor:pointer;display:none;z-index:6}',
    '.listbtn[data-show]{display:block}',
    '.toolbar{position:fixed;top:10px;left:50%;transform:translateX(-50%);display:none;align-items:center;gap:4px;background:rgba(24,24,27,.94);color:#fff;padding:4px;border-radius:10px;box-shadow:0 6px 20px rgba(0,0,0,.25);pointer-events:auto;z-index:7}',
    '.toolbar[data-show]{display:flex}',
    '.mode{border:0;background:transparent;color:#cfcfcf;padding:5px 10px;border-radius:7px;cursor:pointer;font-size:12px;line-height:1;white-space:nowrap}',
    '.mode[data-active]{background:#4D6BFE;color:#fff}',
    '.hint{font-size:11px;color:#a9a9a9;padding:0 8px;white-space:nowrap}',
    '.editor{position:fixed;display:none;width:300px;background:#fff;color:#111;border-radius:10px;box-shadow:0 10px 34px rgba(0,0,0,.3);padding:10px;pointer-events:auto;z-index:8}',
    '.editor[data-show]{display:block}',
    '.editor .title{font-size:11px;color:#666;margin:0 0 6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.editor textarea{width:100%;height:64px;resize:vertical;border:1px solid #d9d9d9;border-radius:6px;padding:6px;font-size:13px;line-height:1.4;color:#111;background:#fff;outline:none}',
    '.editor textarea:focus{border-color:#4D6BFE}',
    '.row{display:flex;align-items:center;justify-content:space-between;gap:6px;margin-top:6px}',
    '.note{font-size:11px;color:#999;white-space:nowrap}',
    '.btn{border:1px solid #d9d9d9;background:#fff;color:#333;border-radius:6px;padding:4px 10px;font-size:12px;cursor:pointer;line-height:1.2}',
    '.btn.primary{background:#4D6BFE;border-color:#4D6BFE;color:#fff}',
    '.panel{position:fixed;right:16px;bottom:64px;width:320px;max-height:52vh;overflow:auto;background:#fff;color:#111;border-radius:10px;box-shadow:0 10px 34px rgba(0,0,0,.3);padding:8px;display:none;pointer-events:auto;z-index:7}',
    '.panel[data-show]{display:block}',
    '.item{display:flex;gap:6px;padding:6px 4px;border-bottom:1px solid #f0f0f0;font-size:12px;line-height:1.45}',
    '.item:last-child{border-bottom:0}',
    '.item .n{flex:none;width:18px;height:18px;border-radius:9px;background:#4D6BFE;color:#fff;display:flex;align-items:center;justify-content:center;font-size:10px;margin-top:1px}',
    '.item .body{flex:1;min-width:0}',
    '.item .kind{color:#888;font-size:11px}',
    '.item .text{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#333}',
    '.item .comment{color:#111;word-break:break-word}',
    '.item .del{flex:none;border:0;background:transparent;color:#c33;cursor:pointer;font-size:11px;padding:0 2px}',
    '.empty{padding:10px;color:#888;font-size:12px;text-align:center}',
    '.toast{position:fixed;left:50%;bottom:76px;transform:translateX(-50%);background:rgba(20,20,24,.94);color:#fff;font-size:12px;line-height:1.4;padding:8px 12px;border-radius:8px;display:none;pointer-events:none;z-index:9;max-width:78%;text-align:center;box-shadow:0 6px 20px rgba(0,0,0,.3)}',
    '.toast[data-show]{display:block}',
    '</style>',
    '<div class="root">',
    '  <div class="catcher"></div>',
    '  <div class="hl"></div>',
    '  <div class="hl-tag"></div>',
    '  <div class="region"></div>',
    '  <div class="locate"></div>',
    '  <div class="pins"></div>',
    '  <button class="fab" type="button" title="批注">✎<span class="badge"></span></button>',
    '  <button class="listbtn" type="button">批注列表</button>',
    '  <div class="toast"></div>',
    '  <div class="toolbar">',
    '    <button class="mode" type="button" data-mode="pick">元素 / 区域</button>',
    '    <span class="hint">Esc 退出 · 按住 Space 操作网页</span>',
    '  </div>',
    '  <div class="editor">',
    '    <p class="title"></p>',
    '    <textarea placeholder="要改什么？"></textarea>',
    '    <div class="row">',
    '      <span class="note">Ctrl+Enter 保存</span>',
    '      <span>',
    '        <button class="btn cancel" type="button">取消</button>',
    '        <button class="btn primary save" type="button">保存</button>',
    '      </span>',
    '    </div>',
    '  </div>',
    '  <div class="panel"><div class="list"></div></div>',
    '</div>',
  ].join('')

  var catcher = shadow.querySelector('.catcher')
  var hl = shadow.querySelector('.hl')
  var hlTag = shadow.querySelector('.hl-tag')
  var regionEl = shadow.querySelector('.region')
  var locateEl = shadow.querySelector('.locate')
  var pinsEl = shadow.querySelector('.pins')
  var fab = shadow.querySelector('.fab')
  var badge = shadow.querySelector('.badge')
  var listBtn = shadow.querySelector('.listbtn')
  var toolbar = shadow.querySelector('.toolbar')
  var editor = shadow.querySelector('.editor')
  var editorTitle = shadow.querySelector('.title')
  var textarea = shadow.querySelector('textarea')
  var panel = shadow.querySelector('.panel')
  var listEl = shadow.querySelector('.list')
  var toastEl = shadow.querySelector('.toast')

  // Entry mode: 'toolbar' hides the in-page floating buttons (the client put
  // the entry in the browser toolbar); 'float' shows them as a fallback.
  function setEntry(kind) {
    if (kind === 'float') {
      fab.style.display = 'flex'
      listBtn.style.display = ''
    } else {
      fab.style.display = 'none'
      listBtn.style.display = 'none'
    }
  }

  var MAX_ANNOTATIONS = 40
  var editingId = null
  var toastTimer = 0
  var locateTimer = 0

  function showLocateBox(rect) {
    if (!rect) return
    locateEl.style.display = 'block'
    locateEl.style.left = Math.max(0, rect.x) + 'px'
    locateEl.style.top = Math.max(0, rect.y) + 'px'
    locateEl.style.width = Math.max(2, rect.w) + 'px'
    locateEl.style.height = Math.max(2, rect.h) + 'px'
    if (locateTimer) clearTimeout(locateTimer)
    locateTimer = setTimeout(function () { locateEl.style.display = 'none' }, 1800)
  }

  function showToast(text) {
    toastEl.textContent = String(text || '')
    toastEl.setAttribute('data-show', '')
    if (toastTimer) clearTimeout(toastTimer)
    toastTimer = setTimeout(function () { toastEl.removeAttribute('data-show') }, 2600)
  }

  function on(target, type, handler, options) {
    target.addEventListener(type, handler, options)
    return function () { target.removeEventListener(type, handler, options) }
  }

  function cssEscape(value) {
    var text = String(value)
    if (window.CSS && typeof window.CSS.escape === 'function') return window.CSS.escape(text)
    return text.replace(/[^a-zA-Z0-9_-]/g, function (ch) { return '\\' + ch })
  }

  function rectOf(el) {
    var r = el.getBoundingClientRect()
    var x = Math.max(0, Math.min(Math.round(r.left), Math.max(0, window.innerWidth - 2)))
    var y = Math.max(0, Math.min(Math.round(r.top), Math.max(0, window.innerHeight - 2)))
    var w = Math.max(2, Math.min(Math.round(r.width), window.innerWidth - x))
    var h = Math.max(2, Math.min(Math.round(r.height), window.innerHeight - y))
    return { x: x, y: y, w: w, h: h }
  }

  function clampRect(r) {
    var x = Math.max(0, Math.min(r.x, window.innerWidth - 2))
    var y = Math.max(0, Math.min(r.y, window.innerHeight - 2))
    var w = Math.max(2, Math.min(r.w, window.innerWidth - x))
    var h = Math.max(2, Math.min(r.h, window.innerHeight - y))
    return { x: x, y: y, w: w, h: h }
  }

  function anchorSelectorOf(node) {
    try {
      if (node.id && /^[A-Za-z][\w-]*$/.test(node.id)) {
        var idSelector = '#' + cssEscape(node.id)
        if (document.querySelectorAll(idSelector).length === 1) return idSelector
      }
      for (var i = 0; i < TRACKED.length; i += 1) {
        var value = node.getAttribute(TRACKED[i])
        if (value) {
          var attrSelector = '[' + TRACKED[i] + '="' + value.replace(/"/g, '\\"') + '"]'
          if (document.querySelectorAll(attrSelector).length === 1) return attrSelector
        }
      }
    } catch (error) { /* ignore */ }
    return ''
  }

  function pathSegmentOf(node) {
    var tag = node.tagName.toLowerCase()
    var index = 1
    var sibling = node
    while ((sibling = sibling.previousElementSibling)) {
      if (sibling.tagName === node.tagName) index += 1
    }
    return tag + ':nth-of-type(' + index + ')'
  }

  function uniqueSelector(selector) {
    if (!selector) return false
    try { return document.querySelectorAll(selector).length === 1 } catch (error) { return false }
  }

  function domPathOf(el) {
    var parts = []
    var node = el
    var depth = 0
    while (node && node.nodeType === 1 && depth < 6) {
      parts.unshift(pathSegmentOf(node))
      node = node.parentElement
      depth += 1
    }
    return parts.join(' > ')
  }

  function selectorFor(el) {
    var own = anchorSelectorOf(el)
    if (own) return own
    var parts = []
    var node = el
    var depth = 0
    var anchored = false
    while (node && node.nodeType === 1 && depth < 6) {
      var anchor = anchorSelectorOf(node)
      if (anchor) {
        parts.unshift(anchor)
        anchored = true
        break
      }
      parts.unshift(pathSegmentOf(node))
      node = node.parentElement
      depth += 1
    }
    var candidate = parts.join(' > ')
    if (anchored && uniqueSelector(candidate)) return candidate
    return domPathOf(el)
  }

  function textOf(el) {
    var raw = ''
    try { raw = el.innerText || el.textContent || '' } catch (error) { raw = '' }
    return String(raw).replace(/\s+/g, ' ').trim().slice(0, 140)
  }

  function sourceOf(el) {
    try {
      var keys = Object.keys(el)
      for (var k = 0; k < keys.length; k += 1) {
        if (!/^__reactFiber\$|^__reactInternalInstance\$/.test(keys[k])) continue
        var fiber = el[keys[k]]
        var components = []
        var node = fiber
        for (var i = 0; node && i < 8; i += 1) {
          var type = node.type
          var name = typeof type === 'function' ? (type.displayName || type.name || '') : ''
          if (name && name.length > 2 && components.indexOf(name) === -1) components.push(name)
          var src = node._debugSource
          if (!src && node._debugOwner && node._debugOwner._debugSource) src = node._debugOwner._debugSource
          if (!src && Array.isArray(node._debugInfo)) {
            for (var d = 0; d < node._debugInfo.length; d += 1) {
              var info = node._debugInfo[d]
              if (info && info.fileName) { src = info; break }
            }
          }
          if (src && src.fileName) {
            return {
              source: { file: String(src.fileName), line: src.lineNumber || 0 },
              components: components.slice(0, 5),
            }
          }
          node = node.return
        }
        return { source: null, components: components.slice(0, 5) }
      }
      var vue = el.__vueParentComponent
      if (vue && vue.type && (vue.type.__file || vue.type.__name)) {
        var chain = []
        var cursor = vue
        for (var v = 0; cursor && v < 6; v += 1) {
          var vn = cursor.type && (cursor.type.__name || cursor.type.name)
          if (vn && chain.indexOf(vn) === -1) chain.push(vn)
          cursor = cursor.parent
        }
        var file = vue.type.__file ? String(vue.type.__file) : ''
        return { source: file ? { file: file, line: 0 } : null, components: chain.slice(0, 5) }
      }
    } catch (error) { /* ignore */ }
    return { source: null, components: [] }
  }

  function elementsAt(x, y) {
    var list = []
    try { list = document.elementsFromPoint(x, y) || [] } catch (error) { list = [] }
    var out = []
    for (var i = 0; i < list.length; i += 1) {
      var el = list[i]
      if (!el || el === host || host.contains(el)) continue
      if (el === document.documentElement || el === document.body) continue
      out.push(el)
    }
    return out
  }

  function showHighlight(el) {
    if (!el) {
      hl.style.display = 'none'
      hlTag.style.display = 'none'
      return
    }
    var r = el.getBoundingClientRect()
    hl.style.display = 'block'
    hl.style.left = r.left + 'px'
    hl.style.top = r.top + 'px'
    hl.style.width = r.width + 'px'
    hl.style.height = r.height + 'px'
    var label = el.tagName.toLowerCase()
    if (el.id) label += '#' + el.id
    else if (el.className && typeof el.className === 'string') {
      var cls = el.className.trim().split(/\s+/).slice(0, 2).join('.')
      if (cls) label += '.' + cls
    }
    label += '  ' + Math.round(r.width) + '×' + Math.round(r.height)
    hlTag.textContent = label
    hlTag.style.display = 'block'
    var top = r.top > 22 ? r.top - 20 : r.top + r.height + 2
    hlTag.style.left = Math.max(2, r.left) + 'px'
    hlTag.style.top = top + 'px'
  }

  function hideRegion() {
    regionEl.style.display = 'none'
  }

  function selectionRect() {
    var sel = window.getSelection()
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return null
    var range = sel.getRangeAt(0)
    var rect = range.getBoundingClientRect()
    if (!rect || (!rect.width && !rect.height)) return null
    return {
      rect: {
        x: Math.round(rect.left),
        y: Math.round(rect.top),
        w: Math.max(2, Math.round(rect.width)),
        h: Math.max(2, Math.round(rect.height)),
      },
      text: sel.toString().replace(/\s+/g, ' ').trim().slice(0, 400),
      anchor: sel.anchorNode,
    }
  }

  function contextualQuote(anchorNode, quoteLength) {
    var node = anchorNode
    if (!node) return { prefix: '', suffix: '' }
    if (node.nodeType !== 3) node = node.firstChild
    if (!node || node.nodeType !== 3) return { prefix: '', suffix: '' }
    var data = String(node.data || '')
    var sel = window.getSelection()
    var range = sel && sel.rangeCount ? sel.getRangeAt(0) : null
    var offset = 0
    if (range && range.startContainer === node) offset = range.startOffset
    var length = Math.max(0, quoteLength || 0)
    return {
      prefix: data.slice(Math.max(0, offset - 32), offset),
      suffix: data.slice(offset + length, offset + length + 32),
    }
  }

  function openEditor(target, anchor, existing) {
    pending = target
    editingId = existing ? existing.id : null
    editorOpen = true
    editorTitle.textContent = existing ? '编辑批注' : (target.summary || '批注')
    textarea.value = existing ? String(existing.comment || '') : ''
    var width = 300
    var height = 132
    var left = Math.max(8, Math.min(anchor.x, window.innerWidth - width - 8))
    var top = anchor.y + 10
    if (top + height > window.innerHeight - 8) top = Math.max(8, anchor.y - height - 10)
    editor.style.left = left + 'px'
    editor.style.top = top + 'px'
    editor.setAttribute('data-show', '')
    setTimeout(function () { try { textarea.focus() } catch (error) { /* ignore */ } }, 0)
  }

  function closeEditor() {
    editorOpen = false
    pending = null
    editingId = null
    editor.removeAttribute('data-show')
    hideRegion()
    locateEl.style.display = 'none'
    hl.style.display = 'none'
    hlTag.style.display = 'none'
  }

  function viewportRectOf(a) {
    if (!a || !a.rect) return null
    var top = typeof a.docY === 'number' ? a.docY - window.scrollY : a.rect.y
    return { x: a.rect.x, y: top, w: a.rect.w, h: a.rect.h }
  }

  /** Outline the annotation being edited: dashed box for regions, element outline for elements. */
  function showEditBox(a) {
    if (a.kind === 'element' && a.selector) {
      try {
        var el = document.querySelector(a.selector)
        if (el) {
          var elRect = el.getBoundingClientRect()
          if (elRect.top < 0 || elRect.bottom > window.innerHeight) {
            el.scrollIntoView({ block: 'center', inline: 'nearest' })
          }
          showHighlight(el)
          return rectOf(el)
        }
      } catch (error) { /* ignore */ }
    }
    var vr = viewportRectOf(a)
    if (!vr) return null
    if (vr.y < 0 || vr.y + vr.h > window.innerHeight) {
      var docY = typeof a.docY === 'number' ? a.docY : a.rect.y + window.scrollY
      window.scrollTo(0, Math.max(0, docY - window.innerHeight / 2 + vr.h / 2))
      vr = viewportRectOf(a)
      if (!vr) return null
    }
    if (a.kind === 'region') {
      regionEl.style.display = 'block'
      regionEl.style.left = Math.max(0, vr.x) + 'px'
      regionEl.style.top = Math.max(0, vr.y) + 'px'
      regionEl.style.width = Math.max(2, vr.w) + 'px'
      regionEl.style.height = Math.max(2, vr.h) + 'px'
    } else {
      showLocateBox(vr)
    }
    return vr
  }

  function addPin(a, number) {
    var pin = document.createElement('button')
    pin.type = 'button'
    pin.className = 'pin'
    pin.textContent = String(number || (annotations.length))
    pin.title = a.comment || a.text || a.quote || a.tag || ''
    if (a.stale) pin.setAttribute('data-stale', '')
    pin.style.left = a.rect.x + 'px'
    pin.style.top = a.rect.y + 'px'
    pin.addEventListener('click', function (event) {
      event.stopPropagation()
      openPanel()
    })
    pinsEl.appendChild(pin)
    a.__pin = pin
  }

  function renderPins() {
    while (pinsEl.firstChild) pinsEl.removeChild(pinsEl.firstChild)
    for (var i = 0; i < annotations.length; i += 1) {
      annotations[i].__pin = null
      addPin(annotations[i], i + 1)
    }
    var count = annotations.length
    badge.textContent = String(count)
    if (count > 0) badge.setAttribute('data-show', '')
    else badge.removeAttribute('data-show')
    if (count > 0) listBtn.setAttribute('data-show', '')
    else listBtn.removeAttribute('data-show')
    renderPanel()
  }

  function renderPanel() {
    while (listEl.firstChild) listEl.removeChild(listEl.firstChild)
    if (annotations.length === 0) {
      var empty = document.createElement('div')
      empty.className = 'empty'
      empty.textContent = '还没有批注'
      listEl.appendChild(empty)
      return
    }
    annotations.forEach(function (a, index) {
      var item = document.createElement('div')
      item.className = 'item'
      var n = document.createElement('span')
      n.className = 'n'
      n.textContent = String(index + 1)
      var body = document.createElement('div')
      body.className = 'body'
      var kind = document.createElement('div')
      kind.className = 'kind'
      kind.textContent = a.kind === 'region' ? '区域' : a.kind === 'text' ? '文字' : '元素'
      var text = document.createElement('div')
      text.className = 'text'
      text.textContent = a.kind === 'region' ? '(' + a.rect.x + ', ' + a.rect.y + ')' : (a.quote || a.text || a.tag || '')
      body.appendChild(kind)
      body.appendChild(text)
      if (a.comment) {
        var comment = document.createElement('div')
        comment.className = 'comment'
        comment.textContent = a.comment
        body.appendChild(comment)
      }
      var actions = document.createElement('div')
      actions.style.cssText = 'flex:none;display:flex;gap:4px;align-items:flex-start'
      var edit = document.createElement('button')
      edit.type = 'button'
      edit.className = 'del'
      edit.style.color = '#4D6BFE'
      edit.textContent = '编辑'
      edit.title = '定位并编辑'
      edit.addEventListener('click', function (event) {
        event.stopPropagation()
        editAnnotation(a.id)
      })
      var del = document.createElement('button')
      del.type = 'button'
      del.className = 'del'
      del.textContent = '删除'
      del.addEventListener('click', function (event) {
        event.stopPropagation()
        removeAnnotation(a.id)
      })
      actions.appendChild(edit)
      actions.appendChild(del)
      item.appendChild(n)
      item.appendChild(body)
      item.appendChild(actions)
      listEl.appendChild(item)
    })
    var clear = document.createElement('button')
    clear.type = 'button'
    clear.className = 'btn'
    clear.style.margin = '6px 0 2px'
    clear.textContent = '清空全部'
    clear.addEventListener('click', function () { clearAll() })
    listEl.appendChild(clear)
  }

  function openPanel() {
    panel.setAttribute('data-show', '')
    renderPanel()
  }

  function closePanel() { panel.removeAttribute('data-show') }

  function togglePanel() {
    if (panel.hasAttribute('data-show')) closePanel()
    else openPanel()
  }

  function removeAnnotation(id) {
    var next = []
    for (var i = 0; i < annotations.length; i += 1) {
      if (annotations[i].id === id) events.push({ type: 'del', id: id })
      else next.push(annotations[i])
    }
    annotations = next
    renderPins()
    if (annotations.length === 0) closePanel()
  }

  function resetSilent() {
    events = []
    annotations = []
    closeEditor()
    renderPins()
    closePanel()
    hideRegion()
    hl.style.display = 'none'
    hlTag.style.display = 'none'
  }

  function clearAll() {
    annotations = []
    events.push({ type: 'clear' })
    renderPins()
    closePanel()
    hideRegion()
    hl.style.display = 'none'
    hlTag.style.display = 'none'
  }

  function saveAnnotation() {
    if (!pending) return
    if (!editingId && annotations.length >= MAX_ANNOTATIONS) {
      showToast('本页最多 ' + MAX_ANNOTATIONS + ' 条批注，请先发送或删除')
      return
    }
    var comment = textarea.value.trim()
    if (editingId) {
      var index = -1
      for (var i = 0; i < annotations.length; i += 1) {
        if (annotations[i].id === editingId) { index = i; break }
      }
      if (index !== -1) {
        var updated = annotations[index]
        updated.comment = comment
        updated.updatedAt = Date.now()
        events.push({ type: 'add', annotation: updated })
      }
      closeEditor()
      renderPins()
      openPanel()
      return
    }
    var a = {
      id: 'a' + (++seq),
      url: location.href,
      kind: pending.kind,
      selector: pending.selector || '',
      domPath: pending.domPath || '',
      tag: pending.tag || '',
      role: pending.role || '',
      label: pending.label || '',
      text: pending.text || '',
      quote: pending.quote || '',
      prefix: pending.prefix || '',
      suffix: pending.suffix || '',
      hits: pending.hits || [],
      html: pending.html || '',
      source: pending.source || null,
      components: pending.components || [],
      rect: pending.rect,
      docY: typeof pending.docY === 'number' ? pending.docY : pending.rect.y + window.scrollY,
      comment: comment,
      createdAt: Date.now(),
    }
    annotations.push(a)
    events.push({ type: 'add', annotation: a })
    addPin(a, annotations.length)
    closeEditor()
    try { window.getSelection().removeAllRanges() } catch (error) { /* ignore */ }
    hideRegion()
    renderPins()
    openPanel()
  }

  function editAnnotation(id) {
    for (var i = 0; i < annotations.length; i += 1) {
      if (annotations[i].id !== id) continue
      var a = annotations[i]
      var anchorRect = showEditBox(a)
      openEditor({
        kind: a.kind,
        summary: a.kind === 'region' ? '区域' : (a.quote || a.text || a.tag || ''),
      }, anchorRect
        ? { x: anchorRect.x, y: anchorRect.y + anchorRect.h }
        : { x: a.rect ? a.rect.x : 40, y: a.rect ? a.rect.y : 40 }, a)
      return
    }
  }

  function locateAnnotation(id) {
    for (var i = 0; i < annotations.length; i += 1) {
      var a = annotations[i]
      if (a.id !== id) continue
      if (a.kind === 'element' && a.selector) {
        try {
          var el = document.querySelector(a.selector)
          if (el) {
            el.scrollIntoView({ block: 'center', inline: 'nearest' })
            showHighlight(el)
            setTimeout(function () { hl.style.display = 'none'; hlTag.style.display = 'none' }, 1400)
            a.docY = el.getBoundingClientRect().top + window.scrollY
            scheduleReposition()
            return
          }
        } catch (error) { /* ignore */ }
      }
      if (typeof a.docY === 'number' && a.rect) {
        var locateY = a.docY - window.scrollY
        if (locateY < 0 || locateY + a.rect.h > window.innerHeight) {
          window.scrollTo(0, Math.max(0, a.docY - window.innerHeight / 2 + a.rect.h / 2))
          locateY = a.docY - window.scrollY
        }
        showLocateBox({
          x: a.rect.x,
          y: Math.max(0, locateY),
          w: a.rect.w,
          h: Math.min(a.rect.h, window.innerHeight),
        })
        scheduleReposition()
      }
      return
    }
  }

  function scheduleReposition() {
    if (rafScheduled) return
    rafScheduled = true
    requestAnimationFrame(function () {
      rafScheduled = false
      for (var i = 0; i < annotations.length; i += 1) {
        var a = annotations[i]
        if (!a.__pin) continue
        var rawTop = NaN
        if (a.kind === 'element' && a.selector) {
          try {
            var el = document.querySelector(a.selector)
            if (el) {
              var raw = el.getBoundingClientRect()
              // rectOf clamps to the viewport for drawing; the document
              // coordinate must come from the unclamped rect.
              a.rect = rectOf(el)
              a.docY = Math.round(raw.top + window.scrollY)
              rawTop = raw.top
              a.stale = false
              a.__pin.removeAttribute('data-stale')
            } else {
              a.stale = true
              a.__pin.setAttribute('data-stale', '')
            }
          } catch (error) { /* ignore */ }
        }
        var top = isFinite(rawTop) ? rawTop : (typeof a.docY === 'number' ? a.docY - window.scrollY : (a.rect ? a.rect.y : 0))
        if (top < -40 || top > window.innerHeight + 40) {
          a.__pin.style.display = 'none'
        } else {
          a.__pin.style.display = 'flex'
          a.__pin.style.top = top + 'px'
          a.__pin.style.left = (a.rect ? a.rect.x : 0) + 'px'
        }
      }
    })
  }

  function setMode(next) {
    mode = next
    var pick = next === 'pick'
    var text = next === 'text'
    if (pick) {
      catcher.setAttribute('data-on', '')
      catcher.removeAttribute('data-passthrough')
      catcher.style.cursor = 'crosshair'
    } else if (text) {
      catcher.removeAttribute('data-on')
      catcher.style.cursor = ''
    } else {
      catcher.removeAttribute('data-on')
      catcher.style.cursor = ''
      hl.style.display = 'none'
      hlTag.style.display = 'none'
      hideRegion()
      closeEditor()
    }
    toolbar.setAttribute('data-show', '')
    var modes = shadow.querySelectorAll('.mode')
    for (var i = 0; i < modes.length; i += 1) {
      if (modes[i].getAttribute('data-mode') === next) modes[i].setAttribute('data-active', '')
      else modes[i].removeAttribute('data-active')
    }
    fab.setAttribute('data-open', '')
  }

  function enterMode(next) {
    if (mode === next) { leaveMode(); return }
    setMode(next)
  }

  function leaveMode() {
    mode = 'off'
    catcher.removeAttribute('data-on')
    toolbar.removeAttribute('data-show')
    fab.removeAttribute('data-open')
    hl.style.display = 'none'
    hlTag.style.display = 'none'
    locateEl.style.display = 'none'
    hideRegion()
    closeEditor()
    closePanel()
  }

  function beginElement(el, event) {
    var rect = rectOf(el)
    var info = sourceOf(el)
    openEditor({
      kind: 'element',
      summary: '<' + el.tagName.toLowerCase() + '> ' + textOf(el).slice(0, 40),
      selector: selectorFor(el),
      domPath: domPathOf(el),
      tag: el.tagName.toLowerCase(),
      role: el.getAttribute('role') || '',
      label: el.getAttribute('aria-label') || '',
      text: textOf(el),
      html: (el.outerHTML || '').slice(0, 700),
      source: info.source,
      components: info.components,
      rect: rect,
      docY: rect.y + window.scrollY,
    }, { x: rect.x, y: rect.y + rect.h })
    showHighlight(el)
  }

  function beginRegion(rect) {
    var hits = []
    var hitText = ''
    var hitHtml = ''
    try {
      var found = elementsAt(rect.x + rect.w / 2, rect.y + rect.h / 2)
      for (var i = 0; i < found.length && hits.length < 4; i += 1) {
        var selector = selectorFor(found[i])
        if (selector && hits.indexOf(selector) === -1) hits.push(selector)
        if (!hitText) {
          hitText = textOf(found[i])
          hitHtml = (found[i].outerHTML || '').slice(0, 700)
        }
      }
    } catch (error) { /* ignore */ }
    openEditor({
      kind: 'region',
      summary: '区域 ' + rect.w + '×' + rect.h,
      hits: hits,
      text: hitText,
      html: hitHtml,
      rect: rect,
      docY: rect.y + window.scrollY,
    }, { x: rect.x, y: rect.y + rect.h })
  }

  function beginText(event) {
    var selection = selectionRect()
    if (!selection || !selection.text) return
    var anchorEl = selection.anchor && (selection.anchor.nodeType === 1 ? selection.anchor : selection.anchor.parentElement)
    var context = contextualQuote(selection.anchor, selection.text.length)
    openEditor({
      kind: 'text',
      summary: '文字 ' + selection.text.slice(0, 40),
      quote: selection.text,
      selector: anchorEl ? selectorFor(anchorEl) : '',
      text: selection.text,
      prefix: context.prefix,
      suffix: context.suffix,
      rect: selection.rect,
      docY: selection.rect.y + window.scrollY,
    }, { x: selection.rect.x, y: selection.rect.y + selection.rect.h })
  }

  // Catcher gestures.
  var offs = []
  offs.push(on(catcher, 'mousedown', function (event) {
    if (mode !== 'pick' || passthrough || editorOpen) return
    event.preventDefault()
    event.stopPropagation()
    drag = { x: event.clientX, y: event.clientY, active: false }
  }))
  offs.push(on(catcher, 'mousemove', function (event) {
    if (mode !== 'pick' || passthrough || editorOpen) return
    if (drag) {
      var dx = event.clientX - drag.x
      var dy = event.clientY - drag.y
      if (!drag.active && Math.abs(dx) + Math.abs(dy) > 6) drag.active = true
      if (drag.active) {
        var rect = {
          x: Math.min(drag.x, event.clientX),
          y: Math.min(drag.y, event.clientY),
          w: Math.abs(dx),
          h: Math.abs(dy),
        }
        var clamped = clampRect(rect)
        regionEl.style.display = 'block'
        regionEl.style.left = clamped.x + 'px'
        regionEl.style.top = clamped.y + 'px'
        regionEl.style.width = clamped.w + 'px'
        regionEl.style.height = clamped.h + 'px'
        event.preventDefault()
        event.stopPropagation()
        return
      }
    }
    var el = elementsAt(event.clientX, event.clientY)[0]
    showHighlight(el)
  }))
  offs.push(on(catcher, 'mouseup', function (event) {
    if (mode !== 'pick' || passthrough || editorOpen) return
    event.preventDefault()
    event.stopPropagation()
    if (drag && drag.active) {
      var r = {
        x: Math.min(drag.x, event.clientX),
        y: Math.min(drag.y, event.clientY),
        w: Math.abs(event.clientX - drag.x),
        h: Math.abs(event.clientY - drag.y),
      }
      drag = null
      if (r.w > 4 && r.h > 4) {
        // Keep the dashed selection visible while the comment editor is open;
        // it is hidden only after save or cancel.
        var regionRect = clampRect(r)
        regionEl.style.display = 'block'
        regionEl.style.left = regionRect.x + 'px'
        regionEl.style.top = regionRect.y + 'px'
        regionEl.style.width = regionRect.w + 'px'
        regionEl.style.height = regionRect.h + 'px'
        beginRegion(regionRect)
      } else {
        hideRegion()
      }
      return
    }
    drag = null
    var el = elementsAt(event.clientX, event.clientY)[0]
    if (el) beginElement(el, event)
  }))
  offs.push(on(catcher, 'click', function (event) {
    if (mode === 'pick' && !editorOpen) event.preventDefault()
  }))
  offs.push(on(catcher, 'contextmenu', function (event) {
    if (mode === 'pick') event.preventDefault()
  }))

  // Text mode: native selection, annotate on release.
  offs.push(on(window, 'mouseup', function () {
    if (mode !== 'text' || editorOpen) return
    setTimeout(function () {
      if (mode !== 'text' || editorOpen) return
      beginText()
    }, 10)
  }, true))

  // Keyboard.
  offs.push(on(window, 'keydown', function (event) {
    var path = event.composedPath ? event.composedPath() : []
    var inEditor = path.indexOf(editor) !== -1
    if (event.key === 'Escape') {
      if (editorOpen) { closeEditor(); event.preventDefault(); event.stopPropagation(); return }
      if (mode !== 'off') { leaveMode(); event.preventDefault(); event.stopPropagation(); return }
    }
    if (event.key === ' ' && mode !== 'off' && !editorOpen) {
      passthrough = true
      catcher.setAttribute('data-passthrough', '')
      return
    }
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && editorOpen) {
      event.preventDefault()
      saveAnnotation()
      return
    }
    if (inEditor) return
  }, true))
  offs.push(on(window, 'keyup', function (event) {
    if (event.key === ' ') {
      passthrough = false
      catcher.removeAttribute('data-passthrough')
    }
  }, true))

  // Toolbar / FAB / editor buttons.
  offs.push(on(shadow.querySelector('.mode[data-mode="pick"]'), 'click', function () { setMode('pick') }))
  // Text-selection mode is intentionally not offered on web pages; it is kept
  // in the code for the future document-annotation surface.
  offs.push(on(fab, 'click', function () { if (mode === 'off') setMode('pick'); else leaveMode() }))
  offs.push(on(listBtn, 'click', function () { togglePanel() }))
  offs.push(on(shadow.querySelector('.save'), 'click', function () { saveAnnotation() }))
  offs.push(on(shadow.querySelector('.cancel'), 'click', function () {
    closeEditor()
    try { window.getSelection().removeAllRanges() } catch (error) { /* ignore */ }
    hideRegion()
  }))
  offs.push(on(panel, 'mousedown', function (event) { event.stopPropagation() }))

  // Keep pins aligned through scrolling, resizing and SPA re-renders.
  offs.push(on(window, 'scroll', scheduleReposition, true))
  offs.push(on(window, 'resize', scheduleReposition))

  function destroy() {
    for (var i = 0; i < offs.length; i += 1) {
      try { offs[i]() } catch (error) { /* ignore */ }
    }
    try { host.remove() } catch (error) { /* ignore */ }
    if (window.__DSH_ANNO__) delete window.__DSH_ANNO__
  }

  window.__DSH_ANNO__ = {
    version: VERSION,
    drain: function () {
      var plain = events.map(function (event) {
        if (!event || event.type !== 'add' || !event.annotation) return event
        var copy = {}
        for (var key in event.annotation) {
          if (key === '__pin') continue
          if (Object.prototype.hasOwnProperty.call(event.annotation, key)) copy[key] = event.annotation[key]
        }
        return { type: 'add', annotation: copy }
      })
      var out = { url: location.href, count: annotations.length, mode: mode, events: plain }
      events = []
      return out
    },
    restore: function (items) {
      if (!Array.isArray(items)) return
      annotations = []
      seq = 0
      items.forEach(function (raw) {
        if (!raw || typeof raw !== 'object') return
        var a = {}
        for (var key in raw) {
          if (Object.prototype.hasOwnProperty.call(raw, key)) a[key] = raw[key]
        }
        a.id = a.id || 'a' + (++seq)
        var match = /^a(\d+)$/.exec(String(a.id))
        if (match) seq = Math.max(seq, Number(match[1]))
        a.rect = a.rect || { x: 0, y: 0, w: 2, h: 2 }
        var found = null
        if (a.selector) {
          try { found = document.querySelector(a.selector) } catch (error) { found = null }
        }
        if (found && a.kind === 'element') {
          var restoredRaw = found.getBoundingClientRect()
          a.rect = rectOf(found)
          a.docY = Math.round(restoredRaw.top + window.scrollY)
          a.stale = false
        } else if (a.kind === 'element' && a.selector) {
          a.stale = true
        } else {
          // Region/text keep the persisted geometry: a text annotation's
          // selector points at the anchor element, not the selected phrase,
          // so recomputing docY here would move its pin to the paragraph top.
          a.stale = false
        }
        annotations.push(a)
      })
      renderPins()
    },
    clear: clearAll,
    reset: resetSilent,
    locate: locateAnnotation,
    edit: editAnnotation,
    remove: removeAnnotation,
    setEntry: setEntry,
    toggle: function () {
      if (mode === 'off') setMode('pick')
      else leaveMode()
    },
    destroy: destroy,
  }

  document.documentElement.appendChild(host)
  renderPins()
})()
