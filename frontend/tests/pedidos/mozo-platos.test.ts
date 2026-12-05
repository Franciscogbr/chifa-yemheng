import { test, expect } from '@playwright/test';

test('mozo puede abrir el tablero de platos y ver sus columnas e historial', async ({ page }) => {
  await page.addInitScript(() => {
    const permisos = ['PED_VER', 'PED_REGISTRAR', 'PED_ANULAR', 'PED_DESCUENTO', 'PED_ENTREGAR', 'MES_VER'];
    const payload = btoa(JSON.stringify({
      sub: 2,
      tipo: 'MOZO',
      roles: ['MOZO'],
      permisos,
      exp: Math.floor(Date.now() / 1000) + 3600,
    }));
    sessionStorage.setItem('chifa.app.session-started', '1');
    localStorage.setItem('chifa.token', `e30.${payload}.test`);
    localStorage.setItem('chifa.user', JSON.stringify({
      id: 2,
      logeo: 'mozo_test',
      tipo: 'MOZO',
      empleado: 'Mozo de prueba',
      cargo: 'MOZO',
    }));
    localStorage.setItem('chifa.permisos', JSON.stringify(permisos));
  });
  await page.route('**/api/v1/mesas?*', (route) =>
    route.fulfill({ json: { data: [], page: 1, limit: 100, total: 0 } }),
  );
  await page.route('**/api/v1/mesas/ocupacion', (route) => route.fulfill({ json: [] }));
  await page.route('**/api/v1/pedidos/mozo/reservas-pendientes', (route) => route.fulfill({ json: [] }));
  const ahora = Date.now();
  await page.route('**/api/v1/pedidos/cocina', (route) => route.fulfill({
    json: {
      data: [{
        id: 8,
        numero: 'P-008',
        mesaId: 2,
        mesaNumero: '2',
        canalOrigen: 'PRESENCIAL',
        estado: 'ABIERTO',
        fecha: new Date(ahora).toISOString(),
        comensales: 2,
        total: 52,
        modoPagoMesa: 'CUENTA_UNICA',
        anulado: 'N',
        facturado: 'N',
        participantes: [{
          clienteId: 21,
          nombre: 'Ana Torres',
          esOrganizador: true,
          consumoEstimado: 52,
        }],
        detalles: [
          {
            id: 81,
            clienteId: 21,
            producto: 'Arroz chaufa',
            cantidad: 1,
            precioUnitario: 25,
            subTotal: 25,
            descuento: 0,
            notaCocina: null,
            estadoPreparacion: 'P',
            fechaSolicitud: new Date(ahora).toISOString(),
            fechaAtencion: null,
            fechaEntregaMozo: null,
          },
          {
            id: 82,
            clienteId: 21,
            producto: 'Wantan frito',
            cantidad: 1,
            precioUnitario: 12,
            subTotal: 12,
            descuento: 0,
            notaCocina: null,
            estadoPreparacion: 'L',
            fechaSolicitud: new Date(ahora - 20_000).toISOString(),
            fechaAtencion: null,
            fechaEntregaMozo: null,
          },
          {
            id: 83,
            clienteId: 21,
            producto: 'Chi Jau Kay',
            cantidad: 1,
            precioUnitario: 15,
            subTotal: 15,
            descuento: 0,
            notaCocina: null,
            estadoPreparacion: 'L',
            fechaSolicitud: new Date(ahora - 90_000).toISOString(),
            fechaAtencion: new Date(ahora - 60_000).toISOString(),
            fechaEntregaMozo: null,
          },
        ],
      }],
    },
  }));

  await page.goto('/admin/mozo');
  await page.getByRole('button', { name: 'Ver platos' }).click();

  const modal = page.getByRole('dialog', { name: 'Platos de Cocina' });
  await expect(modal).toBeVisible();
  await expect(modal.getByRole('region', { name: 'Productos pendientes' })).toContainText('Arroz chaufa');
  await expect(modal.getByRole('region', { name: 'Productos pendientes' })).toContainText('Ana Torres');
  await expect(modal.getByRole('region', { name: 'Productos listos' })).toContainText('Wantan frito');
  await expect(modal.getByRole('region', { name: 'Productos listos' })).toContainText('Ana Torres');
  const historial = modal.getByRole('table', { name: 'Historial de platos listos' });
  await expect(historial.getByRole('columnheader', { name: 'Pertenece a' })).toBeVisible();
  await expect(historial).toContainText('Chi Jau Kay');
  await expect(historial).toContainText('Ana Torres');

  await modal.getByRole('button', { name: 'Configurar tiempo' }).click();
  const configuracion = page.getByRole('dialog', { name: 'Configurar tiempo de historial' });
  await expect(configuracion.getByLabel('Segundos antes de mover a historial')).toHaveValue('10');
  await configuracion.getByLabel('Segundos antes de mover a historial').fill('5');
  await configuracion.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.getByRole('dialog', { name: 'Configurar tiempo de historial' })).toBeHidden();
  await expect.poll(() => page.evaluate(() => localStorage.getItem('chifa.cocina.retraso-historial-segundos'))).toBe('5');
  await expect(modal.getByRole('button', { name: 'Actualizar platos' })).toBeVisible();
});
