# Sistema de tours y guías

Panel administrativo para la Asociación del Parque Nacional.

## Inicio

Instala Node.js 22.13 o posterior, ejecuta `npm start` en esta carpeta y abre
[el panel local](http://127.0.0.1:3000). El sistema funciona sin dependencias externas.

1. Registra a los guías desde **Nuevo guía**. Busca por nombre o código interno y usa **Asignar grupo** para crear una reserva con el guía preseleccionado. **Ficha e historial** muestra sus grupos, personas, honorarios y pagos de todas las fechas.
2. En la reserva registra el tour, la fecha, el grupo, el cliente, su precio y los honorarios del guía. Si corresponde, agrega el pago inicial del cliente y el número de pasaporte de cada viajero.
3. Desde **Pagar al guía** registra los abonos de honorarios. Usa **Ver reserva** para consultar o corregir los datos del cliente y los viajeros, o registrar otro abono del cliente. Cada cuenta tiene su moneda y su propio saldo. Una reserva sin pagos se puede cancelar desde la tabla.
4. Selecciona un mes en **Reportes** y consulta la actividad por guía, por día o por fecha de pago. Cada vista permite descargar su tabla en CSV.

El **Resumen** de Reportes muestra los indicadores del mes, los tours y guías con más reservas, las fechas con más guías y el seguimiento de cancelaciones y abonos.

**Operación diaria** muestra la agenda de la fecha seleccionada. Puedes agregar o corregir el punto de recogida desde su columna o desde el detalle de la reserva. Los números de pasaporte se consultan en el detalle de la reserva y se guardan en la base SQLite local.

El encabezado de Operación diaria usa una versión de 2560 píxeles de la [fotografía aérea de Playa Manuel Antonio](https://www.pexels.com/photo/an-aerial-shot-of-the-manuel-antonio-beach-in-costa-rica-11181988/) de Jake Marsee, disponible bajo la [licencia de Pexels](https://www.pexels.com/license/).

La portada de Reportes usa una [toma aérea de Costa Rica Drone Tours](https://www.pexels.com/photo/green-trees-near-blue-sea-13501101/) bajo la licencia de Pexels. La de Guías usa la [foto de Playa Manuel Antonio y Punta Catedral de Rodtico21](https://commons.wikimedia.org/wiki/File:Playa_Manuel_Antonio._Quepos._Costa_Rica.jpg) bajo [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/), con un recorte y un degradado aplicados en la interfaz.

El reporte por día cuenta a cada guía una vez por fecha de tour, incluso si tiene varias reservas. Un guía figura como liquidado cuando todas sus reservas del día están pagadas, con abono si ha recibido un pago y aún tiene saldo, o sin pago si todavía no registra abonos. Selecciona una fecha para revisar sus reservas. El reporte por guía muestra el monto a pagar y señala como pendiente cualquier saldo de las reservas del mes seleccionado.

Las reservas se agrupan por fecha del tour. El saldo refleja todos los abonos registrados para cada reserva. Los pagos del mes se agrupan por fecha del pago, aunque el tour pertenezca a otro mes. Los totales monetarios se muestran por moneda.

La base de datos local se crea en `data/parque.sqlite`. Cierra el servidor antes de copiar la carpeta `data` como respaldo. El panel se ejecuta en la computadora donde se inicia, con acceso por la interfaz local.

## Cloudflare

El Worker `sistema-asocia-parque` sirve el mismo panel y guarda sus registros en un Durable Object con SQLite. Para probarlo localmente ejecuta `npx wrangler dev`. Para subirlo de forma privada ejecuta `npx wrangler deploy` con la configuración incluida, que deshabilita `workers.dev` y las URL de vista previa y deja las rutas vacías.

La base de Cloudflare comienza vacía. La base SQLite del equipo y los datos de demostración permanecen en el equipo.

Para el acceso web, crea en Cloudflare Zero Trust una aplicación de Access que cubra todo el hostname del Worker. Habilita únicamente **One-time PIN** y crea una política **Allow** con los correos exactos autorizados. El Worker valida la firma, el emisor y la audiencia del JWT de Access y exige que el correo también figure en `ACCESS_EMAILS`.

Configura `ACCESS_ISSUER` con el origen HTTPS del equipo de Zero Trust y `ACCESS_AUD` con la etiqueta de audiencia de esa aplicación. Carga `ACCESS_EMAILS` como secreto de Wrangler, con correos separados por comas. Con la configuración incompleta, el Worker bloquea la interfaz y la API. Mantén deshabilitadas las URL de vista previa y cualquier ruta que no esté cubierta por Access.
