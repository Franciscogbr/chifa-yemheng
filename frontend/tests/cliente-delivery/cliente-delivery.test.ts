import { test, expect } from '@playwright/test';

test('página de delivery de cliente se carga', async ({ page }) => {
  await page.goto('/cliente/delivery');
  await expect(page.locator('body')).toBeVisible();
});

test('continuar desde la comanda abre la captura de dirección y permite volver a la comanda', async ({ page }) => {
  await page.addInitScript(() => {
    sessionStorage.setItem('chifa.app.session-started', '1');
    const payload = btoa(JSON.stringify({
      exp: Math.floor(Date.now() / 1000) + 3600,
      tipo: 'CLIENTE',
    }));
    localStorage.setItem('chifa.cliente.token', `test.${payload}.test`);
    localStorage.setItem('chifa.cliente.user', JSON.stringify({
      id: 42,
      nombre: 'Cliente de prueba',
      email: 'cliente@example.test',
    }));
    sessionStorage.setItem('chifa.cliente.modo', 'casa');
    sessionStorage.setItem('chifa.cliente.items', JSON.stringify([{
      producto: {
        id_producto: 7,
        n_producto: 'Arroz chaufa',
        precio: 20,
        disponible: 'S',
        categoria: 'Fondos',
        imagen: null,
        detalle: null,
        estado: 'A',
      },
      cantidad: 1,
      nota: '',
    }]));
  });
  await page.route('**/cliente/delivery/mis-pedidos', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ activo: null, historial: [] }),
    }),
  );
  await page.route('**/cliente/delivery/cobertura', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        latLocal: null,
        lngLocal: null,
        direccionLocal: null,
        radioCoberturaKm: null,
      }),
    }),
  );
  await page.route('**/maestros/departamentos', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }),
  );

  await page.goto('/cliente/comanda');
  await expect(page.getByRole('heading', { name: 'Revisa tu comanda' })).toBeVisible();
  await page.getByRole('link', { name: /Continuar a dirección/ }).click();

  await expect(page).toHaveURL(/\/cliente\/delivery$/);
  await expect(page.getByRole('heading', { name: '¿Dónde lo llevamos?' })).toBeVisible();
  await expect(page.getByLabel('Dirección o calle *')).toBeVisible();
  await page.getByRole('button', { name: 'Volver', exact: true }).click();

  await expect(page).toHaveURL(/\/cliente\/comanda$/);
  await expect(page.getByRole('heading', { name: 'Revisa tu comanda' })).toBeVisible();
});

test('delivery pendiente de confirmación muestra Esperando en lugar de Continuar', async ({ page }) => {
  await page.addInitScript(() => {
    sessionStorage.setItem('chifa.app.session-started', '1');
    const payload = btoa(JSON.stringify({
      exp: Math.floor(Date.now() / 1000) + 3600,
      tipo: 'CLIENTE',
    }));
    localStorage.setItem('chifa.cliente.token', `test.${payload}.test`);
    localStorage.setItem('chifa.cliente.user', JSON.stringify({
      id: 42,
      nombre: 'Cliente de prueba',
      email: 'cliente@example.test',
    }));
    sessionStorage.setItem('chifa.cliente.modo', 'casa');
  });
  await page.route('**/cliente/delivery/mis-pedidos', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        activo: {
          id: 17,
          pedidoId: 59,
          distrito: 'Centro',
          direccion: 'Calle 123',
          referencia: null,
          telefono: null,
          repartidor: null,
          repartidorId: null,
          costo: 5,
          estado: 'P',
          estadoSolicitud: 'P',
          fechaCreacion: '2026-11-25T12:00:00.000Z',
        },
        historial: [],
      }),
    }),
  );
  await page.route('**/cliente/delivery/17/ubicacion', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        id_pedidodelivery: 17,
        id_pedido: 59,
        direccion_entrega: 'Calle 123',
        distrito: 'Centro',
        costo_envio: 5,
        costo_envio_confirmado: true,
        situacion: 'P',
        estado_solicitud: 'P',
        f_salida: null,
        f_entrega: null,
        lat_cliente: null,
        lng_cliente: null,
        lat_repartidor: null,
        lng_repartidor: null,
        f_ubicacion: null,
        id_repartidor: null,
        repartidor: null,
        totalPedido: 40,
        montoPagado: 0,
        montoPorCobrar: 45,
        metodoPago: null,
        items: [],
        platos_listos: false,
      }),
    }),
  );

  await page.goto('/cliente/delivery');

  await expect(page.locator('.y-delivery-active-card')).toContainText('Esperando confirmación');
  await expect(page.getByRole('button', { name: /Continuar/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Ver estado' }).click();
  await expect(page.locator('.y-delivery-detail-card__status')).toHaveText('Esperando confirmación');
  await expect(page.getByRole('status')).toContainText('pendiente de confirmación');
});

test('el seguimiento muestra cocina, platos listos, repartidor y ruta', async ({ page }) => {
  await page.addInitScript(() => {
    sessionStorage.setItem('chifa.app.session-started', '1');
    const payload = btoa(JSON.stringify({
      exp: Math.floor(Date.now() / 1000) + 3600,
      tipo: 'CLIENTE',
    }));
    localStorage.setItem('chifa.cliente.token', `test.${payload}.test`);
    localStorage.setItem('chifa.cliente.user', JSON.stringify({
      id: 42,
      nombre: 'Cliente de prueba',
      email: 'cliente@example.test',
    }));
    sessionStorage.setItem('chifa.cliente.modo', 'casa');
  });
  let tracking = {
    situacion: 'P',
    estado_solicitud: 'A',
    id_repartidor: null as number | null,
    repartidor: null as string | null,
    platos_listos: false,
  };
  await page.route('**/cliente/delivery/mis-pedidos', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        activo: {
          id: 17,
          pedidoId: 59,
          distrito: 'Centro',
          direccion: 'Calle 123',
          referencia: null,
          telefono: null,
          repartidorId: tracking.id_repartidor,
          repartidor: tracking.repartidor,
          costo: 5,
          estado: tracking.situacion,
          estadoSolicitud: tracking.estado_solicitud,
          fechaCreacion: '2026-11-25T12:00:00.000Z',
        },
        historial: [],
      }),
    }),
  );
  await page.route('**/cliente/delivery/17/ubicacion', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        id_pedidodelivery: 17,
        id_pedido: 59,
        direccion_entrega: 'Calle 123',
        distrito: 'Centro',
        costo_envio: 5,
        costo_envio_confirmado: true,
        f_salida: null,
        f_entrega: null,
        lat_cliente: null,
        lng_cliente: null,
        lat_repartidor: null,
        lng_repartidor: null,
        f_ubicacion: null,
        totalPedido: 40,
        montoPagado: 0,
        montoPorCobrar: 45,
        items: [{
          idProducto: 1,
          nombre: 'WANTÁN FRITO',
          cantidad: 1,
          precioUnitario: 12,
          descuento: 0,
          subTotal: 12,
          nota: null,
        }],
        ...tracking,
      }),
    }),
  );

  await page.goto('/cliente/delivery');
  await page.getByRole('button', { name: 'Ver estado' }).click();
  await expect(page.locator('.y-delivery-detail-card__status')).toHaveText('En preparación');
  await expect(page.locator('.y-tstep.now')).toContainText('En preparación');
  await expect(page.getByRole('region', { name: 'Platos del pedido' })).toContainText('WANTÁN FRITO');
  await expect(page.getByRole('button', { name: /Boleta disponible al completar la entrega y el pago/ })).toBeDisabled();

  await page.getByRole('button', { name: 'Volver a mis pedidos' }).first().click();
  tracking = { ...tracking, platos_listos: true };
  await page.getByRole('button', { name: 'Ver estado' }).click();
  await expect(page.locator('.y-delivery-detail-card__status')).toHaveText('Platos listos; esperando repartidor');
  await expect(page.locator('.y-tstep.now')).toContainText('Platos listos');

  await page.getByRole('button', { name: 'Volver a mis pedidos' }).first().click();
  tracking = { ...tracking, id_repartidor: 7, repartidor: 'Repartidor de prueba' };
  await page.getByRole('button', { name: 'Ver estado' }).click();
  await expect(page.locator('.y-delivery-detail-card__status')).toHaveText('Repartidor asignado');
  await expect(page.locator('.y-tstep.now')).toContainText('Repartidor asignado');
  await page.getByRole('button', { name: 'Datos del repartidor' }).click();
  await expect(page.getByRole('dialog')).toContainText('Repartidor de prueba');
  await page.getByRole('button', { name: 'Cerrar' }).click();

  await page.getByRole('button', { name: 'Volver a mis pedidos' }).first().click();
  tracking = { ...tracking, situacion: 'R' };
  await page.getByRole('button', { name: 'Ver estado' }).click();
  await expect(page.locator('.y-delivery-detail-card__status')).toHaveText('En ruta');
  await expect(page.locator('.y-tstep.now')).toContainText('En ruta');
  await expect(page.getByRole('button', { name: /Boleta disponible al completar la entrega y el pago/ })).toBeDisabled();
  await expect(page.getByText('Entrega estimada')).toHaveCount(0);
  await page.getByRole('button', { name: 'Ver ubicación del repartidor' }).click();
  await expect(page.getByRole('dialog')).toContainText('Ubicación del repartidor');
  await expect(page.getByRole('dialog')).toContainText('Todavía no se ha recibido una ubicación del repartidor.');
  await page.getByRole('button', { name: 'Cerrar' }).click();
});

test('el historial muestra el seguimiento sin abrir la confirmación del delivery actual y permite ver su boleta', async ({ page }) => {
  await page.addInitScript(() => {
    sessionStorage.setItem('chifa.app.session-started', '1');
    const payload = btoa(JSON.stringify({
      exp: Math.floor(Date.now() / 1000) + 3600,
      tipo: 'CLIENTE',
    }));
    localStorage.setItem('chifa.cliente.token', `test.${payload}.test`);
    localStorage.setItem('chifa.cliente.user', JSON.stringify({
      id: 42,
      nombre: 'Cliente de prueba',
      email: 'cliente@example.test',
    }));
    sessionStorage.setItem('chifa.cliente.modo', 'casa');
  });
  await page.route('**/cliente/delivery/mis-pedidos', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        activo: null,
        historial: [{
          id: 18,
          pedidoId: 82,
          distrito: 'Centro',
          direccion: 'Avenida Ayabaca',
          repartidor: 'Repartidor de prueba',
          repartidorId: 7,
          costo: 0.5,
          estado: 'E',
          estadoSolicitud: 'A',
          fechaCreacion: '2026-11-25T12:00:00.000Z',
          totalPedido: 12,
        }],
      }),
    }),
  );
  await page.route('**/cliente/delivery/18/ubicacion', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        id_pedidodelivery: 18,
        id_pedido: 82,
        direccion_entrega: 'Avenida Ayabaca',
        distrito: 'Santa Margarita, ICA',
        costo_envio: 0.5,
        costo_envio_confirmado: true,
        situacion: 'E',
        estado_solicitud: 'A',
        f_salida: '2026-11-25T12:15:00.000Z',
        f_entrega: '2026-11-26T07:44:00.000Z',
        lat_cliente: null,
        lng_cliente: null,
        lat_repartidor: null,
        lng_repartidor: null,
        f_ubicacion: null,
        id_repartidor: 7,
        repartidor: 'Repartidor de prueba',
        referencia: 'Comatrana - Santa Margarita',
        telefono: '123456789',
        totalPedido: 12.5,
        montoPagado: 12.5,
        montoPorCobrar: 0,
        metodoPago: 'YAPE',
        items: [{
          idProducto: 1,
          nombre: 'WANTÁN FRITO',
          cantidad: 1,
          precioUnitario: 12,
          descuento: 0,
          subTotal: 12,
          nota: null,
        }],
        platos_listos: true,
      }),
    }),
  );
  let comprobanteRequests = 0;
  await page.route('**/cliente/delivery/18/comprobante', async (route) => {
    comprobanteRequests += 1;
    if (comprobanteRequests === 1) {
      await new Promise((resolve) => setTimeout(resolve, 300));
      await route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'BOLETA_EN_PREPARACION' }),
      });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        id_venta: 12,
        serie: 'B001',
        numero: '00123',
        total: 12.5,
        total_pagado: 12.5,
        f_venta: '2026-11-26T07:44:00.000Z',
        tipo_documento: '03',
        metodo_pago: 'YAPE',
        monto_pagado: 12.5,
        cliente_documento: null,
        cliente_nombre: 'Cliente de prueba',
        items: [],
      }),
    });
  });
  await page.route('**/cliente/pedidos/12/comprobante', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        venta: { id_venta: 12, tipodocumento: '03', total: 12.5, total_pagado: 12.5, f_venta: '2026-11-26T07:44:00.000Z' },
        pedido: { id_pedido: 82, id_mesa: null },
        cliente: null,
        cuenta: null,
        detalles: [{
          id_detalle: 1,
          id_producto: 1,
          cantidad: 1,
          precio_unitario: 12,
          descuento: 0,
          sub_total: 12,
          producto: 'WANTÁN FRITO',
        }],
        comprobante: { serie: 'B001', numero: '00123', cliente_nombre: 'Cliente de prueba', cliente_documento: null, f_emision: '2026-11-26T07:44:00.000Z' },
        emisor: null,
        pagos: [{ id_pago: 1, monto: 12.5, metodo_pago: { n_metodopago: 'YAPE' } }],
      }),
    }),
  );

  await page.goto('/cliente/delivery');
  await page.getByRole('button', { name: /Ver historial/ }).click();
  await page.locator('.y-delivery-history-item').getByRole('button', { name: 'Ver' }).click();

  const detalle = page.getByRole('dialog', { name: 'Pedido #82' });
  await expect(detalle).toBeVisible();
  await expect(detalle).toContainText('Resumen del pedido');
  await expect(detalle).toContainText('Avenida Ayabaca, Santa Margarita, ICA');
  await expect(detalle).toContainText('Comatrana - Santa Margarita');
  await expect(detalle).toContainText('123456789');
  await expect(detalle).toContainText('S/ 12.00');
  await expect(detalle).toContainText('S/ 0.50');
  await expect(detalle).toContainText('S/ 12.50');
  await expect(detalle).toContainText('YAPE');
  await expect(detalle).toContainText('Pagado en su totalidad');
  await expect(detalle).toContainText('Entregado a las');
  await expect(page.getByRole('dialog', { name: '¡Gracias por tu compra!' })).toHaveCount(0);
  await expect(detalle.getByRole('region', { name: 'Platos del pedido' })).toContainText('WANTÁN FRITO');
  await expect(detalle.getByRole('button', { name: 'Ver mi comprobante' })).toBeVisible();
  await expect(detalle.getByRole('button', { name: 'Ver mi comprobante' })).toBeEnabled();
  expect(comprobanteRequests).toBe(0);
  await detalle.getByRole('button', { name: 'Ver mi comprobante' }).click();
  const preparacion = page.getByRole('dialog', { name: 'Tu comprobante' });
  await expect(preparacion).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await expect(preparacion.getByText('Comprobante en preparación')).toBeVisible();
  await preparacion.getByRole('button', { name: 'Volver a consultar' }).click();
  const visorPdf = page.getByRole('dialog', { name: 'Boleta B001-00123' });
  await expect(visorPdf).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await expect(page.getByTitle('Visor PDF: Boleta B001-00123')).toBeVisible();
  await expect(page.getByTitle('Visor PDF: Boleta B001-00123')).toHaveAttribute('src', /^blob:/);
});

test('el delivery activo pagado organiza la confirmación y carga la boleta solicitada', async ({ page }) => {
  await page.addInitScript(() => {
    sessionStorage.setItem('chifa.app.session-started', '1');
    const payload = btoa(JSON.stringify({
      exp: Math.floor(Date.now() / 1000) + 3600,
      tipo: 'CLIENTE',
    }));
    localStorage.setItem('chifa.cliente.token', `test.${payload}.test`);
    localStorage.setItem('chifa.cliente.user', JSON.stringify({
      id: 42,
      nombre: 'Cliente de prueba',
      email: 'cliente@example.test',
    }));
    sessionStorage.setItem('chifa.cliente.modo', 'casa');
  });
  await page.route('**/cliente/delivery/mis-pedidos', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        activo: {
          id: 19,
          pedidoId: 75,
          distrito: 'Centro',
          direccion: 'Av. Central 55',
          repartidor: 'Repartidor de prueba',
          repartidorId: 7,
          costo: 0.5,
          estado: 'R',
          estadoSolicitud: 'A',
          fechaCreacion: '2026-11-25T12:00:00.000Z',
        },
        historial: [],
      }),
    }),
  );
  await page.route('**/cliente/delivery/19/ubicacion', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        id_pedidodelivery: 19,
        id_pedido: 75,
        direccion_entrega: 'Av. Central 55',
        distrito: 'Centro',
        costo_envio: 0.5,
        costo_envio_confirmado: true,
        situacion: 'E',
        estado_solicitud: 'A',
        f_salida: '2026-11-25T12:15:00.000Z',
        f_entrega: '2026-11-25T13:00:00.000Z',
        lat_cliente: null,
        lng_cliente: null,
        lat_repartidor: null,
        lng_repartidor: null,
        f_ubicacion: null,
        id_repartidor: 7,
        repartidor: 'Repartidor de prueba',
        totalPedido: 14.5,
        montoPagado: 14.5,
        montoPorCobrar: 0,
        metodoPago: 'EFECTIVO',
        items: [{
          idProducto: 1,
          nombre: 'WANTÁN FRITO',
          cantidad: 1,
          precioUnitario: 14,
          descuento: 0,
          subTotal: 14,
        }],
        platos_listos: true,
      }),
    }),
  );
  let comprobanteRequests = 0;
  await page.route('**/cliente/delivery/19/comprobante', (route) => {
    comprobanteRequests += 1;
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        id_venta: 31,
        serie: 'F005',
        numero: '00987',
        total: 14.5,
        total_pagado: 14.5,
        f_venta: '2026-11-25T13:00:00.000Z',
        tipo_documento: '01',
        metodo_pago: 'EFECTIVO',
        monto_pagado: 14.5,
        cliente_documento: null,
        cliente_nombre: 'Cliente de prueba',
        items: [],
      }),
    });
  });
  await page.route('**/cliente/pedidos/31/comprobante', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        venta: { id_venta: 31, tipodocumento: '01', total: 14.5, total_pagado: 14.5, f_venta: '2026-11-25T13:00:00.000Z' },
        pedido: { id_pedido: 75, id_mesa: null },
        cliente: {
          empresa: { ruc: '20123456789', razon_social: 'Cliente de prueba', direccion: 'Av. Central 55' },
          persona: null,
        },
        cuenta: null,
        detalles: [{
          id_detalle: 1,
          id_producto: 1,
          cantidad: 1,
          precio_unitario: 14,
          descuento: 0,
          sub_total: 14,
          producto: 'WANTÁN FRITO',
        }],
        comprobante: { serie: 'F005', numero: '00987', f_emision: '2026-11-25T13:00:00.000Z' },
        emisor: null,
        pagos: [{ id_pago: 1, monto: 14.5, metodo_pago: { n_metodopago: 'EFECTIVO' } }],
      }),
    }),
  );

  await page.goto('/cliente/delivery');
  await page.getByRole('button', { name: 'Ver estado' }).click();

  const confirmacion = page.getByRole('dialog', { name: '¡Gracias por tu compra!' });
  await expect(confirmacion).toBeVisible();
  await expect(confirmacion.getByText('Pedido #')).toHaveCount(0);
  await expect(confirmacion.getByText('Dirección de entrega')).toBeVisible();
  await expect(confirmacion.getByRole('button', { name: 'Ver mi comprobante' })).toBeVisible();
  await expect(confirmacion.getByRole('button', { name: 'Volver a mis pedidos' })).toBeVisible();
  expect(comprobanteRequests).toBe(0);

  await confirmacion.getByRole('button', { name: 'Ver mi comprobante' }).click();
  const visorPdf = page.getByRole('dialog', { name: 'Factura F005-00987' });
  await expect(visorPdf).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await expect(page.getByTitle('Visor PDF: Factura F005-00987')).toBeVisible();
  await expect(page.getByTitle('Visor PDF: Factura F005-00987')).toHaveAttribute('src', /^blob:/);
  expect(comprobanteRequests).toBe(1);
});

test('el seguimiento informa si falla la consulta y permite reintentar', async ({ page }) => {
  await page.addInitScript(() => {
    sessionStorage.setItem('chifa.app.session-started', '1');
    const payload = btoa(JSON.stringify({
      exp: Math.floor(Date.now() / 1000) + 3600,
      tipo: 'CLIENTE',
    }));
    localStorage.setItem('chifa.cliente.token', `test.${payload}.test`);
    localStorage.setItem('chifa.cliente.user', JSON.stringify({
      id: 42,
      nombre: 'Cliente de prueba',
      email: 'cliente@example.test',
    }));
    sessionStorage.setItem('chifa.cliente.modo', 'casa');
  });
  await page.route('**/cliente/delivery/mis-pedidos', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        activo: {
          id: 27,
          pedidoId: 81,
          direccion: 'Calle 123',
          distrito: 'Centro',
          costo: 5,
          estado: 'P',
          estadoSolicitud: 'A',
          fechaCreacion: '2026-11-25T12:00:00.000Z',
        },
        historial: [],
      }),
    }),
  );
  let shouldSucceed = false;
  let attempts = 0;
  await page.route('**/cliente/delivery/27/ubicacion', (route) => {
    attempts += 1;
    if (!shouldSucceed) {
      return route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'UPSTREAM_UNAVAILABLE' }),
      });
    }

    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        id_pedidodelivery: 27,
        id_pedido: 81,
        direccion_entrega: 'Calle 123',
        distrito: 'Centro',
        costo_envio: 5,
        costo_envio_confirmado: true,
        situacion: 'P',
        estado_solicitud: 'A',
        f_salida: null,
        f_entrega: null,
        lat_cliente: null,
        lng_cliente: null,
        lat_repartidor: null,
        lng_repartidor: null,
        f_ubicacion: null,
        id_repartidor: null,
        repartidor: null,
        totalPedido: 40,
        montoPagado: 0,
        montoPorCobrar: 45,
        items: [],
      }),
    });
  });

  await page.goto('/cliente/delivery');
  await page.getByRole('button', { name: 'Ver estado' }).click();
  await expect(page.getByRole('alert')).toContainText('No se pudo cargar el seguimiento');

  shouldSucceed = true;
  await page.getByRole('button', { name: 'Volver a intentar' }).click();
  await expect(page.locator('.y-delivery-detail-card__status')).toHaveText('En preparación');
  expect(attempts).toBeGreaterThan(1);
});
