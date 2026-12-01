// The Agent page: connect an AI agent, try commands by hand, see what the agent did, and read the reference.
import { emit } from '../store.js';
import { esc, icon, toast, haptic, $, copyText as copy } from '../ui.js';
import { syncInfo } from '../sync/sync.js';
import { remoteInfo, enableRemote, disableRemote } from '../agent/remote.js';
import { run, access, setAccess, newKey, activity, clearActivity, canUndo, spec, guide, VERSION } from '../agent/engine.js';

export const BASE = location.origin + location.pathname.replace(/index\.html$/, '');

let replies = [];      // this session's replies, newest first
let seq = 0;
let fromLink = null;   // the reply to the link that opened this page, shown large for agents reading the screen

const VIA = { js: 'JavaScript', link: 'link', console: 'command box', remote: 'remote address' };
let busy = false; // a remote on/off request is in flight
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

export default {
  title: () => 'Agent',

  render() {
    const a = access();
    const log = activity().slice(-25).reverse();
    const api = spec();
    const total = api.groups.reduce((n, g) => n + g.commands.length, 0);
    const example = `${BASE}#/agent?key=${a.key || 'YOUR_KEY'}&do=tasks.add&title=Call+the+bank&due=tomorrow`;
    const r = remoteInfo();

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
            <li>Turn on <b>From any AI, anywhere</b> on this page.</li>
            <li>Copy the agent guide and paste it into your AI's instructions. It includes your address.</li>
            <li>Keep Life OS open here and talk to your AI: "add a task", "I had eggs for breakfast", "I weighed 178". Changes appear on this screen.</li>
          </ol>
          <div class="btn-row wrap">
            <button class="btn primary" data-action="agent-copy-guide">${icon('copy')}<span>Copy agent guide</span></button>
            <a class="btn soft" href="agent.md" target="_blank" rel="noopener">${icon('note')}<span>Open guide</span></a>
          </div>
          <p class="callout">${icon('cloud')}<span>${r.on
            ? 'Your AI can reach Life OS from anywhere, and everything it does shows up on all your synced devices.'
            : syncInfo().on ? 'Sync is on. Turn on "From any AI, anywhere" so an AI outside this browser can make changes you see here.'
              : 'Without the remote address, an AI can only change Life OS in a browser it controls itself, and you will not see it here.'}</span></p>
        </section>

        <section class="card c-6" data-key="remote">
          <header class="card-head"><h3>From any AI, anywhere</h3><span class="pill ${r.on ? 'ok' : 'off'}">${r.on ? 'On' : 'Off'}</span></header>
          ${!r.syncOn ? `<p class="muted">Give your AI one web address and it can run Life OS from anywhere: a chat app, a phone shortcut, a script. What it does appears on your screen about a second later. This travels through sync, so turn that on first.</p>
            <a class="btn primary" href="#/settings">${icon('cloud')}<span>Turn on sync in Settings</span></a>`
          : `<label class="switch"><input type="checkbox" data-change="remote-toggle" ${r.on ? 'checked' : ''} ${busy ? 'disabled' : ''}><i></i><span>Allow remote commands</span></label>
            ${r.on && r.url ? `<span class="muted">Your AI's address (keep it secret, it works like a password)</span><pre class="json wrap" id="remote-url">${esc(r.url)}</pre>
              <div class="btn-row wrap top-gap"><button class="btn soft sm" data-action="remote-copy">${icon('copy')}<span>Copy address</span></button>
              <button class="btn soft sm" data-action="remote-new">New address</button></div>`
            : r.on ? `<p class="muted">Remote commands are on. The address was made on another of your devices and is only shown there.</p>
              <button class="btn soft sm" data-action="remote-new">Make a new address here</button>` : ''}
            <p class="muted top-gap">Commands run on whichever of your devices has Life OS open; if none does, they wait until you open it. The command text and its reply pass through your sync server unencrypted and are deleted within ten minutes. Your stored data stays encrypted.</p>`}
        </section>

        <section class="card c-12">

          <header class="card-head"><h3>Commands by link</h3><span class="muted hint">For an agent driving this browser</span></header>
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
    'agent-copy-guide': () => copy(guide({ base: BASE, key: access().key || 'YOUR_KEY', remote: remoteInfo().url }), remoteInfo().url ? 'Agent guide copied, with your address' : 'Agent guide copied'),
    'remote-copy': () => copy(remoteInfo().url, 'Address copied'),
    'remote-new'() {
      enableRemote().then(() => toast('New address made. The old one no longer works.')).catch((e) => toast(e.message)).finally(emit);
    },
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
    'remote-toggle'(el) {
      busy = true;
      (el.checked ? enableRemote() : disableRemote())
        .then(() => toast(el.checked ? 'Remote commands are on' : 'Remote commands are off'))
        .catch((e) => toast(e.message))
        .finally(() => { busy = false; emit(); });
      haptic();
    },
  },
};
