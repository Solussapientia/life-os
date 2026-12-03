// Dashboard: today on one screen. What is due, what is left to eat, which habits are open,
// and one line each for weight, money and work. Everything here links to its own page.
import { state, dateKey, doneOn, dueTasks, sortTasks, nutrition, habitDone, habitsDoneCount, streak, totals, money, num } from '../store.js';
import { esc, icon, empty, panel, cell, meter, TICK, $ } from '../ui.js';
import { taskRow } from './tasks.js';
import { macroLines } from './nutrition.js';
import { weightPanel, weightNow } from './weight.js';
import { monthMoney } from './finances.js';
import { clipsData } from '../clips.js';
import { summarise, compact } from '../clips-math.js';

const fmtDate = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
const fmtTime = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const fmtMonth = new Intl.DateTimeFormat(undefined, { month: 'long' });
const hello = (h) => (h < 5 ? 'Good night' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening');
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

function clock(now = new Date()) {
  const parts = fmtTime.formatToParts(now);
  const get = (type) => parts.find((p) => p.type === type)?.value || '';
  const mins = now.getHours() * 60 + now.getMinutes();
  return { hm: `${get('hour')}:${get('minute')}`, ap: get('dayPeriod'), part: mins / 1440, left: `${Math.floor((1440 - mins) / 60)}h ${(1440 - mins) % 60}m left today` };
}

export default {
  title: () => 'Dashboard',

  render() {
    const now = new Date();
    const today = dateKey(now);
    const s = state.settings;
    const c = clock(now);

    const due = dueTasks(today);
    const late = due.filter((t) => t.due < today).length;
    const finished = state.tasks.filter((t) => doneOn(t, today));
    const total = due.length + finished.length;
    // With nothing due, show what could be picked up next instead of an empty box.
    const next = due.length ? [] : sortTasks(state.tasks.filter((t) => !t.done && !t.due)).sort((a, b) => b.prio - a.prio).slice(0, 5);
    const shown = [...due, ...next, ...finished];

    const food = nutrition(today);
    const left = s.calGoal - food.kcal;
    const habits = state.habits.length;
    const ticked = habitsDoneCount(today);
    const w = weightNow();
    const cash = monthMoney();
    const budget = s.budget || 0;
    const clips = clipsData() ? summarise(clipsData(), { days: 7 }) : null;

    const said = [
      due.length ? `<b>${plural(due.length, 'task')}</b> to do${late ? `, ${late} overdue` : ''}` : total ? 'every task is done' : 'nothing is due',
      habits ? (ticked === habits ? 'all habits ticked' : `<b>${plural(habits - ticked, 'habit')}</b> to go`) : '',
    ].filter(Boolean).join(' · ');

    return `
      <div class="today">
        <div><h2>${esc(fmtDate.format(now))}</h2><p>${hello(now.getHours())}${state.profile.name ? `, ${esc(state.profile.name)}` : ''}. ${said[0] === '<' ? said : said[0].toUpperCase() + said.slice(1)}.</p></div>
        <div class="clock" aria-label="Current time">
          <div class="clock-t"><span id="clock-hm">${c.hm}</span><small id="clock-ap">${c.ap}</small></div>
          <div class="meter" title="How much of today has passed"><i id="clock-bar" style="transform:scaleX(${c.part.toFixed(4)})"></i></div>
          <p id="clock-left">${c.left}</p>
        </div>
      </div>

      <div class="capture">
        <form class="add box" data-form="task-quick" data-due="${today}">
          ${icon('plus')}<input name="title" placeholder="Add a task for today, then press Enter" aria-label="Add a task for today" enterkeyhint="done" autocomplete="off"><kbd>↵</kbd>
        </form>
        <button class="btn" data-action="food-new">${icon('food')}<span>Log food</span></button>
        <button class="btn" data-action="weight-new">${icon('trend')}<span>Log weight</span></button>
        <button class="btn" data-action="note-new">${icon('note')}<span>New note</span></button>
      </div>

      <div class="strip">
        ${cell({ href: '#/tasks', k: 'Tasks today', ic: 'right', v: `${finished.length}<small> / ${total} done</small>`, n: due.length ? `${due.length} left${late ? ` · ${late} overdue` : ''}` : total ? 'all done' : 'nothing due', bar: total ? finished.length / total : 0 })}
        ${cell({ href: '#/nutrition', k: left < 0 ? 'Calories over' : 'Calories left', ic: 'right', v: `<span class="${left < 0 ? 'bad' : ''}">${num(Math.abs(left))}</span>`, n: `${num(food.kcal)} eaten of ${num(s.calGoal)}`, bar: s.calGoal ? food.kcal / s.calGoal : 0, over: left < 0 })}
        ${cell({ href: '#/habits', k: 'Habits today', ic: 'right', v: `${ticked}<small> / ${habits} done</small>`, n: habits ? (ticked === habits ? 'all done' : `${habits - ticked} to go`) : 'none set up', bar: habits ? ticked / habits : 0 })}
        ${cell({ action: 'weight-new', k: 'Weight', ic: 'plus', v: w ? `${w.value}<small> ${w.unit}</small>` : '–', n: w ? w.note : 'press to log', bar: null })}
      </div>

      <div class="cols side">
        <div class="stack">
          ${panel(due.length || !next.length ? 'Due today' : 'Nothing due · up next', `<a class="link" href="#/tasks">All tasks${icon('right')}</a>`,
            shown.slice(0, 9).map((t) => taskRow(t)).join('') + (shown.length > 9 ? `<a class="more" href="#/tasks">${shown.length - 9} more</a>` : '')
            || empty('tasks', 'A clear day', 'Type a task in the box above and press Enter.'))}
          ${weightPanel({ height: 120 })}
        </div>
        <div class="stack">
          ${panel('Habits', `<a class="link" href="#/habits">${ticked} of ${habits}${icon('right')}</a>`,
            state.habits.map((h) => { const on = habitDone(h.id, today); const st = streak(h.id); return `<button class="r ${on ? 'done' : ''}" data-key="hab-${h.id}" data-action="habit-toggle" data-id="${h.id}" data-date="${today}" aria-pressed="${on}">
              <span class="check" aria-pressed="${on}">${TICK}</span><span class="r-t">${esc(h.name)}</span><span class="r-m fig">${st ? `${st}d` : ''}</span></button>`; }).join('')
            || `<p class="none">No habits yet. <a class="link u" href="#/habits">Set one up</a></p>`)}
          ${panel('Food today', `<a class="link" href="#/nutrition">${num(food.kcal)} kcal${icon('right')}</a>`, `<div class="pb">${macroLines(food)}</div>`)}
          ${panel(`Money · ${esc(fmtMonth.format(now))}`, `<a class="link" href="#/finances">Finances${icon('right')}</a>`, `
            <a class="r" href="#/finances"><span class="r-t">Spent</span><b>${money(cash.out)}</b></a>
            <a class="r" href="#/finances"><span class="r-t">Income</span><b>${money(cash.inc)}</b></a>
            <a class="r" href="#/finances"><span class="r-t">${cash.net < 0 ? 'Overspent' : 'Saved'}</span><b class="${cash.net < 0 ? 'bad' : ''}">${money(Math.abs(cash.net))}</b></a>
            ${budget ? `<div class="pb"><div class="line"><div class="line-t"><span>Budget</span><span class="fig ${cash.out > budget ? 'bad' : ''}">${cash.out > budget ? `${money(cash.out - budget)} over` : `${money(budget - cash.out)} left`}</span></div>${meter(cash.out / budget, cash.out > budget)}</div></div>` : ''}`)}
          ${panel('Work', `<a class="link" href="#/business">Businesses${icon('right')}</a>`,
            state.businesses.map((b) => { const t = totals(b.id); const open = state.tasks.filter((x) => x.area === b.id && !x.done).length; return `<a class="r" href="#/business/${b.id}" data-key="biz-${b.id}">
              <span class="mark">${esc(b.name.trim()[0]?.toUpperCase() || '?')}</span><span class="r-t">${esc(b.name)}</span><span class="r-m">${open ? `${open} open` : ''}</span><b class="${t.net < 0 ? 'bad' : ''}">${money(t.net)}</b></a>`; }).join('')
            + (clips ? `<a class="r" href="#/clips"><span class="mark">${icon('play')}</span><span class="r-t">Clips, 7 days</span>${clips.broken.length ? `<span class="tag bad bad">${clips.broken.length} failing</span>` : `<span class="r-m">${clips.total.clips} posted</span>`}<b>${compact(clips.total.views)} views</b></a>` : '')
            || `<p class="none">Nothing yet. <a class="link u" href="#/business">Add a business</a></p>`)}
        </div>
      </div>`;
  },

  /** Called every second while the dashboard is on screen. */
  tick() {
    const el = $('#clock-hm');
    if (!el) return;
    const c = clock();
    if (el.textContent === c.hm) return;
    el.textContent = c.hm;
    $('#clock-ap').textContent = c.ap;
    $('#clock-left').textContent = c.left;
    $('#clock-bar').style.transform = `scaleX(${c.part.toFixed(4)})`;
  },
};
