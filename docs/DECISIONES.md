# GymTrack — Decisiones técnicas y reglas de negocio

Este documento recoge las decisiones de arquitectura y **todas las reglas que afectan a la progresión o a la integridad del historial**. Si una regla cambia, se cambia aquí y en sus tests (`tests/unit`).

## 0. Punto de partida

No existía código previo: el proyecto se construye desde cero. No hay limitaciones heredadas que conservar.

## 1. Arquitectura

| Capa | Decisión | Motivo |
|---|---|---|
| Aplicación | PWA estática (React 19 + TypeScript), empaquetada con esbuild | Instalable desde Safari, sin servidor propio, despliegue en cualquier hosting HTTPS |
| Datos en el dispositivo | IndexedDB (envoltorio propio, `src/data/idb.ts`) | Persistente, transaccional, mucho más capacidad que localStorage, funciona offline |
| Backend | Supabase (Postgres + Auth) mediante su API REST, sin SDK | Autenticación, copia remota y sincronización entre dispositivos |
| Estrategia | **Local-first**: la app siempre lee y escribe en IndexedDB; la sincronización es un proceso aparte | El entrenamiento nunca depende de la cobertura del gimnasio |
| Offline | Service worker propio que precachea la app | Abrir y usar la app sin conexión |
| Lógica de negocio | Funciones puras en `src/domain/` sin dependencias de UI ni almacenamiento | Testeable y sustituible (p. ej. otro motor de progresión) |

Dependencias de ejecución: solo `react` y `react-dom`. El arrastrar y soltar, las gráficas (SVG), el acceso a IndexedDB y el cliente de Supabase están escritos en el propio proyecto para reducir dependencias y tamaño.

### Métricas derivadas

No se guardan estadísticas acumuladas. Volumen, récords, 1RM estimado, recomendaciones, secuencia y calorías **se recalculan siempre a partir de las series originales**. Por eso editar o borrar una sesión actualiza inmediatamente gráficas, récords y recomendaciones.

## 2. Modelo de datos

Todas las entidades tienen `id` (UUID generado en el cliente), `createdAt`, `updatedAt` (ms) y `deletedAt` (borrado lógico). El borrado lógico es necesario para que una eliminación se propague a otros dispositivos.

| Entidad | Contenido clave |
|---|---|
| `profile` | Preferencias: descanso por defecto, inicio automático del descanso, sonido, vibración, pantalla encendida, objetivo de peso |
| `exercises` | Ficha reutilizable: nombre, grupo muscular, tipo, unidad, incremento, rango de reps, series, descanso, configuración de progresión, notas |
| `routines` | Nombre, descripción, notas, `position` (orden = secuencia) |
| `routineExercises` | Ejercicio dentro de una rutina con sus parámetros propios (series, rango, incremento, descanso, progresión) y su orden |
| `sessions` | Sesión realizada: rutina (id + nombre copiado), inicio, fin, estado, `countsForSequence`, intensidad percibida, notas |
| `sessionExercises` | Ejercicio realizado en una sesión, con **copia** de los objetivos vigentes ese día |
| `sets` | Serie individual: sesión, ejercicio, orden, peso, reps, estado, RIR/RPE, calentamiento, valores sugeridos, notas |
| `bodyweights` | Peso corporal con su fecha y hora reales |

Reglas de integridad:

- **El historial de un ejercicio está ligado a su `id`**, nunca al nombre. Renombrar no afecta al historial. Un mismo ejercicio en varias rutinas comparte historial.
- **Duplicar una rutina** copia las filas `routineExercises` pero apunta a los mismos `exerciseId`: no se duplican ejercicios ni estadísticas.
- **Las sesiones copian los objetivos** (series, rango, incremento) al empezar. Modificar o borrar una rutina después **no altera** sesiones pasadas. La sesión también guarda el nombre de la rutina por si la rutina se borra.
- Borrar una sesión no borra la rutina ni el ejercicio. Borrar una rutina no borra sus sesiones. Borrar un ejercicio lo oculta del catálogo pero conserva su historial.
- Cada serie guarda por separado los **valores sugeridos** (`sugWeight`, `sugReps`) y los **realizados** (`weight`, `reps`). La interfaz muestra los sugeridos atenuados hasta que se confirman.

## 3. Validez de los datos

- **Serie válida**: estado `done`, no es de calentamiento, repeticiones > 0 y peso informado (0 está permitido para peso corporal).
- **Sesión válida**: estado `completed` y al menos una serie válida.
- Estados de sesión: `active` (en curso), `draft` (guardada sin terminar, se puede reanudar), `abandoned` (no cuenta para nada salvo el historial), `completed`.
- Borradores, sesiones abandonadas, series pendientes y series de calentamiento **nunca** cuentan para progresión, récords, volumen ni secuencia.

## 4. Secuencia de rutinas

1. El orden de la lista de rutinas es la secuencia (A → B → C → A…).
2. La rutina sugerida es la **siguiente a la de la última sesión válida que cuenta para la secuencia**, según el orden **actual** (si reordenas, se aplica en la siguiente recomendación).
3. No se usan días de la semana ni tiempo transcurrido.
4. Sin sesiones previas, se sugiere la primera rutina.
5. **Política para rutinas iniciadas manualmente**: si inicias la rutina sugerida, la sesión cuenta para la secuencia. Si inicias otra, la app pregunta «¿Continuar la secuencia desde esta rutina?» (por defecto **No**). Si respondes No, la sesión se guarda y cuenta para estadísticas y progresión, pero la siguiente sugerencia no cambia. Este indicador se puede cambiar después desde el historial.
6. Si la rutina de la última sesión ya no existe, se usa la sesión anterior cuya rutina siga existiendo.

## 5. Métricas

- **Volumen** = Σ (peso × repeticiones) de las series válidas. Limitación: en ejercicios con peso corporal o asistidos solo cuenta la carga registrada, por lo que el volumen no es comparable con el de ejercicios con carga externa ni entre ejercicios distintos.
- **1RM estimado (Epley)** = peso × (1 + reps / 30); con 1 repetición es el propio peso. Es una estimación: por encima de 10 repeticiones se marca como de baja fiabilidad y por encima de 12 no se calcula.
- **Récords** (separados, nunca mezclados): máxima carga, máximas repeticiones con cada carga, mejor 1RM estimado y mayor volumen de una sesión. Un récord de volumen no se presenta como mejora de fuerza.
- **Récord en una sesión**: supera el mejor valor de todas las sesiones válidas **anteriores** a su fecha. La primera vez que se hace un ejercicio no se considera récord.

## 6. Motor de progresión (doble progresión)

Configuración por ejercicio dentro de la rutina (heredada de la ficha): series objetivo, rango mín–máx, incremento, RIR objetivo opcional, sesiones para subir (`upSessions`, por defecto 1) y sesiones para bajar (`downSessions`, por defecto 2). Tipo `none` desactiva las recomendaciones.

Se evalúan las sesiones válidas del ejercicio, de la más reciente hacia atrás:

1. **Carga de trabajo** = la carga más alta de las series válidas de la sesión. Solo las series con esa carga («series de trabajo») cuentan para subir o bajar. Si hubo series con otras cargas, la explicación lo indica. Así una pirámide no equivale a una sesión con carga uniforme.
2. **Sesión consolidada**: al menos *N* series de trabajo (N = series objetivo) llegan al máximo del rango. Si hay RIR objetivo y las series de trabajo registran RIR (o RPE, convertido como RIR = 10 − RPE), el RIR medio no puede ser menor que el objetivo.
3. **Sesión fallida**: al menos ⌈N/2⌉ series de trabajo quedan por debajo del mínimo del rango.
4. **SUBIR**: las últimas `upSessions` sesiones válidas con la misma carga están consolidadas. Siguiente carga = carga + incremento; objetivo: mínimo del rango en todas las series.
5. **BAJAR**: las últimas `downSessions` sesiones válidas con la misma carga han fallado. Siguiente carga = carga − incremento (nunca por debajo de 0); objetivo: dentro del rango.
6. **MANTENER** en el resto de casos. Objetivo: misma carga, +1 repetición en las series que no llegaron al máximo. Si la sesión falló pero aún no se cumple `downSessions`, se avisa.
7. **Estancamiento** (aviso, no cambia la recomendación): 3 sesiones válidas seguidas con la misma carga sin consolidar y sin aumentar el total de repeticiones de las series de trabajo respecto a la primera de ellas.
8. Sin historial válido no hay recomendación.

Las recomendaciones son orientativas y se presentan siempre con su explicación; no son una verdad fisiológica. El motor es una función pura (`src/domain/progression.ts`) con interfaz estable: se puede sustituir sin tocar la pantalla de entrenamiento.

## 7. Calorías

Se usa la fórmula estándar MET × peso (kg) × horas con valores de referencia del Compendium of Physical Activities para entrenamiento de fuerza:

| Intensidad indicada | Rango MET |
|---|---|
| Sin indicar | 3,5 – 6,0 |
| Suave | 3,0 – 3,5 |
| Moderada | 3,5 – 5,0 |
| Intensa | 5,0 – 6,0 |

Se muestra siempre como **intervalo**. Se usa el peso corporal registrado más cercano anterior a la sesión (o el más próximo si no hay anterior). Sin ningún peso registrado se usa 70 kg y se marca como orientativo. No se usan series, repeticiones ni kilos levantados.

## 8. Temporizador de descanso

- El estado guarda marcas temporales (`endsAt` o `remainingMs` si está en pausa) en IndexedDB. El tiempo restante se calcula como `endsAt − ahora`, de modo que sobrevive a pestañas suspendidas, pantalla bloqueada y cierres.
- Al llegar a cero: aviso visual, sonido (Web Audio) y vibración si el navegador la admite.
- **Limitación honesta**: Safari en iPhone no admite la API de vibración y no ejecuta código con la app en segundo plano. La app no promete alertas con la pantalla bloqueada; al volver muestra «Descanso terminado hace X s». Se ofrece mantener la pantalla encendida (Wake Lock) durante el entrenamiento.

## 9. Sincronización

- Cada tabla local tiene su tabla remota `gt_<entidad>` con `id`, `user_id`, `data` (JSON), `updated_at` (ms del cliente), `deleted_at` y `server_updated_at`. Seguridad por filas (RLS): cada usuario solo ve sus filas.
- **Subida**: filas marcadas como pendientes (`dirty`). **Bajada**: filas con `server_updated_at` posterior al último cursor (con 5 s de solape; aplicar dos veces es inocuo).
- **Conflictos**: gana la versión con `updatedAt` más reciente (last-write-wins por registro), tanto en el cliente como en el servidor (trigger SQL). Al ser datos de una sola persona, los conflictos reales son raros.
- La app indica siempre el estado real: «Solo en este dispositivo», «Sincronizado a las…», «N cambios pendientes» o el error. Nunca dice que los datos están respaldados si no lo están.
- Para no duplicar datos entre dispositivos, el catálogo de ejercicios de ejemplo **no** se crea automáticamente: se ofrece con un botón.

## 10. Exportación e importación

- Exportación: un JSON con todas las tablas (incluidos borrados lógicos) y versión de formato.
- Importación: se valida la estructura y cada registro; se fusiona **por `id`** conservando la versión más reciente. Importar dos veces el mismo archivo no duplica nada. Se muestra un resumen antes de aplicar.

## 11. Prevención de errores

- Solo puede haber un entrenamiento activo: al iniciar otro, se ofrece reanudar el existente.
- Los botones de finalizar se bloquean mientras se guarda (evita dobles toques).
- El historial marca como «posible duplicado» las sesiones de la misma rutina iniciadas con menos de 10 minutos de diferencia.
- Toda eliminación pide confirmación.
- Se solicita almacenamiento persistente (`navigator.storage.persist`) y se muestra el resultado en Configuración.
- Safari puede borrar los datos de una web que no se usa durante 7 días **si no está instalada** en la pantalla de inicio; instalada, ese límite no aplica. Recomendación: instalarla y activar la sincronización o exportar copias.

## 12. Plan de ejecución

1. Dominio puro + tests (secuencia, métricas, récords, progresión, calorías, peso, temporizador, importación).
2. Capa de datos (IndexedDB, repositorio, sincronización) + SQL de Supabase.
3. Interfaz: inicio, entrenamiento + temporizador, rutinas y ejercicios, historial, progreso, peso, configuración.
4. PWA: manifest, iconos, service worker.
5. Verificación de los 14 criterios de aceptación en navegador con pantalla de iPhone.

## 13. Biblioteca de ejercicios

- Catálogo fijo dentro de la app (`src/domain/library/`), no en la base de datos: no se sincroniza ni se exporta, y se actualiza con cada versión. 77 ejercicios habituales de gimnasio (máquina, polea, mancuernas, barra, peso corporal y cardio).
- Cada entrada tiene: material, patrón de movimiento, músculos principales y secundarios (19 músculos, `muscles.ts`), MET de referencia, colocación, técnica y errores comunes (textos propios) e imágenes de inicio y final.
- Imágenes: Free Exercise DB (dominio público), reducidas a 480 px y servidas desde la propia app (`public/ex/`), así que el service worker las precarga y funcionan sin conexión.
- **Vínculo con los ejercicios propios**: campo opcional `libraryId` en `exercises`. Es un campo nuevo y opcional: los datos antiguos siguen siendo válidos sin migración y la identidad e historial del ejercicio no cambian. La app sugiere el vínculo por nombre (`matchByName`: nombre o alias sin tildes ni mayúsculas; si no, el alias más largo contenido en el nombre) y el usuario lo confirma y guarda.
- «Añadir a mis ejercicios» crea un ejercicio propio vinculado (o abre el que ya lo está). Si ya existe uno con el mismo nombre, se añade el sufijo «(biblioteca)».
- **Alternativas** (para variar, no por lesión): mismo patrón de movimiento primero (+100), después músculos principales en común (+10 cada uno) y, a igualdad, material distinto (+1). Mínimo un músculo principal en común. El cardio solo se alterna con cardio. Máximo 6.
- **«Añadir ejercicio»** (rutina, entrenamiento o sesión histórica) muestra primero los ejercicios propios y debajo, bajo «Biblioteca», las entradas que coinciden con la búsqueda y aún no están vinculadas a ningún ejercicio propio (`pickableLibrary`). Elegir una crea el ejercicio propio vinculado y lo añade en el mismo paso.
- Los nombres siguen el vocabulario de gimnasio en España (mariposa, mariposa inversa, remo horizontal, pulldown, remo bajo, remo en T), con el nombre en inglés o alternativo como alias.
- Tests: `tests/unit/library.test.ts`.

## 14. Cardio

- Un ejercicio es de cardio si su campo opcional `mode` vale `'cardio'` o si está vinculado a un cardio de la biblioteca (cinta, bicicleta, elíptica, remo, escaladora). Objetivos fijos: 1 tramo, sin descanso ni progresión.
- Cada tramo es una fila de `sets` con campos opcionales nuevos: `durationMin` (minutos), `cardioIntensity` (baja, media, alta) y, solo en la cinta, `speedKmh` e `incline` (0, baja, media, alta). `weight` y `reps` quedan vacíos. Son campos nuevos y opcionales: los datos antiguos no necesitan migración.
- **Nunca cuenta para fuerza**: al no tener peso ni repeticiones, un tramo no es una serie válida (§3), así que no entra en progresión, récords ni volumen. Una sesión solo de cardio no es una sesión válida y no avanza la secuencia.
- Un tramo se completa con minutos > 0. Al empezar una sesión se precarga con los valores del último tramo hecho con ese ejercicio. Al finalizar la sesión, los tramos pendientes se eliminan aunque estén precargados.
- **Fase según la posición** (no se guarda): antes del primer ejercicio de fuerza = calentamiento; después del último = enfriamiento; entre medias o en una sesión solo de cardio = cardio. Al añadir un cardio a una rutina o sesión con ejercicios, la app pregunta si va al principio o al final.
- Tests: `tests/unit/cardio.test.ts`.

## 15. Calorías por ejercicio

Sustituye a la estimación global de §7 cuando la sesión tiene series o tramos hechos (si no, se mantiene §7). Siempre es un intervalo y una estimación.

- **Peso corporal**: el registrado más cercano anterior a la sesión (§7); sin registros, 70 kg y se marca como orientativo.
- **Cardio**: MET × kg × minutos registrados, ±10 %. MET por máquina e intensidad (Compendium, tabla `CARDIO_MET`; sin intensidad se usa media). En la cinta con velocidad se usa la ecuación del ACSM (caminar < 8 km/h: VO2 = 0,1·v + 1,8·v·i + 3,5; correr: 0,2·v + 0,9·v·i + 3,5; v en m/min). Inclinación: 0 = 0 %, baja = 3 %, media = 7 %, alta = 12 %.
- **Fuerza**: MET del ejercicio en la biblioteca (6,0 multiarticular grande, 5,0 multiarticular de tren superior, 3,5 aislamiento, 3,8 core; 4,5 si no está vinculado) × kg × tiempo estimado. Tiempo = 45 s por serie válida + descanso configurado entre series (máx. 5 min). Si el tiempo de fuerza estimado supera la duración real de la sesión menos el cardio, se ajusta proporcionalmente. Intervalo −15 % / +10 %.
- **Kilos levantados**: se suma el trabajo mecánico Σ(carga × reps × 9,81 × 0,5 m) / 25 % de eficiencia. Es pequeño frente al gasto total, pero hace que más carga = más gasto.
- Total de la sesión = suma de los ejercicios.
- Tests: `tests/unit/exerciseCalories.test.ts`.

## 16. Mapa de calor muscular

- En cada rutina (y en la ficha de la biblioteca) se muestra una figura de frente y de espalda con los 19 músculos de §13 coloreados.
- Valor por músculo = Σ series objetivo del ejercicio en la rutina × 1 si es músculo principal, × 0,5 si es secundario. Solo cuentan los ejercicios vinculados a la biblioteca; el cardio nunca cuenta. Los ejercicios sin vincular se avisan aparte.
- Color en 4 niveles por cuartos respecto al músculo más trabajado de la rutina (nivel = ⌈valor / máximo × 4⌉); gris = sin trabajo. Debajo, la lista ordenada con barras y los músculos sin trabajo.
- Es una función pura (`src/domain/muscleMap.ts`); no se guarda nada. Tests: `tests/unit/muscleMap.test.ts`.

## 17. Rutinas predefinidas

- Catálogo fijo dentro de la app (`src/domain/templates.ts`), como la biblioteca: no se guarda en la base de datos ni se sincroniza. Más de 20 rutinas en 9 familias: full body, torso/pierna, upper 1 empujes / upper 2 tracciones, empuje/tracción/pierna, por grupos musculares, core (sola, + lower, + upper), glúteo y pierna, express y cardio + fuerza.
- La pantalla Rutinas tiene dos bloques: «Mis rutinas» (las propias, que forman la secuencia) y «Rutinas predefinidas» (no entran en la secuencia).
- **Usar una plantilla la copia como rutina propia** al final de la secuencia, con las series, repeticiones y descansos de la plantilla (el incremento y la progresión salen de la ficha del ejercicio; el cardio usa sus objetivos fijos, §14). A partir de ahí es una rutina normal: cambiar la plantilla en una versión futura no la modifica.
- Si el nombre ya existe se añade «(2)», «(3)»… (`freeRoutineName`). En las familias que son un programa (full body, torso/pierna, upper, push/pull/legs, grupos musculares) se puede añadir el programa completo de una vez.
- **Sin duplicar ejercicios ni partir historiales** (`resolveExercise`): para cada ejercicio se usa el propio vinculado a esa entrada de la biblioteca; si no hay, uno propio sin vincular cuyo nombre corresponde (`matchByName`), sin modificarlo; si tampoco, se crea desde la biblioteca (`addFromLibrary`).
- No hay campos nuevos: se crean rutinas y ejercicios con el formato de siempre.
- Tests: `tests/unit/templates.test.ts`.

## 18. Flechas de peso de 5 en 5

- En la sesión, las flechas +/− del peso suben o bajan siempre **5 kg**, en todos los ejercicios (casi ninguna máquina permite saltos menores). Petición de Carlos, 17/12/2026.
- Es un paso fijo (`WEIGHT_ARROW_STEP` en `src/domain/weightStep.ts`), independiente del «Incremento» de cada ejercicio, que sigue usándose para la progresión recomendada. Se puede escribir a mano cualquier peso (p. ej. 62,5).
- Sin cambios de datos. Tests: `tests/unit/weightStep.test.ts`.

## 19. Carta de fuerza (polígono por grupo muscular)

- Arriba de la pantalla Progreso, un polígono «estilo FIFA» con los 6 grupos de §13 (Pecho, Espalda, Hombro, Brazos, Pierna, Core). Petición de Carlos, 20/12/2026. La evolución de pesos de cada ejercicio ya existía (Progreso → ejercicio → gráfica «Carga»).
- **Nivel** (por defecto): por ejercicio, mejor 1RM estimado (Epley, §4) de los últimos 90 días ÷ peso corporal (último pesaje; sin pesaje, 70 kg y se avisa), frente a una referencia orientativa de nivel intermedio de ese ejercicio (`REF` en `src/domain/strengthRadar.ts`; mancuernas por mancuerna). 100 = referencia, tope 200. El grupo es la media de sus ejercicios; cada ejercicio cuenta en los grupos de sus músculos principales. No puntúan peso corporal, asistidos ni cardio.
- **Kilos movidos**: peso × reps de los últimos 28 días por grupo; principal × 1, secundario × 0,5 (como §16).
- Si un ejercicio no está vinculado a la biblioteca se usa `matchByName` solo para este cálculo (no se guarda nada). Para afinar, vincularlo en su ficha.
- Las referencias son aproximadas (sobre todo en máquinas, que varían entre marcas): sirven para comparar grupos entre sí, no como medida absoluta.
- Sin cambios de datos. Tests: `tests/unit/strengthRadar.test.ts`.

## 20. Gráfica global de ejercicios

- En Progreso, «Evolución de todos los ejercicios»: carga máxima de cada sesión de todos los ejercicios de fuerza (sin cardio: ni los marcados como cardio ni los que corresponden a cinta, bici, elíptica… de la biblioteca, aunque se apuntaran con kilos) en una sola gráfica, cada uno de un color. Petición de Carlos, 20/12/2026.
- Debajo, una casilla por ejercicio para mostrarlo u ocultarlo, más «Marcar todos» / «Desmarcar todos». La selección se recuerda en el dispositivo (`localStorage`, clave `gymtrack.globalChart.hidden`); no es un dato de entrenamiento y no se sincroniza.
- Dos escalas: kg, o «% de mejora» respecto a la primera sesión del periodo (`percentFromFirst` en `src/domain/metrics.ts`) para comparar ejercicios con pesos muy distintos. Mismos periodos que la gráfica de cada ejercicio.
- Sin cambios de datos. Tests: `tests/unit/metrics.test.ts`.

## 21. Series ascendentes (forma de entrenar de Carlos)

- Ajuste global en Configuración → «Series ascendentes» (`profile.setStyle = 'ascending'`; sin valor = series rectas, como siempre). Petición de Carlos, 21/12/2026: la primera serie de aproximación (RIR 4), la segunda a RIR 1-2 y la última al fallo, subiendo peso.
- Con el ajuste activo, el motor (`recommendAscending` en `src/domain/progression.ts`) mira solo la serie más pesada (si hay varias, la última): es la que va al fallo.
  - SUBIR si llega al máximo del rango en `upSessions` sesiones seguidas con esa carga; BAJAR si queda por debajo del mínimo en `downSessions` seguidas; si no, MANTENER con +1 repetición en esa serie.
  - El plan de la próxima sesión (`plan`) conserva la escalera de la última sesión: todas las series se mueven lo mismo que la top (± incremento) y las de aproximación mantienen sus repeticiones.
  - Al empezar la sesión (§23) se rellena cada serie con su peso y repeticiones del plan.
- Con series rectas el motor de §6 no cambia. Sin cambios de formato: campo opcional en el perfil.
- Tests: `tests/unit/ascending.test.ts`.

## 22. Fecha de inicio

- Configuración → «Fecha de inicio»: las sesiones anteriores a ese día (hora local, el propio día cuenta) dejan de contar. Petición de Carlos, 24/12/2026: empezó el 13/12 y lo anterior eran pruebas y otro gimnasio.
- Afecta a todo lo que se calcula con sesiones: gráficas, récords, tendencia, carta de fuerza, «última vez», recomendación de carga, secuencia de rutinas, último entreno y entrenos de la semana. Un ejercicio sin sesiones desde esa fecha empieza sin peso sugerido.
- Peso corporal: la gráfica, las medias semanales y el cambio del periodo empiezan en esa fecha. El peso actual, la lista de registros y el peso usado para calorías y carta de fuerza siguen usando todos los registros.
- **No borra nada**: el historial oculta las sesiones anteriores tras un botón, las copias JSON las incluyen y al quitar la fecha vuelve a contar todo.
- Campo nuevo y opcional en el perfil (`profile.startDate`, 'AAAA-MM-DD'): sin valor cuenta todo, así que no necesita migración. Se sincroniza con la cuenta y es propio de cada usuario.
- Lógica en `src/domain/startDate.ts`; el filtro se aplica en `countedSessions` (`src/data/queries.ts`). Tests: `tests/unit/startDate.test.ts`.

## 23. Pesos sugeridos automáticos

- Al empezar una rutina, añadir un ejercicio o cambiarlo por otro, cada serie viene con el peso y las repeticiones de la recomendación (§6 o §21), sin pulsar nada. Petición de Carlos, 28/12/2026. Antes venían los de la última sesión.
- La tarjeta que mostraba la sugerencia muestra ahora lo que se hizo en la última sesión, para comparar. El objetivo y los motivos quedan en el desplegable.
- Siguen siendo valores sugeridos (`sugWeight`, `sugReps`): salen atenuados y solo cuentan al marcar la serie como hecha.
- Con series rectas, si la última sesión tuvo cargas distintas se conserva esa escalera y todas las series se mueven lo mismo que la más pesada, para no poner la carga máxima en las de aproximación.
- Sin recomendación (progresión desactivada) se sugieren los valores de la última sesión; sin historial, nada. Las series de calentamiento repiten las de la última sesión.
- «Repetir como nuevo entrenamiento» sigue copiando la sesión elegida. En ese caso, o en una sesión empezada con una versión anterior, aparece el botón «Poner pesos sugeridos».
- Sin cambios de datos. Lógica en `plannedSets` (`src/domain/progression.ts`). Tests: `tests/unit/plannedSets.test.ts`.

## 24. Esfuerzo que toca en cada serie

- Entrenando, debajo de cada serie de trabajo se ve su objetivo. Con «Series ascendentes» (§21): la primera RIR 4 (si hay más de dos), las intermedias RIR 1-2 y la última al fallo. Con series rectas, el RIR objetivo del ejercicio si está configurado; si no, nada. Petición de Carlos, 28/12/2026.
- Depende de la posición, así que se recalcula al añadir o quitar series. Es una guía: el RIR real se sigue apuntando aparte y no se rellena solo.
- Lógica en `effortTarget` (`src/domain/progression.ts`). Tests: `tests/unit/pain.test.ts`.

## 25. Molestias

- En cada ejercicio de fuerza de la sesión se puede marcar, con un toque, si molestó el hombro, la rodilla u otra zona (también al editar el historial). Petición de Carlos, 28/12/2026.
- La siguiente vez que toca ese ejercicio se avisa y la recomendación nunca es SUBIR: si tocaba subir, se mantiene la carga y se explica. BAJAR y MANTENER no cambian.
- Solo cuenta la última vez que se hizo: si se repite sin marcar molestias, vuelve a poder subir. Si el ejercicio se saltó (sin series ni molestias), esa vez no cuenta.
- Es un registro, no un consejo médico: la app no baja el peso por su cuenta.
- Si se cambia por otro ejercicio durante el entrenamiento con molestias marcadas, el que molestó conserva sus series hechas y la marca, y el nuevo se añade detrás.
- Campo nuevo y opcional `sessionExercises.painZones`: sin valor = sin molestias, así que no necesita migración. Lógica en `src/domain/pain.ts`. Tests: `tests/unit/pain.test.ts`.

## 26. Semana contra objetivo

- Inicio muestra «Esta semana: 2 de 4», los días entrenados y las últimas 8 semanas (lunes a domingo) con su número de entrenos en color: verde = objetivo cumplido, amarillo = uno menos, rojo = por debajo. Petición de Carlos, 1/1/2027 (4 por semana, 3 en una mala).
- La semana en curso sale en gris hasta cumplir el objetivo: todavía no se juzga. No aparecen las semanas anteriores al primer entreno ni la que parte la fecha de inicio (§22).
- El objetivo se cambia en Configuración → «Entrenos por semana». Campo nuevo y opcional `profile.weeklyGoal`; sin valor = 4, así que no necesita migración.
- Solo cuentan sesiones válidas (§3). Lógica en `src/domain/adherence.ts`. Tests: `tests/unit/adherence.test.ts`.

## 27. Revisión de 4 semanas

- Pantalla `/review` (desde Inicio y Progreso): responde a si se baja de peso sin perder fuerza. Petición de Carlos, 1/1/2027. Compara las dos últimas semanas con las dos anteriores, así que sirve desde las 4 semanas de datos.
- **Peso:** media de cada mitad y kg por semana entre ambas. Hacen falta dos pesajes por mitad y una semana de separación media.
- **Fuerza:** mejor serie de cada mitad con `peso × (1 + reps/30)`. Al comparar un ejercicio consigo mismo no se corta en 12 repeticiones, como sí hace el 1RM estimado (§5). Sin carga cuentan las repeticiones. Hasta ±2 % se mantiene (una repetición más con la misma carga ya es más).
- **Conclusión:** necesita el peso y 3 ejercicios comparables. «Pierdes fuerza» = bajan más de un tercio. El peso se mueve a partir de 0,1 kg por semana.
- La fuerza es una pista sobre el músculo, no una medida, y la pantalla lo dice. Cardio excluido. Sin cambios de datos.
- Lógica en `src/domain/review.ts`. Tests: `tests/unit/review.test.ts`.

## 28. Peso desde Prime

- El peso se apunta en Prime y GymTrack lo lee. Decisión de Carlos, 1/1/2027: apuntarlo una sola vez, y Prime ya tiene las medias y el objetivo del arco. Por eso GymTrack no lleva la línea del plan de peso.
- **Permiso mínimo:** `supabase/prime-pesos.sql` se ejecuta en el Supabase de Prime y crea `prime_pesos(clave)`, que devuelve solo fecha y peso de esa cuenta. No se reutiliza la clave del aviso diario (`prime_datos`) porque da acceso a todos los datos.
- La clave se pega en Configuración → «Conexión con Prime» y se guarda solo en ese dispositivo: no va en las copias JSON ni se sincroniza. La URL y la clave pública de Prime van en `netlify.toml` (`GT_PRIME_URL`, `GT_PRIME_ANON_KEY`); sin ellas la sección no aparece.
- Se lee al abrir la app, al volver a ella (una vez por minuto como mucho) y con «Actualizar». Si falla, la app sigue con los pesajes que ya tenía y lo dice en la pantalla Peso. En Prime solo escribe las calorías de los entrenos (§29).
- Cada pesaje es un registro normal de `bodyweights` con id `prime-AAAA-MM-DD` a las 8:00, así que gráfica, medias, calorías, carta de fuerza y revisión (§27) funcionan igual. Sin migración.
- Corregir o borrar un peso en Prime lo corrige o borra aquí. Una respuesta vacía no borra nada. Los apuntados a mano en GymTrack no se tocan, y ese día no se importa el de Prime para no contarlo dos veces.
- Conectado, la pantalla Peso no deja apuntar ni editar los de Prime. Al desconectar, los ya leídos se quedan.
- Lógica en `src/domain/primeWeights.ts` y `src/data/prime.ts`. Tests: `tests/unit/primeWeights.test.ts`.

## 29. Calorías de los entrenos hacia Prime

- Decisión de Carlos, 2/1/2027: en el gym cuentan las calorías de GymTrack y el resto del día, las del reloj (Garmin). La mezcla la hace Prime; GymTrack solo envía lo suyo.
- Se envía cada sesión completada con alguna serie válida, desde la fecha de inicio (§22): inicio, fin, centro del intervalo de §15 y los minutos a los que corresponde. Con esos minutos Prime quita el reposo, que el MET incluye y el reloj ya cuenta aparte.
- **Permiso:** `supabase/prime-gym.sql` crea `prime_gym(clave, datos)` en el Supabase de Prime. Usa la clave de §28, para no pegar otra, y solo puede escribir ese registro.
- Se envía a los 3 segundos de un cambio y al abrir la app, solo si algo ha cambiado. Sin conexión se reintenta al volver a ella. Un entreno corregido se corrige en Prime; uno borrado se borra.
- El último envío se guarda junto a la clave, solo en ese dispositivo. Sin migración.
- Lógica en `src/domain/primeGym.ts` y `src/data/prime.ts`. Tests: `tests/unit/primeGym.test.ts`.
