// A stand-in for the Claude API: answers with whatever script the test gives it, as a real event stream.
import http from 'node:http';
export function mockClaude() {
  const seen = [], script = [];
  const srv = http.createServer((req, res) => {
    let body = ''; req.on('data', d => (body += d)); req.on('end', () => {
      const key = req.headers['x-api-key'] || (req.headers.authorization || '').replace('Bearer ', '');
      if (key !== 'sk-ant-test-0123456789abcdefghij') { res.writeHead(401, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } })); }
      if (req.method === 'GET') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ type: 'model', id: 'claude-sonnet-5-6', display_name: 'Claude Sonnet 5.6', created_at: '2026-01-01T00:00:00Z' })); }
      const q = JSON.parse(body); seen.push({ url: req.url, beta: req.headers['anthropic-beta'], body: q });
      const step = script.shift() || { content: [{ type: 'text', text: 'Done.' }] }, r = typeof step === 'function' ? step(q) : step;
      if (r.status) { res.writeHead(r.status, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ type: 'error', error: { type: r.type, message: r.message } })); }
      res.writeHead(200, { 'content-type': 'text/event-stream' }); const send = (t, d) => res.write(`event: ${t}\ndata: ${JSON.stringify({ type: t, ...d })}\n\n`);
      send('message_start', { message: { id: 'msg_' + seen.length, type: 'message', role: 'assistant', model: q.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1000, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 4000 } } });
      r.content.forEach((b, i) => { if (b.type === 'text') { send('content_block_start', { index: i, content_block: { type: 'text', text: '' } }); for (const w of b.text.match(/.{1,12}/gs)) send('content_block_delta', { index: i, delta: { type: 'text_delta', text: w } }); } else if (b.type === 'thinking') { send('content_block_start', { index: i, content_block: { type: 'thinking', thinking: '', signature: '' } }); if (b.thinking) send('content_block_delta', { index: i, delta: { type: 'thinking_delta', thinking: b.thinking } }); send('content_block_delta', { index: i, delta: { type: 'signature_delta', signature: 'sig' + i } }); } else { send('content_block_start', { index: i, content_block: { type: 'tool_use', id: b.id, name: b.name, input: {} } }); for (const w of JSON.stringify(b.input).match(/.{1,40}/gs)) send('content_block_delta', { index: i, delta: { type: 'input_json_delta', partial_json: w } }); } send('content_block_stop', { index: i }); });
      const end = () => { send('message_delta', { delta: { stop_reason: r.stop || (r.content.some(b => b.type === 'tool_use') ? 'tool_use' : 'end_turn'), stop_sequence: null }, usage: { output_tokens: 500 } }); send('message_stop', {}); res.end(); }; r.hold ? setTimeout(end, r.hold) : end();
    });
  });
  return new Promise(ok => srv.listen(0, '127.0.0.1', () => ok({ url: `http://127.0.0.1:${srv.address().port}`, seen, script, close: () => srv.close() })));
}
export const KEY = 'sk-ant-test-0123456789abcdefghij';
