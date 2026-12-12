import { cp, mkdir, rm } from 'node:fs/promises';
await rm('www', { recursive: true, force: true });
await mkdir('www', { recursive: true });
await cp('index.html', 'www/index.html');
await cp('src/styles.css', 'www/styles.css');
await cp('public', 'www', { recursive: true });
console.log('Hoja Colmena: archivos web preparados en /www');
