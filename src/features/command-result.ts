/** Изменение данных требует сохранения, изменение представления — только отрисовки. */
export type CommandResult = 'data' | 'view' | 'none' | 'error';
