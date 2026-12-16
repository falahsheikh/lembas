// tree: a compact map of a project. Skips dependency and build folders,
// stops at a depth, and summarises crowded folders by file type.

import { listFiles, record } from '../util.js';

function insert(root, parts) {
  let node = root;
  for (let i = 0; i < parts.length - 1; i++) {
    node.dirs[parts[i]] ||= { dirs: {}, files: [], count: 0 };
    node = node.dirs[parts[i]];
  }
  node.files.push(parts[parts.length - 1]);
}

function countAll(node) {
  node.count = node.files.length + Object.values(node.dirs).reduce((n, d) => n + countAll(d), 0);
  return node.count;
}

function extSummary(names) {
  const by = {};
  for (const n of names) {
    const ext = n.includes('.') ? n.slice(n.lastIndexOf('.')) : n;
    by[ext] = (by[ext] || 0) + 1;
  }
  return Object.entries(by)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([e, n]) => `${n} ${e}`)
    .join(', ');
}

function allFiles(node) {
  return [...node.files, ...Object.values(node.dirs).flatMap(allFiles)];
}

function render(node, depth, maxDepth, maxFiles, pad, out) {
  const dirs = Object.keys(node.dirs).sort();
  for (const d of dirs) {
    const child = node.dirs[d];
    if (depth >= maxDepth) {
      out.push(`${pad}${d}/  (${child.count} files: ${extSummary(allFiles(child))})`);
    } else {
      out.push(`${pad}${d}/`);
      render(child, depth + 1, maxDepth, maxFiles, pad + '  ', out);
    }
  }
  const files = node.files.sort();
  if (files.length <= maxFiles) {
    for (const f of files) out.push(pad + f);
  } else {
    for (const f of files.slice(0, maxFiles - 1)) out.push(pad + f);
    const rest = files.slice(maxFiles - 1);
    out.push(`${pad}… ${rest.length} more (${extSummary(rest)})`);
  }
}

export function tree({ path = '.', depth = 3, maxFiles = 15 }) {
  const files = listFiles(path);
  const root = { dirs: {}, files: [], count: 0 };
  for (const f of files) insert(root, f.split('/'));
  countAll(root);
  const out = [];
  render(root, 1, Number(depth), Number(maxFiles), '', out);
  const text = `${path} · ${files.length} files\n${out.join('\n')}`;
  record('tree', files.join('\n'), text);
  return text;
}
