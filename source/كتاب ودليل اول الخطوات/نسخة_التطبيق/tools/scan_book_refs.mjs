// Lists every file/URL reference inside the book that is not inline data: the book must not depend on any file we forgot to ship.
import fs from 'node:fs';
const t = fs.readFileSync(process.argv[2], 'utf8');
const attrs = [...t.matchAll(/(?:src|href|poster|data-src|srcset)="([^"]{0,200})"/g)].map((x) => x[1]).filter((v) => !/^(data:|#|mailto:)/.test(v));
const urls = [...t.matchAll(/url\(([^)]{0,120})\)/g)].map((x) => x[1]).filter((v) => !/^['"]?(data:|#)/.test(v));
const count = (re) => (t.match(re) || []).length;
console.log('src/href attributes not inline:', attrs.length, [...new Set(attrs)].slice(0, 10));
console.log('css url() not inline:', urls.length, [...new Set(urls)].slice(0, 10));
console.log('<img>:', count(/<img/g), ' @import:', count(/@import/g), ' fetch(:', count(/fetch\(/g), ' XMLHttpRequest:', count(/XMLHttpRequest/g), ' <link:', count(/<link/g), ' <script src:', count(/<script[^>]+src=/g));
