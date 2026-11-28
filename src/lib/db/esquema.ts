// Idempotente: se aplica en cada arranque.
// Montos mostrados en numeric(12,2); el monto que de verdad viaja por la cadena (escala de demo) en numeric(18,6).
export const ESQUEMA = `
-- María no tiene billetera propia: su plata vive en custodia de tesorería (como una cuenta Belo).
create table if not exists usuarios (
  id text primary key,
  nombre text not null,
  historial jsonb not null default '[]'::jsonb,
  creado_en timestamptz not null
);

create table if not exists sesiones (
  id text primary key,
  usuario_id text not null references usuarios(id),
  ip text not null,
  creado_en timestamptz not null,
  expira_en timestamptz not null
);
create index if not exists sesiones_ip on sesiones (ip, creado_en);

create table if not exists destinatarios (
  id text primary key,
  usuario_id text references usuarios(id),
  telefono text not null,
  billetera_dir text not null,
  llave_cifrada text not null,
  creado_en timestamptz not null
);

create table if not exists revisiones (
  id text primary key,
  usuario_id text not null references usuarios(id),
  ip text not null,
  entrada jsonb not null,
  riesgo jsonb not null,
  comparativa jsonb not null,
  creado_en timestamptz not null
);
create index if not exists revisiones_usuario on revisiones (usuario_id, creado_en);
create index if not exists revisiones_ip on revisiones (ip, creado_en);

create table if not exists envios (
  id text primary key,
  codigo text not null unique,
  usuario_id text not null references usuarios(id),
  revision_id text not null unique references revisiones(id),
  ip text not null,
  destinatario jsonb not null,
  destinatario_id text references destinatarios(id),
  monto numeric(12,2) not null check (monto > 0),
  comision numeric(12,2) not null check (comision >= 0),
  estado text not null check (estado in ('revisado','frenado','en_garantia','reclamado','pagado','guardado','devuelto')),
  retencion text not null default 'ninguna' check (retencion in ('ninguna','confirmar_familiar','24h')),
  retencion_hasta timestamptz,
  confirmacion_texto text,
  riesgo jsonb not null,
  comparativa jsonb not null,
  garantia_dir text not null,
  garantia_llave_cifrada text not null,
  otp_hash text not null,
  otp_intentos int not null default 0,
  telefono_verificado boolean not null default false,
  cobro jsonb,
  ultimo_error text,
  vence_en timestamptz not null,
  creado_en timestamptz not null,
  actualizado_en timestamptz not null
);
create index if not exists envios_usuario on envios (usuario_id, creado_en);
create index if not exists envios_ip on envios (ip, creado_en);

create table if not exists patas (
  id text primary key,
  orden bigint generated always as identity,
  envio_id text references envios(id),
  tipo text not null check (tipo in ('carga','garantia','comision','reclamo','pago_local','devolucion','barrido')),
  monto numeric(12,2) not null check (monto > 0),
  monto_cadena numeric(18,6) not null check (monto_cadena > 0),
  desde text not null,
  hacia text not null,
  cuenta_desde text not null,
  cuenta_hacia text not null,
  ok boolean not null,
  -- La cadena no pudo confirmar si se movió: no se vuelve a firmar hasta resolverlo por saldo.
  incierto boolean not null default false,
  resultado jsonb not null,
  cobro jsonb,
  creado_en timestamptz not null
);
create index if not exists patas_envio on patas (envio_id, creado_en);
-- Segunda línea de defensa contra doble cobro / doble devolución: una sola pata exitosa por tipo.
create unique index if not exists patas_unicas on patas (envio_id, tipo) where ok and envio_id is not null;
create index if not exists patas_desde on patas (lower(desde)) where incierto;
create index if not exists patas_hacia on patas (lower(hacia)) where incierto;

create table if not exists asientos (
  id bigint generated always as identity primary key,
  -- Sin pata = movimiento solo de libro (el saldo inicial de María, que la tesorería custodia).
  pata_id text references patas(id),
  concepto text,
  cuenta text not null,
  debe numeric(12,2) not null default 0 check (debe >= 0),
  haber numeric(12,2) not null default 0 check (haber >= 0),
  creado_en timestamptz not null
);
create index if not exists asientos_cuenta on asientos (cuenta);

-- ---------- migraciones: idempotentes y sin borrar datos (producción ya tiene filas) ----------

-- Una pata incierta se resuelve por su nonce, no adivinando por saldos.
alter table patas add column if not exists nonce text;
alter table patas add column if not exists firmante text;
alter table patas add column if not exists cobro jsonb;

-- OTP: 5 intentos por ventana de 15 minutos.
alter table envios add column if not exists otp_ventana_desde timestamptz;

-- La billetera de quien recibe es por (remitente, teléfono): cada María tiene su propia Carmen.
alter table destinatarios add column if not exists usuario_id text references usuarios(id);
alter table destinatarios drop constraint if exists destinatarios_telefono_key;
create unique index if not exists destinatarios_usuario_telefono on destinatarios (usuario_id, telefono);

-- Cupos atómicos (sesiones, revisiones, envíos e IA): una fila por uso, contada bajo un candado por clave.
create table if not exists cupos (
  id bigint generated always as identity primary key,
  clave text not null,
  creado_en timestamptz not null
);
create index if not exists cupos_clave on cupos (clave, creado_en);
`;
