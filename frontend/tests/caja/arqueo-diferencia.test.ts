import { expect, test, type Page, type Request } from '@playwright/test';

interface CajaFlowState {
  arqueoRegistrado: boolean;
  cajeroId: number | null;
}

interface TestUser {
  id: number;
  logeo: string;
  tipo: 'CAJERO' | 'ADMINISTRADOR';
  empleado: string;
  permisos: string[];
}

function crearToken(user: TestUser): string {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const payload = Buffer.from(
    JSON.stringify({ exp, tipo: user.tipo, sub: user.id }),
  ).toString('base64');
  return `e2e.${payload}.firma`;
}

async function guardarSesion(page: Page, user: TestUser) {
  const usuario = {
    id: user.id,
    logeo: user.logeo,
    tipo: user.tipo,
    empleado: user.empleado,
    cargo: user.tipo,
  };
  await page.addInitScript(
    ({ token, usuarioInicial, permisos }) => {
      sessionStorage.setItem('chifa.app.session-started', '1');
      localStorage.setItem('chifa.token', token);
      localStorage.setItem('chifa.user', JSON.stringify(usuarioInicial));
      localStorage.setItem('chifa.permisos', JSON.stringify(permisos));
    },
    {
      token: crearToken(user),
      usuarioInicial: usuario,
      permisos: user.permisos,
    },
  );
}

function usuarioDeLaSolicitud(request: Request): number | null {
  const token = request.headers()['authorization']?.replace(/^Bearer\s+/i, '');
  const encodedPayload = token?.split('.')[1];
  if (!encodedPayload) return null;

  const payload = JSON.parse(Buffer.from(encodedPayload, 'base64').toString()) as {
    sub?: number;
  };
  return typeof payload.sub === 'number' ? payload.sub : null;
}

async function mockCajaApi(page: Page, state: CajaFlowState) {
  await page.route('**/caja/**', async (route) => {
    const request = route.request();
    const headers = request.headers();
    const corsHeaders = {
      'access-control-allow-origin': headers['origin'] ?? 'http://localhost:5174',
      'access-control-allow-methods':
        headers['access-control-request-method'] ?? 'GET, POST, OPTIONS',
      'access-control-allow-headers':
        headers['access-control-request-headers'] ?? 'authorization, content-type',
    };

    if (request.method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: corsHeaders });
      return;
    }

    const path = new URL(request.url()).pathname;
    let response: unknown;

    if (path.endsWith('/caja/maestros')) {
      response = {
        cajas: [{
          id: 1,
          nombre: 'Caja E2E',
          aperturada: 'S',
          montoBase: 0,
          turnoId: 1001,
          montoSistema: 100,
          cierrePendiente: false,
          netoPorMedio: [],
        }],
        metodosPago: [],
        conceptos: [],
      };
    } else if (path.endsWith('/notificaciones/pagos-digitales')) {
      response = [];
    } else if (path.endsWith('/caja/cierres/pendientes')) {
      response = [];
    } else if (path.endsWith('/caja/pendientes')) {
      response = [];
    } else if (path.endsWith('/caja/cierres/cerrados')) {
      response = [];
    } else if (path.endsWith('/caja/incidencias')) {
      response = { data: [] };
    } else if (path.includes('/comprobantes-dia/')) {
      response = { data: [], total: 0, limit: 100 };
    } else if (path.endsWith('/movimientos-resumen')) {
      response = {
        movimientos: [{
          medio: 'Efectivo',
          cantidad: 2,
          ingresos: 110,
          egresos: 20,
          ingresosEfectivo: 110,
          egresosEfectivo: 20,
          netoEfectivo: 90,
        }, {
          medio: 'Yape',
          cantidad: 1,
          ingresos: 76,
          egresos: 0,
          ingresosEfectivo: 0,
          egresosEfectivo: 0,
          netoEfectivo: 0,
        }],
        totalMovimientos: 3,
        totalIngresosEfectivo: 110,
        totalEgresosEfectivo: 20,
        saldoInicial: 10,
        saldoTeorico: 100,
      };
    } else if (path.endsWith('/caja/cierre/arqueo') && request.method() === 'POST') {
      state.arqueoRegistrado = true;
      state.cajeroId = usuarioDeLaSolicitud(request);
      response = {
        aperturaId: 1001,
        sistema: 100,
        declarado: 90,
        diferencia: -10,
        resultado: 'FALTANTE',
      };
    } else {
      await route.continue();
      return;
    }

    await route.fulfill({ status: 200, headers: corsHeaders, json: response });
  });
}

test('el cajero registra un arqueo con diferencia y cierra la caja', async ({
  page,
}) => {
  test.setTimeout(60_000);
  const state: CajaFlowState = {
    arqueoRegistrado: false,
    cajeroId: null,
  };
  const cajero: TestUser = {
    id: 101,
    logeo: 'fran.caja',
    tipo: 'CAJERO',
    empleado: 'Fran Caja',
    permisos: ['CAJ_CERRAR', 'CAJ_APERTURAR', 'CAJA_APERTURA'],
  };
  await mockCajaApi(page, state);
  await guardarSesion(page, cajero);
  await page.goto('/admin/caja', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Cerrar Caja' }).click();

  const arqueoDialog = page.getByRole('dialog');
  await expect(arqueoDialog).toBeVisible();
  const tabla = arqueoDialog.getByRole('table');
  await expect(tabla.getByRole('columnheader', { name: 'Neto del medio' })).toBeVisible();
  const filaEfectivo = tabla.getByRole('row').filter({ hasText: 'Efectivo' });
  await expect(filaEfectivo.getByRole('cell').nth(2)).toHaveText('S/ 110.00');
  await expect(filaEfectivo.getByRole('cell').nth(3)).toHaveText('S/ 20.00');
  await expect(filaEfectivo.getByRole('cell').nth(4)).toHaveText('S/ 90.00');
  const filaYape = tabla.getByRole('row').filter({ hasText: 'Yape' });
  await expect(filaYape.getByRole('cell').nth(2)).toHaveText('S/ 76.00');
  await expect(filaYape.getByRole('cell').nth(4)).toHaveText('S/ 76.00');
  const filaTotal = tabla.getByRole('row').filter({ hasText: 'Total de movimientos' });
  await expect(filaTotal.getByRole('cell').nth(1)).toHaveText('3');
  await expect(filaTotal.getByRole('cell').nth(2)).toHaveText('S/ 186.00');
  await expect(filaTotal.getByRole('cell').nth(3)).toHaveText('S/ 20.00');
  await expect(filaTotal.getByRole('cell').nth(4)).toHaveText('S/ 166.00');
  await expect(arqueoDialog.getByLabel('Resumen del efectivo físico')).toContainText('S/ 10.00');
  await expect(arqueoDialog.getByLabel('Resumen del efectivo físico')).toContainText('S/ 90.00');
  await expect(arqueoDialog.getByLabel('Resumen del efectivo físico')).toContainText('S/ 100.00');
  await expect(arqueoDialog.getByRole('alert')).toHaveCount(0);
  await arqueoDialog
    .getByRole('button', { name: 'Registrar arqueo y cerrar caja' })
    .click();

  await expect.poll(() => state.arqueoRegistrado).toBe(true);
  expect(state.cajeroId).toBe(cajero.id);
  await expect(page.getByRole('status')).toContainText(
    'Caja E2E quedó cerrada con arqueo faltante (S/ -10.00).',
  );
  await expect(arqueoDialog).toBeHidden();
});
