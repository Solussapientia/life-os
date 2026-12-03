import { state, dateKey, lastDays, weekdayShort, doneOn, dueTasks, sortTasks, nutrition, habitDone, habitsDoneCount, totals, money, num } from '../store.js';
import { esc, icon, ring, clamp, empty, $ } from '../ui.js';
import { taskRow } from './tasks.js';
import { calorieRing, macroBars } from './nutrition.js';
import { weightCard, weightTile } from './weight.js';
import { monthMoney, budgetMeter } from './finances.js';
import { clipsData } from '../clips.js';
import { summarise, compact } from '../clips-math.js';

/** Clip stats at a glance, once they have been loaded on this device. */
function clipsBlock() {
  const data = clipsData();
  if (!data) return '';
  const c = summarise(data, { days: 7 });
  return `<section class="card c-6">
    <header class="card-head"><h3>Clips, last 7 days</h3><a class="link" href="#/clips">Clip stats${icon('right')}</a></header>
    <div class="kv four">
      <div><span>Views</span><b>${compact(c.total.views)}</b></div>
      <div><span>Clips posted</span><b>${c.total.clips}</b></div>
      <div><span>Engagement</span><b>${compact(c.total.engagements)}</b></div>
      <div><span>Channels failing</span><b class="${c.broken.length ? 'bad' : ''}">${c.broken.length} of ${c.accounts.length}</b></div>
    </div>
    ${c.broken.length ? `<p class="muted top-gap">Not getting clips: ${c.broken.map((a) => esc(a.username || a.name)).join(', ')}.</p>` : ''}
  </section>`;
}

const fmtDate = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
const fmtTime = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const fmtMonthName = new Intl.DateTimeFormat(undefined, { month: 'long' });

function isoWeek(d) {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  return Math.ceil(((t - Date.UTC(t.getUTCFullYear(), 0, 1)) / 864e5 + 1) / 7);
}

/** The live pieces of the clock, split so only text nodes change each second. */
function clockParts(now = new Date()) {
  const parts = fmtTime.formatToParts(now);
  const get = (type) => parts.find((p) => p.type === type)?.value || '';
  const mins = now.getHours() * 60 + now.getMinutes();
  const left = 1440 - mins;
  return {
    hm: `${get('hour')}:${get('minute')}`,
    sec: String(now.getSeconds()).padStart(2, '0'),
    ap: get('dayPeriod'),
    pct: mins / 1440,
    left: `${Math.floor(left / 60)}h ${left % 60}m left today`,
  };
}

const greeting = (h) => (h < 5 ? 'Good night' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening');

export default {
  title: () => 'Dashboard',

  render() {
    const now = new Date();
    const today = dateKey(now);
    const s = state.settings;
    const c = clockParts(now);

    // Tasks
    const due = dueTasks(today);
    const doneToday = state.tasks.filter((t) => doneOn(t, today));
    const totalToday = due.length + doneToday.length;
    let focus = [...due, ...doneToday];
    let focusNote = '';
    if (!due.length) {
      const next = sortTasks(state.tasks.filter((t) => !t.done && !t.due)).sort((a, b) => b.prio - a.prio).slice(0, 4);
      if (next.length) { focus = [...next, ...doneToday]; focusNote = 'Nothing due today. Here is what is next.'; }
    }

    // Nutrition and habits
    const food = nutrition(today);
    const kcalLeft = s.calGoal - food.kcal;
    const hTotal = state.habits.length;
    const hDone = habitsDoneCount(today);

    // Week of completed tasks
    const days = lastDays(7, today);
    const perDay = days.map((d) => state.tasks.filter((t) => doneOn(t, d)).length);
    const max = Math.max(3, ...perDay);
    const weekDone = perDay.reduce((a, b) => a + b, 0);

    const cash = monthMoney();
    const name = state.profile.name;
    const summary = [
      due.length ? `<b>${due.length}</b> task${due.length === 1 ? '' : 's'} to do` : totalToday ? 'All tasks done' : 'No tasks due',
      kcalLeft >= 0 ? `<b>${num(kcalLeft)}</b> kcal left` : `<b>${num(-kcalLeft)}</b> kcal over`,
      hTotal ? `<b>${hDone}/${hTotal}</b> habits` : '',
    ].filter(Boolean).join('<i>·</i>');

    const tile = (href, label, value, sub, ringHtml) => `<a class="tile c-3" href="${href}">
      <div class="tile-top"><span>${label}</span>${ringHtml}</div>
      <strong>${value}</strong><small>${sub}</small></a>`;

    const biz = state.businesses.slice(0, 4).map((b) => {
      const t = totals(b.id);
      const open = state.tasks.filter((x) => x.area === b.id && !x.done).length;
      return `<a class="row biz-row" href="#/business/${b.id}" data-key="biz-${b.id}">
        <span class="biz-badge" style="--bc:${esc(b.color)}">${esc(b.name.trim()[0]?.toUpperCase() || '?')}</span>
        <span class="row-main"><span class="row-title">${esc(b.name)}</span><span class="row-meta"><span class="chip">${open} open</span>${b.goal ? `<span class="chip">${Math.round((t.inc / b.goal) * 100)}% of goal</span>` : ''}</span></span>
        <b class="${t.net < 0 ? 'bad' : ''}">${money(t.net)}</b>
      </a>`;
    }).join('');

    return `
      <section class="hero">
        <div class="hero-text">
          <p class="eyebrow">${esc(fmtDate.format(now))}<span>Week ${isoWeek(now)}</span></p>
          <h2>${greeting(now.getHours())}${name ? `, ${esc(name)}` : ''}</h2>
          <p class="hero-sum">${summary}</p>
        </div>
        <div class="clock" aria-label="Current time">
          <div class="clock-time"><span id="clock-hm">${c.hm}</span><span class="clock-side"><b id="clock-ap">${c.ap}</b><i id="clock-sec">${c.sec}</i></span></div>
          <div class="daybar" title="How much of today has passed"><i id="clock-bar" style="transform:scaleX(${c.pct.toFixed(4)})"></i></div>
          <p class="clock-left" id="clock-left">${c.left}</p>
        </div>
        <div class="hero-actions">
          <button class="btn glass" data-action="task-new" data-due="${today}">${icon('plus')}<span>Task</span></button>
          <button class="btn glass" data-action="food-new">${icon('food')}<span>Log food</span></button>
          <button class="btn glass" data-action="note-new">${icon('note')}<span>Note</span></button>
        </div>
      </section>

      <div class="grid">
        ${tile('#/tasks', 'Tasks', `${doneToday.length}<em>/${totalToday}</em>`, due.length ? `${due.length} left today` : totalToday ? 'All done' : 'Nothing due',
          ring({ size: 40, stroke: 5, value: totalToday ? doneToday.length / totalToday : 0 }))}
        ${tile('#/nutrition', 'Calories', num(food.kcal), `of ${num(s.calGoal)} kcal`,
          ring({ size: 40, stroke: 5, value: food.kcal / s.calGoal, color: kcalLeft < 0 ? 'var(--rose)' : 'var(--amber)' }))}
        ${tile('#/habits', 'Habits', `${hDone}<em>/${hTotal}</em>`, hTotal ? (hDone === hTotal ? 'Perfect day' : `${hTotal - hDone} to go`) : 'None yet',
          ring({ size: 40, stroke: 5, value: hTotal ? hDone / hTotal : 0, color: 'var(--violet)' }))}
        ${weightTile()}

        <section class="card c-5">
          <header class="card-head"><h3>Today's focus</h3><a class="link" href="#/tasks">All tasks${icon('right')}</a></header>
          ${focusNote ? `<p class="muted note-line">${focusNote}</p>` : ''}
          <div class="list flush">${focus.slice(0, 7).map((t) => taskRow(t)).join('') || empty('tasks', 'A clear day', 'Add what matters most today.',
            `<button class="btn soft" data-action="task-new" data-due="${today}" aria-label="Add a task">${icon('plus')}<span>Add a task</span></button>`)}</div>
          ${focus.length > 7 ? `<a class="more" href="#/tasks">${focus.length - 7} more</a>` : ''}
        </section>

        <section class="card c-3">
          <header class="card-head"><h3>Habits</h3><a class="link" href="#/habits">${hDone}/${hTotal}${icon('right')}</a></header>
          <div class="pills">${state.habits.map((h) => `<button class="pill ${habitDone(h.id, today) ? 'on' : ''}" style="--hc:${esc(h.color)}" data-key="pill-${h.id}" data-action="habit-toggle" data-id="${h.id}" data-date="${today}" aria-pressed="${habitDone(h.id, today)}">
            <i>${icon('check')}</i><span>${esc(h.name)}</span></button>`).join('') || `<p class="muted pad">No habits yet. <a class="link inline" href="#/habits">Create one</a></p>`}</div>
        </section>

        <section class="card c-4 m-12">
          <header class="card-head"><h3>Nutrition</h3><a class="link" href="#/nutrition">Details${icon('right')}</a></header>
          <div class="summary compact">
            ${calorieRing(food.kcal, s.calGoal, 104)}
            <div class="summary-side">${macroBars(food)}</div>
          </div>
        </section>

        ${weightCard('c-6', { height: 132 })}

        <section class="card c-3">
          <header class="card-head"><h3>Tasks this week</h3><span class="muted"><b>${weekDone}</b> done</span></header>
          <div class="bars">
            ${days.map((d, i) => `<div class="bar ${d === today ? 'on' : ''}"><i style="height:${(100 * perDay[i] / max).toFixed(1)}%"></i><span>${weekdayShort(d)[0]}</span></div>`).join('')}
          </div>
        </section>

        <section class="card c-3">
          <header class="card-head"><h3>Finances</h3><a class="link" href="#/finances">Open${icon('right')}</a></header>
          <div class="biz-num"><strong>${money(cash.out)}</strong><span class="muted">spent in ${esc(fmtMonthName.format(now))}</span></div>
          ${budgetMeter(cash.out) || '<div class="top-gap"></div>'}
          <div class="kv tight"><div><span>Income</span><b>${money(cash.inc)}</b></div><div><span>${cash.net < 0 ? 'Overspent' : 'Saved'}</span><b class="${cash.net < 0 ? 'bad' : ''}">${money(Math.abs(cash.net))}</b></div></div>
        </section>

        ${clipsBlock()}

        <section class="card c-6">
          <header class="card-head"><h3>Businesses</h3><a class="link" href="#/business">Open${icon('right')}</a></header>
          <div class="list flush">${biz || `<p class="muted pad">Track income, costs and tasks per business. <a class="link inline" href="#/business">Add one</a></p>`}</div>
        </section>
      </div>`;
  },

  /** Called every second while the dashboard is visible. */
  tick() {
    const el = $('#clock-hm');
    if (!el) return;
    const c = clockParts();
    if (el.textContent !== c.hm) {
      el.textContent = c.hm;
      $('#clock-ap').textContent = c.ap;
      $('#clock-left').textContent = c.left;
      $('#clock-bar').style.transform = `scaleX(${c.pct.toFixed(4)})`;
    }
    $('#clock-sec').textContent = c.sec;
  },
};
