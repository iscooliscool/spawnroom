// The Claude panel. Keeps the conversation, runs the tools Claude asks for, and shows what happened.
import { h, icon, btn, iconBtn, toast, readPicture, chooseFile, dialog, segmented, toggle } from './kit.js';
import { store } from '../core/store.js';
import { TOOLS, systemPrompt, makeExecutor, toolLine, describe } from '../ai/tools.js';

const PRICE = { in: 2, out: 10, read: 0.1, write: 2.5, search: 0.01 }; // US dollars per million tokens for Claude Sonnet 5.6, and per search
const IDEAS = ['Look at my room and tell me what you would improve', 'Set up a gaming corner with purple lighting', 'Is there enough space to walk around everything?', 'Design the whole room for me'];

export class Chat {
  constructor(el, app) { this.el = el; this.app = app; this.exec = makeExecutor(app); this.photos = new Map(); this.n = 0; sr.claude.onEvent(e => { if (e.id === this.turn) this.onEvent(e); }); this.reset(); this.build(); }
  reset() { this.messages = []; this.system = null; this.web = null; this.container = null; this.seen = null; this.cost = 0; this.pending = []; }
  async newChat() { if (this.busy) this.stop(); this.reset(); this.build(); }
  build() {
    this.log = h('div.log', { role: 'log', 'aria-live': 'polite' }); this.shots = h('div.shots'); this.bill = h('button.bill', { type: 'button', title: 'About what this chat has cost on your API account' });
    this.input = h('textarea', { rows: 1, placeholder: 'Ask Claude to change anything', 'aria-label': 'Message to Claude', oninput: () => this.grow(), onkeydown: e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); this.submit(); } }, onpaste: e => { const f = [...e.clipboardData.files].filter(x => x.type.startsWith('image/')); if (f.length) { e.preventDefault(); this.attach(f); } } });
    this.go = iconBtn('send', 'Send (Enter)', () => (this.busy ? this.stop() : this.submit()), { class: 'send' });
    this.el.replaceChildren(h('div.chat-top', {}, h('strong', {}, 'Claude'), this.bill, h('span.grow'), iconBtn('settings', 'Claude settings', () => this.options()), iconBtn('new', 'New chat', () => this.newChat())), this.log, h('div.composer', { ondragover: e => { if ([...e.dataTransfer.types].includes('Files')) e.preventDefault(); }, ondrop: e => { const f = [...e.dataTransfer.files].filter(x => x.type.startsWith('image/')); if (f.length) { e.preventDefault(); e.stopPropagation(); this.attach(f); } } }, this.shots, h('div.box', {}, iconBtn('attach', 'Add photos', async () => this.attach(await chooseFile('image/*', true))), this.input, this.go)));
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
    this.log.append(h('div.me', {}, pics.map(p => h('img', { src: p.data, alt: 'Photo you sent' })), h('p', {}, text)));
    this.system ||= systemPrompt(); this.web ??= this.app.settings.web !== false; // both stay fixed for the whole chat
    const now = JSON.stringify(describe()), state = now === this.seen ? '' : `<room>${now}</room>\n\n`; this.seen = now;
    this.messages.push({ role: 'user', content: [...pics.flatMap(p => [{ type: 'text', text: `Attached photo, id photo:${p.id}` }, { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: p.data.split(',')[1] } }]), { type: 'text', text: state + text }] }); await this.run();
  }
  async run() {
    this.setBusy(true); this.bubble = null; const start = store.past.length, mark = store.past[store.past.length - 1]; this.app.turnFloor = start; let failed = null, rounds = 0; this.wait = h('div.wait', {}, h('i'), h('i'), h('i')); this.log.append(this.wait); this.bottom(true); this.halt = false;
    while (!this.halt) {
      if (++rounds > 60) { failed = { kind: 'other', message: 'That took a lot of steps, so Claude paused. Say "keep going" to continue.' }; break; }
      this.turn = 't' + Math.random().toString(36).slice(2); this.bubble = null; this.note = null; const o = this.app.settings;
      const res = await sr.claude.turn({ id: this.turn, system: this.system, tools: TOOLS, messages: this.messages, effort: o.effort || 'medium', web: this.web, container: this.container });
      if (res.error) { failed = res.error; break; } const m = res.message; this.addCost(m.usage); if (m.container) this.container = m.container;
      if (m.stop_reason === 'refusal') { failed = { kind: 'refusal', message: "Claude can't help with that one. Try asking in a different way." }; break; }
      const calls = m.content.filter(b => b.type === 'tool_use');
      if (m.stop_reason === 'pause_turn') { this.messages.push({ role: 'assistant', content: m.content }); continue; }
      if (calls.length && m.stop_reason !== 'tool_use') { failed = { kind: 'other', message: 'The answer was cut off before it finished. Try again.' }; break; }
      if (m.content.length) this.messages.push({ role: 'assistant', content: m.content }); if (!calls.length) { if (m.stop_reason === 'max_tokens') failed = { kind: 'other', message: 'The answer got too long and was cut off.' }; break; }
      const results = []; for (const c of calls) { if (this.halt) { results.push({ type: 'tool_result', tool_use_id: c.id, is_error: true, content: 'The user pressed stop before this ran.' }); continue; } const r = this.exec(c.name, c.input); this.finishTool(c, r); results.push({ type: 'tool_result', tool_use_id: c.id, ...(r.error ? { is_error: true, content: r.error } : { content: r.content }) }); await new Promise(f => setTimeout(f, 30)); }
      this.messages.push({ role: 'user', content: results }); this.log.append(this.wait); this.bottom();
    }
    this.wait.remove(); this.setBusy(false); this.app.turnFloor = Infinity; const did = store.past.length - start;
    if (failed && failed.kind !== 'stopped') this.log.append(h('div.fail', {}, h('p', {}, failed.message), failed.kind === 'key' ? btn('Change API key', () => this.app.keyDialog()) : failed.kind === 'credit' ? btn('Open billing', () => sr.link('https://platform.claude.com/settings/billing')) : failed.kind === 'long' ? btn('New chat', () => this.newChat()) : failed.kind === 'refusal' ? null : btn('Try again', e => { e.currentTarget.closest('.fail').remove(); this.run(); })));
    if (did > 0 && store.past[start - 1] === mark) { const b = btn('Undo what Claude changed', () => { if (store.past.length !== start + did) return toast('You have made changes since then. Use Ctrl+Z to step back.'); for (let i = 0; i < did; i++) store.undo(); b.remove(); }, { ic: 'undo' }); this.log.append(h('div.after', {}, b)); }
    this.bottom();
  }
  stop() { this.halt = true; sr.claude.stop(this.turn); }
  setBusy(b) { this.busy = b; this.go.replaceChildren(icon(b ? 'stop' : 'send')); this.go.title = b ? 'Stop' : 'Send (Enter)'; this.go.setAttribute('aria-label', b ? 'Stop' : 'Send'); this.go.classList.toggle('on', b); }
  onEvent(e) {
    if (e.type === 'block') { if (e.block === 'text') { this.bubble = h('div.claude'); this.bubble.raw = ''; this.put(this.bubble); } else this.note = null; }
    if (e.type === 'text') { if (!this.bubble) { this.bubble = h('div.claude'); this.bubble.raw = ''; this.put(this.bubble); } this.bubble.raw += e.text; markdown(this.bubble, this.bubble.raw); this.bottom(); }
    if (e.type === 'note') { if (!this.note) { this.note = h('p.note'); this.put(this.note); } this.note.textContent += e.text; this.bottom(); }
    if (e.type === 'tool') { const l = h('div.did.busy', { id: 'x' + e.toolId }, icon(e.name === 'web_search' ? 'search' : 'edit', 14), h('span', {}, e.name === 'web_search' ? 'Searching the web' : 'Working')); this.put(l); this.bubble = null; if (e.name === 'web_search') setTimeout(() => l.classList.remove('busy'), 4000); this.bottom(); }
    if (e.type === 'retry') { this.bubble?.remove(); this.bubble = null; for (const l of this.log.querySelectorAll('.did.busy')) l.remove(); }
  }
  put(el) { this.wait.isConnected ? this.wait.before(el) : this.log.append(el); }
  finishTool(c, r) { const l = this.log.querySelector('#x' + CSS.escape(c.id)) || h('div.did'); l.className = 'did' + (r.error ? ' no' : ''); l.replaceChildren(icon(r.error ? 'warn' : c.name === 'look' ? 'show' : c.name === 'measure' ? 'measure' : 'check', 14), h('span', {}, r.error ? 'One step didn\'t work, trying another way' : toolLine(c.name, c.input))); if (r.canvas) { const u = r.canvas.toDataURL('image/jpeg', 0.7); l.append(h('button.peek', { type: 'button', 'aria-label': 'See what Claude saw', style: { backgroundImage: `url("${u}")` }, onclick: () => dialog('What Claude saw', h('img', { src: r.canvas.toDataURL('image/jpeg', 0.9), alt: '' }), { cls: 'big' }) })); } if (!l.isConnected) this.put(l); this.bottom(); }
  bottom(force) { const b = this.log; if (force || b.scrollHeight - b.scrollTop - b.clientHeight < 160) b.scrollTop = b.scrollHeight; }
  addCost(u = {}) { const f = (u.input_tokens || 0) * PRICE.in + (u.output_tokens || 0) * PRICE.out + (u.cache_read_input_tokens || 0) * PRICE.read + (u.cache_creation_input_tokens || 0) * PRICE.write; this.cost += f / 1e6 + (u.server_tool_use?.web_search_requests || 0) * PRICE.search; this.showCost(); }
  showCost() { this.bill.hidden = !this.cost; this.bill.textContent = this.cost < 0.01 ? 'under 1¢' : this.cost < 1 ? `about ${Math.round(this.cost * 100)}¢` : `about $${this.cost.toFixed(2)}`; this.bill.onclick = () => sr.link('https://platform.claude.com/usage'); }
  options() { const s = this.app.settings, d = dialog('Claude settings', h('div', {}, h('p', {}, 'Spawnroom uses Claude Sonnet 5.6 with your own API key. Anthropic bills your API account for what you use.'), h('section', {}, h('h3', {}, 'How hard Claude thinks'), segmented(s.effort || 'medium', [['low', 'Quick'], ['medium', 'Normal'], ['high', 'Careful']], v => this.app.set({ effort: v }), 'Effort'), h('p.fact', {}, 'Careful takes longer and costs more.')), h('div.row.between', {}, h('span', {}, 'Let Claude search the web for real products and prices (about 1¢ per search). Changes apply to new chats'), toggle(s.web !== false, v => this.app.set({ web: v }), 'Web search')), h('div.row', {}, btn('API key', () => { d.close(); this.app.keyDialog(); }, { ic: 'key' }))), { cls: 'small' }); }
}

/** A small, safe Markdown reader: paragraphs, lists, bold, italics, code and https links. Builds nodes, never HTML. */
export function markdown(el, text) {
  const inline = t => t.split(/(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\(https:\/\/[^\s)]+\)|\*[^*\s][^*]*\*)/g).filter(Boolean).map(s => { if (/^\*\*.+\*\*$/s.test(s)) return h('strong', {}, s.slice(2, -2)); if (/^`.+`$/s.test(s)) return h('code', {}, s.slice(1, -1)); const l = s.match(/^\[(.+)\]\((https:.+)\)$/); if (l) return h('a', { href: '#', title: l[2], onclick: e => { e.preventDefault(); sr.link(l[2]); } }, l[1]); if (/^\*.+\*$/s.test(s)) return h('em', {}, s.slice(1, -1)); return s; });
  const out = []; let list = null; for (const line of text.split('\n')) { const m = line.match(/^\s*(?:([-*•])|(\d+)[.)])\s+(.*)$/); if (m) { const tag = m[1] ? 'ul' : 'ol'; if (!list || list.tagName.toLowerCase() !== tag) { list = h(tag); out.push(list); } list.append(h('li', {}, inline(m[3]))); continue; } list = null; if (line.trim()) out.push(h('p', {}, inline(line.replace(/^#+\s*/, '')))); } el.replaceChildren(...out);
}
