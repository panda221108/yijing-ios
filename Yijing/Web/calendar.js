/* Calendar dates are local civil dates. Never parse the saved day as midnight UTC. */
(() => {
  'use strict';
  const week = '一二三四五六日';
  const pad = value => String(value).padStart(2, '0');
  const stamp = date => [String(date.getFullYear()).padStart(4, '0'), pad(date.getMonth() + 1), pad(date.getDate())].join('-');
  function civil(year, month, day) {
    // setFullYear avoids Date's 1900 offset for years 1–99.
    const date = new Date(2000, 0, 1, 12);
    date.setFullYear(year, month, day);
    return date;
  }
  const fromDate = key => {
    if (typeof key !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(key)) return null;
    const [year, month, day] = key.split('-').map(Number);
    const date = civil(year, month - 1, day);
    return year && stamp(date) === key ? date : null;
  };
  function moveMonth(date, delta, preferredDay) {
    const last = civil(date.getFullYear(), date.getMonth() + delta + 1, 0);
    last.setDate(Math.min(preferredDay, last.getDate()));
    return last;
  }
  function cellsFor(date) {
    const y = date.getFullYear(), m = date.getMonth();
    const offset = (civil(y, m, 1).getDay() + 6) % 7;
    const count = Math.ceil((civil(y, m + 1, 0).getDate() + offset) / 7) * 7;
    return Array.from({ length: count }, (_, i) => civil(y, m, i - offset + 1));
  }
  const dateLabel = d => (d.getMonth() + 1) + '月' + d.getDate() + '日';
  const label = item => item.name || '未命名穿搭';
  const svg = {
    left: 'm15 5-7 7 7 7', right: 'm9 5 7 7-7 7', plus: 'M12 4v16M4 12h16',
    calendar: 'M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM8 3v4m8-4v4M3 10h18m-13 5 2.5 2.5L16 13',
    check: 'M5 12l5 5L20 7', close: 'm6 6 12 12M6 18 18 6',
    hanger: 'M9 6a3 3 0 1 1 4.5 2.6C12 9.4 12 10 12 11L2.8 17a1.2 1.2 0 0 0 .7 2.2h17a1.2 1.2 0 0 0 .7-2.2L12 11',
    trash: 'M3 6h18M9 6V3h6v3M5 6l1.1 13a2 2 0 0 0 2 2h7.8a2 2 0 0 0 2-2L19 6M10 10v7m4-7v7',
    camera: 'M3 7h4l2-3h6l2 3h4v13H3zM16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0'
  };
  function icon(type) {
    const node = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    node.setAttribute('viewBox', '0 0 24 24');
    node.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(node.namespaceURI, 'path');
    path.setAttribute('d', svg[type]);
    node.append(path);
    return node;
  }
  function make(parent, tag, cls, text) {
    const node = document.createElement(tag);
    node.className = 'cal-' + cls;
    if (text != null) node.textContent = text;
    parent.append(node);
    return node;
  }
  function button(parent, cls, text, callback, symbol, title) {
    const node = make(parent, 'button', cls, text);
    node.type = 'button';
    if (symbol) node.prepend(icon(symbol));
    if (title) node.setAttribute('aria-label', title);
    node.onclick = callback;
    return node;
  }

  function close() {
    const layers = document.querySelectorAll('.cal-root .cal-overlay');
    if (!layers.length) return false;
    layers[layers.length - 1].dismiss();
    return true;
  }

  function mount(el, opt) {
    const looks = [...(opt.outfits || [])].sort((a, b) => b.created - a.created);
    const saved = new Map(looks.map(o => [String(o.id), o]));
    const wardrobe = new Map((opt.items || []).map(g => [String(g.id), g]));
    const logs = opt.logs || {};
    const logged = Object.keys(logs).filter(key => fromDate(key) && saved.has(String(logs[key])));
    let day = fromDate(opt.selected) || new Date(), preferredDay = day.getDate();
    let key, future, current, today, timer, busy = false;
    const pending = new Map();
    const failed = new Set();
    const liveItems = look => (look.placements || []).filter(p => {
      const item = wardrobe.get(String(p.id));
      return item && !item.missing && item.image;
    });
    const usable = look => (look.photo && !failed.has(look.id)) || liveItems(look).length > 0;
    const observer = window.IntersectionObserver && new IntersectionObserver(entries => {
      for (const {target, isIntersecting} of entries) {
        if (!isIntersecting) continue;
        observer.unobserve(target);
        if (root.isConnected && root.contains(target)) target.loadPhoto();
      }
    });
    el.replaceChildren();
    const root = make(el, 'section', 'root');
    const header = make(root, 'header', 'head');
    make(header, 'h1', 'title', '穿搭日历');
    button(header, 'today', '今天', () => select(new Date(), 'today'), 'calendar', '回到今天');
    const scroll = make(root, 'div', 'scroll');
    const cal = make(scroll, 'section', 'month');
    const entry = make(scroll, 'div', 'entry');
    const gallery = make(scroll, 'div', 'gallery');
    const newLook = () => opt.onStudio(null, key);
    function revealEntry(area) {
      const visible = area.getBoundingClientRect();
      const target = area.querySelector('.cal-entry').getBoundingClientRect();
      if (target.bottom > visible.bottom || target.top < visible.top)
        area.scrollTop = Math.max(0, area.scrollTop + target.bottom - visible.bottom + 6);
    }
    function select(next, reason = 'date') {
      day = next;
      if (reason !== 'month') preferredDay = day.getDate();
      opt.onDay(stamp(next));
      renderDay();
      if (reason === 'date') revealEntry(scroll);
      else scroll.scrollTop = 0;
    }
    function photoFor(look) {
      if (typeof look.photo === 'string' && look.photo !== '@') return Promise.resolve(look.photo);
      if (!pending.has(look.id)) {
        const request = Promise.resolve().then(() => opt.loadPhoto(look.id))
          .finally(() => pending.delete(look.id));
        pending.set(look.id, request);
      }
      return pending.get(look.id);
    }
    function preview(parent, look, large = false) {
      const frame = make(parent, 'span', 'frame');
      const garments = () => {
        let count = 0;
        for (const p of liveItems(look)) {
          const item = wardrobe.get(String(p.id));
          const width = (window.Studio.widths[item.category] || 26) * (p.scale || 1);
          const img = make(frame, 'img', 'garment');
          img.alt = '';
          img.loading = large ? 'eager' : 'lazy';
          img.style.left = (p.x == null ? 50 : p.x) + '%';
          img.style.top = (p.y == null ? 50 : p.y) + '%';
          img.style.width = img.style.height = width + '%';
          img.style.transform = 'translate(-50%,-50%) rotate(' + (p.rotation || 0) + 'deg)';
          img.onerror = () => {
            img.remove();
            if (!--count) frame.append(icon('hanger'));
          };
          img.src = item.image;
          count++;
        }
        if (!count) frame.append(icon('hanger'));
      };
      if (!look.photo) {
        garments();
        return frame;
      }
      frame.classList.add('cal-photo');
      const fallback = () => {
        if (!root.isConnected || !root.contains(frame)) return;
        failed.add(look.id);
        frame.classList.remove('cal-photo');
        frame.replaceChildren();
        garments();
        const meta = parent.querySelector('.cal-meta');
        if (meta) meta.textContent = caption(look);
        if (!usable(look) && parent.closest('.cal-chooser')) parent.disabled = true;
        if (large && !usable(look)) {
          const action = parent.closest('.cal-sheet').querySelector('.cal-primary');
          action.textContent = '图片不可用';
          action.disabled = true;
        }
      };
      frame.loadPhoto = async () => {
        try {
          const src = await photoFor(look);
          if (!root.isConnected || !root.contains(frame)) return;
          if (!src || src === '@' || typeof src !== 'string') return fallback();
          const photo = make(frame, 'img', 'photo-img');
          photo.alt = label(look);
          photo.onerror = fallback;
          photo.src = src;
        } catch (_) { fallback(); }
      };
      if (failed.has(look.id)) Promise.resolve().then(fallback);
      else if (large || !observer || typeof look.photo === 'string') frame.loadPhoto();
      else observer.observe(frame);
      return frame;
    }
    function caption(look) {
      const count = liveItems(look).length;
      const parts = [];
      if (count) parts.push(count + ' 件单品');
      if (look.photo) parts.push(failed.has(look.id) ? '试穿图无法读取' : '试穿图');
      if (count < (look.placements || []).length) {
        const missingImage = look.placements.some(p => wardrobe.get(String(p.id))?.missing);
        parts.push(missingImage ? '单品缺少照片' : count ? '部分已移除' : '单品已移除');
      }
      return parts.join(' · ') || '单品已移除';
    }
    function row(parent, look, action, tail = 'right') {
      const line = button(parent, 'row', '', action);
      preview(line, look);
      const text = make(line, 'span', 'info');
      make(text, 'strong', 'name', label(look));
      make(text, 'span', 'meta', caption(look));
      line.append(icon(tail));
      return line;
    }
    function sheet(title, mode) {
      const previous = document.activeElement;
      const under = root.lastElementChild.classList.contains('cal-overlay') ? [root.lastElementChild] : [header, scroll];
      under.forEach(node => { node.inert = true; });
      const cover = make(root, 'div', 'overlay');
      cover.dismiss = () => {
        if (busy) return;
        if (observer) cover.querySelectorAll('.cal-photo').forEach(frame => observer.unobserve(frame));
        cover.remove();
        under.forEach(node => { node.inert = false; });
        if (previous && previous.isConnected) previous.focus({preventScroll: true});
      };
      cover.onclick = e => { if (e.target === cover) cover.dismiss(); };
      cover.onkeydown = e => {
        if (e.key !== 'Escape') return;
        e.preventDefault();
        e.stopPropagation();
        cover.dismiss();
      };
      const card = make(cover, 'div', 'sheet');
      card.classList.add('cal-' + mode);
      card.setAttribute('role', 'dialog');
      card.setAttribute('aria-modal', 'true');
      card.setAttribute('aria-label', title);
      const bar = make(card, 'div', 'bar');
      make(bar, 'h2', 'heading', title);
      button(bar, 'close', '', cover.dismiss, 'close', '关闭').focus({preventScroll: true});
      return card;
    }
    function confirmAction(title, description, name, proceed) {
      const card = sheet(title, 'confirm');
      make(card, 'p', 'message', description);
      const actions = make(card, 'div', 'actions');
      button(actions, 'outline', '取消', close);
      button(actions, 'primary', name, proceed);
    }
    async function save(action, targetDay) {
      if (busy) return;
      const top = scroll.scrollTop;
      busy = true;
      root.setAttribute('aria-busy', 'true');
      const submit = root.lastElementChild.querySelector('.cal-primary');
      const title = submit && submit.textContent;
      if (submit) {
        submit.disabled = true;
        submit.textContent = '保存中…';
      }
      try {
        if (await action() === false) return;
        // The host usually remounts after a successful database transaction.
        // Locate the new scroll area, never another tab or the detached root.
        const fresh = el.querySelector('.cal-root');
        if (!fresh) return;
        if (fresh === root) {
          busy = false;
          while (root.lastElementChild.classList.contains('cal-overlay')) root.lastElementChild.dismiss();
          if (targetDay) select(fromDate(targetDay));
        } else {
          const next = fresh.querySelector('.cal-scroll');
          if (!targetDay) next.scrollTop = top;
          else revealEntry(next);
        }
      } catch (_) {
        if (root.isConnected) opt.toast('保存失败，请重试');
      } finally {
        busy = false;
        root.removeAttribute('aria-busy');
        if (submit) {
          submit.disabled = false;
          submit.textContent = title;
        }
      }
    }
    const dateText = iso => {
      const d = fromDate(iso);
      return (d.getFullYear() === new Date().getFullYear() ? '' : d.getFullYear() + '年') + dateLabel(d);
    };
    function record(look, iso) {
      if (busy || !fromDate(iso) || !usable(look)) return;
      const existing = saved.get(String(logs[iso]));
      if (existing === look) return;
      const commit = () => save(() => opt.onLog(iso, look.id), iso);
      if (existing) {
        confirmAction('替换' + dateText(iso) + '的穿搭？',
          '「' + label(existing) + '」将换成「' + label(look) + '」。两套搭配和其他日期的记录都会保留。', '确认替换', commit);
      } else commit();
    }
    function choose() {
      if (!looks.length) return newLook();
      const card = sheet(dateText(key) + ' 穿哪套', 'choose');
      const list = make(card, 'div', 'chooser');
      for (const look of looks) {
        const isCurrent = current === look;
        const line = row(list, look, () => isCurrent ? close() : record(look, key), isCurrent ? 'check' : 'plus');
        line.setAttribute('aria-pressed', String(isCurrent));
        line.disabled = !usable(look);
      }
      button(card, 'new', '去穿搭台新搭配', newLook, 'plus');
    }
    function detail(look) {
      const card = sheet(label(look), 'detail');
      const content = make(card, 'div', 'full');
      preview(content, look, true);
      const uses = logged.filter(d => String(logs[d]) === String(look.id)).sort().reverse();
      const info = make(content, 'div', 'detail-info');
      make(info, 'span', 'meta', caption(look));
      button(info, 'delete', '删除', () => {
        const effect = uses.length ? '日历上关联的 ' + uses.length + ' 天记录和计划也会清除。' : '';
        confirmAction('删除这套穿搭？', '将删除「' + label(look) + '」' + (look.photo ? '和试穿图' : '') + '。'
          + effect + '衣柜里的单品会保留。', '确认删除', () => save(() => opt.onDelete(look.id)));
      }, 'trash');
      if (uses.length) {
        const history = make(content, 'details', 'history');
        const past = uses.filter(iso => iso <= today).length;
        make(history, 'summary', 'history-title', '打卡 ' + past + ' 天 · 计划 ' + (uses.length - past) + ' 天');
        const list = make(history, 'div', 'dates');
        for (const iso of uses) button(list, 'date-link', dateText(iso), () => {
          close();
          select(fromDate(iso));
        }, null, '查看' + dateText(iso) + (iso > today ? '的计划' : '的打卡'));
      }
      const picker = make(card, 'div', 'picker');
      const field = make(picker, 'label', 'field', '穿搭日期');
      const input = make(field, 'input', 'input');
      input.type = 'date';
      input.min = '0001-01-01';
      input.max = '9999-12-31';
      input.value = key;
      button(picker, 'reset', '今天', () => { input.value = stamp(new Date()); updateAction(); });
      const actions = make(card, 'div', 'actions');
      const live = liveItems(look);
      button(actions, 'outline', live.length ? '去穿搭台调整' : '去搭配', () => {
        close();
        opt.onStudio(live.length ? live.map(p => ({ ...p })) : null, fromDate(input.value) ? input.value : key);
      });
      const action = button(actions, 'primary', '', () => record(look, input.value));
      function updateAction() {
        const iso = input.value, planned = iso > stamp(new Date());
        const same = String(logs[iso]) === String(look.id);
        const valid = Boolean(fromDate(iso));
        action.disabled = !valid || same || !usable(look);
        action.textContent = !usable(look) ? '暂无可用单品' : !valid ? '请选择日期'
          : same ? (planned ? '已计划' : '已打卡')
          : saved.has(String(logs[iso])) ? '替换穿搭' : planned ? '计划穿搭' : '穿搭打卡';
      }
      input.oninput = input.onchange = updateAction;
      updateAction();
    }
    function renderDay() {
      today = stamp(new Date());
      key = stamp(day);
      future = key > today;
      current = saved.get(String(logs[key]));
      const month = key.slice(0, 7);
      const hits = logged.filter(d => d.slice(0, 7) === month && d <= today).length;
      const plans = logged.filter(d => d.slice(0, 7) === month && d > today).length;
      cal.replaceChildren();
      const line = make(cal, 'div', 'month-row');
      make(line, 'h2', 'month-text', day.getFullYear() + '年' + (day.getMonth() + 1) + '月');
      make(line, 'span', 'summary', (plans && !hits ? '' : '打卡 ' + hits + ' 天') + (plans ? (hits ? ' · ' : '') + '计划 ' + plans + ' 天' : ''));
      for (const delta of [-1, 1]) {
        const next = moveMonth(day, delta, preferredDay);
        const arrow = button(line, 'arrow', '', () => select(next, 'month'), delta < 0 ? 'left' : 'right', delta < 0 ? '上个月' : '下个月');
        arrow.disabled = next.getFullYear() < 1 || next.getFullYear() > 9999;
      }
      const grid = make(cal, 'div', 'grid');
      for (const w of week) make(grid, 'span', 'weekday', w);
      for (const date of cellsFor(day)) {
        const iso = stamp(date);
        const look = saved.get(String(logs[iso]));
        const title = dateLabel(date) + (iso === today ? ' 今天' : '') + (look ? (iso > today ? ' 计划 ' : ' 打卡 ') + label(look) : '');
        const cell = button(grid, 'day', '', () => select(date), null, title);
        make(cell, 'span', 'number', date.getDate());
        cell.disabled = date.getFullYear() < 1 || date.getFullYear() > 9999;
        cell.setAttribute('aria-pressed', String(iso === key));
        if (iso === today) cell.setAttribute('aria-current', 'date');
        if (date.getMonth() !== day.getMonth()) cell.classList.add('cal-adjacent');
        if (look) cell.classList.add(iso > today ? 'cal-planned' : 'cal-recorded');
      }
      if (observer) entry.querySelectorAll('.cal-photo').forEach(frame => observer.unobserve(frame));
      entry.replaceChildren();
      const heading = make(entry, 'div', 'date-row');
      const dateTitle = key === today ? '今天' : dateLabel(day);
      make(heading, 'strong', 'date', dateTitle + ' · 周' + week[(day.getDay() + 6) % 7]);
      if (current) {
        make(heading, 'span', 'tag', future ? '已计划' : '已打卡');
        button(heading, 'change', '更换', choose);
        const clear = future ? '取消计划' : '清除记录';
        button(heading, 'clear', clear, () => {
          const target = key;
          confirmAction('要' + clear + '吗？', '只清除' + dateText(target) + '的「' + label(current) + '」。搭配和其他日期的记录都会保留。',
            '确认清除', () => save(() => opt.onLog(target, null), target));
        });
        row(entry, current, () => detail(current));
      } else {
        button(heading, 'record', !looks.length ? '去搭配' : (future ? '计划穿搭' : '穿搭打卡'), choose, 'plus');
      }
    }
    // Local midnight can be 23 or 25 hours away on daylight-saving boundaries.
    function refreshDate() {
      const now = new Date();
      if (today !== stamp(now)) {
        if (today && key === today && !root.querySelector('.cal-overlay')) {
          day = now;
          preferredDay = now.getDate();
          opt.onDay(stamp(now));
        }
        renderDay();
      }
      clearTimeout(timer);
      const next = new Date(now);
      next.setHours(24, 0, 0, 100);
      timer = setTimeout(refreshDate, next - now);
    }
    const lifecycle = new MutationObserver(() => {
      if (el.contains(root)) return;
      clearTimeout(timer);
      if (observer) observer.disconnect();
      document.removeEventListener('visibilitychange', refreshDate);
      lifecycle.disconnect();
    });
    lifecycle.observe(el, {childList: true});
    document.addEventListener('visibilitychange', refreshDate);
    refreshDate();
    const top = make(gallery, 'div', 'gallery-head');
    make(top, 'h2', 'gallery-title', '我的穿搭');
    make(top, 'span', 'count', looks.length);
    button(top, 'create', '新搭配', newLook, 'plus');
    if (!looks.length) {
      const empty = make(gallery, 'div', 'empty');
      empty.append(icon('hanger'));
      make(empty, 'p', 'message', '还没有保存的穿搭。先搭一套，就能打卡或安排明天穿什么。');
      button(empty, 'start', '去穿搭台', newLook, 'plus');
    } else {
      const album = make(gallery, 'div', 'album');
      for (const look of looks) {
        const tile = button(album, 'tile', '', () => detail(look), null, '查看' + label(look));
        const frame = preview(tile, look);
        if (look.photo) make(frame, 'span', 'photo-tag').append(icon('camera'));
        make(tile, 'strong', 'name', label(look));
        make(tile, 'span', 'meta', caption(look));
      }
    }
  }
  window.ClosetCalendar = { mount, close };
})();
