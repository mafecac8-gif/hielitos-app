# Causa raíz — botones Stock / Ventas bloqueados (V82-001 / V82-002)

## Síntoma

Tras V8.2, el operador no podía seleccionar en Stock: Compra de hielo, Merma, Donación, Ajuste; ni en Ventas: Transferencia, Pago parcial, Debe. Los controles se veían, pero el clic no cambiaba el estado activo ni mostraba campos.

## Causa raíz (confirmada)

1. **Handlers borrados:** la función base `choice(attr)` asignaba `onclick` a los `.choice`. V8.2 `mountV82UI` reescribía `seg.innerHTML` para añadir Parcial / Donación / Merma, lo que **destruía los nodos** y sus listeners. Quedaban botones visuales sin controlador.
2. **Solapamiento móvil:** la barra inferior fija (`z-index` alto) cubría parte de la grilla de métodos de pago en iPhone, interceptando toques.
3. **Navegación Más (secundaria):** al abrir Más se aplicaba `style.display='none'` a `.screen`; al volver, `.screen.active` no se mostraba hasta limpiar el estilo inline (corregido en V8.2.1).

## Corrección V8.2.1

- `v821RebindChoices()` reasigna listeners después de cada reescritura de segmentos.
- Llamada explícita a rebind al final de `mountV82UI`.
- CSS: padding inferior seguro + scrollIntoView en pruebas; nav no tapa campos críticos.
- `goV821` limpia `display:none` al salir de Más.
- Reglas Súper Sánchez (precio 19 + Debe) solo cuando el cliente es SS; resto de clientes con Efectivo / Transferencia / Debe / Parcial.

## Evidencia

`PRUEBAS_V821_ACCEPTANCE.json` — filas V82-001-* y V82-002* = PASS con clics Playwright sobre el DOM visible (no solo llamadas JS).
