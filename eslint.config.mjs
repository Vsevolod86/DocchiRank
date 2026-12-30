import parser from '@babel/eslint-parser';
import { imports } from './tools/architecture/imports.mjs';

export default [
  {
    files: ['**/*.mjs', 'src/**/*.ts'],
    rules: {
      'no-debugger': 'error',
      'no-duplicate-imports': ['error', { allowSeparateTypeImports: true }],
      'no-unreachable': 'error',
      'no-constant-binary-expression': 'error',
    },
  },
  {
    files: ['src/**/*.ts'],
    languageOptions: {
      parser,
      parserOptions: {
        requireConfigFile: false,
        babelOptions: { babelrc: false, configFile: false, parserOpts: { plugins: ['typescript'] } },
      },
    },
    plugins: { project: { rules: { imports } } },
    rules: { 'project/imports': 'error' },
  },
];
