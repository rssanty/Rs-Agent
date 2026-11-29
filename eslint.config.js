'use strict';
const js = require('@eslint/js');
const globals = require('globals');

module.exports = [
  { ignores: ['node_modules/**', 'dist/**', 'src/renderer/vendor/**', 'security/poc/**'] },
  js.configs.recommended,
  {
    files: ['**/*.js'],
    languageOptions: { ecmaVersion: 2023, sourceType: 'commonjs', globals: { ...globals.node } },
    rules: {
      'no-unused-vars': ['warn', { args: 'none', caughtErrors: 'none' }],
      'no-empty': ['error', { allowEmptyCatch: true }],
      eqeqeq: ['warn', 'smart'],
      'no-var': 'warn',
      'prefer-const': 'warn',
      'no-control-regex': 'off', // los filtros de caracteres de control son a propósito
      'no-useless-escape': 'warn'
    }
  },
  {
    // La interfaz son scripts sueltos que comparten variables globales: no se puede comprobar no-undef.
    files: ['src/renderer/**/*.js'],
    languageOptions: { sourceType: 'script', globals: { ...globals.browser, api: 'readonly' } },
    rules: { 'no-undef': 'off', 'no-unused-vars': 'off', 'no-redeclare': 'off' }
  },
  {
    // Estos scripts se inyectan dentro de la página que se prueba, no corren en Node.
    files: ['src/main/betatester/a11y.js', 'src/main/betatester/scan.js'],
    languageOptions: { globals: { ...globals.browser } }
  },
  { files: ['tests/**/*.js'], languageOptions: { globals: { ...globals.node } } }
];
