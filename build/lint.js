// JavaScript 只查真错的 lint。main.js 里的界面写法（floaty.rawWindow(<vertical>…)）标准工具读不了：
// 只在内存里换成 null（行号不变），源文件不动。跑法：node lint.js [文件…]
const fs = require('fs');
const { Linter } = require('eslint');
const globals = require('globals');

const phone = [
  'android',
  'java',
  'context',
  'device',
  'storages',
  'files',
  'http',
  'threads',
  'engines',
  'events',
  'auto',
  'floaty',
  'ui',
  'dialogs',
  'press',
  'sleep',
  'exit',
  'toast',
  'descMatches',
  'images',
  'swipe',
  'back',
  'app',
];
const rules = Object.fromEntries(
  [
    'no-undef',
    'no-unused-vars',
    'no-dupe-keys',
    'no-dupe-args',
    'no-dupe-else-if',
    'no-duplicate-case',
    'no-redeclare',
    'no-const-assign',
    'no-func-assign',
    'no-self-assign',
    'no-cond-assign',
    'no-constant-condition',
    'no-unreachable',
    'no-fallthrough',
    'no-unsafe-negation',
    'no-sparse-arrays',
    'no-loss-of-precision',
    'use-isnan',
    'valid-typeof',
  ].map((r) => [r, 'error']),
);
rules['no-unused-vars'] = ['error', { args: 'none', caughtErrors: 'none' }];
rules['no-constant-condition'] = ['error', { checkLoops: false }];
const config = [
  {
    languageOptions: { ecmaVersion: 'latest', sourceType: 'commonjs', globals: { ...globals.node, ...Object.fromEntries(phone.map((g) => [g, 'readonly'])) } },
    rules,
  },
];

const files = process.argv.slice(2).length
  ? process.argv.slice(2)
  : ['main.js', 'loader.js', 'panel_geometry.js', 'lint.js', 'fake_phone.js', ...fs.readdirSync(__dirname).filter((f) => /^test_.*\.js$/.test(f))];
let found = 0;
for (const f of files) {
  const src = fs
    .readFileSync(require('path').resolve(__dirname, f), 'utf8')
    .replace(/(rawWindow\(\n)([\s\S]*?<\/vertical>)(?=\n\s*\);)/g, (_, head, xml) => head + 'null' + '\n'.repeat(xml.split('\n').length - 1));
  // main.js 第 23 行的 H 没人用：删它会改发出去的脚本，下次发版时删掉并去掉这一行。
  const known = f === 'main.js' ? { 'no-unused-vars': ['error', { args: 'none', caughtErrors: 'none', varsIgnorePattern: '^H$' }] } : {};
  for (const m of new Linter().verify(src, [...config, { rules: known }])) {
    found++;
    console.log(`${f}:${m.line}:${m.column} ${m.message} ${m.ruleId || ''}`);
  }
}
console.log(found ? `${found} lint problems` : `PASS lint (${files.length} files)`);
process.exitCode = found ? 1 : 0;
