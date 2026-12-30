import { locale } from '../shared/i18n/i18n';

/** Один последний результат на участок и экземпляр приложения. */
class Markup {
  private inputs: readonly unknown[] = [];
  private value = '';

  render(inputs: readonly unknown[], build: () => string): string {
    inputs = [locale, ...inputs];
    if (inputs.length !== this.inputs.length || inputs.some((item, i) => item !== this.inputs[i])) {
      this.value = build();
      this.inputs = inputs;
    }
    return this.value;
  }
}

/** Массивы порядка, метаданные и шкала заменяются командами независимо от объекта коллекции. */
export class ResultSections {
  readonly table = new Markup();
  readonly statistics = new Markup();
  readonly distribution = new Markup();
  readonly history = new Markup();
}
