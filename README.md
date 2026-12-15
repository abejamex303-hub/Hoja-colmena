# Hoja Colmena 1.1.0

Hoja Colmena es una aplicación de hojas de cálculo offline-first para navegador de escritorio, Android y dispositivos móviles. Mantiene la identidad visual miel/ámbar/marrón de la versión original y reorganiza el núcleo para libros con múltiples hojas, referencias de columna multi-letra y renderizado virtual.

## Estado de esta entrega

Incluye:
- Aplicación web responsive con diseño tipo cinta de herramientas.
- PWA con caché de la aplicación para volver a abrirla sin conexión después de la primera carga.
- Proyecto Android basado en Capacitor 7.
- Libros con varias hojas, agregar, renombrar, duplicar y eliminar.
- Cuadrícula virtualizada con límites del formato Excel (1.048.576 filas × 16.384 columnas); solo se dibuja la zona visible.
- Edición de celdas desde la barra de fórmulas, navegación por teclado, copiar/pegar rangos tabulados y guardado explícito en el archivo original cuando el navegador concede un manejador de archivo; en los demás casos se exporta una copia.
- Guardado automático local mediante IndexedDB.
- Importación de XLS, XLSX, XLSM, XLSB, ODS y CSV mediante SheetJS.
- Exportación de libros XLSX con todas las hojas, fuentes, colores, rellenos, bordes y alineación, y CSV de la hoja activa.
- Fórmulas básicas: SUM/SUMA, AVERAGE/PROMEDIO, MIN, MAX, COUNT/CONTAR, COUNTA, IF, AND, OR, NOT, ABS, ROUND, ROUNDUP, ROUNDDOWN, CONCAT, LEN, LEFT, RIGHT, MID, POWER, SQRT, PRODUCT, COUNTIF, SUMIF, VLOOKUP, TODAY, NOW, YEAR, MONTH y DAY.
- **Fuentes de Excel**: 28 fuentes (sin remates, serif, monoespaciadas, manuscritas, matemática y las nuevas de Office) que se leen y se guardan en archivos XLSX; ver «Fuentes compatibles».
- Formatos básicos, ordenamiento, filtros simples, eliminación de duplicados, gráficos preliminares, notas, combinación de celdas y panel de instrucciones local.
- Guardado/compartir con el selector del navegador y la hoja Documentos de Android cuando se ejecuta como app nativa.
- Conector opcional para Supabase REST, desactivado hasta que el usuario configure sus credenciales.

## Requisitos

- Node.js 20 o posterior y npm.
- Para Android: Android SDK, Java 17 o 21 y Android Studio para abrir/compilar el proyecto generado por Capacitor.
- La primera instalación necesita Internet para descargar dependencias. En este entorno se verificaron sintaxis y pruebas del motor de fórmulas, y se comprobó la preparación de los archivos estáticos; no se generó el bundle final ni el APK porque las dependencias npm no están instaladas y este entorno no tiene acceso a Internet. Una vez compilada e instalada, la aplicación web y las funciones locales trabajan sin conexión.

## Pruebas

```bash
npm test
```

Ejecuta las pruebas del motor de fórmulas y la ida y vuelta XLSX (28 fuentes, estilos, ZIP, XML, normalización de fórmulas). No necesitan instalar dependencias.

## Ejecutar en computadora

```bash
npm install
npm run build
npm run dev
```

Abrir `http://localhost:4173`. Para instalar como PWA, servirla desde HTTPS o localhost y usar la opción “Instalar aplicación” del navegador. El service worker cachea el shell y el bundle.

## APK automático desde GitHub Actions

El repositorio incluye `.github/workflows/android.yml`. Sube el proyecto a GitHub y ejecuta la acción **Construir Hoja Colmena (Android + Web)** desde la pestaña Actions (también se ejecuta al hacer push a `main` o `master`). Al finalizar, descarga los artefactos `Hoja-Colmena-Android-debug` y `Hoja-Colmena-Web`. El APK debug sirve para instalar y probar; para publicar en Play Store hay que generar una compilación release firmada con tu propia clave.

## Compilar Android

```bash
npm install
npm run build
npx cap add android
npx cap sync android
npx cap open android
```

En Android Studio, esperar la sincronización de Gradle y generar el APK desde **Build > Build Bundle(s) / APK(s) > Build APK(s)**. Si ya existe la carpeta `android/`, no volver a ejecutar `npx cap add android`; usar `npx cap sync android` después de cada cambio web.

## Termux (Android)

Para preparar la versión web desde el teléfono, descarga el ZIP, abre Termux y ejecuta (ajusta la ruta si lo guardaste en otra carpeta):

```bash
termux-setup-storage
pkg update -y
pkg install nodejs-lts unzip -y
mkdir -p ~/proyectos/colmena
cd ~/proyectos/colmena
unzip /sdcard/Download/Hoja-Colmena-1.0.0-proyecto.zip
cd Hoja-Colmena
npm install
npm run build
npm run dev
```

Abre `http://127.0.0.1:4173` en el navegador del teléfono. La compilación APK puede necesitar Android SDK/Gradle y memoria que no están disponibles en todos los teléfonos; para eso se incluye el flujo de GitHub Actions de arriba.

Para generar APK es más fiable abrir la carpeta Android generada en Android Studio en una computadora. La versión PWA sí se puede ejecutar desde Android sin Android Studio.

## Nube opcional con Supabase

La sincronización está desconectada por defecto. Para habilitarla, crea un proyecto Supabase, activa Auth y crea esta tabla desde SQL Editor:

```sql
create table public.colmena_books (
  id text primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  payload jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.colmena_books enable row level security;
create policy "owner can manage own books"
  on public.colmena_books for all
  using (auth.uid() = owner_id)
  with check (auth.uid() = owner_id);
```

En la app, toca el icono de nube y completa la URL del proyecto, clave anon, token JWT de acceso del usuario autenticado y UUID del usuario. Luego pulsa guardar conexión. El botón de nube sube el libro activo. No compartas tu token ni uses credenciales de servicio (`service_role`) en la aplicación cliente. El token queda guardado localmente en el dispositivo; usa un dispositivo de confianza y revoca la sesión si lo pierdes.

## Fuentes compatibles

La lista de fuentes está en `src/core/fonts.js`. Se leen y se guardan por **nombre**, igual que hace Excel:

| Grupo | Fuentes |
|---|---|
| Sin remates | Arial, Verdana, Candara, Segoe UI, Tahoma, Trebuchet MS, Century Gothic, Calibri |
| Serif | Cambria, Times New Roman, Georgia, Constantia, Book Antiqua |
| Monoespaciadas | Courier New, Consolas, Lucida Console |
| Manuscritas / decorativas | Segoe Script, Segoe Print, Comic Sans MS, Impact, Lucida Handwriting |
| Matemática | Cambria Math |
| Nuevas de Office | Aptos, Aptos Narrow, Grandview, Seaford, Skeena, Tenorite |

Cómo funciona:
- **Lectura**: al importar un `.xlsx`/`.xlsm` se leen fuente, tamaño, negrita, cursiva, subrayado, color, relleno, bordes y alineación (incluidos colores de tema con tinte y de paleta indexada). Una fuente que no está en la lista (por ejemplo una de pago) se conserva con su nombre y aparece en «Otras fuentes del archivo».
- **Escritura**: el libro se exporta con un escritor OOXML propio, porque SheetJS Community no escribe estilos de celda. El archivo abre sin reparaciones en Excel, LibreOffice y Google Sheets.
- **Visualización**: el nombre se guarda siempre, pero la pantalla solo puede dibujar fuentes instaladas en el dispositivo. Segoe UI, Candara, Aptos y otras de Microsoft no existen en Android ni en macOS: ahí se ve una fuente parecida (hay una pila de alternativas por cada una) y la app avisa al elegirlas. Al abrir el archivo en un equipo que sí las tiene, se ven correctamente.
- **Formatos**: `.xls`, `.xlsb` y `.ods` se leen con sus datos y fórmulas, pero sin fuentes ni estilos; al guardar se obtiene un `.xlsx` con los datos.
- Para leer estilos hace falta `DecompressionStream` (Chrome/WebView 103+, Safari 16.4+, Firefox 113+). Si falta, se abren los datos y la app lo avisa. Escribir funciona en cualquier navegador.
- Los textos con ceros a la izquierda (`0123`) o de más de 15 dígitos se guardan como texto para no perder información; el resto de textos con aspecto numérico se guardan como número, como hace Excel.

## Compatibilidad y límites importantes

- SheetJS Community Edition lee muchos formatos comunes, pero no es un clon integral de Excel.
- Las macros VBA de XLSM no se ejecutan y no se garantizan al exportar.
- Los gráficos, tablas dinámicas, Power Query, conexiones externas, validaciones, controles, objetos incrustados y formatos complejos pueden no conservarse al convertir. Conserva siempre el original antes de editar archivos críticos.
- La evaluación de fórmulas es un motor local inicial y no implementa el 100% de las funciones, matrices dinámicas, referencias estructuradas, nombres definidos ni compatibilidad total con el motor de Excel. Fórmulas desconocidas pueden mostrar el valor almacenado del archivo si existe.
- La exportación XLSX incluye fórmulas (con su valor calculado, para que las vistas previas muestren resultados), datos, fuentes y formatos básicos. No se conservan estilos avanzados: formato condicional, temas de tabla, fuentes distintas dentro de una misma celda (texto enriquecido), grosor/color de cada borde (se escriben finos), ancho de columnas ni alto de filas.
- Los filtros y gráficos son herramientas iniciales. El gráfico es una vista previa y no se incrusta como objeto Excel en esta versión.
- La sincronización Supabase sube el libro activo. Todavía no implementa sincronización bidireccional, resolución automática de conflictos ni colaboración simultánea.
- La edición directa del archivo original solo se ofrece mediante el selector de archivos del navegador compatible con File System Access API y requiere permiso del usuario. En otros navegadores/Android se genera una copia descargable o compartible.

## Estructura

```text
Hoja-Colmena/
├── index.html
├── package.json
├── capacitor.config.json
├── app.js                 # interfaz y acciones
├── styles.css             # identidad visual y responsive
├── build.mjs              # prepara la carpeta www
├── serve.mjs              # servidor local de desarrollo
├── formulas.js            # referencias y evaluación de fórmulas
├── storage.js             # IndexedDB + fallback local
├── fonts.js               # catálogo de fuentes y utilidades
├── xlsx-reader.js         # lectura de estilos XLSX
├── xlsx-writer.js         # escritura XLSX con estilos y fórmulas
├── zip.js                 # lector/escritor ZIP
├── xml.js                 # analizador XML mínimo
├── formulas.test.mjs      # pruebas del motor de fórmulas
└── xlsx.test.mjs          # pruebas XLSX, estilos, ZIP y XML
```

## Licencias de dependencias

SheetJS Community Edition y Capacitor se instalan desde npm. Revisa las licencias y condiciones de cada dependencia antes de distribuir comercialmente la aplicación.
