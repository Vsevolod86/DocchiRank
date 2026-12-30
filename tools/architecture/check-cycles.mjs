import { readFileSync, readdirSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { parseSync, traverse } from '@babel/core';
import { resolveImport } from './imports.mjs';

// Проверяем также импорты типов, реэкспорт и отложенные модули.
const visited = new Set();
const stack = [];
function visit(file) {
  const start = stack.indexOf(file);
  if (start !== -1) {
    const cycle = [...stack.slice(start), file].map((path) => relative('src', path));
    throw new Error('Цикл импортов ' + cycle.join(' → '));
  }
  if (visited.has(file)) return;
  stack.push(file);
  const ast = parseSync(readFileSync(file, 'utf8'), {
    configFile: false,
    babelrc: false,
    parserOpts: { plugins: ['typescript'] },
  });
  traverse.cheap(ast, (node) => {
    if (
      ![
        'ImportDeclaration',
        'ExportAllDeclaration',
        'ExportNamedDeclaration',
        'ImportExpression',
        'TSImportType',
      ].includes(node.type)
    )
      return;
    const name = (node.source ?? node.argument)?.value;
    if (!name?.startsWith('.')) return;
    const target = resolveImport(file, name);
    if (target?.endsWith('.ts')) visit(target);
  });
  stack.pop();
  visited.add(file);
}

for (const file of readdirSync('src', { recursive: true })) {
  if (file.endsWith('.ts')) visit(resolve('src', file));
}
console.log('Граф импортов без циклов. Проверено модулей — ' + visited.size);
