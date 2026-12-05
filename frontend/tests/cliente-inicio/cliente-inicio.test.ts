import { expect, test } from '@playwright/test';

test('no abre la cámara de mesa si el usuario no permite la ubicación', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        watchPosition: (_success: PositionCallback, error: PositionErrorCallback) => {
          window.setTimeout(() => error({ code: 1 } as GeolocationPositionError), 500);
          return 1;
        },
        clearWatch: () => undefined,
      },
    });
  });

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
  });
  await page.route('**/cliente/sesion', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ id: 42, nombre: 'Cliente de prueba', email: 'cliente@example.test' }),
    }),
  );

  await page.goto('/cliente/inicio');
  await page.getByRole('button', { name: /^Estoy en el local/ }).click();

  await expect(page.getByRole('alert')).toContainText('Debes permitir el acceso a tu ubicación');
  await expect(page.getByRole('dialog', { name: 'Cámara para escanear QR' })).toHaveCount(0);
});

test('valida ubicación activa antes de abrir directamente el escáner', async ({ page }) => {
  let validaciones = 0;
  await page.addInitScript(() => {
    const position = {
      coords: {
        latitude: -12.0464,
        longitude: -77.0428,
        accuracy: 5,
        altitude: null,
        altitudeAccuracy: null,
        heading: null,
        speed: null,
      },
      timestamp: Date.now(),
    } as GeolocationPosition;
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        watchPosition: (success: PositionCallback) => {
          window.setTimeout(() => success(position), 20);
          return 1;
        },
        clearWatch: () => undefined,
      },
    });
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: () => Promise.reject(Object.assign(new Error('No camera'), { name: 'NotFoundError' })),
      },
    });
  });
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
  });
  await page.route('**/cliente/sesion', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ id: 42, nombre: 'Cliente de prueba', email: 'cliente@example.test' }),
    }),
  );
  await page.route('**/cliente/pedidos/validar-ubicacion-qr', (route) => {
    validaciones += 1;
    return route.fulfill({ status: 204 });
  });

  await page.goto('/cliente/inicio');
  await page.getByRole('button', { name: /^Estoy en el local/ }).click();

  await expect(page.getByRole('dialog', { name: 'Cámara para escanear QR' })).toBeVisible();
  await expect(page.getByText('No se encontró cámara disponible en este dispositivo.')).toBeVisible();
  expect(validaciones).toBe(1);
});

test('bloquea la visita local cuando se desactiva la ubicación', async ({ page }) => {
  await page.addInitScript(() => {
    sessionStorage.setItem('chifa.app.session-started', '1');
    sessionStorage.setItem('chifa.cliente.modo', 'local');
    sessionStorage.setItem('chifa.cliente.mesa', '3');
    sessionStorage.setItem('chifa.cliente.mesa.qr-validado', '1');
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

    const watchers = new Map<number, {
      success: PositionCallback;
      error: PositionErrorCallback;
    }>();
    let nextWatchId = 0;
    const position = {
      coords: {
        latitude: -12.0464,
        longitude: -77.0428,
        accuracy: 5,
        altitude: null,
        altitudeAccuracy: null,
        heading: null,
        speed: null,
      },
      timestamp: Date.now(),
    } as GeolocationPosition;
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        watchPosition: (success: PositionCallback, error: PositionErrorCallback) => {
          const id = ++nextWatchId;
          watchers.set(id, { success, error });
          window.setTimeout(() => success(position), 50);
          return id;
        },
        clearWatch: (id: number) => watchers.delete(id),
        getCurrentPosition: (success: PositionCallback) => success(position),
      },
    });
    (window as Window & { disableTestLocation?: () => void }).disableTestLocation = () => {
      watchers.forEach(({ error }) => error({ code: 2 } as GeolocationPositionError));
    };
  });
  await page.route('**/cliente/sesion', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ id: 42, nombre: 'Cliente de prueba', email: 'cliente@example.test' }),
    }),
  );
  await page.route('**/cliente/pedidos/validar-ubicacion-qr', (route) =>
    route.fulfill({ status: 204 }),
  );
  await page.route('**/cliente/pedidos', (route) => {
    if (route.request().method() === 'POST') {
      return route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify({ id: 55 }),
      });
    }
    return route.continue();
  });
  await page.route('**/cliente/pedidos/comanda*', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ id: 55, participantes: [{ clienteId: 42, presente: true }] }),
    }),
  );

  await page.goto('/cliente/menu');
  await expect(page.getByText('Elige lo que te provoca.')).toBeVisible();
  await page.evaluate(() => {
    (window as Window & { disableTestLocation?: () => void }).disableTestLocation?.();
  });

  await expect(page.getByRole('dialog', { name: 'Activa tu ubicación para continuar' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Reintentar ubicación' })).toBeVisible();
  await page.getByRole('button', { name: 'Volver al inicio' }).click();
  await expect(page).toHaveURL(/\/cliente\/inicio$/);
});

test('cliente con sesión puede abrir Perfil desde la pantalla principal', async ({ page }) => {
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
  });

  await page.goto('/cliente/inicio');

  await expect(page.getByRole('heading', { name: '¿Dónde estás hoy?' })).toBeVisible();
  await page.getByRole('button', { name: 'Opciones de cuenta' }).click();
  await expect(page.getByRole('menuitem', { name: 'Perfil' })).toBeVisible();
  await page.getByRole('menuitem', { name: 'Perfil' }).click();
  await expect(page).toHaveURL(/\/cliente\/perfil$/);
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Mi perfil' })).toBeVisible();
  await expect(page.getByRole('dialog').getByText('Cliente de prueba', { exact: true }).first()).toBeVisible();
  await expect(page.getByRole('link', { name: /Mis reservas|Delivery/ })).toHaveCount(0);
  await page.route('**/cliente/pedidos/compras*', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ data: [], total: 0 }),
    }),
  );
  await page.getByRole('link', { name: /Historial de boletas/ }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Historial de boletas' })).toBeVisible();
  await expect(page.getByText('No hay compras registradas')).toBeVisible();
  await page.getByRole('button', { name: 'Cerrar historial de boletas' }).click();
  await expect(page.getByRole('heading', { name: 'Mi perfil' })).toBeVisible();
  await page.getByRole('button', { name: 'Cerrar perfil' }).click();
  await expect(page).toHaveURL(/\/cliente\/inicio$/);
  await expect(page.getByRole('heading', { name: '¿Dónde estás hoy?' })).toBeVisible();
});
