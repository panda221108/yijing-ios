/* Local outfit editor. Positions are centres in a 100 x 100 square, back to front. */
(() => {
  'use strict';

  const labels = { top: '上衣', outer: '外套', bottom: '下装', dress: '裙装', shoes: '鞋履', bag: '包包', accessory: '配饰' };
  const widths = { top: 51, outer: 56, bottom: 56, dress: 65, shoes: 39, bag: 32, accessory: 26 };
  const poses = {
    bottom: [29, 65, 1.08, -4], top: [31, 30, .88, -7], dress: [31, 44, 1.04, -5],
    outer: [70, 34, 1.02, 7], shoes: [68, 81, 1, -5], bag: [80, 56, .79, 9],
    accessory: [49, 65, .73, 6]
  };
  const paths = {
    sparkle: 'M10 3c0 6-2 8-8 9 6 1 8 3 8 9 1-6 3-8 9-9-6-1-8-3-9-9ZM19 2v6m-3-3h6',
    shuffle: 'M3 6h2c5 0 8 12 14 12h2m-3-3 3 3-3 3M3 18h2c2 0 3-1 5-3m4-6c2-2 3-3 5-3h2m-3-3 3 3-3 3',
    undo: 'm9 4-6 6 6 6M3 10h11a6 6 0 0 1 0 12h-2',
    trash: 'M3 6h18M9 6V3h6v3M5 6l1.1 13a2 2 0 0 0 2 2h7.8a2 2 0 0 0 2-2L19 6M10 10v7m4-7v7',
    locked: 'M6 10h12a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2ZM7 10V7a5 5 0 0 1 10 0v3M12 14v3',
    unlock: 'M6 10h12a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2ZM7 10V7a5 5 0 0 1 10-1M12 14v3',
    rotate: 'M21 12a9 9 0 1 1-2.65-6.4L21 8M21 2v6h-6',
    plus: 'M4 12h16M12 4v16', minus: 'M4 12h16', check: 'm5 12 4 4L19 6',
    hanger: 'M9 6a3 3 0 1 1 4.5 2.6C12 9.4 12 10 12 11L2.8 17a1.2 1.2 0 0 0 .7 2.2h17a1.2 1.2 0 0 0 .7-2.2L12 11'
  };
  const icon = key => '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="' + paths[key] + '"/></svg>';
  const btn = (action, name, picture, text = '') =>
    '<button type="button" class="st-btn st-' + action + '" data-st="' + action + '" aria-label="' + name + '" title="' + name + '">' +
      (picture ? icon(picture) : '') + text + '</button>';
  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
  const round = n => Math.round(n * 100) / 100;
  const copy = arr => arr.map(p => ({ ...p }));
  const random = arr => arr[Math.floor(Math.random() * arr.length)];
  const cat = item => Object.prototype.hasOwnProperty.call(labels, item.category) ? item.category : 'accessory';
  const historyLimit = 24, pageSize = 24;
  // Only the live tab draft can carry edit history across navigation. Stored
  // looks and exported placements remain plain, independent arrays.
  const drafts = new WeakMap();

  function placement(item, raw = {}, offset = 0) {
    const [x, y, scale, rotation] = poses[cat(item)];
    const value = (key, fallback) => Number.isFinite(raw[key]) ? raw[key] : fallback;
    const delta = offset % 2 ? -(offset + 1) / 2 : offset / 2;
    return {
      id: item.id, x: clamp(value('x', x + 9 * delta), 3, 97), y: clamp(value('y', y + 4 * delta), 3, 97),
      scale: clamp(value('scale', scale), .28, 2), rotation: value('rotation', rotation),
      ...(raw.locked ? { locked: true } : {})
    };
  }

  function arrange(pieces, byId) {
    if (pieces.length === 1) {
      const size = widths[cat(byId.get(pieces[0].id))];
      Object.assign(pieces[0], { x: 50, y: 50, scale: round(Math.min(1.8, 66 / size)) });
    } else if (pieces.length === 2) {
      Object.assign(pieces[0], { x: 31, y: 43 });
      Object.assign(pieces[1], { x: 70, y: 59 });
    } else if (pieces.length === 3) {
      Object.assign(pieces[0], { x: 30, y: 56 });
      Object.assign(pieces[1], { x: 68, y: 31 });
      Object.assign(pieces[2], { x: 70, y: 77 });
    }
    return pieces;
  }

  // Try a different combination before changing any placement. A second
  // jacket, a dress instead of separates, or skipping a layer are all options.
  function suggest(group, byId, current) {
    const locked = current.filter(p => p.locked);
    const category = p => cat(byId.get(p.id));
    const pinned = new Set(locked.map(category));
    const used = new Set(current.map(p => p.id));
    const bases = [];
    if (!pinned.has('dress') && (group.top.length || group.bottom.length || !group.dress.length)) {
      bases.push(['bottom', 'top']);
    }
    if (pinned.has('dress') || (group.dress.length && !pinned.has('top') && !pinned.has('bottom'))) {
      bases.push(['dress']);
    }
    const choices = [];
    for (const base of bases) {
      const optionalOuter = current.length && group.outer.length && !pinned.has('outer') &&
        (base[0] === 'dress' || group.top.length);
      for (const outer of optionalOuter ? [true, false] : [true]) {
        const order = [...base, ...(outer ? ['outer'] : []), 'shoes', 'bag', 'accessory'];
        const result = [];
        for (const key of order) {
          if (pinned.has(key) || !group[key].length) continue;
          const fresh = group[key].filter(i => !used.has(i.id));
          result.push(placement(random(fresh.length ? fresh : group[key])));
        }
        const next = result.concat(copy(locked));
        if (next.length !== used.size || next.some(p => !used.has(p.id))) choices.push(next);
      }
    }
    // With only one set of clothes, a bag or accessory can still be optional.
    if (!choices.length && current.length >= 3) {
      const extra = current.find(p => !p.locked && ['accessory', 'bag'].includes(category(p)));
      if (extra) return copy(current.filter(p => p !== extra));
    }
    if (!choices.length) return null;
    const next = random(choices);
    return locked.length ? next : arrange(next, byId);
  }

  let session;
  function unmount() {
    if (session) {
      session.dispose();
      session.root.remove();
    }
    session = null;
  }
  function getPlacements() {
    if (!session) return [];
    const draft = copy(session.pieces);
    drafts.set(draft, session.snapshot());
    return draft;
  }
  function shuffle() { return session ? session.shuffle() : false; }

  function mount(el, options) {
    unmount();
    const byId = new Map();
    for (const item of options.items || []) {
      if (item && item.id != null) byId.set(String(item.id), { ...item, id: String(item.id) });
    }
    const items = Array.from(byId.values());
    const group = {};
    for (const key of Object.keys(labels)) group[key] = [];
    items.forEach(item => group[cat(item)].push(item));
    const toast = options.toast || (() => {});
    const root = document.createElement('section');
    root.className = 'st-root';
    el.replaceChildren(root);
    const s = session = { root, pieces: [] };
    if (Array.isArray(options.initial)) {
      const seen = new Set(), counts = {};
      for (const raw of options.initial) {
        const item = raw && byId.get(String(raw.id));
        if (!item || seen.has(item.id)) continue;
        seen.add(item.id);
        const key = cat(item), offset = counts[key] || 0;
        counts[key] = offset + 1;
        s.pieces.push(placement(item, raw, offset));
      }
      if (options.initial.length && options.initial.every(p => p && p.x == null && p.y == null)) {
        arrange(s.pieces, byId);
      }
    } else s.pieces = suggest(group, byId, []) || [];

    const $ = sel => root.querySelector('.st-' + sel);
    const tryLabel = window.TryOnNative ? 'AI 试穿' : '试衣拼贴';
    root.innerHTML =
      '<header class="st-head"><h1 class="st-title">穿搭台</h1>' +
        '<div class="st-history">' + btn('undo', '撤销上一步', 'undo') + btn('redo', '重做', 'undo') + '</div>' +
        btn('try', tryLabel, 'sparkle', tryLabel) + btn('save', '保存搭配', '', '保存') +
      '</header><div class="st-scroll">' +
      '<div class="st-board"><div class="st-canvas">' +
        '<div class="st-label" aria-hidden="true">LOOK <i class="st-num">01</i></div>' +
        '<div class="st-layers"></div><div class="st-empty">' + icon('hanger') +
          (items.length
            ? '<strong>把喜欢的单品放进来</strong><span>点选下方单品，或试试随机搭配</span>'
            : '<strong>从第一件衣服开始</strong><span>拍一张照片，试试自由搭配</span>' + btn('add', '去入库', 'plus', '去入库')) +
        '</div></div></div>' +
      '<div class="st-tools">' + btn('shuffle', '随机换一套搭配', 'shuffle', '换一套') +
        '<div class="st-actions"></div></div>' +
      '<div class="st-palette"><div class="st-tabs"></div><div class="st-grid"></div></div></div>';
    const canvas = $('canvas');
    const layers = $('layers');
    const tiles = new Map();
    const nodes = new Map();
    const previous = drafts.get(options.initial);
    const valid = snapshot => snapshot.pieces.every(p => byId.has(p.id));
    const history = previous ? previous.history.filter(valid) : [];
    const redo = previous ? previous.redo.filter(valid) : [];
    if (!previous && options.previousLayout?.length) {
      const pieces = options.previousLayout.filter(p => byId.has(p.id)).map(p => placement(byId.get(p.id), p));
      if (pieces.length) history.push({ pieces, look: 1 });
    }
    let active = null;
    let look = previous ? previous.look : 1;
    let filter = 'all';
    let filtered = items;
    let chosen = new Set();
    const controls = $('actions');
    const selected = id => s.pieces.find(p => p.id === id);
    s.snapshot = () => ({ history: history.slice(), redo: redo.slice(), look });
    function remember(pieces = s.pieces) {
      if (history.length === historyLimit) history.shift();
      history.push({ pieces: copy(pieces), look });
      redo.length = 0;
    }
    function restore(back) {
      const from = back ? history : redo;
      const last = from.pop();
      if (!last) return;
      (back ? redo : history).push({ pieces: copy(s.pieces), look });
      s.pieces = copy(last.pieces);
      look = last.look;
      active = null;
      render();
    }
    function syncButtons() {
      $('undo').disabled = !history.length;
      $('redo').disabled = !redo.length;
      const p = selected(active);
      if (p) {
        $('smaller').disabled = p.scale <= .28;
        $('bigger').disabled = p.scale >= 2;
      }
    }
    function updateControls() {
      const p = selected(active);
      $('try').disabled = $('save').disabled = !s.pieces.length;
      $('empty').hidden = !!s.pieces.length;
      canvas.classList.toggle('st-blank', !s.pieces.length);
      $('num').textContent = String(look).padStart(2, '0');
      const mode = p ? (p.locked ? 'locked' : 'edit') : 'idle';
      if (controls.dataset.mode !== mode) {
        controls.dataset.mode = mode;
        controls.innerHTML = p ?
          (p.locked ? btn('unlock', '取消锁定', 'locked', '已锁') : btn('lock', '换搭配时保留这件', 'unlock', '锁定')) +
          btn('smaller', '缩小', 'minus') + btn('bigger', '放大', 'plus') +
          btn('rotate', '顺时针旋转', 'rotate') + btn('remove', '移出画布', 'trash') :
          '<span class="st-tip"></span>' + btn('clear', '清空画布', '', '清空');
      }
      if (!p) {
        $('tip').textContent = s.pieces.some(piece => piece.locked) ? '换装时保留已锁单品' :
          s.pieces.length ? '点选编辑 · 双指缩放' : '点选下方单品开始';
        $('clear').disabled = !s.pieces.length;
      }
      syncButtons();
    }
    function applyPose(node, p) {
      const width = widths[cat(byId.get(p.id))] * p.scale;
      node.style.left = p.x + '%';
      node.style.top = p.y + '%';
      node.style.width = node.style.height = width + '%';
      node.style.transform = 'translate(-50%,-50%) rotate(' + p.rotation + 'deg)';
    }
    function render(shuffled = false) {
      const next = new Set(s.pieces.map(p => p.id));
      nodes.forEach((n, id) => {
        if (!next.has(id)) {
          n.remove();
          nodes.delete(id);
          if (tiles.has(id)) tiles.get(id).setAttribute('aria-pressed', 'false');
        }
      });
      s.pieces.forEach((p, idx) => {
        const item = byId.get(p.id);
        let node = nodes.get(p.id);
        if (!node) {
          node = document.createElement('div');
          node.className = 'st-piece';
          node.dataset.garment = p.id;
          node.tabIndex = 0;
          node.setAttribute('role', 'button');
          node.setAttribute('aria-label', '编辑' + item.name);
          node.innerHTML = '<img alt="" draggable="false"><span class="st-pin">' + icon('locked') + '</span>';
          const img = node.querySelector('img');
          img.onload = () => {
            const ratio = img.naturalWidth / img.naturalHeight;
            if (ratio < 1) img.style.width = (ratio * 100) + '%';
            else img.style.height = (100 / ratio) + '%';
          };
          img.src = item.image;
          nodes.set(p.id, node);
          layers.append(node);
        }
        if (shuffled && !p.locked) {
          node.style.animationDelay = (idx * 32) + 'ms';
          node.classList.add('st-deal');
        }
        node.style.zIndex = String(idx + 1);
        node.classList.toggle('st-selected', active === p.id);
        node.classList.toggle('st-pinned', !!p.locked);
        node.setAttribute('aria-pressed', String(p.id === active));
        applyPose(node, p);
        if (!chosen.has(p.id) && tiles.has(p.id)) tiles.get(p.id).setAttribute('aria-pressed', 'true');
      });
      chosen = next;
      updateControls();
    }
    layers.addEventListener('animationend', e => e.target.classList.remove('st-deal'));
    function showPicker(append = false) {
      const grid = $('grid');
      if (!append) {
        filtered = filter === 'all' ? items : group[filter];
        tiles.clear();
        grid.replaceChildren();
        $('tabs').querySelectorAll('button').forEach(node =>
          node.setAttribute('aria-pressed', String(node.dataset.filter === filter)));
      } else {
        $('more').remove();
        $('new').remove();
      }
      for (const item of filtered.slice(tiles.size, tiles.size + pageSize)) {
        const node = document.createElement('button');
        node.type = 'button';
        node.className = 'st-tile';
        node.dataset.pick = item.id;
        node.setAttribute('aria-pressed', String(chosen.has(item.id)));
        node.innerHTML = '<span class="st-thumb"><img loading="lazy" alt=""><i class="st-check">' + icon('check') +
          '</i></span><span class="st-name"></span>';
        node.querySelector('img').src = item.image;
        node.querySelector('.st-name').textContent = item.name;
        grid.append(node);
        tiles.set(item.id, node);
      }
      grid.insertAdjacentHTML('beforeend', btn('new', '新增单品', 'plus', '新增单品'));
      if (tiles.size < filtered.length) {
        grid.insertAdjacentHTML('beforeend', btn('more', '显示更多单品', '', '查看更多（还剩 ' + (filtered.length - tiles.size) + ' 件）'));
      }
    }
    const filters = { all: '全部', ...labels };
    for (const [key, name] of Object.entries(filters)) {
      if (key !== 'all' && !group[key].length) continue;
      const tab = document.createElement('button');
      tab.type = 'button';
      tab.className = 'st-filter';
      tab.dataset.filter = key;
      tab.textContent = name;
      $('tabs').append(tab);
    }
    if (!items.length) $('tools').hidden = $('palette').hidden = $('history').hidden = true;
    showPicker();
    render();

    // Pointer capture keeps the same gesture alive when a finger leaves the image.
    const fingers = new Map();
    let drag = null;
    s.shuffle = () => {
      if (!items.length || fingers.size) return false;
      const next = suggest(group, byId, s.pieces);
      if (!next) {
        if (s.pieces.some(p => p.locked)) toast('没有其他组合了，试试解锁一件');
        else toast(items.length === 1 ? '只有一件单品，去入库添几件吧' : '这几件只有一种组合，试试加入新单品');
        return false;
      }
      remember();
      if (s.pieces.length) look++;
      s.pieces = next;
      active = null;
      $('scroll').scrollTop = 0;
      render(true);
      return true;
    };
    function gesture() {
      const [a, b = a] = fingers.values();
      return {
        x: (a.x + b.x) / 2, y: (a.y + b.y) / 2,
        len: Math.hypot(b.x - a.x, b.y - a.y),
        angle: Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI
      };
    }
    function baseline() {
      drag.start = { ...selected(active) };
      drag.from = gesture();
      drag.box = canvas.getBoundingClientRect();
      drag.unit = Math.max(1, drag.box.width) / 100;
    }
    canvas.addEventListener('pointerdown', e => {
      if (e.button !== 0 || fingers.size >= 2 || e.target.closest('button')) return;
      if (!fingers.size) {
        const hit = e.target.closest('.st-piece');
        if (!hit) { active = null; render(); return; }
        hit.classList.remove('st-deal');
        const id = hit.dataset.garment;
        drag = { before: copy(s.pieces), changed: false, dismiss: id === active };
        active = id;
        render();
      } else {
        drag.dismiss = false;
      }
      e.preventDefault();
      // Some Safari versions decline capture if the contact has just moved.
      // Window listeners still receive releases outside the canvas.
      try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      baseline();
    });
    function move(e) {
      if (!fingers.has(e.pointerId)) return;
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const g = gesture();
      const { start, from, unit, box } = drag;
      const p = selected(active);
      if (!drag.changed) {
        if (Math.hypot(g.x - from.x, g.y - from.y) < 2 && Math.abs(g.len - from.len) < 3 &&
            Math.abs(g.angle - from.angle) < 2) return;
        drag.changed = true;
        s.pieces = s.pieces.filter(q => q !== p).concat(p);
        render();
      }
      const zoom = from.len > 3 ? g.len / from.len : 1;
      p.scale = round(clamp(start.scale * zoom, .28, 2));
      // Rotate and scale around the pinch centre, not around the image centre.
      const delta = g.angle - from.angle;
      const angle = delta * Math.PI / 180;
      const sin = Math.sin(angle), cos = Math.cos(angle), ratio = p.scale / start.scale;
      const dx = start.x - (from.x - box.left) / unit, dy = start.y - (from.y - box.top) / unit;
      const margin = clamp(widths[cat(byId.get(p.id))] * p.scale * .2, 4, 12);
      p.rotation = round((start.rotation + delta) % 360);
      p.x = round(clamp((g.x - box.left) / unit + ratio * (dx * cos - dy * sin), margin, 100 - margin));
      p.y = round(clamp((g.y - box.top) / unit + ratio * (dx * sin + dy * cos), margin, 100 - margin));
      applyPose(nodes.get(active), p);
    }
    function cancel() {
      if (!drag) return;
      fingers.clear();
      s.pieces = drag.before;
      drag = null;
      render();
    }
    function release(e) {
      if (!fingers.has(e.pointerId)) return;
      if (e.type !== 'pointerup') return cancel();
      fingers.delete(e.pointerId);
      if (fingers.size) { baseline(); return; }
      if (drag.changed) { remember(drag.before); syncButtons(); }
      else if (drag.dismiss) { active = null; render(); }
      drag = null;
    }
    const listeners = { pointermove: move, pointerup: release, pointercancel: release, blur: cancel };
    for (const event in listeners) window.addEventListener(event, listeners[event]);
    s.dispose = () => {
      for (const event in listeners) window.removeEventListener(event, listeners[event]);
      fingers.clear();
      drag = null;
    };
    canvas.addEventListener('lostpointercapture', e => {
      // Ignore capture handoff from a descendant image to the board.
      if (e.target === canvas) release(e);
    });
    for (const name of ['gesturestart', 'gesturechange', 'gestureend']) {
      canvas.addEventListener(name, e => e.preventDefault(), { passive: false });
    }
    root.addEventListener('keydown', e => {
      if (fingers.size) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault(); restore(!e.shiftKey); return;
      }
      if (active !== null && e.key === 'Escape') {
        e.stopPropagation(); active = null; render(); return;
      }
      if ((e.key === ' ' || e.key === 'Enter') && e.target.dataset.garment != null) {
        e.preventDefault();
        active = e.target.dataset.garment;
        render();
      }
    });

    root.addEventListener('click', e => {
      const button = e.target.closest('button');
      if (!button || fingers.size || button.disabled) return;
      const { filter: category, pick, st: action } = button.dataset;
      if (category) {
        if (filter === category) return;
        filter = category;
        showPicker();
        return;
      }
      if (pick != null) {
        remember();
        if (selected(pick)) {
          s.pieces = s.pieces.filter(p => p.id !== pick);
          active = null;
        } else {
          const item = byId.get(pick);
          const count = s.pieces.filter(p => cat(byId.get(p.id)) === cat(item)).length;
          s.pieces.push(placement(item, {}, count));
          if (s.pieces.length === 1) arrange(s.pieces, byId);
          active = pick;
          $('scroll').scrollTop = 0;
        }
        render();
        return;
      }
      const p = selected(active);
      switch (action) {
        case 'more': showPicker(true); return;
        case 'new': case 'add': options.onAdd(); return;
        case 'try': options.onTry(copy(s.pieces)); return;
        case 'save': options.onSave(copy(s.pieces)); return;
        case 'shuffle': shuffle(); return;
        case 'undo': case 'redo': restore(action === 'undo'); return;
        case 'clear':
          remember(); s.pieces = []; active = null;
          break;
        case 'lock': case 'unlock':
          remember();
          if (p.locked) delete p.locked;
          else { p.locked = true; toast('已锁定，换搭配时保留这件'); }
          break;
        case 'smaller': case 'bigger':
          remember();
          p.scale = round(clamp(p.scale + (action === 'bigger' ? .12 : -.12), .28, 2));
          break;
        case 'rotate':
          remember(); p.rotation = (p.rotation + 15) % 360;
          break;
        case 'remove':
          remember(); s.pieces = s.pieces.filter(q => q !== p); active = null;
          break;
        default: return;
      }
      render();
    });
  }

  window.Studio = { mount, getPlacements, unmount, widths, shuffle };
})();
