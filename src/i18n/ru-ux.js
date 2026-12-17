// Russian text for the Dec 2026 portal clean-up: phone "More" menu, quick dates, list totals,
// day subtotals, sorting, delete boxes, not-logged tiles and the Dashboard finance panel.
export const uxExact = {
  'Not logged yet today': 'Сегодня ещё не внесено', 'Today, from the cash book': 'На сегодня, по кассовой книге',
  'Last month': 'Прошлый месяц', 'Last 30 days': 'Последние 30 дней', 'Quick dates': 'Быстрый выбор дат',
  'Totals for these dates': 'Итоги за эти даты', 'Tipper shifts': 'Смены самосвалов', 'Day total': 'Итого за день',
  'Sort by this column': 'Сортировать по этому столбцу', 'Delete this washing entry?': 'Удалить эту запись промывки?',
  'Delete this earthmoving entry?': 'Удалить эту запись земляных работ?', 'Delete this plan item?': 'Удалить этот пункт плана?',
  'This cannot be undone.': 'Это нельзя отменить.', 'Paid by the mine': 'Оплачено рудником', 'Paid by contractors': 'Оплачено подрядчиками',
  'No fuellings in these dates': 'Нет заправок за эти даты', Net: 'Сальдо', 'Balance at the end': 'Остаток на конец',
  More: 'Ещё', 'More sections': 'Другие разделы',
  'Incidents, toolbox talks, first aid and PPE issued, newest first.': 'Инциденты, инструктажи, первая помощь и выдача СИЗ, сначала новые.',
  'Could not save. Check your signal and try again.': 'Не удалось сохранить. Проверьте связь и попробуйте снова.',
  'Cost for the day = day hours × day rate + night hours × night rate + shifts × shift rate. Owned machines show "Owned" and cost nothing here; their use and fuel are still recorded. Grey rows are the total for each day.':
    'Стоимость за день = дневные часы × дневная ставка + ночные часы × ночная ставка + смены × ставка за смену. Собственная техника отмечена «Собственная» и здесь ничего не стоит; её работа и топливо всё равно учитываются. Серые строки — итог за каждый день.',
}
export const uxTemplates = [
  ['Finance · {} so far', 'Финансы · {} на сегодня'],
  ['{} is not closed yet, so these figures can still change.', '{} ещё не закрыт, поэтому цифры могут измениться.'],
  ['Last closed month, {}: received {}, spent {}, cash on hand at month end {}.', 'Последний закрытый месяц, {}: поступило {}, израсходовано {}, наличные на конец месяца {}.'],
  ['Day {} h · night {} h', 'День {} ч · ночь {} ч'],
  ['{} days · {} machines', 'Дней: {} · машин: {}'],
  ['{} fuellings', 'Заправок: {}'],
  ['Opening {}', 'Начальный остаток {}'],
]
