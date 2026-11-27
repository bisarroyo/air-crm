# Importar registros de Google Sheets al CRM

Endpoint implementado: `POST /api/webhooks/google-sheets`.

En producción la URL será `https://TU-DOMINIO-DEL-CRM/api/webhooks/google-sheets`.
Usar el dominio donde publiques este repositorio. La configuración local solo
identifica `http://localhost:3000`; Google no puede llamar a ese localhost.
El código está preparado en el repositorio; requiere migración, variables y
un despliegue antes de utilizarse desde Google. No se verificó un dominio de
producción: la conexión de Vercel devolvió 403 por falta de acceso al equipo.

## Reglas

- Solo acepta `lead_status` exactamente `CREATED`.
- Exige correo válido, nombre, teléfono, ciudad y nivel de formación no vacíos.
  Nombre, ciudad y nivel de formación: máximo 250 caracteres; correo: 254.
  Teléfono: entre 8 y 15 dígitos, admite formato `p:+506 8888-7777` y separadores
  comunes. Se normaliza Costa Rica a ocho dígitos para buscar coincidencias.
- Busca por correo (sin distinguir mayúsculas ni espacios exteriores) **o**
  teléfono dentro de la organización configurada. No adopta clientes de otras
  organizaciones ni clientes históricos con `organization_id` vacío.
- Si no existe: crea cliente, estado **Nuevo**, prioridad **1 (Baja)**.
- Si existe: actualiza los cinco campos del perfil, estado **Nuevo**, prioridad
  **3 (Recontactado)**. Conserva otros datos como presupuesto, notas e historial.
- En ambos casos: asigna a `0vd84cJDrYloFlFJRdErhuztO9J9jwaI`, país `Costa Rica`,
  `travelTime: "0"`, `referralId: 7` (Publicidad).
- El estado se resuelve por el nombre activo `Nuevo`, sin asumir su ID.
  Se comprueba que existan las prioridades activas 1 y 3, referido 7 y membresía
  del asesor en la organización. Confirmar las etiquetas de esos IDs en el CRM.
- Si correo/teléfono coinciden con varios clientes: 409, sin modificar ninguno.
- Cada envío utiliza un UUID persistido en `__crm_event_id`. Reintentar el mismo
  envío devuelve la confirmación original y no vuelve a cambiar la prioridad ni
  el estado. Una fila nueva debe tener un UUID nuevo, aunque sea el mismo cliente.
- Cliente, historial y confirmación se guardan en una sola transacción. Los
  triggers existentes siguen alimentando las exportaciones a Sheets.

## 1. Preparar el servidor

Configurar en el entorno donde se ejecutará el CRM (sin `NEXT_PUBLIC_`):

```dotenv
GOOGLE_SHEETS_INBOUND_SECRET=CLAVE_ALEATORIA_DE_AL_MENOS_32_CARACTERES
GOOGLE_SHEETS_INBOUND_ORGANIZATION_ID=ID_REAL_DE_LA_ORGANIZACION
```

Generar la clave con `openssl rand -hex 32`. Guardarla como secreto; no pegarla
como literal en el código ni enviarla por la URL. Usar la misma clave en Apps
Script. El ID de organización puede ser el mismo de
`PUBLIC_LEADS_ORGANIZATION_ID`, después de confirmar que sea el destino correcto;
esta integración usa exclusivamente `GOOGLE_SHEETS_INBOUND_ORGANIZATION_ID`.

Aplicar las migraciones pendientes sobre la base del entorno elegido (revisar
`DATABASE_URL` antes). La migración nueva es
`0030_lovely_dreaming_celestial.sql` y solo crea la tabla de confirmaciones:

```sh
pnpm db:migrate
```

Si el proyecto no carga `.env` en drizzle-kit, ejecutar con Node explícitamente:

```sh
node --env-file=.env node_modules/drizzle-kit/bin.cjs migrate
```

Este comando también aplicará cualquier migración anterior pendiente. Publicar
el código con el flujo habitual del proyecto y las dos variables configuradas.
Una petición autenticada requiere `Content-Type: application/json` y
`Authorization: Bearer <clave>`. Máximo 16 KiB, un registro por solicitud.
No requiere cookies ni una sesión del usuario. Un GET desde el navegador da 405.

## 2. Preparar Google Sheets y pegar el código

En la fila 1 deben estar exactamente estos encabezados, en cualquier orden:

```text
correo_electrónico | nombre_completo | número_de_teléfono | ciudad | nivel_de_formación | lead_status
```

Puede haber columnas adicionales. Cada encabezado requerido debe aparecer una
sola vez. Mantener el teléfono como texto; no usar fórmulas en las columnas que
el script escribe. Solo las filas cuyo `lead_status` sea `CREATED` se envían
(se ignoran espacios exteriores). Otros valores quedan intactos.

1. Abrir el documento de origen → **Extensiones → Apps Script**.
2. Pegar **todo** el contenido de [import-leads-apps-script.js](./import-leads-apps-script.js)
   en `Código.gs` y guardar. Si ya hay código, agregarlo en otro archivo `.gs` y
   verificar que no haya funciones con los mismos nombres.
3. **Configuración del proyecto → Propiedades del script**, agregar:

   | Propiedad | Valor |
   | --- | --- |
   | `SPREADSHEET_ID` | Parte de la URL entre `/d/` y `/edit` |
   | `CRM_WEBHOOK_URL` | `https://TU-DOMINIO-DEL-CRM/api/webhooks/google-sheets` |
   | `CRM_WEBHOOK_SECRET` | La misma clave de `GOOGLE_SHEETS_INBOUND_SECRET` |

4. En Sheets seleccionar la pestaña que fue creada más recientemente. En Apps
   Script seleccionar y ejecutar **`usarHojaActivaComoUltima`**. Autorizar los
   permisos solicitados. Esta selección inicial es necesaria porque Apps Script
   no expone la fecha de creación de cada pestaña.
5. Ejecutar **`enviarLeadsCRM`** para probar con una fila antes de instalar el
   envío automático. Autorizar el acceso a servicios externos si Google lo pide.
6. Después de comprobar la prueba, ejecutar **`instalarImportacionCRM`** una vez.
   Crea un activador temporal cada 15 minutos y otro de cambio para detectar
   nuevas pestañas. Repetir la instalación reemplaza esos activadores del usuario
   actual, sin duplicarlos. Instalar desde una sola cuenta responsable.
7. En **Activadores** verificar `enviarLeadsCRM` cada 15 minutos y
   `registrarNuevaHojaCRM` al cambiar el documento. No hace falta desplegar Apps
   Script como aplicación web.

El script agrega la columna `__crm_event_id` al final de la pestaña. Conservarla
junto con su fila al ordenar; no copiar IDs a registros nuevos ni borrarlos para
forzar reintentos. Solo cambia `lead_status` a `CONTACTED` después de un HTTP 2xx
con confirmación JSON válida del evento. `CONTACTED` significa recibido por el
CRM; el estado del cliente dentro del CRM seguirá siendo **Nuevo**.

### Cómo se elige la última pestaña creada

Se recuerda el ID de la pestaña seleccionada inicialmente y se detectan IDs
nuevos en el activador de cambio o en el sondeo. Mover o renombrar pestañas no
cambia el destino. Las creaciones desde APIs u otros scripts pueden no disparar
el activador de cambio; el siguiente sondeo también las detecta.
Si aparecen varias pestañas nuevas antes de observarlas, no es posible inferir
su orden de creación: se detiene el envío. Seleccionar la última creada y
repetir `usarHojaActivaComoUltima`. Hacer lo mismo si se elimina la seleccionada.

Solo se procesa la pestaña más reciente. Los `CREATED` de pestañas anteriores
quedan pendientes cuando cambia el destino. Procesarlos antes de crear otra
pestaña si deben ingresar al CRM. Cada ejecución procesa hasta 100 intentos y
se detiene alrededor de cuatro minutos entre solicitudes; los pendientes siguen
en el próximo intervalo. Los activadores y las solicitudes están sujetos a las
cuotas y disponibilidad de Google, por lo que el intervalo no garantiza una hora
exacta de recepción.

## 3. Prueba manual completa

Usar primero una copia del documento y una organización/base de pruebas con los
catálogos y el asesor configurados. Las pruebas reales crean o actualizan clientes.

1. Agregar una fila con un correo y teléfono de prueba que aún no existan:

   ```text
   prueba.crm@example.com | Prueba CRM | 88887777 | San José | Universitaria | CREATED
   ```

2. Ejecutar `enviarLeadsCRM`. Verificar `CONTACTED` en Sheets y, en el CRM:
   estado Nuevo, prioridad Baja (1), asesor indicado, Costa Rica, tiempo 0,
   Publicidad (7), ciudad y formación guardados.
3. Ejecutar de nuevo sin tocar nada: no debe reenviar ni crear clientes.
4. Simular confirmación perdida: cambiar **la misma fila** a `CREATED`, sin tocar
   `__crm_event_id`. Ejecutar: vuelve a `CONTACTED` y conserva la prioridad 1.
5. Agregar una **fila nueva**, mismo correo o teléfono, `CREATED` y
   `__crm_event_id` vacío. Ejecutar: debe actualizar el mismo cliente, conservar
   su ID y poner prioridad Recontactado (3), estado Nuevo y el asesor indicado.
6. Agregar filas con correo inválido, ciudad/formación vacía y estado distinto de
   `CREATED`. Las inválidas conservan `CREATED` con una nota de error en esa
   celda; las de otro estado no se envían. Corregir datos y reintentar.
7. Probar secreto incorrecto: HTTP 401, ninguna fila cambia a `CONTACTED`.
   Restaurar la clave y ejecutar de nuevo.
8. Crear una pestaña nueva con los encabezados y una fila `CREATED`. Verificar
   que la selecciona; mover una pestaña antigua al extremo derecho no debe
   cambiar la seleccionada.
9. Revisar **Ejecuciones** en Apps Script y esperar el próximo activador para
   comprobar el envío automático.

No cambiar datos de una fila que ya fue confirmada para representar otro evento.
Crear otra fila con ID vacío. Un ID ya confirmado con datos diferentes produce
409 y exige revisar la fila. Si se borra un cliente en el CRM, un reintento de su
antiguo evento tampoco lo recrea.

## Diagnóstico

| Resultado | Revisar |
| --- | --- |
| 400 | Campos, correo/teléfono, UUID y `lead_status` |
| 401 | Las claves del servidor y Apps Script deben coincidir |
| 404/405 | Dominio, despliegue y ruta; debe ser POST |
| 409 | Clientes duplicados o UUID reutilizado con datos diferentes |
| 413/415 | Tamaño o tipo de contenido de la solicitud |
| 503 | Variables, estado Nuevo, prioridades 1/3, referido 7 y membresía del asesor |
| 500 | Migraciones, conexión a base de datos; reintentar con el mismo UUID |
| HTML, redirección, 403 | URL incorrecta o protección de despliegue/firewall bloqueando Google |

Si el despliegue usa protección adicional, configurar el acceso del programador
con el mecanismo permitido por ese entorno; el Bearer de este webhook autentica
la aplicación y no sustituye la protección de la plataforma.

## Verificación local automatizada

```sh
node --experimental-strip-types --test tests/google-sheets/*.test.mjs
node node_modules/typescript/bin/tsc --noEmit
```

Las pruebas usan libSQL en memoria y las migraciones reales. Cubren creación,
recontacto, normalización, organización, autenticación HTTP, validación,
conflictos, reintentos, rollback y confirmaciones conservadas después de borrar
un cliente. No sustituyen la autorización ni la prueba real en Google.

Referencias: [activadores instalables](https://developers.google.com/apps-script/guides/triggers/installable),
[everyMinutes](https://developers.google.com/apps-script/reference/script/clock-trigger-builder#everyMinutes(Integer)),
[UrlFetchApp](https://developers.google.com/apps-script/reference/url-fetch/url-fetch-app).
