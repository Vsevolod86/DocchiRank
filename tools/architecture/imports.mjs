import { statSync } from 'node:fs';
import { dirname, relative, resolve, sep } from 'node:path';

const base = ['shared', 'config', 'catalog'];
const domain = ['entities', ...base];
const adapters = ['storage', 'integrations', ...domain];
const layers = {
  app: ['pages', 'widgets', 'features', ...adapters],
  pages: ['widgets', 'features', ...adapters],
  widgets: ['features', ...adapters],
  features: adapters,
  integrations: ['demo', ...domain],
  storage: domain,
  demo: domain,
  entities: base,
  shared: ['config'],
  config: [],
  catalog: [],
};

const pathInSource = (file) => relative(resolve('src'), file).split(sep).join('/');
const isTest = (path) => path.includes('/tests/') || path.endsWith('.test.ts');

export function resolveImport(file, specifier) {
  const path = resolve(dirname(file), specifier.split('?')[0]);
  return [path, path + '.ts', resolve(path, 'index.ts')].find((candidate) =>
    statSync(candidate, { throwIfNoEntry: false })?.isFile(),
  );
}

export const imports = {
  meta: { type: 'problem', schema: [] },
  create(context) {
    const file = pathInSource(context.filename);
    const [from] = file.split('/');
    function check({ source }) {
      if (!source) return;
      const report = (message) => context.report({ node: source, message });
      const name = source.value;
      if (typeof name !== 'string') return report('Для проверки графа укажите путь строковым литералом.');
      if (!name.startsWith('.')) {
        if (isTest(file) && ['fake-indexeddb', 'vitest'].includes(name)) return;
        return report('В src используйте относительные пути. Внешнюю зависимость нужно разрешить явно.');
      }
      const target = resolveImport(context.filename, name);
      if (!target) return report('Не найден модуль ' + name);
      const path = pathInSource(target);
      const [to] = path.split('/');
      if (to === '..') return report('Импорт за пределами src.');
      if (isTest(file)) return;
      if (isTest(path)) return report('Код приложения не должен зависеть от тестов.');
      if (from === 'main.ts' || from === 'component-map' || from === to) return;
      if (!layers[from]?.includes(to)) report('Запрещён импорт ' + from + ' → ' + to + ' (' + path + ')');
    }
    return {
      ImportDeclaration: check,
      ExportAllDeclaration: check,
      ExportNamedDeclaration: check,
      ImportExpression: check,
      TSImportType: check,
    };
  },
};
