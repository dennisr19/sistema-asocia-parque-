# Sistema de tours y guías

Panel administrativo para la Asociación del Parque Nacional.

## Inicio

Instala Node.js 22.13 o posterior, ejecuta `npm start` en esta carpeta y abre
[el panel local](http://127.0.0.1:3000). El sistema funciona sin dependencias externas.

1. Registra a los guías desde **Nuevo guía**.
2. Crea una reserva con el tour, la fecha, el titular, la cantidad de personas y los honorarios del guía en CRC o USD.
3. Desde **Abonar**, registra un pago total o parcial con su monto, fecha y referencia. El saldo se actualiza al guardar. Una reserva sin pagos se puede cancelar desde la tabla.
4. Selecciona un mes, revisa la actividad por tour y guía, y descarga las reservas en CSV. Los filtros de guía y estado se aplican a la tabla de reservas y a su CSV.

Las reservas se agrupan por fecha del tour. El saldo refleja todos los abonos registrados para cada reserva. Los pagos del mes se agrupan por fecha del pago, aunque el tour pertenezca a otro mes. Los totales monetarios se muestran por moneda.

La base de datos local se crea en `data/parque.sqlite`. Cierra el servidor antes de copiar la carpeta `data` como respaldo. El panel se ejecuta en la computadora donde se inicia, con acceso por la interfaz local.
