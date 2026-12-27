'use strict';
const shapes = {
  panel:'M5 4h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V6q0-2 2-2M9 4v16',
  plus:'M5 12h14M12 5v14', minus:'M5 12h14', close:'M6 6l12 12M18 6L6 18',
  down:'M6 9l6 6 6-6', up:'M6 15l6-6 6 6',right:'M9 6l6 6-6 6',
  search:'M17.6 10.6a7.2 7.2 0 1 1-14.4 0 7.2 7.2 0 1 1 14.4 0M16 16l5.1 5.1',
  book:'M5 3.2h13a1 1 0 0 1 1 1v15.6a1 1 0 0 1-1 1H6a2.5 2.5 0 0 1 0-5h13M3.5 18V5a2 2 0 0 1 2-1.8M8 8h6.5',
  file:'M14 3H6Q4 3 4 5v14q0 2 2 2h12q2 0 2-2V9l-6-6v6h6M8 13h8M8 16.5h5',
  star:'M12 2.6l3 6.1 6.8 1-4.9 4.8 1.16 6.76L12 18.08l-6.06 3.18 1.16-6.76-4.9-4.8 6.8-1z',
  trash:'M3 6h18M9 6V3.5h6V6M5.4 6l1 13q.1 2 2 2h7.2q1.9 0 2-2l1-13M10 10v7m4-7v7',
  sort:'M4 6h11M4 12h8M4 18h5M18 5v14l-3-3M18 19l3-3',
  undo:'M9 5l-6 5 6 5M3 10h11q7 0 7 7v2', redo:'M15 5l6 5-6 5m6-5H10q-7 0-7 7v2',
  bullet:'M8.5 5h12M8.5 12h12M8.5 19h12M3.5 5h.3M3.5 12h.3M3.5 19h.3',
  number:'M10 6h11M10 12h11M10 18h11M3 5l1.5-1v5m-1.5 0h3M2.6 15.3a1.8 1.8 0 1 1 3.35 1L2.6 20H6',
  todo:'M21 11v7q0 3-3 3H6q-3 0-3-3V6q0-3 3-3h10M8 11l4 4 9-10',
  calendar:'M5.5 5h13q2 0 2 2v12q0 2-2 2h-13q-2 0-2-2V7q0-2 2-2M8 3v4M16 3v4M3.5 10h17M8 14h.1m3.9 0h.1m3.9 0h.1M8 17h.1m3.9 0h.1',
  focus:'M9 4H5q-1 0-1 1v4M15 4h4q1 0 1 1v4M4 15v4q0 1 1 1h4M15 20h4q1 0 1-1v-4',
  shrink:'M4 9h5V4m6 0v5h5M4 15h5v5m6 0v-5h5',
  sliders:'M3 6h4m4 0h10M7 6a2 2 0 1 0 4 0 2 2 0 1 0-4 0M3 12h10m4 0h4m-8 0a2 2 0 1 0 4 0 2 2 0 1 0-4 0M3 18h4m4 0h10M7 18a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
  more:'M5 12h.1m6.9 0h.1m6.9 0h.1', check:'M4.5 12l5 5 10-10',
  saved:'M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 1 1 19 0M7.8 12l3 3 5.8-6',
  folder:'M3 17V6q0-2 2-2h5l2 3h7q2 0 2 2v1M3 18l2.5-7H22l-2.5 8H4q-1 0-1-2',
  copy:'M9 8h10q2 0 2 2v9q0 2-2 2H9q-2 0-2-2v-9q0-2 2-2M3 16V5q0-2 2-2h11',
  import:'M3 15v4q0 2 2 2h14q2 0 2-2v-4M12 3v13m-5-5 5 5 5-5',
  save:'M5 3h11l5 5v11q0 2-2 2H5q-2 0-2-2V5q0-2 2-2M7 3v6h9V3M7 21v-8h10v8',
  help:'M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 1 1 19 0M9 9a3 3 0 1 1 4 2.9q-1 .5-1 1.8m0 3h.01',
  moon:'M20.8 14.6A9 9 0 0 1 9.4 3.2a9 9 0 1 0 11.4 11.4Z',
  sun:'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5',
  restore:'M3 4v6h6M3 10a9 9 0 1 1 1.4 7M12 7v5l4 2',
  pen:'M4 16L16 4q2-2 4 0t0 4L8 20l-5 1zM14 6l4 4',
  warn:'M12 8v5m0 3.5h.01M10.4 4Q12 1 13.6 4L22 18q1 2-1 2H3q-2 0-1-2Z'
};
function icon(name) {
  return '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="'+(name==='more'?3.7:1.75)+'" stroke-linecap="round" stroke-linejoin="round"><path d="'+shapes[name]+'"/></svg>';
}
document.querySelectorAll('[data-icon]').forEach(el=>{
  el.innerHTML=icon(el.dataset.icon);
  if (el.title) el.setAttribute('aria-label',el.title.split('  ')[0]);
});
