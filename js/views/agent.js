// The Agent page: connect an AI agent, try commands by hand, see what the agent did, and read the reference.
import { emit } from '../store.js';
import { esc, icon, toast, haptic, panel, $, copyText as copy } from '../ui.js';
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

const replyCard = (e, open) => `<div class="reply" data-key="reply-${e.n}">
  <div class="reply-h"><span class="mark ${e.result.ok ? '' : 'bad'}">${icon(e.result.ok ? 'check' : 'x')}</span>
    <div><b>${esc(say(e.result))}</b><small>${esc(e.result.command || 'command')} · via ${VIA[e.source] || e.source} · ${esc(fmtClock.format(e.at))}</small></div></div>
  <details ${open ? 'open' : ''}><summary>Reply as JSON</summary><pre class="code">${esc(json(e.result))}</pre></details>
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
      <div class="head"><p class="head-t">Let an AI run Life OS for you while you talk to it · <b>${total} commands</b></p><span class="sp"></span>
        <span class="state ${r.on ? 'ok' : ''}">${r.on ? 'Your AI can connect' : 'Not connected'}</span></div>
      ${fromLink ? `<section class="panel result" id="agent-result" data-key="link-result"><header class="ph"><h3>${fromLink.result.ok ? 'Done' : 'Not done'} · command received by link</h3></header>
        <div class="pb"><h2 class="${fromLink.result.ok ? '' : 'bad'}">${esc(say(fromLink.result))}</h2><pre class="code">${esc(json(fromLink.result))}</pre></div></section>` : ''}
      <div class="cols two">
        <div class="stack">
          ${panel('1 · Connect your AI', `<span class="state ${r.on ? 'ok' : ''}">${r.on ? 'On' : 'Off'}</span>`, !r.syncOn ? `<div class="pb">
              <p class="hint">Your AI gets one web address and can then run Life OS from anywhere. This travels through sync, so sync has to be on first.</p>
              <a class="btn primary" href="#/settings">${icon('cloud')}<span>Turn on sync in Settings</span></a></div>`
            : `<div class="set"><div class="set-l"><b>Allow commands from anywhere</b><small>Gives your AI one secret web address. What it does shows up here about a second later.</small></div>
                <div class="set-c keep"><label class="switch"><input type="checkbox" data-change="remote-toggle" ${r.on ? 'checked' : ''} ${busy ? 'disabled' : ''} aria-label="Allow commands from anywhere"><i></i></label></div></div>
              ${r.on && r.url ? `<div class="pb"><p class="hint">Your AI's address. Keep it secret, it works like a password.</p><pre class="code" id="remote-url">${esc(r.url)}</pre>
                <div class="btns"><button class="btn sm" data-action="remote-copy">${icon('copy')}<span>Copy address</span></button><button class="btn sm" data-action="remote-new">Make a new address</button></div></div>`
              : r.on ? `<div class="pb"><p class="hint">This is on. The address was made on another of your devices and is only shown there.</p>
                <button class="btn sm" data-action="remote-new">Make a new address here</button></div>` : ''}
              <p class="pf">Commands run on whichever device has Life OS open; if none does, they wait. The command and its reply pass through your sync server unencrypted and are deleted within ten minutes.</p>`, '', 'data-key="remote"')}
          ${panel('2 · Give it the guide', '', `<div class="pb">
            <ol class="steps"><li><span>Press <b>Copy agent guide</b>. It includes your address when step 1 is on.</span></li>
              <li><span>Paste it into your AI's instructions.</span></li>
              <li><span>Talk to your AI: “add a task”, “I had eggs for breakfast”, “I weighed 178”.</span></li></ol>
            <div class="btns"><button class="btn primary" data-action="agent-copy-guide">${icon('copy')}<span>Copy agent guide</span></button>
              <a class="btn" href="agent.md" target="_blank" rel="noopener">${icon('note')}<span>Read the guide</span></a></div></div>`)}
          ${panel('Commands by link', `<span class="aside">for an AI that drives this browser</span>`, `
            <div class="set"><div class="set-l"><b>Allow commands by link</b><small>For agents that can only open web addresses. Each link must carry your key.</small></div>
              <div class="set-c keep"><label class="switch"><input type="checkbox" data-change="agent-links" ${a.links ? 'checked' : ''} aria-label="Allow commands by link"><i></i></label></div></div>
            ${a.links ? `<div class="pb"><div class="keyline"><code id="agent-key">${esc(a.key)}</code>
                <button class="btn sm" data-action="agent-copy-key">${icon('copy')}<span>Copy key</span></button><button class="btn sm" data-action="agent-new-key">New key</button></div>
              <p class="hint">Example link</p><pre class="code">${esc(example)}</pre></div>` : ''}`)}
        </div>
        <div class="stack">
          ${panel('Try a command', `<span class="aside">type it, then press Enter</span>`, `
            <form class="add" data-form="agent-run">
              ${icon('terminal')}<input name="command" id="agent-command" class="mono" placeholder='tasks.add title="Call the bank" due=tomorrow' aria-label="Command" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="go"><kbd>↵</kbd>
            </form>
            <div class="pb"><div class="tags">${['status', 'help', 'tasks.list filter=today', 'food.log name="Greek yogurt" calories=150 protein=17', 'weight.log 178.4', 'undo']
              .map((c) => `<button class="tag mono" data-action="agent-example" data-command="${esc(c)}">${esc(c)}</button>`).join('')}</div></div>
            <div id="agent-output" aria-live="polite">${replies.map((e, i) => replyCard(e, i === 0)).join('')}</div>`)}
          ${panel('What your AI did', `<button class="btn sm" data-action="agent-undo" ${canUndo() ? '' : 'disabled'}>${icon('undo')}<span>Undo last change</span></button>${log.length ? `<button class="btn ghost sm" data-action="agent-clear-log">Clear</button>` : ''}`,
            log.map((e) => `<div class="r top" data-key="act-${e.t}-${esc(e.cmd)}"><span class="mark ${e.ok ? '' : 'bad'}">${icon(e.ok ? 'check' : 'x')}</span>
              <span class="two"><span>${esc(e.msg)}</span><small><code>${esc(e.cmd)}</code> · via ${VIA[e.src] || esc(e.src)} · ${esc(fmtWhen.format(e.t))}</small></span></div>`).join('')
            || `<p class="none">Nothing yet. Everything your AI does is listed here, and the latest changes can be undone.</p>`)}
        </div>
      </div>
      ${panel('Every command', `<span class="aside">API ${VERSION}</span>`, api.groups.map((g) => `<details class="ref" data-key="ref-${esc(g.name)}">
        <summary><b>${esc(g.name)}</b><small>${g.commands.length} commands</small></summary>
        <p class="hint ref-about">${esc(g.about)}</p>
        ${g.commands.map((c) => `<div class="ref-cmd"><code>${esc(c.command)}</code><span>${esc(c.summary)}</span><code class="usage">${esc(c.usage)}</code></div>`).join('')}
      </details>`).join(''))}`;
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
