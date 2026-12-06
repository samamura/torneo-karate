# Torneo de Karate

App para organizar torneos de karate: configuración, llaves de kumite, kata con 3 o 5 jueces, pantalla para el público, panel del organizador y resultados. Funciona sin internet: todo se guarda en la notebook (IndexedDB).

## Uso

```powershell
npm install
npm run dev        # desarrollo en http://localhost:5173
npm run build      # versión para instalar (carpeta dist/)
npm run preview    # sirve dist/ para probar la versión instalable
npm test           # tests de reglas (kata, kumite, categorías, Excel)
```

**Publicación:** el repositorio está conectado a Vercel; cada push a `main` publica una versión nueva y las notebooks con la app instalada se actualizan solas. `vercel.json` hace que las direcciones como `/t/.../mesa/1` funcionen al recargar.

Desde el navegador (Chrome o Edge), con la versión de `npm run preview` o publicada, se puede **instalar como app** (ícono de instalar en la barra de direcciones). Una vez instalada abre sin internet.

## Flujo del torneo

1. **Inicio → Nuevo torneo → Configurar** (5 pasos): datos y logos, reglamento, categorías, competidores (Excel con plantilla) y llaves con tatamis.
2. **Panel del organizador**: estado de cada tatami, asignación de categorías, alertas, medallero y exportación a Excel.
3. **Mesa** (`Abrir mesa` en cada tatami): marcador de kumite o carga de kata. `Abrir pantalla del público` abre una segunda ventana para el TV o proyector.
4. **Varias notebooks sin internet**: el organizador usa «Exportar paquete para mesas»; cada mesa lo abre con «Importar paquete». Al terminar, cada mesa usa «Exportar resultados» y el organizador «Importar resultados de una mesa». Cada categoría tiene un solo tatami dueño, así no hay conflictos.

## Nube (opcional)

Con la nube, todas las notebooks del torneo se sincronizan en vivo y la pantalla del público se puede abrir por link en cualquier TV, tablet o celular. Si se corta internet se sigue trabajando: todo queda guardado en la notebook y se sube al volver.

1. Crear un proyecto gratis en [supabase.com](https://supabase.com).
2. **SQL Editor → New query**: pegar `supabase/schema.sql` y **Run** (se puede volver a correr cuando cambie).
3. **Authentication → Sign In / Providers**: activar **Allow anonymous sign-ins**.
4. Copiar la **Project URL** (botón **Connect**) y la **Publishable key** (**Project Settings → API Keys**; sirve también la `anon` de *Legacy API keys*). Nunca la *secret* / *service_role*:
   - en local, en `.env.local` (ver `.env.example`);
   - en Vercel, en **Settings → Environment Variables** (`VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY`), y volver a publicar.

Uso: el organizador pone la contraseña del torneo (paso 1) y en el panel toca **Activar nube**; aparece un código de 6 letras. En cada mesa: **Inicio → Unirse con código**, con ese código y la contraseña. El link de la pantalla del público está en «Copiar link» (panel) y «Copiar link de pantalla» (mesa).

Cómo funciona: cada notebook escribe primero en su base local y anota el cambio en una cola (`src/nube/salida.ts`); `src/nube/sync.ts` la sube, baja el torneo al conectarse y recibe los cambios en vivo. Gana la versión más reciente de cada fila y lo que todavía no se subió nunca se pisa. Cada notebook entra con una sesión anónima; solo quien se unió con código y contraseña lee o escribe el torneo (reglas en `supabase/schema.sql`). La pantalla pública solo recibe nombres, dojos y puntajes.

## Reglas (portadas de las herramientas anteriores)

- **Kumite**: puntos simples (clic +1, clic derecho −1), penalizaciones mubobi ×3, jogai ×4, atenai ×3. Espacio = reloj, Ctrl+Z = deshacer, Backspace pide confirmación para reiniciar. Empate: hantei. Podio con dos terceros.
- **Kata 3 jueces**: se descarta la nota más alta. Desempate solo si afecta al podio. Criterio: total, nota válida más baja.
- **Kata 5 jueces**: se descartan la más alta y la más baja. Desempate en todos los puestos. Criterio: total, válida más baja, válida más alta.
- Si sigue el empate: ronda extra; con 3 o más empatados, otra ronda; con 2, hantei (rojo / blanco).
- **Kata con varias rondas** (opcional, paso 2): 1, 2 o 3 rondas y cuántos pasan a la siguiente. Cada ronda arranca de cero y sale primero el peor clasificado. En las rondas previas solo se desempata el empate que queda partido por el corte; la final usa las reglas de arriba. Si una categoría tiene menos competidores que los que pasan, esa ronda se saltea.
- **Contraseña** (opcional, paso 1): como en las herramientas anteriores, se pide al abrir el panel, la configuración y las mesas. La elige el organizador, se guarda solo su hash y viaja con el paquete para mesas. La pantalla del público no la pide. Si se olvida no se recupera.

## Código

- `src/logic/` reglas puras con tests: `kata.ts`, `kumite.ts`, `categorias.ts`, `excel.ts`, `resultados.ts`, `torneo.ts` (operaciones sobre la base), `mesa.ts`.
- `src/pages/` pantallas: `Inicio`, `Configuracion`, `Panel`, `Mesa` (`MesaKumite`, `MesaKata`), `Publica`, `Llaves`.
- `src/db.ts` base local (Dexie). La tabla `eventos` registra cada acción y es la base para sincronizar con la nube en la etapa 2.

## Pendiente (etapa 2)

- Repechaje en kumite (no estaba en las herramientas anteriores).
