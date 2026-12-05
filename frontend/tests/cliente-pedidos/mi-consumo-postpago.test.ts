import { expect, test } from '@playwright/test';

async function prepararSesionCliente(page: import('@playwright/test').Page): Promise<void> {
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
    sessionStorage.setItem('chifa.cliente.mesa', '3');
  });
}

test('no confunde el último pago de la mesa con una visita nueva sin pedido', async ({ page }) => {
  await prepararSesionCliente(page);

  await page.route('**/cliente/pedidos/comanda*', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: 'null' }),
  );
  let consultasComprobante = 0;
  await page.route('**/cliente/pedidos/comprobante-mesa*', (route) =>
    {
      consultasComprobante += 1;
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ idVenta: 731, total: 32.5 }),
      });
    },
  );

  await page.goto('/cliente/mi-consumo');

  await expect(page.getByRole('heading', { name: '¿Se te antoja algo rico?' })).toBeVisible();
  await expect(page.getByText('Explora la carta y encuentra algo que te guste. Puedes agregarlo a tu pedido cuando quieras.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Ver la carta' })).toHaveClass(/y-btn-hero/);
  await expect(page.getByRole('button', { name: 'Ver mi boleta' })).toHaveCount(0);
  expect(consultasComprobante).toBe(0);
  expect(await page.evaluate(() => localStorage.getItem('chifa.cliente.visita-pagada.42'))).toBeNull();
});

test('indica que verifica el pago cuando la solicitud sigue pendiente en Caja', async ({ page }) => {
  await prepararSesionCliente(page);
  await page.addInitScript(() => {
    localStorage.setItem('chifa.cliente.visita-pagada.42', JSON.stringify({
      clienteId: 42,
      mesaId: '3',
      pedidoId: null,
      ventaId: null,
      montoPagado: 0,
      estado: 'ACTIVA',
      cuentaSolicitada: true,
    }));
  });
  await page.route('**/cliente/pedidos/comanda*', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: 'null' }),
  );

  await page.goto('/cliente/mi-consumo');

  await expect(page.getByRole('heading', { name: 'Verificando el estado de tu pago…' })).toBeVisible();
  await expect(page.getByText('Caja recibió tu solicitud. Estamos verificando el estado del pago.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Esperando boleta' })).toBeVisible();
  await expect(page.getByText('Aún no has pedido en esta mesa.')).toHaveCount(0);
});

test('recupera la boleta cuando Caja cerró la comanda y el ID guardado ya no responde', async ({ page }) => {
  await prepararSesionCliente(page);
  await page.addInitScript(() => {
    localStorage.setItem('chifa.cliente.pedido-mesa.42.3', '59');
  });

  await page.route('**/cliente/pedidos/comanda*', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: 'null' }),
  );
  await page.route('**/cliente/pedidos/59/mi-cuenta', (route) =>
    route.fulfill({ status: 404, contentType: 'application/json', body: '{}' }),
  );
  await page.route('**/cliente/pedidos/comprobante-mesa*', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ idVenta: 732, total: 26 }),
    }),
  );

  await page.goto('/cliente/mi-consumo');

  await expect(page.getByRole('heading', { name: /Pago confirmado · S\/ 26\.00/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Ver mi boleta' })).toBeVisible();
});

test('muestra pedir cuenta en Cuenta única con consumo abierto', async ({ page }) => {
  await prepararSesionCliente(page);
  await page.route('**/cliente/pedidos/comanda*', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        id: 59,
        numero: '000059',
        mesaId: 3,
        estado: 'A',
        estadoComandaDerivado: 'ABIERTO',
        total: 26,
        cantidadDetalles: 2,
        mesaEstado: 'OCUPADA',
        modoPagoMesa: 'CUENTA_UNICA',
      }),
    }),
  );
  await page.route('**/cliente/pedidos/59/mi-cuenta', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        cuenta: {
          idCuenta: 1,
          idVenta: null,
          estadoCuenta: 'ABIERTA',
          saldoPendiente: 26,
          montoPagado: 0,
          platos: [
            { id: 1, producto: 'WANTÁN FRITO', cantidad: 1, precioUnitario: 12, subTotal: 12, estadoPreparacion: 'S' },
            { id: 2, producto: 'HELADO FRITO', cantidad: 1, precioUnitario: 14, subTotal: 14, estadoPreparacion: 'S' },
          ],
        },
      }),
    }),
  );

  await page.goto('/cliente/mi-consumo');

  await expect(page.getByText('Cuenta única')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Pedir la cuenta' })).toBeVisible();
});

test('oculta regresar al pedido cuando la comanda está servida', async ({ page }) => {
  await prepararSesionCliente(page);
  await page.route('**/cliente/sesion', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ id: 42, nombre: 'Cliente de prueba', email: 'cliente@example.test' }),
    }),
  );
  await page.route('**/cliente/pedidos/comanda*', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        id: 59,
        numero: '000059',
        mesaId: 3,
        estado: 'A',
        estadoComandaDerivado: 'SERVIDO',
        total: 26,
        cantidadDetalles: 2,
        mesaEstado: 'OCUPADA',
        modoPagoMesa: 'CUENTA_UNICA',
        participantes: [{ clienteId: 42, pedidoFinalizado: true }],
      }),
    }),
  );
  await page.route('**/cliente/pedidos/59/mi-cuenta', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        cuenta: {
          idCuenta: 1,
          idVenta: null,
          estadoCuenta: 'ABIERTA',
          saldoPendiente: 26,
          montoPagado: 0,
          platos: [
            { id: 1, producto: 'WANTÁN FRITO', cantidad: 1, precioUnitario: 12, subTotal: 12, estadoPreparacion: 'S' },
            { id: 2, producto: 'HELADO FRITO', cantidad: 1, precioUnitario: 14, subTotal: 14, estadoPreparacion: 'S' },
          ],
        },
      }),
    }),
  );

  await page.goto('/cliente/mi-consumo');

  await expect(page.getByText('Servido', { exact: true })).toBeVisible();
  await expect(page.getByText('Ya terminaste de pedir.', { exact: false })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Regresar al pedido' })).toHaveCount(0);
});

test('permite consultar el estado pendiente y recupera el pago al actualizar', async ({ page }) => {
  await prepararSesionCliente(page);
  let cuentaSolicitada = false;
  let solicitudesCuenta = 0;
  await page.route('**/cliente/pedidos/comanda*', (route) => {
    if (cuentaSolicitada) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: 'null' });
    }
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        id: 59,
        numero: '000059',
        mesaId: 3,
        estado: 'A',
        estadoComandaDerivado: 'ABIERTO',
        total: 26,
        cantidadDetalles: 2,
        mesaEstado: 'OCUPADA',
        modoPagoMesa: 'CUENTA_UNICA',
      }),
    });
  });
  await page.route('**/cliente/pedidos/caja-abierta', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: '{"abierta":true}' }),
  );
  await page.route('**/cliente/pedidos/59/mi-cuenta', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        cuenta: {
          idCuenta: 1,
          idVenta: null,
          estadoCuenta: 'ABIERTA',
          saldoPendiente: 26,
          montoPagado: 0,
          platos: [],
        },
      }),
    }),
  );
  await page.route('**/cliente/pedidos/cuenta', (route) => {
    solicitudesCuenta += 1;
    cuentaSolicitada = true;
    return route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' });
  });
  let consultasComprobante = 0;
  await page.route('**/cliente/pedidos/comprobante-mesa*', (route) => {
    consultasComprobante += 1;
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: consultasComprobante < 3
        ? 'null'
        : JSON.stringify({ idVenta: 733, total: 26 }),
    });
  });

  await page.goto('/cliente/mi-consumo');
  const pedirCuenta = page.getByRole('button', { name: 'Pedir la cuenta' });
  await expect(pedirCuenta).toBeVisible();
  await pedirCuenta.click();

  await expect(page.getByRole('heading', { name: 'Solicitud enviada' })).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Entendido' }).click();
  const esperandoBoleta = page.getByRole('button', { name: 'Esperando boleta' });
  await expect(esperandoBoleta).toBeVisible();
  await expect(esperandoBoleta).toBeEnabled();
  await expect(esperandoBoleta.locator('svg.animate-spin')).toHaveCount(1);
  await esperandoBoleta.click();
  await expect(page.getByRole('heading', { name: 'Cuenta pendiente en Caja' })).toBeVisible();
  await expect(esperandoBoleta).toBeEnabled();
  await page.getByRole('dialog').getByRole('button', { name: 'Entendido' }).click();

  await page.reload();
  await expect(page.getByRole('button', { name: 'Ver mi boleta' })).toBeVisible();
  await page.getByRole('button', { name: 'Ver mi boleta' }).click();
  await expect(page).toHaveURL(/\/cliente\/comprobante\/733$/);
  expect(solicitudesCuenta).toBe(1);
});

test('tras el cobro y cierre de la comanda abre la boleta asociada al pedido', async ({ page }) => {
  await prepararSesionCliente(page);
  await page.addInitScript(() => {
    localStorage.setItem('chifa.cliente.pedido-mesa.42.3', '59');
  });
  await page.route('**/cliente/pedidos/comanda*', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: 'null' }),
  );
  await page.route('**/cliente/pedidos/59/mi-cuenta', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        cuenta: {
          idCuenta: 1,
          idVenta: 731,
          estadoCuenta: 'PAGADA',
          saldoPendiente: 0,
          montoPagado: 32.5,
          platos: [],
        },
      }),
    }),
  );

  await page.goto('/cliente/mi-consumo');
  await expect(page.getByRole('heading', { name: 'Pago confirmado · S/ 32.50' })).toBeVisible();
  await expect(page.getByText('La mesa fue liberada.', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Ver mi boleta' }).click();

  await expect(page).toHaveURL(/\/cliente\/comprobante\/731$/);
});

test('cerrar la boleta abierta desde Mi consumo regresa a Mi consumo', async ({ page }) => {
  await prepararSesionCliente(page);
  await page.addInitScript(() => {
    localStorage.setItem('chifa.cliente.visita-pagada.42', JSON.stringify({
      clienteId: 42,
      mesaId: '3',
      pedidoId: 59,
      ventaId: 731,
      montoPagado: 32.5,
      estado: 'PAGADA',
      cuentaSolicitada: false,
    }));
  });
  await page.route('**/cliente/pedidos/731/comprobante', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        venta: { total: 32.5, tipodocumento: '03' },
        pedido: { id_mesa: 3 },
        cliente: {},
        comprobante: { serie: 'B001', numero: '000731' },
        emisor: {},
        pagos: [],
        detalles: [],
      }),
    }),
  );

  await page.goto('/cliente/mi-consumo');
  await expect(page.getByRole('button', { name: 'Ver mi boleta' })).toBeVisible();
  await page.getByRole('button', { name: 'Ver mi boleta' }).click();
  await expect(page.getByRole('heading', { name: 'Comprobante de venta' })).toBeVisible();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByTitle('Visor PDF del comprobante')).toBeVisible();
  await page.getByRole('button', { name: 'Cerrar visor PDF' }).click();

  await expect(page).toHaveURL(/\/cliente\/mi-consumo$/);
  await expect(page.getByRole('heading', { name: 'Pago confirmado · S\/ 32.50' })).toBeVisible();
});

test('conserva pedido, total y boleta al recargar la visita pagada', async ({ page }) => {
  await prepararSesionCliente(page);
  await page.addInitScript(() => {
    localStorage.setItem('chifa.cliente.pedido-mesa.42.3', '59');
  });
  let consultasCuenta = 0;
  await page.route('**/cliente/pedidos/comanda*', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: 'null' }),
  );
  await page.route('**/cliente/pedidos/59/mi-cuenta', (route) => {
    consultasCuenta += 1;
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        cuenta: {
          idCuenta: 1,
          idVenta: 731,
          estadoCuenta: 'PAGADA',
          saldoPendiente: 0,
          montoPagado: 32.5,
          platos: [],
        },
      }),
    });
  });

  await page.goto('/cliente/mi-consumo');
  await expect(page.getByRole('button', { name: 'Ver mi boleta' })).toBeVisible();
  consultasCuenta = 0;
  await page.reload();

  await expect(page.getByRole('heading', { name: 'Pago confirmado · S/ 32.50' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Ver mi boleta' })).toBeVisible();
  expect(consultasCuenta).toBe(0);
  await expect.poll(() => page.evaluate(() => {
    const visita = localStorage.getItem('chifa.cliente.visita-pagada.42');
    return visita ? JSON.parse(visita) : null;
  })).toMatchObject({ pedidoId: 59, ventaId: 731, montoPagado: 32.5, estado: 'PAGADA' });
});

test('finalizar limpia el contexto de visita y mantiene la boleta en el historial', async ({ page }) => {
  await prepararSesionCliente(page);
  await page.addInitScript(() => {
    localStorage.setItem('chifa.cliente.pedido-mesa.42.3', '59');
  });
  await page.route('**/cliente/pedidos/comanda*', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: 'null' }),
  );
  await page.route('**/cliente/pedidos/59/mi-cuenta', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        cuenta: {
          idCuenta: 1,
          idVenta: 731,
          estadoCuenta: 'PAGADA',
          saldoPendiente: 0,
          montoPagado: 32.5,
          platos: [],
        },
      }),
    }),
  );
  await page.route('**/cliente/pedidos/compras*', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        data: [{
          idVenta: 731,
          fecha: '2026-11-25T12:00:00.000Z',
          tipoDocumento: '03',
          serie: 'B001',
          numero: '000731',
          total: 32.5,
          anulada: false,
        }],
        total: 1,
      }),
    }),
  );
  await page.route('**/cliente/pedidos/731/comprobante', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        venta: { total: 32.5, tipodocumento: '03', f_venta: '2026-11-25T12:00:00.000Z' },
        pedido: { id_mesa: 3 },
        cliente: {},
        comprobante: { serie: 'B001', numero: '000731' },
        emisor: {},
        pagos: [],
        detalles: [],
      }),
    }),
  );

  await page.goto('/cliente/mi-consumo');
  await page.getByRole('button', { name: 'Finalizar visita e ir al inicio' }).click();
  await expect(page).toHaveURL(/\/cliente\/inicio$/);
  await expect.poll(() => page.evaluate(() => ({
    visita: localStorage.getItem('chifa.cliente.visita-pagada.42'),
    pedido: localStorage.getItem('chifa.cliente.pedido-mesa.42.3'),
  }))).toEqual({ visita: null, pedido: null });

  await page.goto('/cliente/compras');
  await expect(page.getByRole('heading', { name: 'Historial de boletas' })).toBeVisible();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Ver boleta B001-000731' })).toBeVisible();
  await page.getByRole('link', { name: 'Ver boleta B001-000731' }).click();
  await expect(page).toHaveURL(/\/cliente\/comprobante\/731$/);
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByTitle('Visor PDF del comprobante')).toBeVisible();
  await page.getByRole('button', { name: 'Cerrar visor PDF' }).click();
  await expect(page).toHaveURL(/\/cliente\/compras$/);
  await expect(page.getByRole('heading', { name: 'Historial de boletas' })).toBeVisible();
});

test('una visita pagada persistida no redirige el inicio al consumo anterior después de iniciar sesión', async ({ page }) => {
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
    localStorage.setItem('chifa.cliente.visita-pagada.42', JSON.stringify({
      clienteId: 42,
      mesaId: '3',
      pedidoId: 59,
      ventaId: 731,
      montoPagado: 32.5,
      estado: 'PAGADA',
      cuentaSolicitada: false,
    }));
    sessionStorage.removeItem('chifa.cliente.mesa');
    sessionStorage.removeItem('chifa.cliente.modo');
  });

  await page.goto('/cliente/inicio');

  await expect(page).toHaveURL(/\/cliente\/inicio$/);
  await expect(page.getByRole('heading', { name: '¿Dónde estás hoy?' })).toBeVisible();
  await expect(page.getByRole('heading', { name: /Pago confirmado/ })).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => {
    const raw = localStorage.getItem('chifa.cliente.visita-pagada.42');
    return raw ? JSON.parse(raw).ventaId : null;
  })).toBe(731);
});

test('mantiene Ver mi boleta mientras el comprobante se prepara', async ({ page }) => {
  await prepararSesionCliente(page);
  await page.addInitScript(() => {
    localStorage.setItem('chifa.cliente.pedido-mesa.42.3', '59');
  });
  await page.route('**/cliente/pedidos/comanda*', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: 'null' }),
  );
  await page.route('**/cliente/pedidos/59/mi-cuenta', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        cuenta: {
          idCuenta: 1,
          idVenta: null,
          estadoCuenta: 'PAGADA',
          saldoPendiente: 0,
          montoPagado: 32.5,
          platos: [],
        },
      }),
    }),
  );
  await page.route('**/cliente/pedidos/comprobante-mesa*', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: 'null' }),
  );

  await page.goto('/cliente/mi-consumo');

  await expect(page.getByRole('button', { name: 'Ver mi boleta' })).toBeVisible();
  await expect(page.getByText(/Boleta en preparación/)).toBeVisible();
  await expect(page.getByText('Aún no has pedido en esta mesa.')).toHaveCount(0);
});
