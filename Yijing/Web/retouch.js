/* Edit only the transparency mask. The full-resolution result never includes the
   background, brush outline, magnifier or any of the display transforms. */
(() => {
  'use strict';
  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
  const paths = {
    pick: 'M3 8V5a2 2 0 0 1 2-2h3m8 0h3a2 2 0 0 1 2 2v3m0 8v3a2 2 0 0 1-2 2h-3M8 21H5a2 2 0 0 1-2-2v-3M8 12a4 4 0 1 0 8 0 4 4 0 1 0-8 0Z',
    erase: 'M3 14 14 3a2 2 0 0 1 3 0l4 4a2 2 0 0 1 0 3L10 21H8l-5-5a1.4 1.4 0 0 1 0-2Zm5-5 7 7m-6 5h12',
    restore: 'm8 14 9-11a2.5 2.5 0 0 1 4 4l-11 9M3 21c0-4 1-7 4-7a3 3 0 0 1 1 6c-2 1-3 1-5 1Z',
    fill: 'M3 18 14 7l3 3L6 21Zm8-8 3 3M19 1v6m-3-3h6M6 3v6M3 6h6M18 14v6m-3-3h6',
    pan: 'M12 2v20M2 12h20M8 6l4-4 4 4M8 18l4 4 4-4M6 8l-4 4 4 4M18 8l4 4-4 4',
    undo: 'm9 4-6 5 6 5M3 9h12a5.5 5.5 0 0 1 0 11h-4',
    redo: 'm15 4 6 5-6 5m6-5H9a5.5 5.5 0 0 0 0 11h4',
    less: 'M5 12h14', more: 'M5 12h14M12 5v14',
    original: 'M3 4h18v16H3zM3 17l6-6 4 4 3-3 5 5M16 9a1.2 1.2 0 1 1-2.4 0 1.2 1.2 0 1 1 2.4 0',
    auto: 'M20 6v5h-5M4 18v-5h5M20 11a8 8 0 0 0-14-5M4 13a8 8 0 0 0 14 5'
  };
  const button = (name, title, glyph = '', caption = '') =>
    '<button type="button" data-rt="' + name + '" aria-label="' + title + '" title="' + title + '">' +
    (glyph ? '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="' + paths[glyph] + '"/></svg>' : '') +
    caption + '</button>';
  const hints = {
    pick: '点一下原图中要保留的衣物，尽量点在中间',
    erase: '涂抹擦去多余区域，双指缩放或平移',
    restore: '沿淡色原图涂抹，找回误擦的部分',
    fill: '点掉相连的同色区域，容差越大清除越多',
    pan: '拖动画面，点上方百分比回到全图'
  };
  const decode = url => new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('照片无法打开，请重新选择'));
    img.src = url;
  });
  const visible = mask => mask.some(a => a > 8);
  const alpha = rgba => {
    const m = new Uint8Array(rgba.length / 4);
    for (let i = 0; i < m.length; i++) m[i] = rgba[4 * i + 3];
    return m;
  };

  // Rasterize a rounded line segment in the image coordinate system. The edge
  // is one image pixel wide regardless of zoom or the display density.
  function brush(mask, source, w, h, a, b, radius, restore) {
    const left = Math.max(0, Math.floor(Math.min(a.x, b.x) - radius - 1));
    const right = Math.min(w, Math.ceil(Math.max(a.x, b.x) + radius + 1));
    const top = Math.max(0, Math.floor(Math.min(a.y, b.y) - radius - 1));
    const bottom = Math.min(h, Math.ceil(Math.max(a.y, b.y) + radius + 1));
    const dx = b.x - a.x, dy = b.y - a.y, len2 = dx * dx + dy * dy;
    let changed = false;
    for (let y = top; y < bottom; y++) {
      for (let x = left; x < right; x++) {
        const u = x + .5 - a.x, v = y + .5 - a.y;
        const t = len2 ? clamp((u * dx + v * dy) / len2, 0, 1) : 0;
        const dist = Math.sqrt((u - t * dx) ** 2 + (v - t * dy) ** 2);
        const edge = clamp(radius + .5 - dist, 0, 1);
        if (edge <= 0) continue;
        const i = y * w + x;
        const next = restore ? Math.max(mask[i], Math.round(edge * source[i])) :
          Math.min(mask[i], Math.round((1 - edge) * source[i]));
        if (next !== mask[i]) { changed = true; mask[i] = next; }
      }
    }
    return changed ? [left, top, right - left, bottom - top] : null;
  }

  // Four-connected flood. Transparent pixels form barriers. At 100% the
  // entire detached island, even if patterned, can be removed in one tap.
  function removeArea(mask, rgb, w, h, point, tolerance) {
    const x = Math.floor(point.x), y = Math.floor(point.y);
    if (x < 0 || y < 0 || x >= w || y >= h) return false;
    const start = y * w + x;
    if (!mask[start]) return false;
    const [r, g, b] = rgb.subarray(start * 4, start * 4 + 3);
    const threshold = tolerance >= 100 ? Infinity : 3 * (tolerance * 1.35) ** 2;
    const queue = new Uint32Array(w * h);
    let tail = 0;
    function add(i) {
      if (!mask[i]) return;
      const p = 4 * i;
      if ((rgb[p] - r) ** 2 + (rgb[p + 1] - g) ** 2 + (rgb[p + 2] - b) ** 2 > threshold) return;
      mask[i] = 0;
      queue[tail++] = i;
    }
    add(start);
    for (let head = 0; head < tail; head++) {
      const i = queue[head];
      if (i % w) add(i - 1);
      if (i % w < w - 1) add(i + 1);
      if (i >= w) add(i - w);
      if (i + w < w * h) add(i + w);
    }
    return true;
  }

  let active;
  function close() {
    if (!active) return false;
    active(null);
    return true;
  }
  function open({ original, image, onAuto, onPick }) {
    close();
    return new Promise(resolve => {
      const root = document.createElement('div');
      root.id = 'rt-root';
      root.setAttribute('role', 'dialog');
      root.setAttribute('aria-modal', 'true');
      root.setAttribute('aria-label', '边缘精修');
      root.innerHTML =
        '<div class="rt-head">' + button('cancel', '取消', '', '取消') + '<strong>边缘精修</strong>' +
        button('done', '完成', '', '完成') + '</div>' +
        '<div class="rt-toolbar"><div>' + button('undo', '撤销', 'undo') + button('redo', '重做', 'redo') +
        '</div><div>' + button('less', '缩小', 'less') + button('fit', '显示全图', '', '100%') +
        button('more', '放大', 'more') + '</div><div class="rt-colors">' +
        button('grid', '透明网格') + button('light', '白色底') + button('dark', '深色底') + '</div></div>' +
        '<div class="rt-stage"><div class="rt-plane"><img alt="" hidden><canvas class="rt-image"></canvas></div>' +
        '<div class="rt-cursor" hidden></div><div class="rt-loupe" hidden><canvas width="224" height="224"></canvas>' +
        '<div class="rt-ring"></div></div><div class="rt-busy" role="status">正在打开照片…</div></div>' +
        '<div class="rt-foot"><div class="rt-hint" role="status"></div>' +
        '<div class="rt-tools">' + (onPick ? button('pick', '点选', 'pick', '点选') : '') +
        button('erase', '擦除', 'erase', '擦除') + button('restore', '恢复', 'restore', '恢复') +
        button('fill', '连片清除', 'fill', '连片清除') + button('pan', '移动', 'pan', '移动') + '</div>' +
        '<div class="rt-pick-mode" hidden>' + button('single', '只留这件', '', '只留这件') +
        button('add', '加选一件', '', '加选一件') + '</div>' +
        '<label class="rt-range"><span>笔刷大小</span><input type="range" min="4" max="90" value="30"><output>30</output></label>' +
        '<div class="rt-actions">' + button('original', '使用原图', 'original', '使用原图') +
        button('auto', onAuto ? '重新抠图' : '重置精修', 'auto', onAuto ? '重新抠图' : '重置精修') + '</div></div>';
      const $ = sel => root.querySelector(sel);
      const btn = key => $('[data-rt="' + key + '"]');
      if (onPick) $('.rt-tools').classList.add('rt-five');
      const stage = $('.rt-stage'), plane = $('.rt-plane'), imageCanvas = $('.rt-image');
      const ctx = imageCanvas.getContext('2d', { willReadFrequently: true });
      const ghost = $('img'), cursor = $('.rt-cursor'), loupe = $('.rt-loupe');
      const lens = $('.rt-loupe canvas'), lensCtx = lens.getContext('2d');
      const range = $('input'), message = $('.rt-hint'), busy = $('.rt-busy');
      const beforeFocus = document.activeElement;
      const app = document.getElementById('app');
      const wasInert = app && app.hasAttribute('inert');
      if (app) app.setAttribute('inert', '');
      document.body.append(root);
      btn('cancel').focus({ preventScroll: true });

      let pixels, source, mask, w, h, maxUndo, observer, timer;
      let tool = 'erase', diameter = 30, tolerance = 22, additive = false;
      let zoom = 1, unit = 1, base = 1, ox = 0, oy = 0;
      const undo = [], redo = [], touches = new Map();
      let stroke = null, drag = null;
      function finish(result) {
        if (active !== finish) return;
        active = null;
        clearTimeout(timer);
        if (observer) observer.disconnect();
        window.removeEventListener('resize', fit);
        document.removeEventListener('keydown', keyboard, true);
        imageCanvas.width = imageCanvas.height = lens.width = lens.height = 1;
        root.remove();
        if (app && !wasInert) app.removeAttribute('inert');
        if (beforeFocus && beforeFocus.isConnected) beforeFocus.focus({ preventScroll: true });
        undo.length = redo.length = 0;
        touches.clear();
        pixels = mask = source = stroke = null;
        resolve(result);
      }
      active = finish;
      const alive = () => active === finish;
      function hint(text) {
        clearTimeout(timer);
        message.textContent = text || (tool === 'pick' && additive ? '点另一只鞋或缺少的衣物，合并到现有结果' : hints[tool]);
        message.classList.toggle('rt-alert', !!text);
        if (text) timer = setTimeout(() => hint(), 2800);
      }
      function controls() {
        const locked = !busy.hidden || !!touches.size;
        root.querySelectorAll('button:not([data-rt="cancel"])').forEach(b => b.disabled = locked);
        range.disabled = locked;
        btn('undo').disabled = locked || !undo.length;
        btn('redo').disabled = locked || !redo.length;
        btn('less').disabled = locked || zoom <= 1;
        btn('more').disabled = locked || zoom >= 10;
      }
      function wait(text) {
        busy.hidden = !text;
        busy.textContent = text || '';
        controls();
      }
      function backdrop(name) {
        stage.dataset.bg = name;
        for (const key of ['grid', 'light', 'dark']) btn(key).setAttribute('aria-pressed', String(name === key));
      }
      function select(name) {
        tool = name;
        for (const key of Object.keys(hints)) {
          if (btn(key)) btn(key).setAttribute('aria-pressed', String(tool === key));
        }
        ghost.hidden = tool !== 'restore' && tool !== 'pick';
        $('.rt-range').hidden = tool === 'pick';
        $('.rt-pick-mode').hidden = tool !== 'pick';
        btn('single').setAttribute('aria-pressed', String(!additive));
        btn('add').setAttribute('aria-pressed', String(additive));
        stage.dataset.tool = name;
        const fill = name === 'fill';
        $('.rt-range span').textContent = fill ? '颜色容差' : name === 'pan' ? '画面大小' : '笔刷大小';
        range.min = fill ? 0 : name === 'pan' ? 100 : 4;
        range.max = fill ? 100 : name === 'pan' ? 1000 : 90;
        range.value = fill ? tolerance : name === 'pan' ? Math.round(zoom * 100) : diameter;
        $('output').textContent = range.value + (fill || name === 'pan' ? '%' : '');
        cursor.hidden = true;
        hint();
      }
      function position(z, left, top) {
        const vw = stage.clientWidth, vh = stage.clientHeight;
        zoom = clamp(z, 1, 10);
        unit = base * zoom;
        const freeX = vw - w * unit, freeY = vh - h * unit;
        ox = zoom <= 1 || freeX > vw * .48 ? freeX / 2 : clamp(left, freeX - vw * .24, vw * .24);
        oy = zoom <= 1 || freeY > vh * .48 ? freeY / 2 : clamp(top, freeY - vh * .24, vh * .24);
        plane.style.transform = 'translate3d(' + ox + 'px,' + oy + 'px,0) scale(' + zoom + ')';
        btn('fit').textContent = Math.round(zoom * 100) + '%';
        if (tool === 'pan') {
          range.value = Math.round(zoom * 100);
          $('output').textContent = range.value + '%';
        }
      }
      function zoomTo(value, x = stage.clientWidth / 2, y = stage.clientHeight / 2) {
        const scale = clamp(value, 1, 10) / zoom;
        position(value, x - (x - ox) * scale, y - (y - oy) * scale);
        controls();
      }
      function fit() {
        if (!w || !alive()) return;
        base = Math.max(.001, Math.min((stage.clientWidth - 26) / w, (stage.clientHeight - 26) / h));
        plane.style.width = w * base + 'px';
        plane.style.height = h * base + 'px';
        zoomTo(1);
      }
      function paint(x = 0, y = 0, width = w, height = h) {
        for (let yy = y; yy < y + height; yy++) {
          const stop = yy * w + x + width;
          for (let i = yy * w + x; i < stop; i++) pixels.data[i * 4 + 3] = mask[i];
        }
        ctx.putImageData(pixels, 0, 0, x, y, width, height);
      }
      function commit(previous) {
        if (!visible(mask)) {
          mask = previous;
          hint('已撤回，请保留部分衣物');
        } else {
          if (undo.length >= maxUndo) undo.shift();
          undo.push(previous);
          redo.length = 0;
        }
        paint();
        controls();
      }
      function step(back) {
        const from = back ? undo : redo;
        if (!from.length) return;
        if (tool === 'pick') select('erase');
        (back ? redo : undo).push(mask);
        mask = from.pop();
        paint();
        controls();
      }
      async function readMask(url) {
        const picture = await decode(url);
        if (!alive()) return;
        if (picture.naturalWidth !== w || picture.naturalHeight !== h) throw new Error('抠图尺寸不一致，已保留当前照片');
        ctx.clearRect(0, 0, w, h);
        ctx.drawImage(picture, 0, 0);
        return alpha(ctx.getImageData(0, 0, w, h).data);
      }
      async function recognize(point) {
        if (point && (point.x < 0 || point.y < 0 || point.x >= w || point.y >= h)) {
          hint('请点在照片里的衣物上');
          return;
        }
        wait(point ? '正在识别选中的衣物…' : onAuto ? '正在重新抠图…' : '正在重置…');
        try {
          const url = point ? await onPick({ x: point.x / w, y: point.y / h }) : onAuto ? await onAuto() : image;
          if (!alive()) return;
          if (!url) throw new Error();
          const next = await readMask(url);
          if (!alive()) return;
          if (!visible(next)) throw new Error('没有识别到衣物，请换一个位置');
          if (point && additive) {
            for (let i = 0; i < next.length; i++) next[i] = Math.max(mask[i], next[i]);
          }
          const previous = mask;
          mask = next;
          select('erase');
          commit(previous);
          if (point) {
            zoomTo(1);
            hint(additive ? '已加选，新旧区域已合并' : '已保留这件，还可用「点选」加选其他单品');
          }
        } catch (error) {
          if (alive()) { paint(); hint((error && error.message) || '抠图未成功，已保留上一步'); }
        } finally { if (alive()) wait(); }
      }
      function keyboard(e) {
        if (e.key === 'Escape') { e.stopImmediatePropagation(); e.preventDefault(); close(); }
        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && busy.hidden && !touches.size) {
          e.preventDefault(); e.stopImmediatePropagation(); step(!e.shiftKey);
        }
      }
      document.addEventListener('keydown', keyboard, true);
      root.addEventListener('click', e => {
        e.stopPropagation();
        const b = e.target.closest('[data-rt]');
        if (!b || b.disabled) return;
        const action = b.dataset.rt;
        if (action === 'cancel') return close();
        if (!busy.hidden || touches.size) return;
        switch (action) {
          case 'done': {
            if (!visible(mask)) return hint('请先恢复衣物');
            try {
              const result = imageCanvas.toDataURL('image/png');
              if (result.length < 24) throw new Error();
              finish(result);
            } catch (_) { hint('无法保存，请释放手机内存再试'); }
            break;
          }
          case 'undo': case 'redo': step(action === 'undo'); break;
          case 'grid': case 'light': case 'dark': backdrop(action); break;
          case 'fit': zoomTo(1); break;
          case 'more': zoomTo(zoom * 1.5); break;
          case 'less': zoomTo(zoom / 1.5); break;
          case 'original': {
            const previous = mask; mask = source.slice();
            select('erase'); commit(previous); break;
          }
          case 'single': case 'add': additive = action === 'add'; select('pick'); break;
          case 'auto': recognize(); break;
          default: select(action);
        }
      });
      range.oninput = () => {
        const value = Number(range.value);
        if (tool === 'pan') return zoomTo(value / 100);
        if (tool === 'fill') tolerance = value;
        else diameter = value;
        $('output').textContent = value + (tool === 'fill' ? '%' : '');
      };

      const point = e => {
        const box = stage.getBoundingClientRect();
        return { x: e.clientX - box.left, y: e.clientY - box.top };
      };
      const intoImage = p => ({ x: (p.x - ox) / unit, y: (p.y - oy) / unit });
      const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
      function marker(p, showLens) {
        if (tool === 'pan' || tool === 'fill' || tool === 'pick' || drag) return;
        cursor.hidden = false;
        cursor.style.width = cursor.style.height = diameter + 'px';
        cursor.style.left = p.x + 'px';
        cursor.style.top = p.y + 'px';
        if (!showLens) return;
        loupe.hidden = false;
        loupe.classList.toggle('rt-flip', p.y < 130 && p.x < stage.clientWidth / 2);
        const factor = Math.min(2.4, 78 / diameter);
        const scale = factor * lens.width / loupe.clientWidth;
        lensCtx.clearRect(0, 0, lens.width, lens.height);
        lensCtx.drawImage(imageCanvas, lens.width / 2 + (ox - p.x) * scale,
          lens.height / 2 + (oy - p.y) * scale, unit * w * scale, unit * h * scale);
        $('.rt-ring').style.width = $('.rt-ring').style.height = factor * diameter + 'px';
      }
      function line(p) {
        const pos = intoImage(p);
        const rect = brush(mask, source, w, h, stroke.last, pos, diameter / (2 * unit), tool === 'restore');
        if (rect) { paint(...rect); stroke.changed = true; }
        stroke.last = pos;
      }
      function gesture() {
        const [a, b = a] = touches.values();
        return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, length: distance(a, b) };
      }
      function beginDrag() {
        const g = gesture();
        drag = { anchor: intoImage(g), zoom, length: g.length };
        cursor.hidden = loupe.hidden = true;
      }
      stage.onpointerdown = e => {
        if (!busy.hidden || e.button !== 0 || touches.size >= 2) return;
        e.preventDefault();
        const p = point(e);
        touches.set(e.pointerId, p);
        try { stage.setPointerCapture(e.pointerId); } catch (_) {}
        controls();
        if (touches.size > 1 || tool === 'pan') {
          // The first finger of a pinch must not leave a mark.
          if (stroke && stroke.changed) { mask = stroke.before; paint(); }
          stroke = null;
          beginDrag();
          return;
        }
        stroke = { before: tool === 'pick' ? mask : mask.slice(), last: intoImage(p), start: p };
        if (tool !== 'fill' && tool !== 'pick') { line(p); marker(p, true); }
      };
      stage.onpointermove = e => {
        if (!busy.hidden) return;
        const p = point(e);
        if (!touches.has(e.pointerId)) {
          if (e.pointerType === 'mouse') marker(p, false);
          return;
        }
        e.preventDefault();
        touches.set(e.pointerId, p);
        if (drag) {
          const g = gesture();
          const z = clamp(drag.length > 2 ? drag.zoom * g.length / drag.length : drag.zoom, 1, 10);
          position(z, g.x - drag.anchor.x * base * z, g.y - drag.anchor.y * base * z);
        } else if (stroke && tool !== 'fill' && tool !== 'pick') { line(p); marker(p, true); }
      };
      function release(e) {
        if (!touches.delete(e.pointerId)) return;
        cursor.hidden = loupe.hidden = true;
        if (touches.size) { beginDrag(); return; }
        if (stroke) {
          if (e.type !== 'pointerup') { mask = stroke.before; paint(); }
          else if (tool === 'pick') {
            if (distance(point(e), stroke.start) < 12) recognize(stroke.last);
          }
          else {
            if (tool === 'fill' && distance(point(e), stroke.start) < 12) {
              stroke.changed = removeArea(mask, pixels.data, w, h, stroke.last, tolerance);
              if (!stroke.changed) hint('请点在要去除的区域内');
            } else if (tool !== 'fill') line(point(e));
            if (stroke.changed) commit(stroke.before);
          }
        }
        stroke = drag = null;
        controls();
      }
      stage.onpointerup = stage.onpointercancel = stage.onlostpointercapture = release;
      stage.onpointerleave = () => { if (!touches.size) cursor.hidden = true; };
      for (const name of ['gesturestart', 'gesturechange', 'gestureend', 'contextmenu']) {
        stage.addEventListener(name, e => e.preventDefault(), { passive: false });
      }
      stage.addEventListener('wheel', e => {
        e.preventDefault();
        if (!busy.hidden || touches.size) return;
        const p = point(e);
        zoomTo(zoom * Math.exp(-e.deltaY * .002), p.x, p.y);
      }, { passive: false });

      controls(); backdrop('grid'); select('erase');
      (async () => {
        const baseImage = await decode(original);
        if (!alive()) return;
        w = imageCanvas.width = baseImage.naturalWidth;
        h = imageCanvas.height = baseImage.naturalHeight;
        maxUndo = clamp(Math.floor(12 * 1024 * 1024 / (w * h)), 2, 24);
        ghost.src = original;
        ctx.drawImage(baseImage, 0, 0);
        pixels = ctx.getImageData(0, 0, w, h);
        source = alpha(pixels.data);
        if (!visible(source)) throw new Error('原图完全透明，请更换照片');
        try { mask = await readMask(image); } catch (_) { mask = null; }
        if (!alive()) return;
        if (!mask || !visible(mask)) { mask = source.slice(); hint('已使用原图，请手动精修'); }
        paint(); fit();
        window.addEventListener('resize', fit);
        if (window.ResizeObserver) { observer = new ResizeObserver(fit); observer.observe(stage); }
        wait();
      })().catch(() => { if (alive()) wait('照片读取失败，请取消后换一张照片'); });
    });
  }
  window.Retouch = { open, close };
})();
