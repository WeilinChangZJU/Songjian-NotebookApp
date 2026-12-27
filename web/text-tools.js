(() => {
  'use strict';

  function parseLine(line) {
    const [, indent, marker = '', gap = ''] =
      /^([ \t]*)(?:(•|☐|☑|[0-9]{1,15}\.)([ \t]+|$))?/.exec(line);
    const kind = !marker ? '' : marker === '•' ? 'bullet' : marker.endsWith('.') ? 'number' : 'todo';
    return {line, indent, marker, gap, kind};
  }

  function enter(text, start, end, first) {
    if (start !== end || (end < text.length && text[end] !== '\n')) return null;
    const {indent, marker, gap, kind} = parseLine(text.slice(first, start));
    if (!kind) return null;
    if (start === first + indent.length + marker.length + gap.length) {
      const pos = first + indent.length;
      return {text: text.slice(0, pos) + text.slice(end), start: pos, end: pos};
    }
    const next = kind === 'number' ? (Number(marker.slice(0, -1)) + 1) + '.'
      : kind === 'todo' ? '☐' : '•';
    const insert = '\n' + indent + next + ' ';
    return {text: text.slice(0, start) + insert + text.slice(end),
      start: start + insert.length, end: start + insert.length};
  }

  function transform(text, start, end, action) {
    const first = start ? text.lastIndexOf('\n', start - 1) + 1 : 0;
    if (action === 'enter') return enter(text, start, end, first);
    if (!['indent', 'outdent', 'bullet', 'number', 'todo'].includes(action)) {
      return {text, start, end};
    }

    const newline = text.indexOf('\n', end > start ? end - 1 : end);
    const last = newline < 0 ? text.length : newline;
    const lines = text.slice(first, last).split('\n').map(parseLine);
    const same = lines.every(row => row.kind === action);
    const remove = same && (action !== 'todo' || lines.every(row => row.marker === '☑'));
    let offset = first, delta = 0, from = start, to = end;

    const result = lines.map(({line, indent, marker, gap}, i) => {
      let at = indent.length, cut = marker.length + gap.length, insert = '';
      if (action === 'indent' || action === 'outdent') {
        at = 0;
        cut = action === 'indent' ? 0 : indent.startsWith('  ') ? 2 : Math.min(1, indent.length);
        insert = action === 'indent' ? '  ' : '';
      } else if (!remove) {
        if (action === 'number') insert = (i + 1) + '. ';
        if (action === 'bullet') insert = '• ';
        if (action === 'todo') insert = same || marker === '☑' ? '☑ ' : '☐ ';
      }
      const change = insert.length - cut;
      function translate(pos) {
        if (pos < offset + at) return pos + delta;
        return Math.max(offset + at + insert.length, pos + change) + delta;
      }
      if (i === 0 && (start === end || start !== first)) from = translate(start);
      if (i === lines.length - 1) to = translate(end);
      offset += line.length + 1;
      delta += change;
      return line.slice(0, at) + insert + line.slice(at + cut);
    });
    return {text: text.slice(0, first) + result.join('\n') + text.slice(last), start: from, end: to};
  }

  function literal(query, matchCase) {
    return new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), matchCase ? 'gu' : 'giu');
  }

  function find(text, query, matchCase = false) {
    if (!query) return [];
    return Array.from(text.matchAll(literal(query, matchCase)), m =>
      ({start: m.index, end: m.index + m[0].length}));
  }

  function replaceAll(text, query, replacement, matchCase = false) {
    let count = 0;
    if (query) text = text.replace(literal(query, matchCase), () => {
      count++;
      return replacement;
    });
    return {text, count};
  }

  function stats(text) {
    function count(regex) {
      let n = 0;
      while (regex.test(text)) n++;
      return n;
    }
    const chars = count(/\S/gu);
    const words = count(/\p{Script=Han}|(?:(?!\p{Script=Han})[\p{L}\p{N}])(?:['’]?(?!\p{Script=Han})[\p{L}\p{N}\p{M}])*/gu);
    return {chars, words, lines: 1 + count(/\n/g)};
  }

  globalThis.TextTools = {transform, find, replaceAll, stats};
})();
