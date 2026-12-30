// The Claude panel. Keeps the conversation, runs the tools Claude asks for, and shows what happened.
import { h, icon, btn, iconBtn, menu, ago, confirmBox, toast, readPicture, chooseFile, dialog, segmented, toggle } from './kit.js';
import { store } from '../core/store.js';
import { TOOLS, systemPrompt, makeExecutor, toolLine, describe } from '../ai/tools.js';

const PRICE = { in: 2, out: 10, read: 0.1, write: 2.5, search: 0.01 }; // US dollars per million tokens for Claude Sonnet 5.6, and per search
const IDEAS = ['Look at my room and tell me what you would improve', 'Set up a gaming corner with purple lighting', 'Is there enough space to walk around everything?', 'Design the whole room for me'];

export class Chat {
  constructor(el, app) { this.el = el; this.app = app; this.exec = makeExecutor(app); this.photos = new Map(); this.n = 0; sr.claude.onEvent(e => { if (e.id === this.turn) this.onEvent(e); }); this.reset(); this.build(); }
  reset() { this.messages = []; this.system = null; this.web = null; this.container = null; this.seen = null; this.cost = 0; this.pending = []; this.photos.clear(); this.app.photosUsed.clear(); this.n = 0; this.id = null; this.token = {}; }
  /** Stops Claude for good on this chat: whatever is still on its way is ignored. */
  halted() { if (this.busy) { this.stop(); this.token = {}; this.turn = null; this.busy = false; this.app.turnFloor = Infinity; } }
  async newChat() { await this.save(); this.halted(); this.reset(); this.build(); this.input.focus(); }

  /* ---------- keeping chats with their room ---------- */
  /** Opens the room's latest chat, so Claude remembers what you talked about. */
  async openRoom(room) { this.halted(); this.room = room; this.reset(); this.build(); const list = await sr.chats.list(room).catch(() => []); if (list[0] && this.room === room) await this.open(list[0].id); }
  async open(id) {
    const room = this.room, c = await sr.chats.read(room, id).catch(() => null); if (!c?.messages?.length || this.room !== room) return; this.halted(); this.reset(); this.build();
    this.id = id; this.messages = repair(c.messages); this.web = c.web; this.cost = c.cost || 0; this.system = systemPrompt();
    // thinking only counts with the exact instructions it was made with, so after an app update it's left out
    if (c.version !== fingerprint(this.system)) this.messages = dropThinking(this.messages);
    for (const m of this.messages) if (m.role === 'user' && Array.isArray(m.content)) m.content.forEach((b, i) => { const k = b.type === 'text' && b.text.match(/^Attached photo, id photo:(p(\d+))$/), im = k && m.content[i + 1]; if (im?.type === 'image') { this.photos.set(k[1], { id: k[1], name: 'photo.jpg', data: 'data:image/jpeg;base64,' + im.source.data }); this.n = Math.max(this.n, +k[2]); } });
    this.replay(); this.showCost(); this.bottom(true);
  }
  /** Written after every step, so a crash or a closed window loses nothing. */
  async save() { if (!this.room || !this.messages.length) return; this.id ||= Date.now().toString(36) + Math.random().toString(36).slice(2, 6); const first = this.messages.flatMap(m => (m.role === 'user' ? said(m) : [])).find(Boolean) || 'Chat'; await sr.chats.write(this.room, this.id, JSON.stringify({ version: fingerprint(this.system), web: this.web, cost: this.cost, messages: this.messages }), first).catch(() => toast("This chat couldn't be saved. Check that your drive isn't full.")); }
  async history(a) {
    await this.save(); const list = await sr.chats.list(this.room), old = list.filter(c => c.id !== this.id); if (!old.length) return toast('Earlier chats about this room will show up here.');
    menu(a, [...old.slice(0, 12).map(c => ({ label: c.title.length > 34 ? c.title.slice(0, 33) + '…' : c.title, key: ago(c.updated), run: () => this.open(c.id) })), '-', this.messages.length ? { label: 'Delete the chat I have open', ic: 'trash', danger: true, run: async () => { if (!(await confirmBox('Delete this chat?', 'Claude forgets it for good. Your room stays as it is.', 'Delete'))) return; const id = this.id; this.halted(); this.messages = []; this.reset(); this.build(); if (id) await sr.chats.remove(this.room, id); } } : null]);
  }
  /** Draws a saved chat again from its messages. */
  replay() {
    this.log.replaceChildren(); const calls = new Map();
    for (const m of this.messages) {
      const parts = typeof m.content === 'string' ? [{ type: 'text', text: m.content }] : m.content;
      if (m.role === 'user') {
        const pics = parts.filter((b, i) => b.type === 'image' && /^Attached photo/.test(parts[i - 1]?.text || '')), text = said(m); if (pics.length || text) this.log.append(this.mine(text, pics.map(b => 'data:image/jpeg;base64,' + b.source.data)));
        for (const r of parts) if (r.type === 'tool_result') { const c = calls.get(r.tool_use_id); if (c) { const im = Array.isArray(r.content) && r.content.find(b => b.type === 'image'); this.finishTool(c, { error: r.is_error, picture: im && 'data:image/jpeg;base64,' + im.source.data }, true); } }
      } else for (const b of parts) {
        if (b.type === 'text' && b.text.trim()) { const d = h('div.claude'); markdown(d, b.text); this.log.append(d); } else if (b.type === 'thinking' && b.thinking) this.log.append(h('p.note', {}, b.thinking)); else if (b.type === 'tool_use') { calls.set(b.id, b); this.log.append(h('div.did', { id: 'x' + b.id }, icon('edit', 14), h('span', {}, toolLine(b.name, b.input)))); } else if (b.type === 'server_tool_use' && /^web_/.test(b.name)) this.log.append(h('div.did', {}, icon('search', 14), h('span', {}, toolLine(b.name, b.input))));
      }
    }
  }
  mine(text, pics) { return h('div.me', {}, pics.map(src => h('img', { src, alt: 'Photo you sent' })), text ? h('p', {}, text.split(/(https?:\/\/\S+)/).map(t => { if (!/^https:\/\//.test(t)) return t; let u; try { u = new URL(t); } catch { return t; } const s = u.host.replace(/^www\./, '') + u.pathname; return h('a', { href: '#', title: t, onclick: e => { e.preventDefault(); sr.link(t); } }, s.length > 38 ? s.slice(0, 37) + '…' : s); })) : null); }
  build() {
    this.log = h('div.log', { role: 'log', 'aria-live': 'polite' }); this.shots = h('div.shots'); this.bill = h('button.bill', { type: 'button', title: 'About what this chat has cost on your API account' });
    this.input = h('textarea', { rows: 1, placeholder: 'Ask Claude to change anything', 'aria-label': 'Message to Claude', oninput: () => this.grow(), onkeydown: e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); this.submit(); } }, onpaste: e => { const f = [...e.clipboardData.files].filter(x => x.type.startsWith('image/')); if (f.length) { e.preventDefault(); this.attach(f); } } });
    this.go = iconBtn('send', 'Send (Enter)', () => (this.busy ? this.stop() : this.submit()), { class: 'send' });
    this.el.replaceChildren(h('div.chat-top', {}, h('strong', {}, 'Claude'), this.bill, h('span.grow'), iconBtn('history', 'Earlier chats', e => this.history(e.currentTarget)), iconBtn('settings', 'Claude settings', () => this.options()), iconBtn('new', 'New chat', () => this.newChat())), this.log, h('div.composer', { ondragover: e => { if ([...e.dataTransfer.types].includes('Files')) e.preventDefault(); }, ondrop: e => { const f = [...e.dataTransfer.files].filter(x => x.type.startsWith('image/')); if (f.length) { e.preventDefault(); e.stopPropagation(); this.attach(f); } } }, this.shots, h('div.box', {}, iconBtn('attach', 'Add photos', async () => this.attach(await chooseFile('image/*', true))), this.input, this.go)));
    this.welcome(); this.showCost();
  }
  async welcome() {
    if (this.messages.length) return; const has = (await sr.key.status()).has; if (this.messages.length) return; this.log.replaceChildren(h('div.hello', {}, h('p', {}, has ? 'Claude can see your room, measure it, and add, move, build or recolor anything in it. Send a photo and it rebuilds what is in it.' : 'Claude is optional. With your own Claude API key it can see your room, change anything in it and rebuild it from photos.'), has ? h('div.ideas', {}, IDEAS.map(t => h('button', { type: 'button', onclick: () => this.send(t) }, t))) : btn('Add your API key', () => this.app.keyDialog(), { ic: 'key', kind: 'primary' })));
  }
  grow() { this.input.style.height = 'auto'; this.input.style.height = Math.min(180, this.input.scrollHeight) + 'px'; }
  async attach(files) { for (const f of files.slice(0, 10)) { try { const a = await readPicture(f, 1568); a.id = 'p' + ++this.n; this.pending.push(a); this.photos.set(a.id, a); } catch (e) { toast(e.message); } } this.drawShots(); this.input.focus(); }
  drawShots() { this.shots.replaceChildren(...this.pending.map(a => h('span.shot', { style: { backgroundImage: `url("${a.data}")` } }, iconBtn('close', 'Remove photo', () => { this.pending = this.pending.filter(x => x !== a); this.drawShots(); })))); }
  submit() { const t = this.input.value.trim(); if (!t && !this.pending.length) return; this.send(t || 'Rebuild this room as closely as you can.'); }
  async send(text) {
    if (this.busy) return toast('Claude is still working. Stop it first, or wait.'); if (!(await this.app.needKey())) return;
    if (!this.messages.length) this.log.replaceChildren(); this.input.value = ''; this.grow(); const pics = this.pending; this.pending = []; this.drawShots();
    this.log.append(this.mine(text, pics.map(p => p.data)));
    this.system ||= systemPrompt(); this.web ??= this.app.settings.web !== false; // both stay fixed for the whole chat
    const now = JSON.stringify(describe()), state = now === this.seen ? '' : `<room>${now}</room>\n\n`; this.seen = now;
    this.messages.push({ role: 'user', content: [...pics.flatMap(p => [{ type: 'text', text: `Attached photo, id photo:${p.id}` }, { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: p.data.split(',')[1] } }]), { type: 'text', text: state + text }] }); this.save(); await this.run();
  }
  async run() {
    const token = (this.token = {}), gone = () => this.token !== token; this.setBusy(true); this.bubble = null; const start = store.past.length, mark = store.past[store.past.length - 1]; this.app.turnFloor = start; let failed = null, rounds = 0; this.wait = h('div.wait', {}, h('i'), h('i'), h('i')); this.log.append(this.wait); this.bottom(true); this.halt = false;
    while (!this.halt) {
      if (++rounds > 60) { failed = { kind: 'other', message: 'That took a lot of steps, so Claude paused. Say "keep going" to continue.' }; break; }
      this.turn = 't' + Math.random().toString(36).slice(2); this.bubble = null; this.note = null; const o = this.app.settings;
      const res = await sr.claude.turn({ id: this.turn, system: this.system, tools: TOOLS, messages: this.messages, effort: o.effort || 'medium', web: this.web, container: this.container });
      if (gone()) return; this.serverDone();
      if (res.error) { failed = res.error; break; } const m = res.message; this.addCost(m.usage); if (m.container) this.container = m.container;
      if (m.stop_reason === 'refusal') { failed = { kind: 'refusal', message: "Claude can't help with that one. Try asking in a different way." }; break; }
      const calls = m.content.filter(b => b.type === 'tool_use');
      if (m.stop_reason === 'pause_turn') { this.messages.push({ role: 'assistant', content: m.content }); continue; }
      if (calls.length && m.stop_reason !== 'tool_use') { failed = { kind: 'other', message: 'The answer was cut off before it finished. Try again.' }; break; }
      if (m.content.length) this.messages.push({ role: 'assistant', content: m.content }); if (!calls.length) { if (m.stop_reason === 'max_tokens') failed = { kind: 'other', message: 'The answer got too long and was cut off.' }; break; }
      const results = []; for (const c of calls) { if (this.halt) { results.push({ type: 'tool_result', tool_use_id: c.id, is_error: true, content: 'The user pressed stop before this ran.' }); continue; } const r = await this.exec(c.name, c.input); if (gone()) return; this.finishTool(c, r); results.push({ type: 'tool_result', tool_use_id: c.id, ...(r.error ? { is_error: true, content: r.error } : { content: r.content }) }); await new Promise(f => setTimeout(f, 30)); }
      this.messages.push({ role: 'user', content: results }); this.save(); this.log.append(this.wait); this.bottom();
    }
    this.wait.remove(); for (const l of this.log.querySelectorAll('.did.busy')) l.remove(); this.setBusy(false); this.save(); this.app.turnFloor = Infinity; const did = store.past.length - start;
    if (failed && failed.kind !== 'stopped') this.log.append(h('div.fail', {}, h('p', {}, failed.message), failed.kind === 'key' ? btn('Change API key', () => this.app.keyDialog()) : failed.kind === 'credit' ? btn('Open billing', () => sr.link('https://platform.claude.com/settings/billing')) : failed.kind === 'long' ? btn('New chat', () => this.newChat()) : failed.kind === 'refusal' ? null : btn('Try again', e => { e.currentTarget.closest('.fail').remove(); this.run(); })));
    if (did > 0 && store.past[start - 1] === mark) { const b = btn('Undo what Claude changed', () => { if (store.past.length !== start + did) return toast('You have made changes since then. Use Ctrl+Z to step back.'); for (let i = 0; i < did; i++) store.undo(); b.remove(); }, { ic: 'undo' }); this.log.append(h('div.after', {}, b)); }
    this.bottom();
  }
  stop() { this.halt = true; sr.claude.stop(this.turn); }
  setBusy(b) { this.busy = b; this.go.replaceChildren(icon(b ? 'stop' : 'send')); this.go.title = b ? 'Stop' : 'Send (Enter)'; this.go.setAttribute('aria-label', b ? 'Stop' : 'Send'); this.go.classList.toggle('on', b); }
  /** Searches and page visits happen on Anthropic's side, so they're finished as soon as something else starts. */
  serverDone() { for (const l of this.log.querySelectorAll('.did.busy.server')) l.classList.remove('busy', 'server'); }
  onEvent(e) {
    if (e.type === 'block' || e.type === 'tool') this.serverDone();
    if (e.type === 'block') { if (e.block === 'text') { this.bubble = h('div.claude'); this.bubble.raw = ''; this.put(this.bubble); } else this.note = null; }
    if (e.type === 'text') { if (!this.bubble) { this.bubble = h('div.claude'); this.bubble.raw = ''; this.put(this.bubble); } this.bubble.raw += e.text; markdown(this.bubble, this.bubble.raw); this.bottom(); }
    if (e.type === 'note') { if (!this.note) { this.note = h('p.note'); this.put(this.note); } this.note.textContent += e.text; this.bottom(); }
    if (e.type === 'tool') { const web = { web_search: 'Searched the web', web_fetch: 'Opened a page' }[e.name], l = h('div.did.busy' + (e.server ? '.server' : ''), { id: 'x' + e.toolId }, icon(web || e.server ? 'search' : 'edit', 14), h('span', {}, web || (e.server ? 'Read the results' : 'Working'))); this.put(l); this.bubble = null; this.bottom(); }
    if (e.type === 'retry') { this.bubble?.remove(); this.bubble = null; for (const l of this.log.querySelectorAll('.did.busy')) l.remove(); }
  }
  put(el) { this.wait?.isConnected ? this.wait.before(el) : this.log.append(el); }
  finishTool(c, r, quiet) { const l = this.log.querySelector('#x' + CSS.escape(c.id)) || h('div.did'); l.className = 'did' + (r.error ? ' no' : ''); l.replaceChildren(icon(r.error ? 'warn' : c.name === 'look' ? 'show' : c.name === 'measure' ? 'measure' : 'check', 14), h('span', {}, r.error ? 'One step didn\'t work, trying another way' : toolLine(c.name, c.input))); const big = r.picture || r.canvas?.toDataURL('image/jpeg', 0.9); if (big) { const u = big; l.append(h('button.peek', { type: 'button', 'aria-label': 'See what Claude saw', style: { backgroundImage: `url("${u}")` }, onclick: () => dialog('What Claude saw', h('img', { src: big, alt: '' }), { cls: 'big' }) })); } if (!l.isConnected) this.put(l); if (!quiet) this.bottom(); }
  bottom(force) { const b = this.log; if (force || b.scrollHeight - b.scrollTop - b.clientHeight < 160) b.scrollTop = b.scrollHeight; }
  addCost(u = {}) { const f = (u.input_tokens || 0) * PRICE.in + (u.output_tokens || 0) * PRICE.out + (u.cache_read_input_tokens || 0) * PRICE.read + (u.cache_creation_input_tokens || 0) * PRICE.write; this.cost += f / 1e6 + (u.server_tool_use?.web_search_requests || 0) * PRICE.search; this.showCost(); }
  showCost() { this.bill.hidden = !this.cost; this.bill.textContent = this.cost < 0.01 ? 'under 1¢' : this.cost < 1 ? `about ${Math.round(this.cost * 100)}¢` : `about $${this.cost.toFixed(2)}`; this.bill.onclick = () => sr.link('https://platform.claude.com/usage'); }
  options() { const s = this.app.settings, d = dialog('Claude settings', h('div', {}, h('p', {}, 'Spawnroom uses Claude Sonnet 5.6 with your own API key. Anthropic bills your API account for what you use.'), h('section', {}, h('h3', {}, 'How hard Claude thinks'), segmented(s.effort || 'medium', [['low', 'Quick'], ['medium', 'Normal'], ['high', 'Careful']], v => this.app.set({ effort: v }), 'Effort'), h('p.fact', {}, 'Careful takes longer and costs more.')), h('div.row.between', {}, h('span', {}, 'Let Claude search the web for real products and prices (about 1¢ per search). Changes apply to new chats'), toggle(s.web !== false, v => this.app.set({ web: v }), 'Web search')), h('div.row', {}, btn('API key', () => { d.close(); this.app.keyDialog(); }, { ic: 'key' }))), { cls: 'small' }); }
}

/** What the user typed in a message, without the room data the app adds in front. */
const said = m => (typeof m.content === 'string' ? m.content : m.content.filter(b => b.type === 'text' && !/^Attached photo, id photo:/.test(b.text)).map(b => b.text).join('\n')).replace(/^<room>[\s\S]*?<\/room>\n\n/, '');
const fingerprint = system => { let a = 5381; for (const c of system + JSON.stringify(TOOLS)) a = ((a * 33) ^ c.charCodeAt(0)) >>> 0; return a.toString(36); };
const dropThinking = list => list.map(m => { if (m.role !== 'assistant' || !Array.isArray(m.content)) return m; const content = m.content.filter(b => b.type !== 'thinking' && b.type !== 'redacted_thinking'); return { ...m, content: content.length ? content : [{ type: 'text', text: '(no answer)' }] }; });
/** If the app closed while Claude was in the middle of something, every open tool call still needs an answer. */
export function repair(list) {
  const last = list[list.length - 1], open = last?.role === 'assistant' && Array.isArray(last.content) ? last.content.filter(b => b.type === 'tool_use') : [];
  return open.length ? [...list, { role: 'user', content: open.map(b => ({ type: 'tool_result', tool_use_id: b.id, is_error: true, content: 'The app was closed before this ran.' })) }] : list;
}

/** A small, safe Markdown reader: paragraphs, lists, bold, italics, code and https links. Builds nodes, never HTML. */
export function markdown(el, text) {
  const inline = t => t.split(/(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\(https:\/\/[^\s)]+\)|\*[^*\s][^*]*\*)/g).filter(Boolean).map(s => { if (/^\*\*.+\*\*$/s.test(s)) return h('strong', {}, s.slice(2, -2)); if (/^`.+`$/s.test(s)) return h('code', {}, s.slice(1, -1)); const l = s.match(/^\[(.+)\]\((https:.+)\)$/); if (l) return h('a', { href: '#', title: l[2], onclick: e => { e.preventDefault(); sr.link(l[2]); } }, l[1]); if (/^\*.+\*$/s.test(s)) return h('em', {}, s.slice(1, -1)); return s; });
  const out = []; let list = null; for (const line of text.split('\n')) { const m = line.match(/^\s*(?:([-*•])|(\d+)[.)])\s+(.*)$/); if (m) { const tag = m[1] ? 'ul' : 'ol'; if (!list || list.tagName.toLowerCase() !== tag) { list = h(tag); out.push(list); } list.append(h('li', {}, inline(m[3]))); continue; } list = null; if (line.trim()) out.push(h('p', {}, inline(line.replace(/^#+\s*/, '')))); } el.replaceChildren(...out);
}
