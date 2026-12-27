'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
require('../web/text-tools.js');
const {transform, find, replaceAll, stats} = globalThis.TextTools;
const at = (text, pos, action) => transform(text, pos, pos, action);
const doc = (text, action) => transform(text, 0, text.length, action);
const caret = (text, pos) => ({text, start: pos, end: pos});

test('single line actions preserve the caret relative to the body', () => {
  assert.deepEqual(at('', 0, 'bullet'), caret('• ', 2));
  assert.deepEqual(at('前\n甲🌳乙\n后', 5, 'number'), caret('前\n1. 甲🌳乙\n后', 8));
  assert.deepEqual(at('前\n1. 甲🌳乙\n后', 8, 'bullet'), caret('前\n• 甲🌳乙\n后', 7));
  assert.deepEqual(at('• 甲', 1, 'bullet'), caret('甲', 0));
  assert.deepEqual(at('\n\n', 0, 'number'), caret('1. \n\n', 3));
  assert.deepEqual(at('甲\n', 2, 'bullet'), caret('甲\n• ', 4));
  assert.deepEqual(at('  1.5', 5, 'todo'), caret('  ☐ 1.5', 7));
});

test('numbering across multiple lines, mixed markers, indentation and blank lines', () => {
  const source = '前言\n甲\n  • 乙\n\n☑ 丙\n尾声';
  const numbered = '前言\n1. 甲\n  2. 乙\n3. \n4. 丙\n尾声';
  assert.deepEqual(transform(source, 3, source.indexOf('尾'), 'number'),
    {text: numbered, start: 3, end: numbered.indexOf('尾')});
  const ten = '甲\n'.repeat(10);
  assert.equal(doc(ten, 'number').text, Array.from({length: 10}, (_, i) => (i + 1) + '. 甲\n').join(''));
  assert.equal(doc('2. 甲\n7. 乙', 'number').text, '甲\n乙');
  assert.deepEqual(transform('甲乙\n丙丁', 1, 4, 'bullet'), {text: '• 甲乙\n• 丙丁', start: 3, end: 8});
});

test('todo cycles between incomplete, completed and plain text', () => {
  assert.equal(doc('甲\n乙', 'todo').text, '☐ 甲\n☐ 乙');
  assert.equal(doc('☑ 甲\n乙', 'todo').text, '☑ 甲\n☐ 乙');
  assert.equal(doc('☑ 甲\n☐ 乙', 'todo').text, '☑ 甲\n☑ 乙');
  assert.equal(doc('☑ 甲\n☑ 乙', 'todo').text, '甲\n乙');
});

test('indent and outdent preserve text and markers', () => {
  const text = '甲\n  ☑ 乙\n\t丙\n 丁';
  const indented = doc(text, 'indent');
  assert.equal(indented.text, '  甲\n    ☑ 乙\n  \t丙\n   丁');
  assert.deepEqual(transform(indented.text, indented.start, indented.end, 'outdent'),
    {text, start: 0, end: text.length});
  assert.equal(doc(text, 'outdent').text, '甲\n☑ 乙\n丙\n丁');
  assert.deepEqual(at('  甲', 1, 'outdent'), caret('甲', 0));
});

test('enter continues lists only at the end of a line and exits an empty item', () => {
  assert.deepEqual(at('• 甲\n乙', 3, 'enter'), caret('• 甲\n• \n乙', 6));
  assert.deepEqual(at('  9. 甲', 6, 'enter'), caret('  9. 甲\n  10. ', 13));
  assert.deepEqual(at('☑ 甲', 3, 'enter'), caret('☑ 甲\n☐ ', 6));
  assert.deepEqual(at('前\n  ☐ \n后', 6, 'enter'), caret('前\n  \n后', 4));
  assert.deepEqual(at('1.', 2, 'enter'), caret('', 0));
  assert.equal(at('普通段落', 4, 'enter'), null);
  assert.equal(at('• 甲', 2, 'enter'), null);
  assert.equal(doc('• 甲', 'enter'), null);
});

test('all ranges remain valid, including ranges inside prefixes', () => {
  const source = '\n  1. 甲\n☐ 乙\n☑ \n• 丙\n\n  \n';
  for (const action of ['bullet', 'number', 'todo', 'indent', 'outdent']) {
    for (let i = 0; i <= source.length; i++) for (let j = i; j <= source.length; j++) {
      const {text, start, end} = transform(source, i, j, action);
      assert.ok(start >= 0 && start <= end && end <= text.length);
      if (i === j) assert.equal(start, end);
    }
  }
});

test('find is literal, case-aware, non-overlapping and returns UTF-16 offsets', () => {
  assert.deepEqual(find('😀A.中a.', 'a.'), [{start: 2, end: 4}, {start: 5, end: 7}]);
  assert.deepEqual(find('😀A.中a.', 'a.', true), [{start: 5, end: 7}]);
  assert.deepEqual(find('İ甲甲甲', '甲甲'), [{start: 1, end: 3}]);
  assert.deepEqual(find('甲😀', '😀'), [{start: 1, end: 3}]);
  const special = '.*+?^$()[]{}|\\';
  assert.deepEqual(find(special, special), [{start: 0, end: special.length}]);
  assert.deepEqual(find('abc', ''), []);
});

test('replaceAll treats replacement text literally', () => {
  assert.deepEqual(replaceAll('aAbA', 'a', '$&$1'), {text: '$&$1$&$1b$&$1', count: 3});
  assert.deepEqual(replaceAll('aAbA', 'a', '', true), {text: 'AbA', count: 1});
  assert.deepEqual(replaceAll('中文\n中文', '中文', '🌲'), {text: '🌲\n🌲', count: 2});
  assert.deepEqual(replaceAll('abc', '', 'x'), {text: 'abc', count: 0});
});

test('stats counts Unicode code points, mixed Chinese and English words, and all lines', () => {
  assert.deepEqual(stats(''), {chars: 0, words: 0, lines: 1});
  assert.deepEqual(stats('  \t\n\n　'), {chars: 0, words: 0, lines: 3});
  assert.deepEqual(stats('你好，GPT4！\n🌲𠀀\n'), {chars: 10, words: 4, lines: 3});
  assert.deepEqual(stats("don't Café e\u0301"), {chars: 11, words: 3, lines: 1});
});
