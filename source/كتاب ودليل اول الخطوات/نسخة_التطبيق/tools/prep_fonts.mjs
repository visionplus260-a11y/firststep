// One-off: copy the Arabic + Latin parts of the two book fonts (open-licence, from the fontsource packages)
// into src/fonts and write src/fonts.css that points to them.
//
//   node prep_fonts.mjs <folder that holds node_modules/@fontsource>
//
// Fonts: Noto Naskh Arabic (body) and Readex Pro (headings and interface), weights 400, 600, 700, as the book uses.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const nm = path.join(process.argv[2], 'node_modules', '@fontsource');
const out = path.join(root, 'src', 'fonts');
fs.mkdirSync(out, { recursive: true });

const families = [
  { pkg: 'noto-naskh-arabic', css: 'Noto Naskh Arabic' },
  { pkg: 'readex-pro', css: 'Readex Pro' },
];
const weights = [400, 600, 700];
let css = '/* local copies of the book fonts, so the book needs no internet */\n';

for (const f of families) {
  for (const w of weights) {
    const src = fs.readFileSync(path.join(nm, f.pkg, `${w}.css`), 'utf8');
    for (const block of src.match(/@font-face\s*{[^}]*}/g) || []) {
      const m = /url\(\.\/files\/([^)]+?\.woff2)\)/.exec(block);
      if (!m) continue;
      const file = m[1];
      if (!/-(arabic|latin)-\d+-normal\.woff2$/.test(file)) continue; // skip latin-ext, vietnamese, ...
      fs.copyFileSync(path.join(nm, f.pkg, 'files', file), path.join(out, file));
      const range = /unicode-range:\s*([^;]+);/.exec(block);
      css += `@font-face{font-family:"${f.css}";font-style:normal;font-weight:${w};font-display:swap;` +
        `src:url(/fonts/${file}) format("woff2");${range ? `unicode-range:${range[1]};` : ''}}\n`;
    }
  }
}
fs.writeFileSync(path.join(root, 'src', 'fonts.css'), css);
console.log('fonts:', fs.readdirSync(out).length, 'files; css bytes:', css.length);
