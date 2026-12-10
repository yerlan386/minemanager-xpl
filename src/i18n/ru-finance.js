// Russian text for the Finance cash book and the CF Zimb cash-flow statement (Dec 2026).
export const financeExact = {
  // tabs and titles
  'Cash book': 'Кассовая книга', 'Cash flow (CF Zimb)': 'Движение денежных средств (CF Zimb)',
  'New cash book line': 'Новая строка кассовой книги', 'Edit line': 'Изменить строку', 'Delete this line?': 'Удалить эту строку?',
  'Paste lines from the spreadsheet': 'Вставить строки из таблицы', 'Paste from spreadsheet': 'Вставить из таблицы', 'Add line': 'Добавить строку',
  // sheets
  'Employee cash': 'Наличные сотрудников', Bank: 'Банк', 'Cash in': 'Поступления', 'All lines': 'Все строки',
  'Expenses EMPL': 'Expenses EMPL', 'Expenses Bank': 'Expenses Bank',
  'Employee cash (Expenses EMPL)': 'Наличные сотрудников (Expenses EMPL)', 'Bank (Expenses Bank)': 'Банк (Expenses Bank)', 'Cash in (Cash in)': 'Поступления (Cash in)',
  // filters and columns
  'Cash holder': 'Подотчётное лицо', Everyone: 'Все', Search: 'Поиск', 'Description, notes, item…': 'Описание, заметки, статья…',
  Sheet: 'Лист', Holder: 'Держатель', Description: 'Описание', 'Budget item': 'Статья бюджета', 'Cash out': 'Расход', Balance: 'Остаток',
  'Receipt': 'Чек', Notes: 'Примечания', Unassigned: 'Не указан', 'Opening balance': 'Входящий остаток', Correction: 'Исправление',
  'Delete line': 'Удалить строку',
  'No lines for this month': 'Нет строк за этот месяц',
  'Add a line, or paste lines copied from the Expenses EMPL, Expenses Bank or Cash in sheet.': 'Добавьте строку или вставьте строки, скопированные с листа Expenses EMPL, Expenses Bank или Cash in.',
  'The chart of accounts is not set up yet': 'План счетов ещё не настроен', 'Run supabase/finance_cashbook.sql in Supabase first.': 'Сначала выполните supabase/finance_cashbook.sql в Supabase.',
  // form
  Date: 'Дата', 'Received by': 'Получил', 'Employee (cash holder)': 'Сотрудник (держатель наличных)', 'Description – what was paid for?': 'Описание – за что заплатили?',
  Project: 'Проект', 'Budget item (CF Zimb line)': 'Статья бюджета (строка CF Zimb)', 'Pick the budget item': 'Выберите статью бюджета',
  Direction: 'Направление', 'Cash out / expense': 'Расход', 'Amount (USD)': 'Сумма (USD)', 'Receipt?': 'Есть чек?', Yes: 'Да', No: 'Нет',
  Sender: 'Отправитель', 'Wallet fee': 'Комиссия кошелька', 'Transfer fee': 'Комиссия за перевод',
  'For the record only: book the fee itself as Banking services.': 'Только для сведения: саму комиссию проведите как Банковские услуги.',
  'Payment purpose (RU)': 'Назначение платежа (RU)', 'Detail category (RU)': 'Детальная категория (RU)', 'Used in the monthly analysis, e.g. Топливо': 'Для месячной аналитики, напр. Топливо',
  Question: 'Вопрос', 'Correcting entry (allowed in a closed month; may reverse a line)': 'Исправительная запись (допускается в закрытом месяце; может сторнировать строку)',
  'Save line': 'Сохранить строку', 'Save changes': 'Сохранить изменения', Cancel: 'Отмена', Delete: 'Удалить',
  'Date is required.': 'Укажите дату.', 'Pick the budget item.': 'Выберите статью бюджета.', 'Say what the money was for.': 'Укажите, за что деньги.',
  'Amount must be more than zero.': 'Сумма должна быть больше нуля.', 'Who holds or spent the cash?': 'Кто держит или потратил наличные?',
  'Line saved.': 'Строка сохранена.', 'Line updated.': 'Строка обновлена.', 'Line deleted.': 'Строка удалена.',
  'The cash book needs a connection. Nothing was saved; try again when online.': 'Кассовой книге нужна связь. Ничего не сохранено; попробуйте снова, когда будет интернет.',
  // paste
  'In Excel select the lines (with the header row if you can) on the Expenses EMPL, Expenses Bank or Cash in sheet, copy, and paste here.':
    'В Excel выделите строки (по возможности с заголовком) на листе Expenses EMPL, Expenses Bank или Cash in, скопируйте и вставьте сюда.',
  'Without a header row, start the selection at the Date column (Month column on Expenses Bank). Budget items must match the CF Zimb lines. Lines already in the cash book are skipped.':
    'Без заголовка начинайте выделение со столбца Date (на Expenses Bank – со столбца Month). Статьи бюджета должны совпадать со строками CF Zimb. Строки, уже внесённые в кассовую книгу, пропускаются.',
  'Employee (when not in the lines)': 'Сотрудник (если нет в строках)', 'Project (when not in the lines)': 'Проект (если нет в строках)',
  'Skip shareholder money (it comes from the Cash in sheet)': 'Пропустить деньги акционеров (они берутся с листа Cash in)',
  'Paste here (Ctrl+V)': 'Вставьте сюда (Ctrl+V)', 'Check lines': 'Проверить строки', Back: 'Назад', 'Saving…': 'Сохранение…',
  'give cash in or cash out (one of them)': 'укажите приход или расход (что-то одно)', 'amount not understood': 'сумма не распознана',
  // CF Zimb
  'From month': 'С месяца', 'To month': 'По месяц', 'Show Cash and Bank columns': 'Показать столбцы Касса и Банк', 'Hide empty lines': 'Скрыть пустые строки',
  'Cash flow · Celestium Corporate (Zimbabwe). Added up from the cash book: Cash = money held by employees (Expenses EMPL and Cash in), Bank = Expenses Bank. Click a line to see its transactions.':
    'Отчёт о движении денежных средств · Celestium Corporate (Zimbabwe). Собран из кассовой книги: Касса = деньги у сотрудников (Expenses EMPL и Cash in), Банк = Expenses Bank. Нажмите на строку, чтобы увидеть операции.',
  'Title of articles': 'Наименование статей', Cash: 'Касса', Total: 'Итого',
  'Total Outflow/Inflow': 'Итого Отток/Приток', 'Opening Balance': 'Остаток на начало', 'Closing Balance': 'Остаток на конец', 'Checks (should be 0)': 'Проверка (должно быть 0)',
  'No cash book lines yet': 'В кассовой книге пока нет строк', 'The statement fills in from the lines in the Cash book.': 'Отчёт заполняется из строк кассовой книги.',
  'No lines': 'Нет строк', 'Nothing was booked to this line in these months.': 'По этой строке за эти месяцы ничего не проведено.',
}

export const financeTemplates = [
  ['Opening {} · in {} · out {}', 'Начало {} · приход {} · расход {}'],
  ['{} lines ready · cash in {} · cash out {} · months {}', 'Готово строк: {} · приход {} · расход {} · месяцы {}'],
  ['{} of them are already in the cash book and will be skipped.', 'Из них {} уже есть в кассовой книге и будут пропущены.'],
  ['{} skipped: shareholder money is entered from the Cash in sheet.', 'Пропущено {}: деньги акционеров вносятся с листа Cash in.'],
  ['{} lines cannot be read and will not be saved:', 'Не удалось прочитать строк: {}, они не будут сохранены:'],
  ['Save {} new lines', 'Сохранить новые строки: {}'],
  ['{} lines added.', 'Добавлено строк: {}.'],
  ['{} lines', 'Строк: {}'],
  ['Line {}: {}', 'Строка {}: {}'],
  ['date "{}" not understood', 'дата «{}» не распознана'],
  ['budget item "{}" is not in the chart of accounts', 'статьи «{}» нет в плане счетов'],
  ['{} · Cash', '{} · Касса'], ['{} · Bank', '{} · Банк'], ['{} · Total', '{} · Итого'],
  ['Total {} – {}', 'Итого {} – {}'],
  ['Total {}', 'Итого {}'],
]
