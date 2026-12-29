// Browser side of the FridgeWise server. Its presence switches fridgewise.html from the Claude platform to this API.
window.FRIDGEWISE_API = (() => {
  async function call(path, body, keepalive) {
    let r;
    try {
      r = await fetch('/api/' + path, body === undefined ? { cache: 'no-store' } :
        { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), keepalive: !!keepalive });
    } catch (e) { throw { code: 'offline' }; }
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw { code: d.error || 'server', status: r.status, wait: d.wait };
    return d;
  }
  // Same shape as the platform's sample(): runs the tool loop here, one server call per round
  async function sample(turns, opt) {
    const msgs = turns.map(t => ({ role: t.role, content: t.content })), tools = opt.tools || [];
    const spec = tools.map(t => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.inputSchema } }));
    for (let round = 0; round < 6; round++) {
      if (opt.signal && opt.signal.aborted) throw { code: 'cancelled' };
      const m = (await call('agent', { messages: msgs, tools: round < 5 ? spec : [] })).message;
      if (opt.signal && opt.signal.aborted) throw { code: 'cancelled' };
      if (!m.tool_calls || !m.tool_calls.length) return { text: String(m.content || '') };
      msgs.push(m);
      for (const c of m.tool_calls) {
        let out;
        try { out = await tools.find(t => t.name === c.function.name).execute(JSON.parse(c.function.arguments || '{}'), {}); }
        catch (e) { out = 'Error: ' + (e && e.message || 'failed'); }
        msgs.push({ role: 'tool', tool_call_id: c.id, content: typeof out === 'string' ? out : JSON.stringify(out === undefined ? null : out) });
      }
    }
    return { text: '' };
  }
  return { call, sample };
})();
