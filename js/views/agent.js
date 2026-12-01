// The Agent page: connect an AI agent, try commands by hand, see what the agent did, and read the reference.
import { emit } from '../store.js';
import { esc, icon, toast, haptic, $ } from '../ui.js';
import { run, access, setAccess, newKey, activity, clearActivity, canUndo, spec, guide, VERSION } from '../agent/engine.js';

export const BASE = location.origin + location.pathname.replace(/index\.html$/, '');

let replies = [];      // this session's replies, newest first
let seq = 0;
let fromLink = null;   // the reply to the link that opened this page, shown large for agents reading the screen

const VIA = { js: 'JavaScript', link: 'link', console: 'command box' };
const fmtClock = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', second: '2-digit' });
const fmtWhen = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

/** Called by the app for every finished command, whichever way it arrived. */
export function noteReply(result, source) {
  replies.unshift({ n: ++seq, at: Date.now(), source, result });
  replies = replies.slice(0, 12);
  if (source === 'link') fromLink = replies[0];
}

const say = (r) => (r.ok ? r.message : r.error?.message || r.message || 'Failed.');
function json(r) {
  const s = JSON.stringify(r, null, 2);
  return s.length > 24000 ? `${s.slice(0, 24000)}\n… (${s.length - 24000} more characters not shown)` : s;
}

const replyCard = (e, open) => `<div class="reply ${e.result.ok ? 'ok' : 'err'}" data-key="reply-${e.n}">
  <div class="reply-head">
    <span class="reply-ic">${icon(e.result.ok ? 'check' : 'x')}</span>
    <div><b class="reply-msg">${esc(say(e.result))}</b>
      <span class="muted">${esc(e.result.command || 'command')} · via ${VIA[e.source] || e.source} · ${esc(fmtClock.format(e.at))}</span></div>
  </div>
  <details ${open ? 'open' : ''}><summary>Reply as JSON</summary><pre class="json">${esc(json(e.result))}</pre></details>
</div>`;

async function copy(text, done) {
  try { await navigator.clipboard.writeText(text); }
  catch {
    const ta = Object.assign(document.createElement('textarea'), { value: text });
    ta.style.cssText = 'position:fixed;opacity:0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); } catch {}
    ta.remove();
  }
  haptic();
  toast(done);
}

export default {
  title: () => 'Agent',

  render() {
    const a = access();
    const log = activity().slice(-25).reverse();
    const api = spec();
    const total = api.groups.reduce((n, g) => n + g.commands.length, 0);
    const example = `${BASE}#/agent?key=${a.key || 'YOUR_KEY'}&do=tasks.add&title=Call+the+bank&due=tomorrow`;

    return `
      <div class="page-head"><p>Let your AI agent run Life OS for you while you talk to it · <b>${total}</b> commands</p></div>
      ${fromLink ? `<section class="card link-result ${fromLink.result.ok ? 'ok' : 'err'}" id="agent-result" data-key="link-result">
        <span class="eyebrow-tag">${fromLink.result.ok ? 'Done' : 'Not done'} · command received by link</span>
        <h2>${esc(say(fromLink.result))}</h2>
        <pre class="json">${esc(json(fromLink.result))}</pre>
      </section>` : ''}
      <div class="grid">
        <section class="card c-6">
          <header class="card-head"><h3>Connect your agent</h3></header>
          <ol class="steps">
            <li>Copy the agent guide and paste it into your agent's instructions.</li>
            <li>Keep Life OS open in the browser your agent uses.</li>
            <li>Talk to your agent: "add a task", "I had eggs for breakfast", "I weighed 178".</li>
          </ol>
          <div class="btn-row wrap">
            <button class="btn primary" data-action="agent-copy-guide">${icon('copy')}<span>Copy agent guide</span></button>
            <a class="btn soft" href="agent.md" target="_blank" rel="noopener">${icon('note')}<span>Open guide</span></a>
          </div>
          <p class="callout">${icon('clock')}<span>Commands change the data in <b>this browser</b>. Life OS on your phone keeps its own separate copy.</span></p>
        </section>

        <section class="card c-6">
          <header class="card-head"><h3>Commands by link</h3></header>
          <label class="switch"><input type="checkbox" data-change="agent-links" ${a.links ? 'checked' : ''}><i></i><span>Allow commands by link</span></label>
          <p class="muted">For agents that can only open web addresses. Each link must carry your secret key, so other websites cannot send commands.</p>
          ${a.links ? `<div class="keybox"><span class="muted">Your key</span><code id="agent-key">${esc(a.key)}</code>
              <button class="btn soft sm" data-action="agent-copy-key" aria-label="Copy key">${icon('copy')}<span>Copy</span></button>
              <button class="btn soft sm" data-action="agent-new-key">New key</button></div>
            <span class="muted">Example link</span><pre class="json wrap">${esc(example)}</pre>` : ''}
        </section>

        <section class="card c-12">
          <header class="card-head"><h3>Command box</h3><span class="muted hint">Type a command and press Enter</span></header>
          <form class="quick inset cmd" data-form="agent-run">
            ${icon('terminal')}
            <input name="command" id="agent-command" class="mono" placeholder='tasks.add title="Call the bank" due=tomorrow' aria-label="Command" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="go">
            <button class="btn primary sm" type="submit">Run</button>
          </form>
          <div class="chips">${['status', 'help', 'tasks.list filter=today', 'food.log name="Greek yogurt" calories=150 protein=17', 'weight.log 178.4', 'undo']
            .map((c) => `<button class="chip tap mono" data-action="agent-example" data-command="${esc(c)}">${esc(c)}</button>`).join('')}</div>
          <div class="replies" id="agent-output" aria-live="polite">${replies.map((e, i) => replyCard(e, i === 0)).join('')}</div>
        </section>

        <section class="card c-12">
          <header class="card-head"><h3>Activity</h3>
            <div class="btn-row"><button class="btn soft sm" data-action="agent-undo" ${canUndo() ? '' : 'disabled'}>${icon('undo')}<span>Undo last change</span></button>
            ${log.length ? `<button class="btn ghost sm" data-action="agent-clear-log">Clear</button>` : ''}</div></header>
          <div class="list flush">${log.map((e) => `<div class="row act" data-key="act-${e.t}-${esc(e.cmd)}">
            <span class="txn-ic ${e.ok ? 'in' : 'bad'}">${icon(e.ok ? 'check' : 'x')}</span>
            <span class="row-main"><span class="row-title wraps">${esc(e.msg)}</span>
              <span class="row-meta"><span class="chip"><code class="bare">${esc(e.cmd)}</code></span><span class="chip">via ${VIA[e.src] || esc(e.src)}</span><span class="chip">${esc(fmtWhen.format(e.t))}</span></span></span>
          </div>`).join('') || `<p class="muted pad">Nothing yet. Everything your agent does is listed here, and the last changes can be undone.</p>`}</div>
        </section>

        <section class="card c-12">
          <header class="card-head"><h3>Command reference</h3><span class="muted">API ${VERSION}</span></header>
          ${api.groups.map((g) => `<details class="ref" data-key="ref-${esc(g.name)}">
            <summary><b>${esc(g.name)}</b><span class="muted">${g.commands.length} commands</span></summary>
            <p class="muted">${esc(g.about)}</p>
            ${g.commands.map((c) => `<div class="ref-cmd"><code>${esc(c.command)}</code><span>${esc(c.summary)}</span><code class="usage">${esc(c.usage)}</code></div>`).join('')}
          </details>`).join('')}
        </section>
      </div>`;
  },

  actions: {
    'agent-copy-guide': () => copy(guide({ base: BASE, key: access().key || 'YOUR_KEY' }), 'Agent guide copied'),
    'agent-copy-key': () => copy(access().key, 'Key copied'),
    'agent-new-key'() { setAccess({ key: newKey() }); toast('New key made. Links using the old key stop working.'); emit(); },
    'agent-example'(el) { const input = $('#agent-command'); if (input) { input.value = el.dataset.command; input.focus(); } },
    'agent-undo'() { run('undo', { source: 'console' }); },
    'agent-clear-log'() { clearActivity(); emit(); },
  },

  forms: {
    'agent-run'(form, d) {
      const text = (d.command || '').trim();
      if (!text) return;
      fromLink = null;
      run(text, { source: 'console' });
      form.reset();
      haptic();
    },
  },

  changes: {
    'agent-links'(el) { setAccess({ links: el.checked }); haptic(); emit(); },
  },
};
