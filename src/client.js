/* dsh-annotate-review — Client half. */
window.__ModuleLoader__.load({
  id: 'dsh-annotate-review',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    const MAX_ANNOTATIONS = 40
    const MAX_SHOTS = 6
    const SHOT_EDGE = 900
    const PLUGIN_VERSION = __DSH_VERSION__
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
    const OVERLAY_SOURCE = __DSH_OVERLAY_SOURCE__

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
