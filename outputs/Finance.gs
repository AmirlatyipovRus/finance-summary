const MONTHS = ['Январь','Февраль','Март','Апрель','Май','Июнь','Июль','Август','Сентябрь','Октябрь','Ноябрь','Декабрь'];
const RULES = {
  expense: {
    'Продукты': ['пятерочка','5ка','магнит','перекресток','вкусвилл','дикси','лента','ашан','самокат доставка'],
    'Маркетплейсы': ['озон','ozon','wildberries','вб','вайлдберриз','яндекс маркет'],
    'Кафе, рестораны, доставка': ['кафе','ресторан','яндекс еда','деливери','додо','бургер кинг','вкусно и точка'],
    'Кофе': ['кофе','кофейня','кофе с собой'],
    'Метро, самокаты, карш': ['метро','самокат','каршеринг','электросамокат'],
    'Машина': ['азс','бензин','парковка','автомойка'],
    'Пёс': ['пес','корм','зоомагазин','ветклиника'],
    'Аптека': ['аптека','лекарства'],
    'Хоз. товары': ['бытовая химия','хозтовары'],
  },
  income: {'Кэшбэк и проценты': ['кэшбэк','кешбэк','кэшбек','кешбек','проценты','проценты по вкладу']},
};

function setup() {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  if (!book) throw new Error('Откройте Apps Script из таблицы «Финансы».');
  const properties = PropertiesService.getScriptProperties();
  properties.setProperty('FINANCE_SHEET', book.getId());
  if (!properties.getProperty('FINANCE_KEY')) {
    properties.setProperty('FINANCE_KEY', Utilities.getUuid() + Utilities.getUuid());
  }
  console.log('Ключ для Apple «Команд»: ' + properties.getProperty('FINANCE_KEY'));
}

function normalize(text) {
  return String(text).toLowerCase().replace(/ё/g, 'е').replace(/[^а-яa-z0-9]+/g, ' ').trim();
}

function parseOperation(raw) {
  const input = String(raw || '').trim();
  const income = /^(?:приход|доход)(?:\s*:\s*|\s+)|^\+\s*/i;
  const expense = /^(?:трата|расход)(?:\s*:\s*|\s+)/i;
  const kind = income.test(input) ? 'income' : 'expense';
  const match = input.replace(income, '').replace(expense, '')
    .match(/^(.+?),\s*(\d[\d \u00a0\u202f]*(?:[.,]\d{1,2})?)\s*(?:₽|руб\.?)?$/i);
  if (!match || input.length > 250) throw new Error('Введите «Пятёрочка, 500» или «+ Авито, 1200».');
  const amount = Number(match[2].replace(/\s/g, '').replace(',', '.'));
  const label = normalize(match[1]);
  if (!label || !Number.isFinite(amount) || amount <= 0 || amount > 1000000000) {
    throw new Error('Проверьте название и сумму. Сумма должна быть больше нуля.');
  }
  return {kind, label, amount};
}

function categoryIndex(categories, operation) {
  const {kind, label} = operation;
  const normalized = categories.map(normalize);
  const direct = normalized.indexOf(label);
  if (direct >= 0) return direct;

  let best = {index: -1, length: 0};
  for (const [category, aliases] of Object.entries(RULES[kind])) {
    const row = normalized.indexOf(normalize(category));
    if (row < 0) continue;
    for (const alias of aliases) {
      const token = normalize(alias);
      if (token.length > best.length && (' ' + label + ' ').includes(' ' + token + ' ')) {
        best = {index: row, length: token.length};
      }
    }
  }
  if (best.index >= 0) return best.index;
  return -1;
}

function bareMonthYear(month) {
  return month >= 9 && month <= 12 ? 2026 : null;
}

function findMonthSheet(book, year, month) {
  const name = MONTHS[month - 1];
  return book.getSheetByName(name + ' ' + year) || (year === bareMonthYear(month) && book.getSheetByName(name));
}

function monthSheet(book, year, month) {
  const name = MONTHS[month - 1];
  const title = name + ' ' + year;
  const sheet = findMonthSheet(book, year, month);
  if (sheet) return sheet;

  const template = book.getSheetByName('Ноябрь');
  if (!template) throw new Error('Не найден шаблон «Ноябрь».');
  const copy = template.copyTo(book);
  try {
    copy.setName(title);
    copy.getRange('A1').setValue('УЧЁТ ЛИЧНЫХ ФИНАНСОВ — МЕСЯЦ: ' + title);
    copy.getRangeList(['E8:AI11','E16:AI43']).clearContent();
    const previousMonth = month === 1 ? 12 : month - 1;
    const previousYear = month === 1 ? year - 1 : year;
    const previous = findMonthSheet(book, previousYear, previousMonth);
    if (previous) copy.getRange('B3').setFormula("='" + previous.getName().replace(/'/g, "''") + "'!B4");
    else copy.getRange('B3').clearContent();
    return copy;
  } catch (error) {
    book.deleteSheet(copy);
    throw error;
  }
}

function sameKey(first, second) {
  if (typeof first !== 'string' || !second || first.length !== second.length) return false;
  let difference = 0;
  for (let i = 0; i < first.length; i++) difference |= first.charCodeAt(i) ^ second.charCodeAt(i);
  return difference === 0;
}

function doPost(event) {
  let message = 'Не удалось записать операцию. Проверьте таблицу перед повтором.';
  let lock;
  try {
    let params;
    try { params = JSON.parse(event.postData.contents); }
    catch (error) { return reply('Неверный формат запроса.'); }
    if (!params || typeof params !== 'object') return reply('Неверный формат запроса.');
    const properties = PropertiesService.getScriptProperties();
    if (params.action === 'summary') return financeSummary(params, properties);
    if (!sameKey(params.key, properties.getProperty('FINANCE_KEY'))) return reply('Неверный ключ команды.');

    let operation;
    try { operation = parseOperation(params.operation); }
    catch (error) { return reply(error.message); }

    lock = LockService.getScriptLock();
    if (!lock.tryLock(10000)) return reply('Таблица занята. Повторите ввод.');
    const book = SpreadsheetApp.openById(properties.getProperty('FINANCE_SHEET'));
    const [year, month, day] = Utilities.formatDate(new Date(), 'Europe/Moscow', 'yyyy-MM-dd').split('-').map(Number);
    const sheet = monthSheet(book, year, month);
    const labels = sheet.getRange(1, 1, 100, 1).getValues().flat();
    const isIncome = operation.kind === 'income';
    const start = (isIncome ? labels.indexOf('Статья дохода') : labels.indexOf('Статья расхода')) + 1;
    const end = isIncome ? labels.indexOf('ИТОГО ДОХОДЫ') : labels.indexOf('ИТОГО РАСХОДЫ');
    if (start < 1 || end <= start) return reply('Проверьте заголовки на листе «' + sheet.getName() + '».');
    const categories = labels.slice(start, end);
    const memoryKey = 'CATEGORY_' + operation.kind + '_' + Utilities.base64EncodeWebSafe(
      Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, operation.label, Utilities.Charset.UTF_8));
    const normalized = categories.map(normalize);
    const remembered = properties.getProperty(memoryKey);
    const selected = typeof params.category === 'string' ? normalize(params.category) : '';
    let index = selected ? normalized.indexOf(selected) : remembered ? normalized.indexOf(normalize(remembered)) : -1;
    if (!selected && index < 0) index = categoryIndex(categories, operation);
    if (index < 0) {
      return reply('Укажите категорию из списка:\n' + categories.filter(Boolean).join(' · '));
    }

    const header = sheet.getRange(start, 5, 1, 31).getValues()[0];
    const dayColumn = header.findIndex(value => Number(value) === day);
    if (dayColumn < 0) return reply('В листе «' + sheet.getName() + '» нет колонки для дня ' + day + '.');

    const target = sheet.getRange(start + index + 1, dayColumn + 5);
    const oldValue = target.getValue();
    if (oldValue !== '' && typeof oldValue !== 'number') return reply('Проверьте ячейку ' + target.getA1Notation() + ' на листе «' + sheet.getName() + '».');
    const oldFormula = target.getFormula();
    if (oldFormula) target.setFormula('=(' + oldFormula.slice(1) + ')+' + operation.amount);
    else target.setValue(Math.round(((oldValue || 0) + operation.amount) * 100) / 100);
    SpreadsheetApp.flush();
    message = 'Записано: ' + categories[index] + ' · ' + String(operation.amount).replace('.', ',') + ' ₽ · ' + Utilities.formatDate(new Date(), 'Europe/Moscow', 'dd.MM.yyyy');
    if (selected && remembered !== categories[index]) {
      try { properties.setProperty(memoryKey, categories[index]); }
      catch (error) { message += '. Категорию не удалось запомнить.'; }
    }
  } catch (error) {
    console.error(error.message);
  } finally {
    if (lock && lock.hasLock()) lock.releaseLock();
  }
  return reply(message);
}

function reply(message) {
  return ContentService.createTextOutput(message).setMimeType(ContentService.MimeType.TEXT);
}

function financeSummary(params, properties) {
  const writeKey = properties.getProperty('FINANCE_KEY');
  if (!writeKey || !sameKey(params.readKey, summaryKey(writeKey))) {
    return jsonReply({ok:false, code:'unauthorized', message:'Проверь личный ключ и попробуй снова.'});
  }
  try {
    const book = SpreadsheetApp.openById(properties.getProperty('FINANCE_SHEET'));
    return jsonReply(buildSummary(book, params.month, new Date()));
  } catch (error) {
    console.error(error.message);
    return jsonReply({ok:false, message:'Не удалось собрать сводку из таблицы.'});
  }
}

function summaryKey(writeKey) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,'finance-summary-v1:' + writeKey,Utilities.Charset.UTF_8)
    .map(byte => (byte & 255).toString(16).padStart(2,'0')).join('');
}

function jsonReply(value) {
  return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON);
}

function buildSummary(book, requested, now) {
  const date = Utilities.formatDate(now,'Europe/Moscow','yyyy-MM-dd');
  const current = date.slice(0,7);
  const recent = new Date(Date.parse(date) - 6 * 86400000).toISOString().slice(0,10);
  const byMonth = new Map();
  for (const sheet of book.getSheets()) {
    const match = sheet.getName().match(/^([А-Яа-яЁё]+)(?: (\d{4}))?$/);
    if (!match) continue;
    const month = MONTHS.indexOf(match[1]) + 1;
    const year = match[2] ? Number(match[2]) : bareMonthYear(month);
    if (!month || !year) continue;
    const id = year + '-' + String(month).padStart(2,'0');
    if (!byMonth.has(id) || match[2]) byMonth.set(id,{id,label:MONTHS[month-1] + ' ' + year,sheet});
  }
  const available = [...byMonth.values()].sort((a,b) => b.id.localeCompare(a.id));
  const selected = byMonth.get(requested) || byMonth.get(current) || available[0];
  if (!selected) return {ok:false,message:'В таблице пока нет листов за месяц.'};
  const rows = new Map();
  function read(month) {
    if (!rows.has(month.id)) rows.set(month.id,readSummaryMonth(month.sheet,month.id));
    return rows.get(month.id);
  }
  const chosen = read(selected);
  const today = {income:0,expense:0};
  const week = {income:0,expense:0};
  for (const month of available) {
    if (month.id < recent.slice(0,7) || month.id > current) continue;
    const data = read(month);
    for (const [day, amounts] of Object.entries(data.daily)) {
      if (day === date) Object.assign(today,amounts);
      if (day >= recent && day <= date) {
        week.income += amounts.income;
        week.expense += amounts.expense;
      }
    }
  }
  return {
    ok:true, month:selected.id, months:available.map(({id,label}) => ({id,label})),
    balance:chosen.balance, income:chosen.income, expense:chosen.expense, savings:chosen.savings,
    monthly:{income:chosen.income,expense:chosen.expense}, today, week,
    incomes:chosen.incomes, expenses:chosen.expenses
  };
}

function readSummaryMonth(sheet,id) {
  const values = sheet.getRange(1,1,Math.min(sheet.getLastRow(),150),35).getValues();
  const amount = value => typeof value === 'number' && Number.isFinite(value) ? value : 0;
  const labels = values.map(row => row[0]);
  const daily = {};
  const [year, month] = id.split('-').map(Number);
  const last = new Date(Date.UTC(year,month,0)).getUTCDate();
  for (let day=1;day<=last;day++) daily[id + '-' + String(day).padStart(2,'0')] = {income:0,expense:0};
  function block(header,total,kind) {
    const start = labels.indexOf(header);
    const end = labels.indexOf(total);
    if (start < 0 || end <= start) throw new Error('Invalid month layout.');
    values[start].slice(4).forEach((value,index) => {
      const row = daily[id + '-' + String(value).padStart(2,'0')];
      if (row) row[kind] = amount(values[end][index+4]);
    });
    const entries = values.slice(start+1,end).filter(row => typeof row[0] === 'string' && row[0].trim()).map(row => ({label:row[0].trim(),amount:amount(row[2])}));
    return {total:amount(values[end][2]), entries:entries.filter(item => item.amount !== 0).sort((a,b) => Math.abs(b.amount)-Math.abs(a.amount))};
  }
  const income = block('Статья дохода','ИТОГО ДОХОДЫ','income');
  const expense = block('Статья расхода','ИТОГО РАСХОДЫ','expense');
  return {
    balance:amount(values[3][1]), daily, income:income.total, expense:expense.total,
    savings:expense.entries.find(item => normalize(item.label) === 'копилка')?.amount || 0,
    incomes:income.entries, expenses:expense.entries
  };
}
