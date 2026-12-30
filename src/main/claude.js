// Talks to the Claude API. Runs in the main process so the key never reaches the page.
import Anthropic from '@anthropic-ai/sdk';

export const MODEL = 'claude-sonnet-5-6';
// Only automated tests may point this somewhere else; a normal launch always uses the real API.
const baseURL = process.env.SPAWNROOM_TEST === '1' && process.env.SPAWNROOM_API ? process.env.SPAWNROOM_API : 'https://api.anthropic.com';
const make = apiKey => new Anthropic({ apiKey, authToken: null, baseURL });

export function explain(err) {
  if (err instanceof Anthropic.APIUserAbortError) return { kind: 'stopped', message: 'Stopped.' };
  if (err instanceof Anthropic.AuthenticationError) return { kind: 'key', message: "Your API key isn't being accepted. It may have been deleted or typed wrong." };
  if (err instanceof Anthropic.PermissionDeniedError) return { kind: 'key', message: "This API key isn't allowed to use Claude Sonnet 5.6." };
  if (err instanceof Anthropic.RateLimitError) return { kind: 'busy', message: "You've hit your API speed limit. Wait a minute and try again." };
  if (err instanceof Anthropic.APIConnectionError) return { kind: 'offline', message: "Can't reach Claude. Check your internet connection." };
  if (err instanceof Anthropic.APIError) {
    const m = err.error?.error?.message || err.message || '';
    if (/credit balance/i.test(m)) return { kind: 'credit', message: 'Your Claude API account is out of credits. Add some in the Claude Console under Billing.' };
    if (err.status === 529 || err.status >= 500) return { kind: 'busy', message: 'Claude is overloaded right now. Try again in a moment.' };
    if (err.status === 413 || /too long|too large/i.test(m)) return { kind: 'long', message: 'This chat got too long. Start a new chat; your room stays as it is.' };
    return { kind: 'other', message: m || 'Claude returned an error.' };
  }
  return { kind: 'other', message: err?.message || String(err) };
}

/** Looks the model up, which is free, to see whether a key works. */
export async function checkKey(key) {
  try { await make(key).models.retrieve(MODEL); return { ok: true }; }
  catch (err) { const e = explain(err); return e.kind === 'offline' || e.kind === 'busy' ? { ok: true, note: "Saved, but it couldn't be checked: " + e.message } : { ok: false, error: e.message }; }
}

/** One request. The page runs the tools and calls again with the results. */
export async function runTurn(key, { system, tools, messages, effort = 'medium', web, container }, emit, signal) {
  const client = make(key);
  const params = {
    model: MODEL, max_tokens: 64000, system, messages,
    tools: [...tools.map(t => ({ ...t, eager_input_streaming: true })), ...(web ? [{ type: 'web_search_20260318', name: 'web_search', max_uses: 8 }, { type: 'web_fetch_20260318', name: 'web_fetch', max_uses: 5, max_content_tokens: 25000 }] : [])],
    thinking: { type: 'adaptive', display: 'updates' }, output_config: { effort }, cache_control: { type: 'ephemeral' },
    betas: ['server-side-fallback-2026-07-01', 'thinking-display-updates-2026-08-18'], fallbacks: 'default',
    ...(container ? { container } : {})
  };
  for (let attempt = 0; ; attempt++) {
    try {
      const stream = client.beta.messages.stream(params, { signal });
      let got = false;
      for await (const ev of stream) {
        got = true;
        if (ev.type === 'content_block_start') { const b = ev.content_block; if (b.type === 'tool_use' || b.type === 'server_tool_use') emit({ type: 'tool', name: b.name, toolId: b.id, server: b.type === 'server_tool_use' }); else if (b.type === 'text' || b.type === 'thinking') emit({ type: 'block', block: b.type }); }
        else if (ev.type === 'content_block_delta') { if (ev.delta.type === 'text_delta') emit({ type: 'text', text: ev.delta.text }); else if (ev.delta.type === 'thinking_delta' && ev.delta.thinking) emit({ type: 'note', text: ev.delta.thinking }); }
      }
      const m = await stream.finalMessage();
      return { message: { content: m.content, stop_reason: m.stop_reason, stop_details: m.stop_details, usage: m.usage, container: m.container?.id } };
    } catch (err) {
      if (signal.aborted) return { error: { kind: 'stopped', message: 'Stopped.' } };
      // a dropped connection or unreadable tool input isn't an API error: ask again, twice at most
      if (!(err instanceof Anthropic.APIError && !(err instanceof Anthropic.APIConnectionError)) && attempt < 2) { emit({ type: 'retry' }); continue; }
      return { error: explain(err) };
    }
  }
}
