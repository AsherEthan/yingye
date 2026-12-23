'use strict';
// 一次性生成 renderer/icons.js 和窗口图标。只在增减图标时运行，依赖 ../design 里已装的 lucide（ISC）。
const fs = require('node:fs'), path = require('node:path');
const from = require('node:module').createRequire(path.join(__dirname, '../../design/package.json'));
const React = from('react'), L = from('lucide-react'), { renderToStaticMarkup } = from('react-dom/server');
const names = ['PanelsTopLeft', 'Send', 'FolderClosed', 'Settings', 'FolderInput', 'FolderOpen', 'Folder', 'Plus', 'Check', 'CircleCheck', 'TriangleAlert', 'CircleAlert', 'Info', 'X', 'ChevronLeft', 'ChevronRight', 'ChevronDown',
  'SlidersHorizontal', 'Sparkles', 'Undo2', 'Redo2', 'Download', 'Link2', 'PenLine', 'Trash2', 'Copy', 'Search', 'ShieldCheck', 'RotateCcw', 'Star', 'History', 'ExternalLink', 'ImagePlus', 'FileText', 'Archive', 'ArrowRight', 'HardDrive', 'Film', 'Play', 'Pause', 'ListVideo'];
const out = Object.fromEntries(names.map(n => [n, renderToStaticMarkup(React.createElement(L[n])).replace(/^<svg[^>]*>|<\/svg>$/g, '')]));
fs.writeFileSync(path.join(__dirname, '../renderer/icons.js'), '// 由 scripts/icons.cjs 生成。图标来自 Lucide（ISC License）。\nexport default ' + JSON.stringify(out, null, 1) + ';\n');
const { Resvg } = require('node:module').createRequire(path.join(__dirname, '../../design/fig-builder/package.json'))('@resvg/resvg-js');
const logo = fs.readFileSync(path.join(__dirname, '../renderer/logo.svg'), 'utf8');
fs.writeFileSync(path.join(__dirname, '../renderer/icon.png'), new Resvg(logo, { fitTo: { mode: 'width', value: 256 } }).render().asPng());
// Mac 图标要在四周留白，和系统里其他图标一样大。
fs.writeFileSync(path.join(__dirname, '../renderer/icon-mac.png'), new Resvg(logo.replace('viewBox="0 0 34 34"', 'viewBox="-4.13 -4.13 42.26 42.26"'), { fitTo: { mode: 'width', value: 1024 } }).render().asPng());
