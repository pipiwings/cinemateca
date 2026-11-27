# CINEMATECA — primera versión

Aplicación web progresiva (PWA) sin dependencias ni compilación: HTML, CSS y JavaScript.

## Poner en marcha (en la PC)

1. Hacer doble clic en `iniciar.bat` (usa Python, ya instalado) o ejecutar:
   `python -m http.server 8765 --directory cinemateca` y abrir <http://localhost:8765>.
2. La primera vez pide una **clave de TMDB** (gratuita):
   crear cuenta en themoviedb.org → Ajustes → API → solicitar clave de uso personal →
   pegar la «API Key» o el «API Read Access Token».

### Ícono en el escritorio

El acceso directo **CINEMATECA** del escritorio ejecuta `abrir-cinemateca.vbs`: si el servidor no está
funcionando lo inicia sin ventana (`servidor.pyw`) y abre la app en su propia ventana de Chrome.
El servidor queda en segundo plano hasta apagar o reiniciar la computadora.

## Usarla en el teléfono e instalarla

Para instalarla como aplicación en el teléfono hace falta publicarla con HTTPS. La carpeta
`cinemateca/` se puede subir tal cual a GitHub Pages, Netlify o Cloudflare Pages (sitios estáticos gratuitos).
Después: abrir la dirección en Chrome del teléfono → menú → «Instalar aplicación».

## Sincronización entre dispositivos (opcional, una sola vez)

1. Crear un proyecto gratuito en supabase.com.
2. SQL Editor → pegar el contenido de `supabase.sql` → Run.
3. En CINEMATECA → Ajustes → Sincronización: pegar la URL del proyecto y la clave pública `anon`
   (Supabase → Project Settings → API).
4. Crear cuenta (correo + contraseña), confirmar el correo e ingresar. Repetir el ingreso en cada dispositivo.

La sincronización es por registro y gana la modificación más reciente. El respaldo JSON
(Ajustes → Respaldo) es independiente de cualquier servicio y se puede reimportar.

## Qué hace

- **Búsqueda** de películas, series y documentales reales (TMDB): título original, traducido o alternativo,
  personas (director, actores → filmografía), año (`terminator 1984`). **Exploración** por géneros (incluir/excluir),
  temas, años, plataforma y país.
- **Dónde ver** por país elegido (independiente del idioma): suscripción, gratis, con anuncios, alquiler, compra.
  Datos de JustWatch vía TMDB, con fecha de consulta. Sin enlace directo, el botón abre el *buscador* de la plataforma
  y lo indica. Con una clave opcional de Streaming Availability (RapidAPI) aparecen enlaces directos a la obra.
- **Colección**: Ya vi / Viendo / Quiero ver, valoración 1–10, varios visionados con comentario por fecha,
  anotaciones libres, géneros y etiquetas propios, fichas compactas expandibles, edición de cualquier dato
  (título, sinopsis, póster, etc.), fichas manuales para obras fuera de TMDB.
- **Filtros combinados** visuales: tocar un género o etiqueta alterna incluir (+) → excluir (−); modo «todas» o
  «cualquiera»; años, valoración, tipo, estado, texto. Orden por valoración, año, título, código, visionado.
- **Relaciones** explícitas (secuela, precuela, remake, adaptación, inspiración, universo, temática similar,
  personalizada) navegables, con sugerencias de saga de TMDB.
- **Similares**: desde la búsqueda, la ficha o la colección, obras parecidas (recomendaciones de TMDB y obras del
  mismo género y temas), con opción de ocultar las ya vistas.
- **Listas**: a mano (ordenables, sin cambiar el estado de las obras; botón «Lista» en búsqueda, ficha y colección)
  y automáticas (un filtro guardado, p. ej. «Años 80»: se completan solas). Progreso «4 de 12 vistas»,
  índice imprimible en el orden de la lista. Se incluyen en el respaldo y la sincronización.
- **Series**: temporadas desplegables, episodios vistos, temporada completa, progreso, siguiente episodio,
  «al día» vs. «terminada», valoración y notas por temporada, comentario opcional por episodio.
- **Galería** contraída (evita spoilers) con imágenes propias.
- **Identificadores permanentes** `F-0001` (película), `S-0001` (serie), `D-0001` (documental).
- **Impresión / PDF**: fichas A5 a doble cara (anverso: obra; reverso: experiencia personal), hojas
  complementarias cuando el texto no cabe (sin achicar la letra), imposición 2 × A5 en A4 con volteo configurable,
  índices alfabético, por código, géneros, etiquetas y relaciones. Se genera con «Imprimir → Guardar como PDF».
- **Idiomas** independientes: interfaz (es / en-US), títulos, sinopsis y país de streaming.

## Pendiente (etapas siguientes)

- Control remoto de Android TV y Roku (requiere un componente nativo o un puente en la red local).
- Fichas especiales desplegables (diseño manual, fuera de la aplicación).
- Ajuste fino del diseño editorial de las fichas.

Este producto usa la API de TMDB pero no está avalado ni certificado por TMDB.
