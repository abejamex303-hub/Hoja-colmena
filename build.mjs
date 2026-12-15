import { cp, mkdir, rm } from 'node:fs/promises';

const output = 'www';
const assets = ['index.html', 'styles.css', 'manifest.webmanifest', 'bee.svg', 'sw.js'];

await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
for (const file of assets) await cp(file, `${output}/${file}`);

console.log('Hoja Colmena: archivos web preparados en /www');
