// Genera i ruoli colore Material 3 (tema scuro) da un seed. Uso: npm i @material/material-color-utilities@0.3.0 && node palette-gen.mjs
// Seed usati nei concept: sinew #B8641F (scelto), gait #C99A1B, assay #5E8C3A. Scrive palettes.json. Controlla che nessuna tinta dei neutri cada nella fascia blu (200-280 gradi).
import { argbFromHex, hexFromArgb, themeFromSourceColor, Hct } from '@material/material-color-utilities';
const seeds = { sinew:'#B8641F', gait:'#C99A1B', assay:'#5E8C3A' };
const out = {};
for (const [k,h] of Object.entries(seeds)) {
  const t = themeFromSourceColor(argbFromHex(h));
  const d = t.schemes.dark.toJSON();
  const pick = ['primary','onPrimary','primaryContainer','onPrimaryContainer','secondary','onSecondaryContainer','secondaryContainer','tertiary','surface','onSurface','onSurfaceVariant','outline','outlineVariant','error'];
  const o = {}; for (const p of pick) o[p]=hexFromArgb(d[p]);
  // surface containers via neutral tonal palette (M3 dark: lowest 4, low 10, container 12, high 17, highest 22)
  const n = t.palettes.neutral;
  o.surfaceContainerLowest=hexFromArgb(n.tone(4)); o.surfaceContainerLow=hexFromArgb(n.tone(10)); o.surfaceContainer=hexFromArgb(n.tone(12)); o.surfaceContainerHigh=hexFromArgb(n.tone(17)); o.surfaceContainerHighest=hexFromArgb(n.tone(22));
  o.surface=hexFromArgb(n.tone(6));
  out[k]=o;
  // blue-hue check on every neutral/surface color
  const hues = Object.entries(o).map(([name,hex])=>{const c=Hct.fromInt(argbFromHex(hex));return [name,hex,Math.round(c.hue),Math.round(c.chroma)]});
  console.log(k,h); for (const x of hues) console.log('  ',x.join('  '));
}
import fs from 'fs'; fs.writeFileSync('palettes.json', JSON.stringify(out,null,1));
