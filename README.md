# ¿Quién toca primero? (presiona y adivina)

Juego en tiempo real para grupos: uno crea una sala, los demás se unen con el código, y se ve quién toca primero en cada ronda, con el tiempo en segundos.

Corre en **Cloudflare Workers** con **Durable Objects**: cada sala guarda sus rondas, toques y jugadores en la nube. No hace falta ningún servidor en un celular.

## Estructura

- `src/index.js`: API de salas (Worker) y clase `Room` (Durable Object).
- `public/index.html`: la app (crear o unirse, botón de tocar, tabla de jugadores).
- `public/manifest.json`, `public/icon-*.png`: para instalarla como app desde el navegador.
- `wrangler.toml`: configuración de despliegue.

## Desplegar (una sola vez)

Requiere Node.js y una cuenta gratuita de Cloudflare.

```
npm install -g wrangler
wrangler login
wrangler deploy
```

Al terminar, muestra un link `https://presiona-y-adivina.TU-USUARIO.workers.dev`. Ese link es para todos.

## Usar

1. Abrí el link.
2. **Crear sala** (vos sos el anfitrión) o **Unirse a una sala** con el código.
3. Cada uno toca el botón; el primero queda arriba con 🏆.
4. El anfitrión puede iniciar una nueva ronda o cerrar la sala.

## Desarrollo local

```
wrangler dev
```
