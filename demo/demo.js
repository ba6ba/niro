const values = {
  week: {
    visits: '8,420', delta: '↑ 12.4%', overview: '4,120', projects: '2,840', settings: '1,460',
    bars: [43, 59, 52, 74, 67, 82, 96], days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
  },
  month: {
    visits: '31,260', delta: '↑ 8.8%', overview: '15,640', projects: '10,480', settings: '5,140',
    bars: [57, 51, 68, 64, 80, 71, 94], days: ['1st', '5th', '9th', '13th', '17th', '21st', '25th']
  }
};
const buttons = [...document.querySelectorAll('[data-range]')];
const bars = document.querySelector('.bars');
const days = document.querySelector('.days');
for (let i = 0; i < 7; i++) {
  const bar = document.createElement('span');
  bar.className = 'bar';
  bars.append(bar);
  days.append(document.createElement('span'));
}
function show(range) {
  const data = values[range];
  for (const id of ['visits', 'delta', 'overview', 'projects', 'settings']) document.getElementById(id).textContent = data[id];
  for (const [i, bar] of [...bars.children].entries()) {
    bar.style.setProperty('--height', data.bars[i] + '%');
    days.children[i].textContent = data.days[i];
  }
  bars.setAttribute('aria-label', range === 'week' ? 'Visits by weekday' : 'Visits over 30 days');
  for (const button of buttons) button.setAttribute('aria-pressed', String(button.dataset.range === range));
}
for (const button of buttons) button.onclick = () => show(button.dataset.range);
show('week');
