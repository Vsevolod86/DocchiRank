/** Независимые секции правой панели в порядке их отображения. */
export interface SidePanelView {
  className: string;
  label: string;
  sections: Partial<Record<'distribution' | 'statistics' | 'settings' | 'history', string>>;
}

/** Разметка отдельного участка страницы и его способ обновления. */
interface MarkupDetail {
  kind: 'html';
  id: string;
  markup: string;
  replace?: (slot: HTMLElement, markup: string, panel: HTMLElement) => void;
}

/** Данные виджета остаются у владельца. Снятие происходит до замены разметки и панели. */
export interface PageWidget {
  kind: 'widget';
  id: string;
  matches(previous: PageWidget): boolean;
  mount(slot: HTMLElement, panel: HTMLElement): () => void;
}

export type PageDetail = MarkupDetail | PageWidget;

/** Разметка основного участка страницы, нижней и боковой панелей. */
export interface PageView {
  content: string;
  footer?: string;
  mobileStatistics?: () => string;
  mobileDistribution?: () => string;
  details: PageDetail[];
  panel: SidePanelView | null;
}
