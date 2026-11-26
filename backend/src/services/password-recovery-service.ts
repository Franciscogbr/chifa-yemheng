import { createHash, randomBytes } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { env } from '../config/env.js';
import { supabase } from '../config/supabase.js';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export class PasswordRecoveryError extends Error {
  constructor(
    readonly code: 'INVALID_CODE' | 'EMAIL_RATE_LIMIT' | 'RECOVERY_UNAVAILABLE' | 'WEAK_PASSWORD',
  ) {
    super(code);
  }
}

interface StaffRecoveryRow {
  id_usuario: number;
  logeo: string;
  auth_user_id: string | null;
  auth_version: number;
  estado: string;
  email: string | null;
}

function createAuthClient() {
  return createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

async function findStaff(logeo: string): Promise<StaffRecoveryRow | null> {
  const { data, error } = await supabase
    .from('usuario')
    .select('id_usuario, logeo, auth_user_id, auth_version, estado, empleado!inner(estado, persona!inner(email))')
    .eq('logeo', logeo)
    .maybeSingle();
  if (error) throw new Error(`DB_RECOVERY_USER_FAIL: ${error.message}`);
  if (!data) return null;

  const row = data as unknown as {
    id_usuario: number;
    logeo: string;
    auth_user_id: string | null;
    auth_version: number;
    estado: string;
    empleado: { estado: string; persona: { email: string | null } | null } | null;
  };
  return {
    id_usuario: row.id_usuario,
    logeo: row.logeo,
    auth_user_id: row.auth_user_id,
    auth_version: row.auth_version,
    estado: row.estado,
    email: row.empleado?.persona?.email?.trim().toLowerCase() || null,
  };
}

async function emailHasOneActiveStaffAccount(email: string): Promise<boolean> {
  const { data, error } = await supabase
    .from('usuario')
    .select('id_usuario, empleado!inner(estado, persona!inner(email))')
    .eq('estado', 'A')
    .eq('empleado.estado', 'A')
    .eq('empleado.persona.email', email)
    .limit(2);
  if (error) throw new Error(`DB_RECOVERY_EMAIL_FAIL: ${error.message}`);
  return (data?.length ?? 0) === 1;
}

function throwAuthError(error: { message: string; code?: string } | null): void {
  if (!error) return;
  if (error.code === 'over_email_send_rate_limit') {
    throw new PasswordRecoveryError('EMAIL_RATE_LIMIT');
  }
  if (error.code === 'weak_password' || error.code === 'password_too_short') {
    throw new PasswordRecoveryError('WEAK_PASSWORD');
  }
  if (
    error.code === 'otp_expired' ||
    error.code === 'bad_code' ||
    error.code === 'invalid_credentials' ||
    error.code === 'otp_disabled'
  ) {
    throw new PasswordRecoveryError('INVALID_CODE');
  }
  throw new Error(`SUPABASE_PASSWORD_RECOVERY_FAIL: ${error.message}`);
}

export async function solicitarRecuperacionPersonal(logeo: string): Promise<void> {
  const staff = await findStaff(logeo);
  if (
    !staff ||
    staff.estado !== 'A' ||
    !staff.email ||
    !EMAIL_PATTERN.test(staff.email) ||
    !(await emailHasOneActiveStaffAccount(staff.email))
  ) {
    return;
  }

  const auth = createAuthClient();
  let authUserId = staff.auth_user_id;
  let sendSignupCode = false;

  if (authUserId) {
    const { data, error } = await auth.auth.admin.getUserById(authUserId);
    if (error || !data.user || data.user.email?.toLowerCase() !== staff.email) {
      throw new PasswordRecoveryError('RECOVERY_UNAVAILABLE');
    }
    sendSignupCode = !data.user.email_confirmed_at;
  } else {
    const { data, error } = await auth.auth.admin.createUser({
      email: staff.email,
      password: randomBytes(32).toString('base64url'),
      email_confirm: false,
    });
    if (error) {
      if (error.code === 'email_exists' || error.code === 'user_already_exists') return;
      throw new Error(`SUPABASE_STAFF_USER_CREATE_FAIL: ${error.message}`);
    }
    if (!data.user) throw new Error('SUPABASE_STAFF_USER_CREATE_FAIL: user was not returned');
    authUserId = data.user.id;

    const { data: linked, error: linkError } = await supabase
      .from('usuario')
      .update({ auth_user_id: authUserId })
      .eq('id_usuario', staff.id_usuario)
      .is('auth_user_id', null)
      .select('id_usuario')
      .maybeSingle();
    if (linkError || !linked) {
      const { error: deleteError } = await auth.auth.admin.deleteUser(authUserId);
      if (deleteError) throw new Error(`SUPABASE_STAFF_LINK_CLEANUP_FAIL: ${deleteError.message}`);
      if (linkError) throw new Error(`DB_STAFF_AUTH_LINK_FAIL: ${linkError.message}`);
      return;
    }
    sendSignupCode = true;
  }

  const { error } = sendSignupCode
    ? await auth.auth.resend({ type: 'signup', email: staff.email })
    : await auth.auth.resetPasswordForEmail(staff.email);
  throwAuthError(error);
}

export async function completarRecuperacionPersonal(
  logeo: string,
  token: string,
  nuevaClave: string,
): Promise<void> {
  const staff = await findStaff(logeo);
  if (!staff || staff.estado !== 'A' || !staff.auth_user_id || !staff.email) {
    throw new PasswordRecoveryError('INVALID_CODE');
  }

  const auth = createAuthClient();
  const { data: authRecord, error: authRecordError } = await auth.auth.admin.getUserById(staff.auth_user_id);
  if (authRecordError || !authRecord.user || authRecord.user.email?.toLowerCase() !== staff.email) {
    throw new PasswordRecoveryError('RECOVERY_UNAVAILABLE');
  }
  const { data, error } = await auth.auth.verifyOtp({
    email: staff.email,
    token,
    type: authRecord.user.email_confirmed_at ? 'recovery' : 'signup',
  });
  if (error || !data.user || data.user.id !== staff.auth_user_id) {
    throwAuthError(error ?? { message: 'invalid OTP', code: 'invalid_credentials' });
    throw new PasswordRecoveryError('INVALID_CODE');
  }

  const { error: passwordError } = await auth.auth.admin.updateUserById(staff.auth_user_id, {
    password: nuevaClave,
  });
  if (passwordError) throw new Error(`SUPABASE_STAFF_PASSWORD_UPDATE_FAIL: ${passwordError.message}`);

  const hash = createHash('sha256').update(nuevaClave).digest('hex');
  const { data: updated, error: updateError } = await supabase
    .from('usuario')
    .update({
      clave: hash,
      debe_cambiar_clave: false,
      intentos: 0,
      auth_version: staff.auth_version + 1,
      motivo_ultimo_cambio: 'Recuperación de clave verificada por correo',
      usumod: staff.logeo,
      fecmod: new Date().toISOString(),
    })
    .eq('id_usuario', staff.id_usuario)
    .eq('auth_user_id', staff.auth_user_id)
    .eq('auth_version', staff.auth_version)
    .eq('estado', 'A')
    .select('id_usuario')
    .maybeSingle();
  if (updateError) throw new Error(`DB_STAFF_PASSWORD_UPDATE_FAIL: ${updateError.message}`);
  if (!updated) throw new PasswordRecoveryError('RECOVERY_UNAVAILABLE');
}
