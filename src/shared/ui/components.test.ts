// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';
import { renderBarChart } from './bar-chart';
import { renderCollapsibleSection } from './collapsible-section';
import { bindDialogClose, renderDialog, showMessageDialog, showTemporaryDialog } from './dialog';
import { renderFormField } from './form-field';
import { renderInput } from './input';
import { renderEmptyState, renderStatusMessage } from './status-message';

const label = '<b>Текст</b> & "кавычки"';

afterEach(() => {
  document.body.replaceChildren();
});

it('связывает подпись, поле и подсказку и выводит текст без интерпретации HTML', () => {
  document.body.innerHTML = renderFormField({
    id: 'value', label, describedBy: 'hint',
    controlMarkup: attributes => renderInput({ type: 'text', value: '', attributes }),
  }) + renderStatusMessage({ id: 'hint', role: 'alert', text: label, title: label })
    + renderEmptyState(label, true);
  expect(document.querySelector('label')!.htmlFor).toBe('value');
  expect(document.querySelector('label')!.textContent).toBe(label);
  expect(document.querySelector('input')!.getAttribute('aria-describedby')).toBe('hint');
  expect(document.querySelector('#hint[role="alert"]')!.textContent).toBe(label);
  expect(document.querySelector('[role="status"]')!.textContent).toBe(label);
  expect(document.querySelector('b')).toBeNull();
});

it('оставляет действие в заголовке свёрнутой секции и связывает кнопку с содержимым', () => {
  document.body.innerHTML = renderCollapsibleSection({
    headingId: 'title', controls: 'body', label, collapsed: true, level: 3, className: 'group',
    actionsMarkup: '<button id="action">Действие</button>', contentMarkup: '<strong>Пример</strong>',
  });
  const button = document.querySelector('h3#title button')!;
  expect(button.getAttribute('aria-expanded')).toBe('false');
  expect(button.getAttribute('aria-controls')).toBe('body');
  expect(button.textContent).toBe(label);
  expect(document.querySelector('#body[hidden] strong')).not.toBeNull();
  expect(document.querySelector('#action')!.closest('[hidden]')).toBeNull();
});

it('переоткрывает постоянное окно и учитывает уже обработанный Escape', () => {
  document.body.innerHTML = renderDialog({
    id: 'example', className: 'dialog', headerClass: 'heading', headingId: 'title',
    title: label, closeLabel: 'Закрыть', bodyMarkup: '<p>Текст</p>',
  });
  const dialog = document.querySelector('dialog')!;
  expect(dialog.querySelector('h2')!.textContent).toBe(label);
  expect(dialog.querySelector('[aria-label="Закрыть"] svg[aria-hidden="true"]')).not.toBeNull();
  dialog.addEventListener('cancel', event => event.preventDefault(), { once: true });
  bindDialogClose(dialog, dialog.querySelector('button')!);
  dialog.showModal();
  dialog.dispatchEvent(new Event('cancel', { cancelable: true }));
  expect(dialog.open).toBe(true);
  dialog.dispatchEvent(new Event('cancel', { cancelable: true }));
  expect(dialog.open).toBe(false);
  dialog.showModal();
  dialog.querySelector('button')!.click();
  expect(dialog.open).toBe(false);
  expect(dialog.isConnected).toBe(true);
});

it('удаляет временное окно и возвращает фокус после Escape', () => {
  const trigger = document.createElement('button');
  document.body.append(trigger);
  showMessageDialog(trigger, {
    className: 'notice', title: 'Внимание', message: label, headingId: 'title',
    messageId: 'note', variant: 'primary', buttonLabel: 'Закрыть',
  });
  expect(document.querySelector('#note')!.textContent).toBe(label);
  document.querySelector('dialog')!.dispatchEvent(new Event('cancel', { cancelable: true }));
  expect(document.querySelector('dialog')).toBeNull();
  expect(document.activeElement === trigger).toBe(true);
});

it('не закрывает окно с заблокированной кнопкой и выполняет очистку ровно один раз', () => {
  const dialog = document.createElement('dialog');
  dialog.innerHTML = '<button disabled>Закрыть</button>';
  const closeButton = dialog.querySelector('button')!;
  const onClose = vi.fn();
  const close = showTemporaryDialog(dialog, { closeButton, onClose });
  dialog.dispatchEvent(new Event('cancel', { cancelable: true }));
  expect(dialog.open).toBe(true);
  close();
  dialog.dispatchEvent(new Event('close'));
  expect(onClose).toHaveBeenCalledOnce();
});

it.each([
  { values: [0, 0, 0], heights: [0, 0, 0] },
  { values: [0, 10000, 0], heights: [0, 100, 0] },
  { values: [1, 4, 2], heights: [25, 100, 50] },
])('масштабирует столбцы $values', ({ values, heights }) => {
  document.body.innerHTML = renderBarChart({
    bars: values.map(count => ({ count })), description: label, className: 'chart',
    barMarkup: (_, height) => `<span>${height}</span>`,
  });
  expect(document.querySelector('figure')!.getAttribute('aria-label')).toBe(label);
  expect([...document.querySelectorAll('span')].map(item => Number(item.textContent)))
    .toEqual(heights);
});
