import { test, expect } from '@playwright/test';

test('página de delivery de cliente se carga', async ({ page }) => {
  await page.goto('/cliente/delivery');
  await expect(page.locator('body')).toBeVisible();
});

test('delivery pendiente de confirmación muestra Esperando en lugar de Continuar', async ({ page }) => {
  await page.addInitScript(() => {
    const payload = btoa(JSON.stringify({
      exp: Math.floor(Date.now() / 1000) + 3600,
      tipo: 'CLIENTE',
    }));
    localStorage.setItem('chifa.cliente.token', `test.${payload}.test`);
    localStorage.setItem('chifa.cliente.user', JSON.stringify({
      id: 42,
      nombre: 'Cliente de prueba',
      email: 'cliente@example.test',
      puntos: 0,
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
    const payload = btoa(JSON.stringify({
      exp: Math.floor(Date.now() / 1000) + 3600,
      tipo: 'CLIENTE',
    }));
    localStorage.setItem('chifa.cliente.token', `test.${payload}.test`);
    localStorage.setItem('chifa.cliente.user', JSON.stringify({
      id: 42,
      nombre: 'Cliente de prueba',
      email: 'cliente@example.test',
      puntos: 0,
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
        items: [],
        ...tracking,
      }),
    }),
  );

  await page.goto('/cliente/delivery');
  await page.getByRole('button', { name: 'Ver estado' }).click();
  await expect(page.locator('.y-delivery-detail-card__status')).toHaveText('En preparación');
  await expect(page.locator('.y-tstep.now')).toContainText('En preparación');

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

  await page.getByRole('button', { name: 'Volver a mis pedidos' }).first().click();
  tracking = { ...tracking, situacion: 'R' };
  await page.getByRole('button', { name: 'Ver estado' }).click();
  await expect(page.locator('.y-delivery-detail-card__status')).toHaveText('En ruta');
  await expect(page.locator('.y-tstep.now')).toContainText('En ruta');
});

test('el historial permite volver a ver un delivery pagado', async ({ page }) => {
  await page.addInitScript(() => {
    const payload = btoa(JSON.stringify({
      exp: Math.floor(Date.now() / 1000) + 3600,
      tipo: 'CLIENTE',
    }));
    localStorage.setItem('chifa.cliente.token', `test.${payload}.test`);
    localStorage.setItem('chifa.cliente.user', JSON.stringify({
      id: 42,
      nombre: 'Cliente de prueba',
      email: 'cliente@example.test',
      puntos: 0,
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
          pedidoId: 74,
          distrito: 'Centro',
          direccion: 'Av. Principal 200',
          repartidor: 'Repartidor de prueba',
          repartidorId: 7,
          costo: 5,
          estado: 'E',
          estadoSolicitud: 'A',
          fechaCreacion: '2026-11-25T12:00:00.000Z',
          totalPedido: 40,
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
        id_pedido: 74,
        direccion_entrega: 'Av. Principal 200',
        distrito: 'Centro',
        costo_envio: 5,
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
        totalPedido: 40,
        montoPagado: 45,
        montoPorCobrar: 0,
        metodoPago: 'EFECTIVO',
        items: [],
        platos_listos: true,
      }),
    }),
  );
  await page.route('**/cliente/delivery/18/comprobante', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        id_venta: 12,
        serie: 'B001',
        numero: '00123',
        total: 45,
        total_pagado: 45,
        f_venta: '2026-11-25T13:00:00.000Z',
        tipo_documento: 'BOLETA',
        metodo_pago: 'EFECTIVO',
        monto_pagado: 45,
        cliente_documento: null,
        cliente_nombre: 'Cliente de prueba',
        items: [],
      }),
    }),
  );

  await page.goto('/cliente/delivery');
  await page.getByRole('button', { name: /Ver historial/ }).click();
  await page.locator('.y-delivery-history-item').getByRole('button', { name: 'Ver estado' }).click();

  await expect(page.getByRole('heading', { name: '¡Gracias por tu compra!' }).first()).toBeVisible();
  await expect(page.getByText(/pago está confirmado/)).toBeVisible();
  await expect(page.getByText('S/ 45.00').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Volver a mis pedidos' }).first()).toBeVisible();
});