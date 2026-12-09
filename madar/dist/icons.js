"use strict";
const iconPaths = {
  board: '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M12 17v4m-4 0h8M7 10l2 2 3-4 2 3h3"/>',
  book: '<path d="M12 6c-3-2-6-2-9-1v14c3-1 6-1 9 1 3-2 6-2 9-1V5c-3-1-6-1-9 1Zm0 0v14"/>',
  star: '<path d="m12 2 2.9 6.2 6.7 1-4.8 4.8 1.1 6.8-5.9-3.2-6 3.2 1.2-6.8-4.9-4.8 6.8-1Z"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.6 2.6 0 0 1 5 .9c0 1.9-2.5 2-2.5 4m0 2.6v.1"/>',
  planet: '<circle cx="12" cy="12" r="6.5"/><path d="M5.7 12c-2.6 2-4 4-3 5.2 1.4 1.9 7-.1 12.1-3.1s8-6.3 6.7-7.9c-.6-.8-2.3-.8-4.2-.3"/>',
  flag: '<path d="M5 21V4m0 1c5-4 9 4 14-1v9c-5 5-9-3-14 1"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  route: '<circle cx="5" cy="18" r="2"/><circle cx="19" cy="6" r="2"/><path d="M7 18h7a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h8"/>',
  spark: '<path d="m9.5 3 1.8 5.6L17 10.5l-5.7 1.9L9.5 18l-1.9-5.6L2 10.5l5.6-1.9Zm9.2 11 1 3.1 3.1 1-3.1 1-1 3.1-1-3.1-3-1 3-1Z"/>',
  left: '<path d="M20 12H4m6-6-6 6 6 6"/>',
  check: '<path d="m4 12 5 5L20 6"/>',
  bulb: '<path d="M9 17c0-2-3.4-3.3-3.4-7.1a6.4 6.4 0 0 1 12.8 0c0 3.8-3.4 5.1-3.4 7.1Zm1 4h4m-5-4h6"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  power: '<path d="m14 2-9 12h6l-1 8 9-13h-6z"/>',
  fuel: '<path d="M4 20V4h10v16M2 20h14M6.5 7h5v4h-5zm8.5 4h1c3 0 1 6 4 6 1 0 1-1 1-2V9l-3-3"/>',
  orbit: '<circle cx="12" cy="12" r="3"/><ellipse cx="12" cy="12" rx="10" ry="5" transform="rotate(-36 12 12)"/>',
  repeat: '<path d="M4 10a8 8 0 1 1 1 7M4 4v6h6"/>',
  lock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>'
};
function icon(name) {
  return '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' + iconPaths[name] + '</svg>';
}
document.querySelectorAll("[data-icon]").forEach(node => { node.innerHTML = icon(node.dataset.icon); });
