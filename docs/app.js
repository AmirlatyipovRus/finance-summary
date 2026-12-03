const endpoint = 'https://script.google.com/macros/s/AKfycbz5FrERK1ktBiCyZD8atwTg-MXQckvepkcTztvVtttFZ8b03Zqk5J8RjwT5j8i3A6qQ/exec';
const $ = id => document.getElementById(id);
const money = new Intl.NumberFormat('ru-RU', {style:'currency', currency:'RUB', maximumFractionDigits:2});
const fmt = value => money.format(value);
const colors = ['#7754cd','#e484a2','#df9a35','#4e9d8b','#677ec2','#a47493'];
const shortcutKey = new URLSearchParams(location.hash.slice(1)).get('access');
if (shortcutKey !== null) history.replaceState(null, '', location.pathname + location.search);
let readKey = /^[a-f0-9]{64}$/i.test(shortcutKey || '')
  ? shortcutKey.toLowerCase()
  : sessionStorage.getItem('finance-summary-key') || '';
let requestNumber = 0;
const theme = localStorage.getItem('finance-summary-theme');
if (theme) document.documentElement.dataset.theme = theme;

async function deriveKey(key) {
  const bytes = new TextEncoder().encode('finance-summary-v1:' + key.trim());
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return [...digest].map(value => value.toString(16).padStart(2,'0')).join('');
}

function element(tag, value, className) {
  const result = document.createElement(tag);
  if (value) result.textContent = value;
  if (className) result.className = className;
  return result;
}

function renderList(id, entries, total, income) {
  const list = $(id);
  list.replaceChildren();
  if (!entries.length) list.append(element('p','За этот месяц записей нет.','empty'));
  for (const [index, item] of entries.entries()) {
    const row = element('div','','entry');
    const label = element('div','','entry-label');
    label.append(element('span',item.label),element('b',fmt(item.amount)));
    const track = element('div','','track');
    const fill = element('span');
    fill.style.width = Math.min(100,Math.max(1,Math.abs(item.amount) / (Math.abs(total) || 1) * 100)) + '%';
    fill.style.setProperty('--bar', income ? 'var(--good)' : colors[index % colors.length]);
    track.append(fill);
    row.append(label,track);
    list.append(row);
  }
}

function render(data) {
  $('months').replaceChildren(...data.months.map(month => new Option(month.label, month.id, false, month.id === data.month)));
  $('balance').textContent = fmt(data.balance);
  $('with-savings').textContent = fmt(data.balance + data.savings);
  $('saved').textContent = fmt(data.savings);
  $('rate').textContent = data.income > 0 ? new Intl.NumberFormat('ru-RU',{style:'percent',maximumFractionDigits:1}).format(data.savings / data.income) + ' от дохода' : '';
  $('expense').textContent = fmt(data.expense);
  const expensePositive = data.expenses.filter(item => item.amount > 0);
  const top = expensePositive.slice(0,5).map(item => item.amount);
  const regularExpenseTotal = expensePositive.reduce((sum,item) => sum + item.amount, 0);
  const remainder = regularExpenseTotal - top.reduce((sum,amount) => sum + amount, 0);
  if (remainder > .001) top.push(remainder);
  let stop = 0;
  const segments = top.map((amount,index) => {
    const start = stop;
    stop += amount / regularExpenseTotal * 100;
    return colors[index] + ' ' + start + '% ' + stop + '%';
  });
  $('ring').style.setProperty('--chart', segments.length ? 'conic-gradient(' + segments.join(',') + ')' : 'var(--line)');
  $('windows').replaceChildren(...[['Сегодня','today'],['7 дней','week'],['За месяц','monthly']].map(([label,key]) => {
    const block = element('div','','window');
    block.append(element('h2',label),element('b','+' + fmt(data[key].income),'positive'),element('b','−' + fmt(data[key].expense),'negative'));
    return block;
  }));
  renderList('income-list',data.incomes,data.income,true);
  renderList('expense-list',data.expenses,data.expense,false);
}

async function load(month = '') {
  const stamp = ++requestNumber;
  $('status').textContent = 'Загружаю сводку…';
  $('months').disabled = true;
  try {
    const response = await fetch(endpoint,{method:'POST',credentials:'omit',cache:'no-store',body:JSON.stringify({action:'summary',readKey,month})});
    if (!response.ok) throw new Error('Сводка временно недоступна. Попробуй ещё раз.');
    const text = await response.text();
    let data;
    try { data = JSON.parse(text); }
    catch { throw new Error('Сервис сводки пока недоступен.'); }
    if (!data.ok) {
      if (data.code === 'unauthorized') {
        sessionStorage.removeItem('finance-summary-key');
        readKey = '';
        $('summary').hidden = true;
        $('login').hidden = false;
      }
      throw new Error(data.message);
    }
    if (stamp !== requestNumber) return;
    sessionStorage.setItem('finance-summary-key',readKey);
    render(data);
    $('login').hidden = true;
    $('summary').hidden = false;
    $('status').textContent = '';
  } catch (error) {
    if (stamp === requestNumber) $('status').textContent = error.message || 'Ошибка соединения.';
  } finally {
    if (stamp === requestNumber) $('months').disabled = false;
  }
}
$('unlock').addEventListener('submit',async event => {
  event.preventDefault();
  readKey = await deriveKey($('key').value);
  $('key').value = '';
  await load();
});
$('months').addEventListener('change',event => load(event.target.value));
$('lock').addEventListener('click',() => {
  ++requestNumber;
  sessionStorage.removeItem('finance-summary-key');
  readKey = '';
  location.reload();
});
$('theme').addEventListener('click',() => {
  const current = document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme:dark)').matches ? 'dark' : 'light');
  const next = current === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  localStorage.setItem('finance-summary-theme',next);
});
if (readKey) load();
