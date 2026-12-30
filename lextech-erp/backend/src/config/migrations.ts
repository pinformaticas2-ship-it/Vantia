import pool from './database';

/**
 * Ejecuta las migraciones al arrancar el servidor.
 * - Crea la tabla entities si no existe
 * - Añade columnas nuevas con ADD COLUMN IF NOT EXISTS (idempotente)
 * - Compatible tanto con fresh install como con bases de datos existentes
 */
export async function runMigrations(): Promise<void> {
  let client: any;

  // Intentar conectar — si falla, el servidor arranca igual pero sin BD
  try {
    client = await pool.connect();
  } catch (connErr: any) {
    console.error('❌ No se puede conectar a PostgreSQL:', connErr?.message || String(connErr));
    console.error('   → Comprueba que el servicio PostgreSQL esté iniciado y que DATABASE_URL sea correcta.');
    return;
  }

  try {
    console.log('🔄 Ejecutando migraciones de base de datos...');

    // Extensión UUID
    await client.query(`CREATE EXTENSION IF NOT EXISTS "uuid-ossp";`);
    await client.query(`CREATE EXTENSION IF NOT EXISTS unaccent;`);

    // ── Crear tabla principal si no existe ─────────────────────────
    await client.query(`
      CREATE TABLE IF NOT EXISTS entities (
        id                        UUID         PRIMARY KEY DEFAULT uuid_generate_v4(),
        type                      VARCHAR(20)  NOT NULL DEFAULT 'CLIENTE',
        first_name                VARCHAR(100) NOT NULL,
        last_name                 VARCHAR(150),
        commercial_name           VARCHAR(200),
        nif_cif                   VARCHAR(20)  NOT NULL,
        email                     VARCHAR(150),
        phone_1                   VARCHAR(20),
        address_town              VARCHAR(100),
        created_by                VARCHAR(100) NOT NULL DEFAULT 'SYSTEM',
        created_at                TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
        updated_at                TIMESTAMPTZ  NOT NULL DEFAULT NOW()
      );
    `);

    // ── Añadir columnas nuevas de forma segura ─────────────────────
    const alterColumns: [string, string][] = [
      ['client_status',             `VARCHAR(20) NOT NULL DEFAULT 'Alta'`],
      ['document_type',             `VARCHAR(20) DEFAULT 'DNI'`],
      ['gender',                    `VARCHAR(1)`],
      ['birth_date',                `DATE`],
      ['nationality',               `VARCHAR(100) DEFAULT 'Española'`],
      ['expedition_country',        `VARCHAR(100) DEFAULT 'España'`],
      ['legal_nature',              `VARCHAR(50)`],
      ['address_street',            `VARCHAR(255)`],
      ['address_cp',                `VARCHAR(10)`],
      ['address_province',          `VARCHAR(100)`],
      ['address_country',           `VARCHAR(100) DEFAULT 'España'`],
      ['phone_2',                   `VARCHAR(20)`],
      ['phone_3',                   `VARCHAR(20)`],
      ['phone_mobile',              `VARCHAR(20)`],
      ['phone_fax',                 `VARCHAR(20)`],
      ['website',                   `VARCHAR(255)`],
      ['date_alta',                 `DATE DEFAULT CURRENT_DATE`],
      ['date_baja',                 `DATE`],
      ['lopd',                      `VARCHAR(20) NOT NULL DEFAULT 'Pendiente'`],
      ['commercial_communications', `VARCHAR(5) DEFAULT 'No'`],
      ['center',                    `VARCHAR(150)`],
      ['photo_url',                 `TEXT`],
      ['dni_image_url',             `TEXT`],
      ['color',                     `VARCHAR(20) NOT NULL DEFAULT 'ninguno'`],
    ];

    for (const [col, def] of alterColumns) {
      try {
        await client.query(
          `ALTER TABLE entities ADD COLUMN IF NOT EXISTS ${col} ${def};`
        );
      } catch (_e: any) {
        // Ignorar — la columna ya existe o tiene restricción incompatible
      }
    }

    // Ampliar photo_url a TEXT por si ya existía como VARCHAR(500)
    try {
      await client.query(`ALTER TABLE entities ALTER COLUMN photo_url TYPE TEXT;`);
    } catch (_e: any) { /* Ignorar si ya es TEXT */ }

    // internal_number: añadir como INTEGER + secuencia automática
    try {
      await client.query(`ALTER TABLE entities ADD COLUMN IF NOT EXISTS internal_number INTEGER;`);
      await client.query(`
        DO $$
        BEGIN
          IF NOT EXISTS (
            SELECT 1 FROM pg_attrdef ad
            JOIN pg_attribute a ON a.attrelid = ad.adrelid AND a.attnum = ad.adnum
            WHERE a.attrelid = 'entities'::regclass AND a.attname = 'internal_number'
          ) THEN
            CREATE SEQUENCE IF NOT EXISTS entities_internal_number_seq;
            ALTER TABLE entities
              ALTER COLUMN internal_number SET DEFAULT nextval('entities_internal_number_seq');
            ALTER SEQUENCE entities_internal_number_seq OWNED BY entities.internal_number;
          END IF;
        END $$;
      `);
    } catch (_e: any) {
      // Si ya existe como SERIAL nativo, ignorar
    }

    // ── Configuracion de numeracion de clientes (igual que expedientes, pero
    // sin dimension de "anio": es un unico contador global, fila fija id=1) ──
    await client.query(`
      CREATE TABLE IF NOT EXISTS client_counter_config (
        id            SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
        min_num       INTEGER  NOT NULL DEFAULT 1,
        auto_fill     BOOLEAN  NOT NULL DEFAULT TRUE,
        override_next INTEGER
      );
    `);

    // ── Enlaces de interés personales (por usuario, junto a la campana) ──
    await client.query(`
      CREATE TABLE IF NOT EXISTS user_quick_links (
        id          UUID         PRIMARY KEY DEFAULT uuid_generate_v4(),
        user_id     VARCHAR(150) NOT NULL,
        label       VARCHAR(120) NOT NULL,
        url         VARCHAR(500) NOT NULL,
        sort_order  INTEGER      NOT NULL DEFAULT 0,
        created_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
        updated_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
      );
    `);
    try {
      await client.query(`CREATE INDEX IF NOT EXISTS idx_user_quick_links_user_id ON user_quick_links (user_id, sort_order);`);
    } catch (_e: any) {}

    // ── Directorio de profesionales externos (Procuradores / Abogados) ──
    // Modulo independiente de Clientes (entities): terceros profesionales
    // con los que se colabora en expedientes, no partes del caso.
    await client.query(`
      CREATE TABLE IF NOT EXISTS directorio_profesionales (
        id             UUID         PRIMARY KEY DEFAULT uuid_generate_v4(),
        tipo           VARCHAR(20)  NOT NULL CHECK (tipo IN ('PROCURADOR', 'ABOGADO')),
        first_name     VARCHAR(150) NOT NULL,
        last_name      VARCHAR(150),
        colegio        VARCHAR(200),
        num_colegiado  VARCHAR(50),
        despacho       VARCHAR(200),
        email          VARCHAR(200),
        phone          VARCHAR(50),
        address        VARCHAR(300),
        notes          TEXT,
        created_by     VARCHAR(150),
        created_at     TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
        updated_at     TIMESTAMPTZ  NOT NULL DEFAULT NOW()
      );
    `);
    try {
      await client.query(`CREATE INDEX IF NOT EXISTS idx_directorio_profesionales_tipo ON directorio_profesionales (tipo);`);
    } catch (_e: any) {}
    // Campos propios de cada tipo (una sola tabla, columnas opcionales según tipo):
    // Procurador -> cuenta_consignaciones, codigo_repre · Abogado -> especialidad, turno_oficio
    for (const [col, def] of [
      ['cuenta_consignaciones', 'VARCHAR(50)'],
      ['codigo_repre',          'VARCHAR(50)'],
      ['especialidad',          'VARCHAR(150)'],
      ['turno_oficio',          'BOOLEAN NOT NULL DEFAULT FALSE'],
    ] as [string, string][]) {
      try { await client.query(`ALTER TABLE directorio_profesionales ADD COLUMN IF NOT EXISTS ${col} ${def};`); } catch (_e: any) {}
    }

    // Renombrar columnas iniciales a nombres mas especificos (idempotente: si
    // ya se renombraron en un deploy anterior, el ALTER falla y se ignora)
    try { await client.query(`ALTER TABLE directorio_profesionales RENAME COLUMN phone TO phone_1;`); } catch (_e: any) {}
    try { await client.query(`ALTER TABLE directorio_profesionales RENAME COLUMN address TO address_street;`); } catch (_e: any) {}

    // Campos generales de contacto (comunes a Procurador y Abogado), calcados
    // de la ficha de "Mantenimiento de Procuradores" del programa anterior.
    for (const [col, def] of [
      ['nif_cif',          'VARCHAR(20)'],
      ['website',          'VARCHAR(200)'],
      ['address_cp',       'VARCHAR(10)'],
      ['address_town',     'VARCHAR(150)'],
      ['address_province', 'VARCHAR(100)'],
      ['address_country',  "VARCHAR(100) DEFAULT 'España'"],
      ['phone_2',          'VARCHAR(50)'],
      ['phone_3',          'VARCHAR(50)'],
      ['mobile',           'VARCHAR(50)'],
      ['fax',              'VARCHAR(50)'],
      ['estado',           "VARCHAR(20) NOT NULL DEFAULT 'Alta'"],
    ] as [string, string][]) {
      try { await client.query(`ALTER TABLE directorio_profesionales ADD COLUMN IF NOT EXISTS ${col} ${def};`); } catch (_e: any) {}
    }

    // ── UNIQUE en nif_cif ──────────────────────────────────────────
    try {
      await client.query(`
        DO $$ BEGIN
          IF NOT EXISTS (
            SELECT 1 FROM pg_constraint
            WHERE conname = 'entities_nif_cif_key'
              AND conrelid = 'entities'::regclass
          ) THEN
            ALTER TABLE entities ADD CONSTRAINT entities_nif_cif_key UNIQUE (nif_cif);
          END IF;
        END $$;
      `);
    } catch (_e: any) {}

    // ── nif_cif pasa a ser opcional (importaciones CSV masivas traen muchos
    // clientes/entidades sin NIF/CIF, sobre todo asociaciones). La UNIQUE ya
    // existente sigue funcionando bien con NULL: en Postgres un UNIQUE nunca
    // considera dos NULL como duplicados entre si. ──────────────────────
    try {
      await client.query(`ALTER TABLE entities ALTER COLUMN nif_cif DROP NOT NULL;`);
    } catch (_e: any) {}

    // ── Índices ────────────────────────────────────────────────────
    for (const idx of [
      `CREATE INDEX IF NOT EXISTS idx_entities_type          ON entities (type)`,
      `CREATE INDEX IF NOT EXISTS idx_entities_client_status ON entities (client_status)`,
      `CREATE INDEX IF NOT EXISTS idx_entities_nif_cif       ON entities (nif_cif)`,
      `CREATE INDEX IF NOT EXISTS idx_entities_created_at    ON entities (created_at DESC)`,
    ]) {
      try { await client.query(idx); } catch (_e: any) {}
    }

    // ── Trigger updated_at ─────────────────────────────────────────
    await client.query(`
      CREATE OR REPLACE FUNCTION update_updated_at()
      RETURNS TRIGGER AS $$
      BEGIN NEW.updated_at = NOW(); RETURN NEW; END;
      $$ LANGUAGE plpgsql;
    `);
    try { await client.query(`DROP TRIGGER IF EXISTS trg_entities_updated_at ON entities;`); } catch (_e: any) {}
    try {
      await client.query(`
        CREATE TRIGGER trg_entities_updated_at
          BEFORE UPDATE ON entities
          FOR EACH ROW EXECUTE FUNCTION update_updated_at();
      `);
    } catch (_e: any) {}

    // ── Tabla client_files (adjuntos por cliente) ─────────────────
    await client.query(`
      CREATE TABLE IF NOT EXISTS client_files (
        id               UUID         PRIMARY KEY DEFAULT uuid_generate_v4(),
        client_id        UUID         NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
        original_name    VARCHAR(300) NOT NULL,
        stored_name      VARCHAR(300) NOT NULL,
        mimetype         VARCHAR(120) NOT NULL DEFAULT 'application/octet-stream',
        size_bytes       BIGINT       NOT NULL DEFAULT 0,
        category         VARCHAR(60)  NOT NULL DEFAULT 'adjunto',
        document_name    VARCHAR(300) DEFAULT NULL,
        attachment_type  VARCHAR(100) DEFAULT 'Sin clasificar',
        created_by       VARCHAR(150) NOT NULL DEFAULT 'SYSTEM',
        created_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW()
      );
    `);
    // Agregar columnas nuevas si ya existe la tabla
    try {
      await client.query(`ALTER TABLE client_files ADD COLUMN IF NOT EXISTS document_name VARCHAR(300) DEFAULT NULL;`);
      await client.query(`ALTER TABLE client_files ADD COLUMN IF NOT EXISTS attachment_type VARCHAR(100) DEFAULT 'Sin clasificar';`);
    } catch (_e: any) {}
    try {
      await client.query(`CREATE INDEX IF NOT EXISTS idx_client_files_client_id ON client_files (client_id);`);
    } catch (_e: any) {}

    // ── Tabla activity_log (trazabilidad) ─────────────────────────
    await client.query(`
      CREATE TABLE IF NOT EXISTS activity_log (
        id          UUID         PRIMARY KEY DEFAULT uuid_generate_v4(),
        user_id     VARCHAR(150) NOT NULL DEFAULT 'SYSTEM',
        user_name   VARCHAR(200) NOT NULL DEFAULT 'Sistema',
        action_type VARCHAR(60)  NOT NULL,
        entity_type VARCHAR(50),
        entity_id   UUID,
        entity_name VARCHAR(300),
        created_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
      );
    `);
    try {
      await client.query(`CREATE INDEX IF NOT EXISTS idx_activity_log_created_at ON activity_log (created_at DESC);`);
      await client.query(`CREATE INDEX IF NOT EXISTS idx_activity_log_user_id    ON activity_log (user_id);`);
    } catch (_e: any) {}

    // ── Columnas nuevas en activity_log (idempotente) ─────────────────────────────
    const activityCols: [string, string][] = [
      ['ip_address',  'VARCHAR(100)'],
      ['event_type',  "VARCHAR(30) NOT NULL DEFAULT 'ACTION'"],
      ['session_id',  'VARCHAR(200)'],
      ['user_agent',  'VARCHAR(500)'],
      ['device_id',   'VARCHAR(120)'],
    ];
    for (const [col, def] of activityCols) {
      try { await client.query(`ALTER TABLE activity_log ADD COLUMN IF NOT EXISTS ${col} ${def};`); } catch (_e: any) {}
    }
    try { await client.query(`CREATE INDEX IF NOT EXISTS idx_activity_log_event_type ON activity_log (event_type);`); } catch (_e: any) {}

    // ── Tabla vantia_chat_history (historial de conversaciones) ─────────────────
    await client.query(`
      CREATE TABLE IF NOT EXISTS vantia_chat_history (
        id          UUID         PRIMARY KEY DEFAULT uuid_generate_v4(),
        user_id     VARCHAR(150) NOT NULL,
        module_id   VARCHAR(255) NOT NULL,
        history     JSONB        NOT NULL DEFAULT '[]'::jsonb,
        created_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
        updated_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
      );
    `);
    // Crear un índice compuesto para búsquedas rápidas
    await client.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_vantia_chat_history_user_module
      ON vantia_chat_history (user_id, module_id);
    `);
    // Reutilizar el trigger de updated_at
    try {
      await client.query(`
        CREATE TRIGGER trg_vantia_chat_history_updated_at
          BEFORE UPDATE ON vantia_chat_history
          FOR EACH ROW EXECUTE FUNCTION update_updated_at();
      `);
    } catch (_e: any) {}

    // ── Tabla notes (notas personalizables en clientes) ────────────
    await client.query(`
      CREATE TABLE IF NOT EXISTS notes (
        id               UUID         PRIMARY KEY DEFAULT uuid_generate_v4(),
        client_id        UUID         NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
        content          TEXT         NOT NULL,
        category         VARCHAR(50)  DEFAULT 'general'
                         CHECK (category IN ('general','urgente','seguimiento','recordatorio','comercial','legal','otro')),
        priority         VARCHAR(10)  DEFAULT 'normal'
                         CHECK (priority IN ('baja','normal','alta','urgente')),
        color            VARCHAR(7)   DEFAULT '#FCD34D',
        created_by       VARCHAR(100) NOT NULL DEFAULT 'SYSTEM',
        created_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
        updated_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW()
      );
    `);
    for (const idx of [
      `CREATE INDEX IF NOT EXISTS idx_notes_client_id  ON notes (client_id)`,
      `CREATE INDEX IF NOT EXISTS idx_notes_category   ON notes (category)`,
      `CREATE INDEX IF NOT EXISTS idx_notes_priority   ON notes (priority)`,
      `CREATE INDEX IF NOT EXISTS idx_notes_created_at ON notes (created_at DESC)`,
    ]) {
      try { await client.query(idx); } catch (_e: any) {}
    }
    // Reutilizar trigger updated_at
    try {
      await client.query(`
        CREATE TRIGGER trg_notes_updated_at
          BEFORE UPDATE ON notes
          FOR EACH ROW EXECUTE FUNCTION update_updated_at();
      `);
    } catch (_e: any) {}
    try {
      await client.query(`
        ALTER TABLE notes
        ADD COLUMN IF NOT EXISTS expediente_id UUID REFERENCES expedientes(id) ON DELETE CASCADE
      `);
    } catch (_e: any) {}
    try {
      await client.query(`ALTER TABLE notes ALTER COLUMN client_id DROP NOT NULL`);
    } catch (_e: any) {}
    try {
      await client.query(`ALTER TABLE notes DROP CONSTRAINT IF EXISTS chk_notes_owner`);
    } catch (_e: any) {}
    try {
      await client.query(`
        ALTER TABLE notes
        ADD CONSTRAINT chk_notes_owner
        CHECK (client_id IS NOT NULL OR expediente_id IS NOT NULL)
      `);
    } catch (_e: any) {}
    try {
      await client.query(`CREATE INDEX IF NOT EXISTS idx_notes_expediente_id ON notes (expediente_id)`);
    } catch (_e: any) {}

    try {
      await client.query(`
        CREATE TABLE IF NOT EXISTS expediente_relations (
          expediente_id UUID NOT NULL REFERENCES expedientes(id) ON DELETE CASCADE,
          related_expediente_id UUID NOT NULL REFERENCES expedientes(id) ON DELETE CASCADE,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          created_by VARCHAR(200),
          CONSTRAINT expediente_relations_not_same CHECK (expediente_id <> related_expediente_id),
          CONSTRAINT expediente_relations_unique UNIQUE (expediente_id, related_expediente_id)
        )
      `);
    } catch (_e: any) {}
    try {
      await client.query(`CREATE INDEX IF NOT EXISTS idx_expediente_relations_exp ON expediente_relations (expediente_id)`);
    } catch (_e: any) {}
    try {
      await client.query(`CREATE INDEX IF NOT EXISTS idx_expediente_relations_related ON expediente_relations (related_expediente_id)`);
    } catch (_e: any) {}

    // ── OPTIMIZACIONES DE BASE DE DATOS ─────────────────────────

    // Índices compuestos para búsquedas frecuentes
    for (const idx of [
      // Búsqueda de entidades por tipo + estado (filtro más común en listado)
      `CREATE INDEX IF NOT EXISTS idx_entities_type_status ON entities (type, client_status)`,
      // Búsqueda por nombre (para buscador de clientes)
      `CREATE INDEX IF NOT EXISTS idx_entities_first_name  ON entities (first_name)`,
      `CREATE INDEX IF NOT EXISTS idx_entities_last_name   ON entities (last_name)`,
      // Índice compuesto para notas (cliente + fecha, consulta más frecuente)
      `CREATE INDEX IF NOT EXISTS idx_notes_client_created ON notes (client_id, created_at DESC)`,
      // Índice compuesto para archivos (cliente + fecha)
      `CREATE INDEX IF NOT EXISTS idx_client_files_client_created ON client_files (client_id, created_at DESC)`,
      // Índice en activity_log por entidad (para ver historial de un cliente)
      `CREATE INDEX IF NOT EXISTS idx_activity_log_entity   ON activity_log (entity_type, entity_id)`,
    ]) {
      try { await client.query(idx); } catch (_e: any) {}
    }

    // Agregar updated_at a client_files si no tiene
    try {
      await client.query(`ALTER TABLE client_files ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();`);
      // Quién hizo el último cambio (nombre, tipo, contenido). NULL = nadie desde la subida.
      await client.query(`ALTER TABLE client_files ADD COLUMN IF NOT EXISTS updated_by VARCHAR(150);`);
    } catch (_e: any) {}

    // ── Índice trigram para búsquedas ILIKE rápidas ─────────────
    try {
      await client.query(`CREATE EXTENSION IF NOT EXISTS pg_trgm;`);
      for (const idx of [
        `CREATE INDEX IF NOT EXISTS idx_entities_first_name_trgm ON entities USING gin (first_name gin_trgm_ops)`,
        `CREATE INDEX IF NOT EXISTS idx_entities_last_name_trgm  ON entities USING gin (last_name gin_trgm_ops)`,
        `CREATE INDEX IF NOT EXISTS idx_entities_nif_cif_trgm    ON entities USING gin (nif_cif gin_trgm_ops)`,
        `CREATE INDEX IF NOT EXISTS idx_entities_email_trgm      ON entities USING gin (email gin_trgm_ops)`,
      ]) {
        try { await client.query(idx); } catch (_e: any) {}
      }
    } catch (_e: any) {
      // pg_trgm no disponible — los índices B-tree existentes funcionarán igualmente
    }

    // ── Tabla client_tasks (tareas y plazos por cliente) ──────────
    await client.query(`
      CREATE TABLE IF NOT EXISTS client_tasks (
        id          UUID         PRIMARY KEY DEFAULT uuid_generate_v4(),
        client_id   UUID         NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
        titulo      TEXT         NOT NULL,
        descripcion TEXT,
        plazo       DATE,
        estado      VARCHAR(20)  NOT NULL DEFAULT 'pendiente'
                    CHECK (estado IN ('pendiente','urgente','completada')),
        prioridad   VARCHAR(10)  NOT NULL DEFAULT 'media'
                    CHECK (prioridad IN ('alta','media','baja')),
        expediente  VARCHAR(100),
        created_by  VARCHAR(150) NOT NULL DEFAULT 'SYSTEM',
        created_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
        updated_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
      );
    `);
    for (const idx of [
      `CREATE INDEX IF NOT EXISTS idx_client_tasks_client_id  ON client_tasks (client_id)`,
      `CREATE INDEX IF NOT EXISTS idx_client_tasks_estado     ON client_tasks (estado)`,
      `CREATE INDEX IF NOT EXISTS idx_client_tasks_plazo      ON client_tasks (plazo)`,
    ]) {
      try { await client.query(idx); } catch (_e: any) {}
    }
    try {
      await client.query(`
        CREATE TRIGGER trg_client_tasks_updated_at
          BEFORE UPDATE ON client_tasks
          FOR EACH ROW EXECUTE FUNCTION update_updated_at();
      `);
    } catch (_e: any) {}

    // Añadir columnas nuevas a client_tasks si no existen (migraciones incrementales)
    try {
      await client.query(`ALTER TABLE client_tasks ADD COLUMN IF NOT EXISTS tipo VARCHAR(50) NOT NULL DEFAULT 'otro'`);
    } catch (_e: any) {}
    try {
      await client.query(`ALTER TABLE client_tasks ADD COLUMN IF NOT EXISTS juzgado VARCHAR(150)`);
    } catch (_e: any) {}
    try {
      await client.query(`ALTER TABLE client_tasks ADD COLUMN IF NOT EXISTS num_proc VARCHAR(100)`);
    } catch (_e: any) {}

    // ── Tabla expedientes ──────────────────────────────────────
    await client.query(`
      CREATE TABLE IF NOT EXISTS expedientes (
        id             UUID          PRIMARY KEY DEFAULT uuid_generate_v4(),
        anio           INTEGER       NOT NULL DEFAULT EXTRACT(YEAR FROM NOW()),
        num_exp        INTEGER       NOT NULL,
        ref_propia     VARCHAR(100),
        descripcion    TEXT,
        tipo           VARCHAR(60)   NOT NULL DEFAULT 'judicial',
        cliente_id     UUID          REFERENCES entities(id) ON DELETE SET NULL,
        cliente_nombre VARCHAR(200),
        contrario      VARCHAR(200),
        procurador     VARCHAR(200),
        juzgado        VARCHAR(200),
        tipo_proc      VARCHAR(100),
        num_autos      VARCHAR(100),
        nig            VARCHAR(50),
        estado         VARCHAR(20)   NOT NULL DEFAULT 'abierto'
                       CHECK (estado IN ('abierto','cerrado','suspendido','archivado')),
        observaciones  TEXT,
        fecha_inicio   DATE          DEFAULT CURRENT_DATE,
        fecha_cierre   DATE,
        importe        NUMERIC(12,2),
        created_by     VARCHAR(150)  NOT NULL DEFAULT 'SYSTEM',
        created_at     TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
        updated_at     TIMESTAMPTZ   NOT NULL DEFAULT NOW()
      );
    `);
    // Índices expedientes
    for (const idx of [
      `CREATE UNIQUE INDEX IF NOT EXISTS idx_expedientes_anio_num ON expedientes (anio, num_exp)`,
      `CREATE INDEX IF NOT EXISTS idx_expedientes_cliente_id ON expedientes (cliente_id)`,
      `CREATE INDEX IF NOT EXISTS idx_expedientes_estado     ON expedientes (estado)`,
      `CREATE INDEX IF NOT EXISTS idx_expedientes_tipo       ON expedientes (tipo)`,
    ]) {
      try { await client.query(idx); } catch (_e: any) {}
    }
    // Trigger updated_at
    try {
      await client.query(`
        CREATE TRIGGER trg_expedientes_updated_at
          BEFORE UPDATE ON expedientes
          FOR EACH ROW EXECUTE FUNCTION update_updated_at();
      `);
    } catch (_e: any) {}

    // Columnas nuevas en expedientes (migraciones incrementales idempotentes)
    const expedientesCols: [string, string][] = [
      ['tipos_asunto',       `VARCHAR(200)`],
      ['cuantia_principal',  `NUMERIC(12,2)`],
      ['intereses',          `NUMERIC(12,2)`],
      ['costas',             `NUMERIC(12,2)`],
      ['cuantia_total',      `NUMERIC(12,2)`],
      ['indeterminado',      `BOOLEAN NOT NULL DEFAULT FALSE`],
      ['etapa',              `VARCHAR(100)`],
      ['persona_contacto',   `VARCHAR(200)`],
      ['contacto',           `VARCHAR(200)`],
      ['centro',             `VARCHAR(150)`],
      ['color',              `VARCHAR(50) DEFAULT 'ninguno'`],
      ['ref_expediente',     `VARCHAR(100)`],
      ['demandantes',           `TEXT`],
      ['demandados',            `TEXT`],
      ['fecha_notificacion',    `DATE`],
      ['procurador_contrario',  `VARCHAR(200)`],
      ['abogado_propio',        `VARCHAR(200)`],
      ['abogado_contrario',     `VARCHAR(200)`],
      ['abogado_demandante',    `VARCHAR(200)`],
      ['abogado_demandado',     `VARCHAR(200)`],
      ['procurador_demandante', `VARCHAR(200)`],
      ['procurador_demandado',  `VARCHAR(200)`],
    ];
    for (const [col, def] of expedientesCols) {
      try {
        await client.query(`ALTER TABLE expedientes ADD COLUMN IF NOT EXISTS ${col} ${def};`);
      } catch (_e: any) {}
    }
    // -- Tabla de lotes de importacion de expedientes --
    await client.query(`
      CREATE TABLE IF NOT EXISTS expediente_import_batches (
        id               UUID         PRIMARY KEY DEFAULT uuid_generate_v4(),
        user_id          VARCHAR(150) NOT NULL DEFAULT 'SYSTEM',
        user_name        VARCHAR(200) NOT NULL DEFAULT 'Sistema',
        file_name        VARCHAR(255) NOT NULL,
        status           VARCHAR(30)  NOT NULL DEFAULT 'uploaded'
                         CHECK (status IN ('uploaded','configuring','reviewing','processing','completed','failed')),
        total_count      INTEGER      NOT NULL DEFAULT 0,
        completed_count  INTEGER      NOT NULL DEFAULT 0,
        error_count      INTEGER      NOT NULL DEFAULT 0,
        pending_count    INTEGER      NOT NULL DEFAULT 0,
        notes            TEXT,
        created_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
        updated_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW()
      );
    `);
    for (const idx of [
      `CREATE INDEX IF NOT EXISTS idx_exp_import_batches_created_at ON expediente_import_batches (created_at DESC)`,
      `CREATE INDEX IF NOT EXISTS idx_exp_import_batches_status ON expediente_import_batches (status)`,
      `CREATE INDEX IF NOT EXISTS idx_exp_import_batches_user_id ON expediente_import_batches (user_id)`,
    ]) {
      try { await client.query(idx); } catch (_e: any) {}
    }
    try {
      await client.query(`
        CREATE TRIGGER trg_expediente_import_batches_updated_at
          BEFORE UPDATE ON expediente_import_batches
          FOR EACH ROW EXECUTE FUNCTION update_updated_at();
      `);
    } catch (_e: any) {}

    // -- Tabla de filas/items de importacion de expedientes --
    await client.query(`
      CREATE TABLE IF NOT EXISTS expediente_import_items (
        id                    UUID         PRIMARY KEY DEFAULT uuid_generate_v4(),
        batch_id              UUID         NOT NULL REFERENCES expediente_import_batches(id) ON DELETE CASCADE,
        row_number            INTEGER,
        reference             VARCHAR(150),
        status                VARCHAR(30)  NOT NULL DEFAULT 'uploaded'
                              CHECK (status IN ('uploaded','processing','completed','failed')),
        error_message         TEXT,
        payload               JSONB,
        created_expediente_id UUID         REFERENCES expedientes(id) ON DELETE SET NULL,
        created_at            TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
        updated_at            TIMESTAMPTZ  NOT NULL DEFAULT NOW()
      );
    `);
    for (const idx of [
      `CREATE INDEX IF NOT EXISTS idx_exp_import_items_batch_id ON expediente_import_items (batch_id)`,
      `CREATE INDEX IF NOT EXISTS idx_exp_import_items_status ON expediente_import_items (status)`,
      `CREATE INDEX IF NOT EXISTS idx_exp_import_items_created_expediente ON expediente_import_items (created_expediente_id)`,
    ]) {
      try { await client.query(idx); } catch (_e: any) {}
    }
    try {
      await client.query(`
        CREATE TRIGGER trg_expediente_import_items_updated_at
          BEFORE UPDATE ON expediente_import_items
          FOR EACH ROW EXECUTE FUNCTION update_updated_at();
      `);
    } catch (_e: any) {}

    // -- Tabla de lotes de importacion de clientes (entities) --
    await client.query(`
      CREATE TABLE IF NOT EXISTS entity_import_batches (
        id               UUID         PRIMARY KEY DEFAULT uuid_generate_v4(),
        user_id          VARCHAR(150) NOT NULL DEFAULT 'SYSTEM',
        user_name        VARCHAR(200) NOT NULL DEFAULT 'Sistema',
        file_name        VARCHAR(255) NOT NULL,
        status           VARCHAR(30)  NOT NULL DEFAULT 'uploaded'
                         CHECK (status IN ('uploaded','configuring','reviewing','processing','completed','failed')),
        total_count      INTEGER      NOT NULL DEFAULT 0,
        completed_count  INTEGER      NOT NULL DEFAULT 0,
        error_count      INTEGER      NOT NULL DEFAULT 0,
        pending_count    INTEGER      NOT NULL DEFAULT 0,
        notes            TEXT,
        created_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
        updated_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW()
      );
    `);
    for (const idx of [
      `CREATE INDEX IF NOT EXISTS idx_entity_import_batches_created_at ON entity_import_batches (created_at DESC)`,
      `CREATE INDEX IF NOT EXISTS idx_entity_import_batches_status ON entity_import_batches (status)`,
      `CREATE INDEX IF NOT EXISTS idx_entity_import_batches_user_id ON entity_import_batches (user_id)`,
    ]) {
      try { await client.query(idx); } catch (_e: any) {}
    }
    try {
      await client.query(`
        CREATE TRIGGER trg_entity_import_batches_updated_at
          BEFORE UPDATE ON entity_import_batches
          FOR EACH ROW EXECUTE FUNCTION update_updated_at();
      `);
    } catch (_e: any) {}

    // -- Tabla de filas/items de importacion de clientes --
    await client.query(`
      CREATE TABLE IF NOT EXISTS entity_import_items (
        id                    UUID         PRIMARY KEY DEFAULT uuid_generate_v4(),
        batch_id              UUID         NOT NULL REFERENCES entity_import_batches(id) ON DELETE CASCADE,
        row_number            INTEGER,
        reference             VARCHAR(150),
        status                VARCHAR(30)  NOT NULL DEFAULT 'uploaded'
                              CHECK (status IN ('uploaded','processing','completed','failed')),
        error_message         TEXT,
        payload               JSONB,
        created_entity_id     UUID         REFERENCES entities(id) ON DELETE SET NULL,
        created_at            TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
        updated_at            TIMESTAMPTZ  NOT NULL DEFAULT NOW()
      );
    `);
    for (const idx of [
      `CREATE INDEX IF NOT EXISTS idx_entity_import_items_batch_id ON entity_import_items (batch_id)`,
      `CREATE INDEX IF NOT EXISTS idx_entity_import_items_status ON entity_import_items (status)`,
      `CREATE INDEX IF NOT EXISTS idx_entity_import_items_created_entity ON entity_import_items (created_entity_id)`,
    ]) {
      try { await client.query(idx); } catch (_e: any) {}
    }
    try {
      await client.query(`
        CREATE TRIGGER trg_entity_import_items_updated_at
          BEFORE UPDATE ON entity_import_items
          FOR EACH ROW EXECUTE FUNCTION update_updated_at();
      `);
    } catch (_e: any) {}

    // ── Eliminar FK de client_files.client_id → entities ──────────
    // client_files se usa también para expedientes (que no están en entities),
    // por lo que la restricción de clave foránea impide subir archivos en expedientes.
    try {
      await client.query(`ALTER TABLE client_files DROP CONSTRAINT IF EXISTS client_files_client_id_fkey;`);
    } catch (_e: any) {}
    // Por si el constraint tiene otro nombre generado por el sistema
    try {
      await client.query(`
        DO $$
        DECLARE r RECORD;
        BEGIN
          FOR r IN
            SELECT tc.constraint_name
            FROM information_schema.table_constraints tc
            JOIN information_schema.key_column_usage kcu
              ON tc.constraint_name = kcu.constraint_name
            WHERE tc.table_name = 'client_files'
              AND tc.constraint_type = 'FOREIGN KEY'
              AND kcu.column_name = 'client_id'
          LOOP
            EXECUTE 'ALTER TABLE client_files DROP CONSTRAINT IF EXISTS ' || quote_ident(r.constraint_name);
          END LOOP;
        END $$;
      `);
    } catch (_e: any) {}

    // ── client_tasks: añadir user_id y expediente_id si no existen ───────────
    for (const col of [
      `ALTER TABLE client_tasks ADD COLUMN IF NOT EXISTS user_id       VARCHAR(150)`,
      `ALTER TABLE client_tasks ADD COLUMN IF NOT EXISTS expediente_id UUID`,
      `ALTER TABLE client_tasks ADD COLUMN IF NOT EXISTS client_name   VARCHAR(300)`,
    ]) {
      try { await client.query(col); } catch (_e: any) {}
    }
    try { await client.query(`CREATE INDEX IF NOT EXISTS idx_client_tasks_user_id ON client_tasks (user_id)`); } catch (_e: any) {}

    // ── client_tasks: campos adicionales (recordatorio, importe, notas, etapa) ─
    for (const col of [
      `ALTER TABLE client_tasks ADD COLUMN IF NOT EXISTS fecha_aviso DATE`,
      `ALTER TABLE client_tasks ADD COLUMN IF NOT EXISTS importe     NUMERIC(12,2)`,
      `ALTER TABLE client_tasks ADD COLUMN IF NOT EXISTS notas       TEXT`,
      `ALTER TABLE client_tasks ADD COLUMN IF NOT EXISTS etapa       VARCHAR(200)`,
      `ALTER TABLE client_tasks ADD COLUMN IF NOT EXISTS agenda_event_id UUID`,
    ]) {
      try { await client.query(col); } catch (_e: any) {}
    }
    try { await client.query(`CREATE INDEX IF NOT EXISTS idx_client_tasks_agenda_event_id ON client_tasks (agenda_event_id)`); } catch (_e: any) {}

    // ── Tabla task_etapas (etapas configurables por el despacho) ─────────────
    await client.query(`
      CREATE TABLE IF NOT EXISTS task_etapas (
        id         UUID         PRIMARY KEY DEFAULT uuid_generate_v4(),
        nombre     VARCHAR(200) NOT NULL UNIQUE,
        orden      INTEGER      NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ  NOT NULL DEFAULT NOW()
      );
    `);
    // Insertar etapas por defecto (sólo si la tabla está vacía).
    // OJO: este INSERT es anterior a la Fase 2 de multi-organización (más
    // abajo) y quedó obsoleto por partida doble en cuanto esa fase se
    // desplegó: (1) ON CONFLICT (nombre) apunta a una restricción que la
    // Fase 2 sustituye por UNIQUE(organizacion_id, nombre) -- en el primer
    // arranque tras ese cambio todavía funcionaba (la restricción vieja no
    // se había borrado aún en ese punto del script), pero en CUALQUIER
    // arranque posterior revienta con "no unique or exclusion constraint
    // matching the ON CONFLICT specification"; (2) no rellena
    // organizacion_id, que la Fase 2 deja como NOT NULL. Al no estar
    // envuelto en try/catch (a diferencia de casi todo lo demás en este
    // fichero), esa excepción abortaba TODA la función de migraciones a
    // partir de aquí -- silenciada por el catch exterior, así que el
    // servidor arrancaba igual pero sin aplicar ningún ALTER/CREATE
    // posterior en este archivo, sin ningún aviso visible. La siembra real
    // para organizaciones nuevas ya la hace el bucle "orgsSinEtapas" de más
    // abajo; este bloque solo se conserva (protegido) por si alguna vez
    // hiciera falta releer el semillero original.
    try {
      await client.query(`
        INSERT INTO task_etapas (nombre, orden) VALUES
          ('Sin Iniciar',                                  1),
          ('Backlog',                                      2),
          ('Sin Hacer',                                    3),
          ('En Curso',                                     4),
          ('Checkear',                                     5),
          ('CAMPOS RELLENADOS',                            6),
          ('CONTESTACIÓN A LA DEMANDA',                    7),
          ('CUESTION CONVENIENTE U OPORTUNA',              8),
          ('CONCLUSIONES',                                 9),
          ('SOLUCIONES EN LAS QUE ESTOY TRABAJANDO ACTUALMENTE', 10),
          ('En Duda',                                      11),
          ('Realizada',                                    12),
          ('HECHO',                                        13),
          ('Cancelada',                                    14)
        ON CONFLICT (nombre) DO NOTHING;
      `);
    } catch (_e: any) {}

    // task_etapas: fase 2 de multi-organización -- las columnas del kanban de
    // Tareas pasan a ser por organización (antes eran una única lista
    // global). Se cambia el UNIQUE(nombre) por UNIQUE(organizacion_id,
    // nombre) para que dos despachos puedan tener una etapa con el mismo
    // nombre sin chocar.
    try {
      await client.query(`ALTER TABLE task_etapas ADD COLUMN IF NOT EXISTS organizacion_id UUID REFERENCES organizaciones(id);`);
      await client.query(`
        UPDATE task_etapas SET organizacion_id = (SELECT id FROM organizaciones ORDER BY created_at ASC LIMIT 1)
        WHERE organizacion_id IS NULL
      `);
      await client.query(`ALTER TABLE task_etapas ALTER COLUMN organizacion_id SET NOT NULL;`);
      await client.query(`ALTER TABLE task_etapas DROP CONSTRAINT IF EXISTS task_etapas_nombre_key;`);
      await client.query(`
        CREATE UNIQUE INDEX IF NOT EXISTS idx_task_etapas_org_nombre
          ON task_etapas (organizacion_id, nombre);
      `);
      // Las organizaciones sin etapas reciben unas genéricas la primera vez
      // que abren Tareas (getEtapas en tasksController). Antes se les copiaban
      // aquí las de la organización más antigua, que son propias de ese despacho.
    } catch (_e: any) {}

    // ── Tabla agenda_events ───────────────────────────────────────────────────
    await client.query(`
      CREATE TABLE IF NOT EXISTS agenda_events (
        id             UUID         PRIMARY KEY DEFAULT uuid_generate_v4(),
        user_id        VARCHAR(150) NOT NULL,
        user_name      VARCHAR(200),
        title          VARCHAR(300) NOT NULL,
        description    TEXT,
        start_at       TIMESTAMPTZ  NOT NULL,
        end_at         TIMESTAMPTZ,
        all_day        BOOLEAN      NOT NULL DEFAULT false,
        type           VARCHAR(50)  NOT NULL DEFAULT 'cita',
        status         VARCHAR(50)  NOT NULL DEFAULT 'pendiente',
        expediente_id  UUID,
        cliente_id     UUID,
        related_user_id VARCHAR(150),
        related_user_name VARCHAR(200),
        organization_context TEXT,
        location       VARCHAR(300),
        color          VARCHAR(20),
        source         VARCHAR(40)  NOT NULL DEFAULT 'manual',
        external_provider VARCHAR(40),
        external_id    VARCHAR(255),
        external_url   TEXT,
        created_at     TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
        updated_at     TIMESTAMPTZ  NOT NULL DEFAULT NOW()
      );
    `);
    for (const col of [
      `ALTER TABLE agenda_events ADD COLUMN IF NOT EXISTS source VARCHAR(40) NOT NULL DEFAULT 'manual'`,
      `ALTER TABLE agenda_events ADD COLUMN IF NOT EXISTS external_provider VARCHAR(40)`,
      `ALTER TABLE agenda_events ADD COLUMN IF NOT EXISTS external_id VARCHAR(255)`,
      `ALTER TABLE agenda_events ADD COLUMN IF NOT EXISTS external_url TEXT`,
      `ALTER TABLE agenda_events ADD COLUMN IF NOT EXISTS related_user_id VARCHAR(150)`,
      `ALTER TABLE agenda_events ADD COLUMN IF NOT EXISTS related_user_name VARCHAR(200)`,
      `ALTER TABLE agenda_events ADD COLUMN IF NOT EXISTS organization_context TEXT`,
      `ALTER TABLE agenda_events ADD COLUMN IF NOT EXISTS task_id UUID`,
      `ALTER TABLE agenda_events ADD COLUMN IF NOT EXISTS color VARCHAR(7)`,
      `ALTER TABLE agenda_events ADD COLUMN IF NOT EXISTS meet_url TEXT`,
      `ALTER TABLE agenda_events ADD COLUMN IF NOT EXISTS guests TEXT[]`,
      `ALTER TABLE agenda_events ADD COLUMN IF NOT EXISTS booking_page_id UUID`,
    ]) {
      try { await client.query(col); } catch (_e: any) {}
    }
    for (const idx of [
      `CREATE INDEX IF NOT EXISTS idx_agenda_events_start_at   ON agenda_events (start_at DESC)`,
      `CREATE INDEX IF NOT EXISTS idx_agenda_events_user_id    ON agenda_events (user_id)`,
      `CREATE INDEX IF NOT EXISTS idx_agenda_events_related_user_id ON agenda_events (related_user_id)`,
      `CREATE INDEX IF NOT EXISTS idx_agenda_events_status     ON agenda_events (status)`,
      `CREATE INDEX IF NOT EXISTS idx_agenda_events_task_id    ON agenda_events (task_id)`,
      `CREATE INDEX IF NOT EXISTS idx_agenda_events_external   ON agenda_events (external_provider, external_id)`,
      `CREATE UNIQUE INDEX IF NOT EXISTS ux_agenda_events_google_unique
         ON agenda_events (external_provider, external_id)
         WHERE external_provider IS NOT NULL AND external_id IS NOT NULL`,
    ]) {
      try { await client.query(idx); } catch (_e: any) {}
    }
    // trigger updated_at
    try {
      await client.query(`
        CREATE OR REPLACE TRIGGER trg_agenda_events_updated_at
          BEFORE UPDATE ON agenda_events
          FOR EACH ROW EXECUTE FUNCTION set_updated_at();
      `);
    } catch (_e: any) {}

    // ── Páginas de reservas públicas (Agenda de citas) ──────────────────────────
    await client.query(`
      CREATE TABLE IF NOT EXISTS agenda_booking_pages (
        id               UUID         PRIMARY KEY DEFAULT uuid_generate_v4(),
        user_id          VARCHAR(150) NOT NULL UNIQUE,
        user_name        VARCHAR(200),
        token            VARCHAR(64)  NOT NULL UNIQUE,
        title            VARCHAR(200) NOT NULL DEFAULT 'Reserva una cita',
        description      TEXT,
        duration_minutes INT          NOT NULL DEFAULT 30,
        buffer_minutes   INT          NOT NULL DEFAULT 0,
        weekdays         INT[]        NOT NULL DEFAULT '{1,2,3,4,5}',
        start_time       TIME         NOT NULL DEFAULT '09:00',
        end_time         TIME         NOT NULL DEFAULT '18:00',
        advance_days     INT          NOT NULL DEFAULT 30,
        min_notice_hours INT          NOT NULL DEFAULT 12,
        active           BOOLEAN      NOT NULL DEFAULT true,
        created_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
        updated_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW()
      );
    `);
    try {
      await client.query(`
        CREATE OR REPLACE TRIGGER trg_agenda_booking_pages_updated_at
          BEFORE UPDATE ON agenda_booking_pages
          FOR EACH ROW EXECUTE FUNCTION set_updated_at();
      `);
    } catch (_e: any) {}

    // ── Chat de equipo ─────────────────────────────────────────────────────────
    // ── Adjuntos propios por actuación/tarea ──────────────────────────────────
    await client.query(`
      CREATE TABLE IF NOT EXISTS task_files (
        id              UUID         PRIMARY KEY DEFAULT uuid_generate_v4(),
        task_id         UUID         NOT NULL,
        original_name   VARCHAR(500) NOT NULL,
        stored_name     VARCHAR(500) NOT NULL,
        mimetype        VARCHAR(255),
        size_bytes      BIGINT,
        document_name   VARCHAR(500),
        attachment_type VARCHAR(120) NOT NULL DEFAULT 'Sin clasificar',
        created_by      VARCHAR(150),
        created_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
        updated_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW()
      );
    `);
    for (const idx of [
      `CREATE INDEX IF NOT EXISTS idx_task_files_task_id ON task_files (task_id)`,
      `CREATE INDEX IF NOT EXISTS idx_task_files_created_at ON task_files (created_at DESC)`,
    ]) {
      try { await client.query(idx); } catch (_e: any) {}
    }
    try {
      await client.query(`
        CREATE OR REPLACE TRIGGER trg_task_files_updated_at
          BEFORE UPDATE ON task_files
          FOR EACH ROW EXECUTE FUNCTION set_updated_at();
      `);
    } catch (_e: any) {}

    // Canales
    await client.query(`
      CREATE TABLE IF NOT EXISTS chat_canales (
        id            UUID         PRIMARY KEY DEFAULT uuid_generate_v4(),
        nombre        VARCHAR(100) NOT NULL,
        descripcion   TEXT,
        tipo          VARCHAR(20)  NOT NULL DEFAULT 'publico',
        expediente_id UUID,
        cliente_id    UUID,
        created_by    VARCHAR(150) NOT NULL,
        archivado     BOOLEAN      NOT NULL DEFAULT false,
        created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
        updated_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW()
      );
    `);
    // Miembros
    await client.query(`
      CREATE TABLE IF NOT EXISTS chat_miembros (
        id           UUID         PRIMARY KEY DEFAULT uuid_generate_v4(),
        canal_id     UUID         NOT NULL REFERENCES chat_canales(id) ON DELETE CASCADE,
        user_id      VARCHAR(150) NOT NULL,
        user_name    VARCHAR(200),
        role         VARCHAR(20)  NOT NULL DEFAULT 'miembro',
        last_read_at TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
        joined_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
        UNIQUE(canal_id, user_id)
      );
    `);
    // Mensajes
    await client.query(`
      CREATE TABLE IF NOT EXISTS chat_mensajes (
        id           UUID         PRIMARY KEY DEFAULT uuid_generate_v4(),
        canal_id     UUID         NOT NULL REFERENCES chat_canales(id) ON DELETE CASCADE,
        user_id      VARCHAR(150) NOT NULL,
        user_name    VARCHAR(200),
        contenido    TEXT         NOT NULL,
        tipo         VARCHAR(20)  NOT NULL DEFAULT 'texto',
        reply_to_id  UUID         REFERENCES chat_mensajes(id) ON DELETE SET NULL,
        editado      BOOLEAN      NOT NULL DEFAULT false,
        deleted_at   TIMESTAMPTZ,
        created_at   TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
        updated_at   TIMESTAMPTZ  NOT NULL DEFAULT NOW()
      );
    `);
    // Reacciones
    await client.query(`
      CREATE TABLE IF NOT EXISTS chat_reacciones (
        id          UUID         PRIMARY KEY DEFAULT uuid_generate_v4(),
        mensaje_id  UUID         NOT NULL REFERENCES chat_mensajes(id) ON DELETE CASCADE,
        user_id     VARCHAR(150) NOT NULL,
        user_name   VARCHAR(200),
        emoji       VARCHAR(10)  NOT NULL,
        created_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
        UNIQUE(mensaje_id, user_id, emoji)
      );
    `);
    // Mensajes fijados
    await client.query(`
      CREATE TABLE IF NOT EXISTS chat_fijados (
        id          UUID         PRIMARY KEY DEFAULT uuid_generate_v4(),
        canal_id    UUID         NOT NULL REFERENCES chat_canales(id) ON DELETE CASCADE,
        mensaje_id  UUID         NOT NULL REFERENCES chat_mensajes(id) ON DELETE CASCADE,
        fijado_por  VARCHAR(150) NOT NULL,
        fijado_at   TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
        UNIQUE(canal_id, mensaje_id)
      );
    `);
    await client.query(`
      CREATE TABLE IF NOT EXISTS chat_favoritos (
        id           UUID         PRIMARY KEY DEFAULT uuid_generate_v4(),
        user_id      VARCHAR(150) NOT NULL,
        canal_id     UUID         NOT NULL REFERENCES chat_canales(id) ON DELETE CASCADE,
        mensaje_id   UUID         NOT NULL REFERENCES chat_mensajes(id) ON DELETE CASCADE,
        favorito_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
        UNIQUE(user_id, mensaje_id)
      );
    `);
    // Índices de chat
    await client.query(`
      CREATE TABLE IF NOT EXISTS chat_typing_status (
        canal_id    UUID         NOT NULL REFERENCES chat_canales(id) ON DELETE CASCADE,
        user_id     VARCHAR(150) NOT NULL,
        user_name   VARCHAR(200),
        avatar_url  VARCHAR(500),
        updated_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
        PRIMARY KEY (canal_id, user_id)
      );
    `);
    await client.query(`
      CREATE TABLE IF NOT EXISTS chat_expediente_sesiones (
        id              UUID         PRIMARY KEY DEFAULT uuid_generate_v4(),
        canal_id        UUID         NOT NULL REFERENCES chat_canales(id) ON DELETE CASCADE,
        expediente_id   UUID         NOT NULL,
        expediente_ref  VARCHAR(200),
        iniciado_por    VARCHAR(150) NOT NULL,
        iniciado_at     TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
        cerrado_at      TIMESTAMPTZ
      );
    `);
    for (const idx of [
      `CREATE INDEX IF NOT EXISTS idx_chat_mensajes_canal    ON chat_mensajes (canal_id, created_at DESC)`,
      `CREATE INDEX IF NOT EXISTS idx_chat_mensajes_reply    ON chat_mensajes (reply_to_id)`,
      `CREATE INDEX IF NOT EXISTS idx_chat_miembros_user     ON chat_miembros (user_id)`,
      `CREATE INDEX IF NOT EXISTS idx_chat_miembros_canal    ON chat_miembros (canal_id)`,
      `CREATE INDEX IF NOT EXISTS idx_chat_reacciones_msg    ON chat_reacciones (mensaje_id)`,
      `CREATE INDEX IF NOT EXISTS idx_chat_favoritos_user    ON chat_favoritos (user_id, favorito_at DESC)`,
      `CREATE INDEX IF NOT EXISTS idx_chat_favoritos_canal   ON chat_favoritos (canal_id, favorito_at DESC)`,
      `CREATE INDEX IF NOT EXISTS idx_chat_typing_canal      ON chat_typing_status (canal_id, updated_at DESC)`,
      `CREATE INDEX IF NOT EXISTS idx_chat_exp_sesiones_exp  ON chat_expediente_sesiones (expediente_id, iniciado_at DESC)`,
      `CREATE INDEX IF NOT EXISTS idx_chat_exp_sesiones_can  ON chat_expediente_sesiones (canal_id, iniciado_at DESC)`,
    ]) {
      try { await client.query(idx); } catch (_e: any) {}
    }
    // Canal general por defecto (idempotente por nombre único)
    try {
      await client.query(`
        INSERT INTO chat_canales (nombre, descripcion, tipo, created_by)
        VALUES ('general', 'Canal general del despacho', 'publico', 'SYSTEM'),
               ('avisos',  'Comunicaciones y avisos internos', 'publico', 'SYSTEM'),
               ('juridico','Debates y consultas jurídicas', 'publico', 'SYSTEM')
        ON CONFLICT DO NOTHING;
      `);
    } catch (_e: any) {}

    // ── Chat: columnas extra (idempotente) ────────────────────────────────────
    const chatMiembrosCols: [string, string][] = [
      ['avatar_url',  `VARCHAR(500)`],
      ['role_label',  `VARCHAR(100) DEFAULT 'Miembro'`],
      ['status',      `VARCHAR(30) DEFAULT 'disponible'`],
    ];
    for (const [col, def] of chatMiembrosCols) {
      try { await client.query(`ALTER TABLE chat_miembros ADD COLUMN IF NOT EXISTS ${col} ${def};`); } catch (_e: any) {}
    }
    // Canal silenciado por esta persona (12/11/2026): sin avisos salvo que la mencionen.
    try { await client.query(`ALTER TABLE chat_miembros ADD COLUMN IF NOT EXISTS silenciado BOOLEAN NOT NULL DEFAULT false`); } catch (_e: any) {}
    const chatMensajesCols: [string, string][] = [
      ['avatar_url', `VARCHAR(500)`],
      ['gif_url',    `VARCHAR(1000)`],
      ['image_url',  `VARCHAR(1000)`],
      ['file_url',   `VARCHAR(1000)`],
      ['file_name',  `VARCHAR(500)`],
      ['file_mime',  `VARCHAR(200)`],
      // Reenviado desde otra conversación (29/12/2026, como en WhatsApp).
      ['reenviado',  `BOOLEAN NOT NULL DEFAULT false`],
    ];
    for (const [col, def] of chatMensajesCols) {
      try { await client.query(`ALTER TABLE chat_mensajes ADD COLUMN IF NOT EXISTS ${col} ${def};`); } catch (_e: any) {}
    }
    // Hilos (11/11/2026, como en Slack): una respuesta en hilo apunta a su
    // mensaje principal y no sale en la conversación, solo en el panel del hilo.
    try {
      await client.query(`ALTER TABLE chat_mensajes ADD COLUMN IF NOT EXISTS hilo_id UUID REFERENCES chat_mensajes(id) ON DELETE CASCADE`);
      await client.query(`CREATE INDEX IF NOT EXISTS idx_chat_mensajes_hilo ON chat_mensajes (hilo_id, created_at) WHERE hilo_id IS NOT NULL`);
    } catch (_e: any) {}

    // ── Limpieza automática de activity_log (solo últimas 10.000 entradas) ──
    try {
      await client.query(`
        DELETE FROM activity_log
        WHERE id NOT IN (
          SELECT id FROM activity_log ORDER BY created_at DESC LIMIT 10000
        );
      `);
    } catch (_e: any) {}

    // ── Módulo de Correo ──────────────────────────────────────────────────────

    // Cuentas de correo configuradas por cada usuario
    await client.query(`
      CREATE TABLE IF NOT EXISTS email_accounts (
        id            UUID         PRIMARY KEY DEFAULT uuid_generate_v4(),
        user_id       VARCHAR(150) NOT NULL,
        label         VARCHAR(100) NOT NULL DEFAULT 'Mi cuenta',
        email         VARCHAR(200) NOT NULL,
        imap_host     VARCHAR(200) NOT NULL,
        imap_port     INTEGER      NOT NULL DEFAULT 993,
        imap_secure   BOOLEAN      NOT NULL DEFAULT true,
        smtp_host     VARCHAR(200) NOT NULL,
        smtp_port     INTEGER      NOT NULL DEFAULT 587,
        smtp_secure   BOOLEAN      NOT NULL DEFAULT false,
        username      VARCHAR(200) NOT NULL,
        password_enc  TEXT         NOT NULL,
        active        BOOLEAN      NOT NULL DEFAULT true,
        last_sync_at  TIMESTAMPTZ,
        created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
        updated_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW()
      );
    `);
    // Añadir columna protocol si no existe (IMAP / POP3)
    try {
      await client.query(`ALTER TABLE email_accounts
        ADD COLUMN IF NOT EXISTS protocol VARCHAR(10) NOT NULL DEFAULT 'imap'`);
    } catch (_e: any) {}
    for (const idx of [
      `CREATE INDEX IF NOT EXISTS idx_email_accounts_user_id ON email_accounts (user_id)`,
    ]) { try { await client.query(idx); } catch (_e: any) {} }

    await client.query(`
      CREATE TABLE IF NOT EXISTS email_oauth_profiles (
        id             UUID         PRIMARY KEY DEFAULT uuid_generate_v4(),
        user_id        VARCHAR(150) NOT NULL,
        provider       VARCHAR(30)  NOT NULL DEFAULT 'google',
        email          VARCHAR(200) NOT NULL,
        display_name   VARCHAR(200),
        avatar_url     TEXT,
        external_id    VARCHAR(200),
        last_used_at   TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
        created_at     TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
        updated_at     TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
        UNIQUE(user_id, provider, email)
      );
    `);
    for (const idx of [
      `CREATE INDEX IF NOT EXISTS idx_email_oauth_profiles_user_id ON email_oauth_profiles (user_id, provider)`,
      `CREATE INDEX IF NOT EXISTS idx_email_oauth_profiles_last_used_at ON email_oauth_profiles (user_id, last_used_at DESC)`,
    ]) { try { await client.query(idx); } catch (_e: any) {} }
    try {
      await client.query(`
        CREATE TRIGGER trg_email_oauth_profiles_updated_at
          BEFORE UPDATE ON email_oauth_profiles
          FOR EACH ROW EXECUTE FUNCTION update_updated_at();
      `);
    } catch (_e: any) {}
    // Token columns for Gmail/OAuth sync
    for (const [col, def] of [
      ['access_token_enc', 'TEXT'],
      ['token_expiry',     'TIMESTAMPTZ'],
      ['scopes',           'TEXT'],
    ] as [string, string][]) {
      try { await client.query(`ALTER TABLE email_oauth_profiles ADD COLUMN IF NOT EXISTS ${col} ${def}`); } catch (_e: any) {}
    }

    // Emails cacheados desde IMAP
    await client.query(`
      CREATE TABLE IF NOT EXISTS emails (
        id              UUID         PRIMARY KEY DEFAULT uuid_generate_v4(),
        account_id      UUID         NOT NULL REFERENCES email_accounts(id) ON DELETE CASCADE,
        user_id         VARCHAR(150) NOT NULL,
        uid             BIGINT,
        message_id      VARCHAR(500),
        folder          VARCHAR(100) NOT NULL DEFAULT 'INBOX',
        from_email      VARCHAR(300),
        from_name       VARCHAR(300),
        to_emails       TEXT,
        cc_emails       TEXT,
        subject         VARCHAR(1000),
        snippet         TEXT,
        body_text       TEXT,
        body_html       TEXT,
        is_read         BOOLEAN      NOT NULL DEFAULT false,
        is_starred      BOOLEAN      NOT NULL DEFAULT false,
        is_draft        BOOLEAN      NOT NULL DEFAULT false,
        has_attachments BOOLEAN      NOT NULL DEFAULT false,
        size_bytes      INTEGER      DEFAULT 0,
        sent_at         TIMESTAMPTZ,
        expediente_id   UUID,
        cliente_id      UUID,
        created_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
        UNIQUE(account_id, uid, folder)
      );
    `);
    for (const idx of [
      `CREATE INDEX IF NOT EXISTS idx_emails_account_folder  ON emails (account_id, folder, sent_at DESC)`,
      `CREATE INDEX IF NOT EXISTS idx_emails_user_id         ON emails (user_id)`,
      `CREATE INDEX IF NOT EXISTS idx_emails_is_read         ON emails (is_read)`,
      `CREATE INDEX IF NOT EXISTS idx_emails_is_starred      ON emails (is_starred)`,
      `CREATE INDEX IF NOT EXISTS idx_emails_from_email      ON emails (from_email)`,
    ]) { try { await client.query(idx); } catch (_e: any) {} }
    // Gmail support: profile FK + message ID + nullable account_id
    for (const [col, def] of [
      ['gmail_profile_id', 'UUID REFERENCES email_oauth_profiles(id) ON DELETE CASCADE'],
      ['gmail_message_id', 'VARCHAR(200)'],
    ] as [string, string][]) {
      try { await client.query(`ALTER TABLE emails ADD COLUMN IF NOT EXISTS ${col} ${def}`); } catch (_e: any) {}
    }
    try { await client.query(`ALTER TABLE emails ALTER COLUMN account_id DROP NOT NULL`); } catch (_e: any) {}
    try {
      await client.query(`CREATE UNIQUE INDEX IF NOT EXISTS idx_emails_gmail_unique ON emails(gmail_profile_id, gmail_message_id) WHERE gmail_profile_id IS NOT NULL`);
    } catch (_e: any) {}
    try {
      await client.query(`CREATE INDEX IF NOT EXISTS idx_emails_gmail_profile ON emails(gmail_profile_id, folder, sent_at DESC) WHERE gmail_profile_id IS NOT NULL`);
    } catch (_e: any) {}

    await client.query(`
      CREATE TABLE IF NOT EXISTS email_contacts (
        id            UUID         PRIMARY KEY DEFAULT uuid_generate_v4(),
        user_id       VARCHAR(150) NOT NULL,
        email         VARCHAR(300) NOT NULL,
        name          VARCHAR(300),
        source        VARCHAR(50)  NOT NULL DEFAULT 'manual',
        usage_count   INTEGER      NOT NULL DEFAULT 1,
        last_used_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
        created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
        updated_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
        UNIQUE(user_id, email)
      );
    `);
    for (const idx of [
      `CREATE INDEX IF NOT EXISTS idx_email_contacts_user_id      ON email_contacts (user_id)`,
      `CREATE INDEX IF NOT EXISTS idx_email_contacts_last_used_at ON email_contacts (user_id, last_used_at DESC)`,
      `CREATE INDEX IF NOT EXISTS idx_email_contacts_email        ON email_contacts (email)`,
    ]) { try { await client.query(idx); } catch (_e: any) {} }

    // ── Módulo de Facturación ─────────────────────────────────────────────
    await client.query(`
      CREATE TABLE IF NOT EXISTS facturacion_facturas (
        id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        user_id       VARCHAR(150) NOT NULL,
        created_by    VARCHAR(200),
        num           VARCHAR(100) NOT NULL,
        contacto      VARCHAR(300) NOT NULL,
        fecha         DATE NOT NULL,
        vencimiento   DATE,
        total         NUMERIC(12,2) NOT NULL DEFAULT 0,
        estado        VARCHAR(30) NOT NULL DEFAULT 'pendiente',
        area          VARCHAR(30) NOT NULL DEFAULT 'procesal',
        responsable   VARCHAR(200),
        forma_pago    VARCHAR(30) NOT NULL DEFAULT 'transferencia',
        serie         VARCHAR(30) NOT NULL DEFAULT 'HON',
        tipo_cliente  VARCHAR(30) NOT NULL DEFAULT 'empresa',
        created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);
    await client.query(`
      CREATE TABLE IF NOT EXISTS facturacion_gastos (
        id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        user_id       VARCHAR(150) NOT NULL,
        created_by    VARCHAR(200),
        num           VARCHAR(100) NOT NULL,
        proveedor     VARCHAR(300) NOT NULL,
        fecha         DATE NOT NULL,
        total         NUMERIC(12,2) NOT NULL DEFAULT 0,
        categoria     VARCHAR(120) NOT NULL DEFAULT 'General',
        estado        VARCHAR(30) NOT NULL DEFAULT 'pendiente',
        area          VARCHAR(30) NOT NULL DEFAULT 'procesal',
        responsable   VARCHAR(200),
        deducible     BOOLEAN NOT NULL DEFAULT true,
        created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);
    await client.query(`
      CREATE TABLE IF NOT EXISTS facturacion_presupuestos (
        id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        user_id       VARCHAR(150) NOT NULL,
        created_by    VARCHAR(200),
        num           VARCHAR(100) NOT NULL,
        contacto      VARCHAR(300) NOT NULL,
        fecha         DATE NOT NULL,
        total         NUMERIC(12,2) NOT NULL DEFAULT 0,
        estado        VARCHAR(30) NOT NULL DEFAULT 'pendiente',
        area          VARCHAR(30) NOT NULL DEFAULT 'procesal',
        responsable   VARCHAR(200),
        iguala        BOOLEAN NOT NULL DEFAULT false,
        created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);
    for (const col of [
      `ALTER TABLE facturacion_facturas ADD COLUMN IF NOT EXISTS client_id UUID REFERENCES entities(id) ON DELETE SET NULL`,
      `ALTER TABLE facturacion_facturas ADD COLUMN IF NOT EXISTS expediente_id UUID REFERENCES expedientes(id) ON DELETE SET NULL`,
      `ALTER TABLE facturacion_facturas ADD COLUMN IF NOT EXISTS quipu_id VARCHAR(255)`,
      `ALTER TABLE facturacion_facturas ADD COLUMN IF NOT EXISTS concepto VARCHAR(300)`,
      `ALTER TABLE facturacion_facturas ADD COLUMN IF NOT EXISTS notas TEXT`,
      `ALTER TABLE facturacion_facturas ADD COLUMN IF NOT EXISTS base_unitaria NUMERIC(12,2)`,
      `ALTER TABLE facturacion_facturas ADD COLUMN IF NOT EXISTS cantidad NUMERIC(12,2) DEFAULT 1`,
      `ALTER TABLE facturacion_facturas ADD COLUMN IF NOT EXISTS descuento_pct NUMERIC(6,2) DEFAULT 0`,
      `ALTER TABLE facturacion_facturas ADD COLUMN IF NOT EXISTS iva_pct NUMERIC(6,2) DEFAULT 21`,
      `ALTER TABLE facturacion_facturas ADD COLUMN IF NOT EXISTS irpf_pct NUMERIC(6,2) DEFAULT 0`,
      `ALTER TABLE facturacion_presupuestos ADD COLUMN IF NOT EXISTS client_id UUID REFERENCES entities(id) ON DELETE SET NULL`,
      `ALTER TABLE facturacion_presupuestos ADD COLUMN IF NOT EXISTS expediente_id UUID REFERENCES expedientes(id) ON DELETE SET NULL`,
    ]) { try { await client.query(col); } catch (_e: any) {} }
    try {
      await client.query(`
        CREATE UNIQUE INDEX IF NOT EXISTS ux_facturacion_facturas_quipu_id
        ON facturacion_facturas (user_id, quipu_id)
        WHERE quipu_id IS NOT NULL
      `);
    } catch (_e: any) {}
    for (const idx of [
      `CREATE INDEX IF NOT EXISTS idx_facturacion_facturas_user_fecha ON facturacion_facturas (user_id, fecha DESC)`,
      `CREATE INDEX IF NOT EXISTS idx_facturacion_facturas_estado ON facturacion_facturas (estado)`,
      `CREATE INDEX IF NOT EXISTS idx_facturacion_facturas_client ON facturacion_facturas (client_id)`,
      `CREATE INDEX IF NOT EXISTS idx_facturacion_facturas_expediente ON facturacion_facturas (expediente_id)`,
      `CREATE INDEX IF NOT EXISTS idx_facturacion_gastos_user_fecha ON facturacion_gastos (user_id, fecha DESC)`,
      `CREATE INDEX IF NOT EXISTS idx_facturacion_gastos_estado ON facturacion_gastos (estado)`,
      `CREATE INDEX IF NOT EXISTS idx_facturacion_presupuestos_user_fecha ON facturacion_presupuestos (user_id, fecha DESC)`,
      `CREATE INDEX IF NOT EXISTS idx_facturacion_presupuestos_estado ON facturacion_presupuestos (estado)`,
      `CREATE INDEX IF NOT EXISTS idx_facturacion_presupuestos_client ON facturacion_presupuestos (client_id)`,
      `CREATE INDEX IF NOT EXISTS idx_facturacion_presupuestos_expediente ON facturacion_presupuestos (expediente_id)`,
    ]) { try { await client.query(idx); } catch (_e: any) {} }
    for (const trg of [
      `DROP TRIGGER IF EXISTS trg_facturacion_facturas_updated_at ON facturacion_facturas;`,
      `DROP TRIGGER IF EXISTS trg_facturacion_gastos_updated_at ON facturacion_gastos;`,
      `DROP TRIGGER IF EXISTS trg_facturacion_presupuestos_updated_at ON facturacion_presupuestos;`,
    ]) { try { await client.query(trg); } catch (_e: any) {} }
    try {
      await client.query(`
        CREATE TRIGGER trg_facturacion_facturas_updated_at
          BEFORE UPDATE ON facturacion_facturas
          FOR EACH ROW EXECUTE FUNCTION update_updated_at();
      `);
    } catch (_e: any) {}
    try {
      await client.query(`
        CREATE TRIGGER trg_facturacion_gastos_updated_at
          BEFORE UPDATE ON facturacion_gastos
          FOR EACH ROW EXECUTE FUNCTION update_updated_at();
      `);
    } catch (_e: any) {}
    try {
      await client.query(`
        CREATE TRIGGER trg_facturacion_presupuestos_updated_at
          BEFORE UPDATE ON facturacion_presupuestos
          FOR EACH ROW EXECUTE FUNCTION update_updated_at();
      `);
    } catch (_e: any) {}
    await client.query(`
      CREATE TABLE IF NOT EXISTS quipu_settings (
        id                UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        user_id           VARCHAR(150) NOT NULL UNIQUE,
        app_id            TEXT NOT NULL,
        app_secret        TEXT NOT NULL,
        base_url          TEXT NOT NULL DEFAULT 'https://getquipu.com',
        owner_slug        VARCHAR(255),
        access_token      TEXT,
        token_type        VARCHAR(50),
        token_expires_at  TIMESTAMPTZ,
        last_sync_at      TIMESTAMPTZ,
        sync_summary      JSONB,
        quipu_company     VARCHAR(255),
        quipu_email       VARCHAR(255),
        created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);
    try { await client.query(`ALTER TABLE quipu_settings ADD COLUMN IF NOT EXISTS owner_slug VARCHAR(255)`); } catch (_e: any) {}
    try { await client.query(`CREATE INDEX IF NOT EXISTS idx_quipu_settings_user_id ON quipu_settings (user_id);`); } catch (_e: any) {}
    try { await client.query(`DROP TRIGGER IF EXISTS trg_quipu_settings_updated_at ON quipu_settings;`); } catch (_e: any) {}
    try {
      await client.query(`
        CREATE TRIGGER trg_quipu_settings_updated_at
          BEFORE UPDATE ON quipu_settings
          FOR EACH ROW EXECUTE FUNCTION update_updated_at();
      `);
    } catch (_e: any) {}

    // ── Módulo de WhatsApp Business ───────────────────────────────────────
    await client.query(`
      CREATE TABLE IF NOT EXISTS whatsapp_messages (
        id                UUID         PRIMARY KEY DEFAULT uuid_generate_v4(),
        wa_message_id     VARCHAR(255) UNIQUE,
        client_id         UUID         REFERENCES entities(id) ON DELETE SET NULL,
        direction         VARCHAR(20)  NOT NULL DEFAULT 'outbound',
        message_type      VARCHAR(40)  NOT NULL DEFAULT 'text',
        from_phone        VARCHAR(30),
        to_phone          VARCHAR(30),
        contact_name      VARCHAR(255),
        body              TEXT,
        status            VARCHAR(40)  NOT NULL DEFAULT 'queued',
        sent_by_user_id   VARCHAR(150),
        sent_by_user_name VARCHAR(200),
        raw_payload       JSONB,
        created_at        TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
        updated_at        TIMESTAMPTZ  NOT NULL DEFAULT NOW()
      );
    `);
    for (const col of [
      `ALTER TABLE whatsapp_messages ADD COLUMN IF NOT EXISTS wa_message_id VARCHAR(255)`,
      `ALTER TABLE whatsapp_messages ADD COLUMN IF NOT EXISTS client_id UUID`,
      `ALTER TABLE whatsapp_messages ADD COLUMN IF NOT EXISTS direction VARCHAR(20) NOT NULL DEFAULT 'outbound'`,
      `ALTER TABLE whatsapp_messages ADD COLUMN IF NOT EXISTS message_type VARCHAR(40) NOT NULL DEFAULT 'text'`,
      `ALTER TABLE whatsapp_messages ADD COLUMN IF NOT EXISTS from_phone VARCHAR(30)`,
      `ALTER TABLE whatsapp_messages ADD COLUMN IF NOT EXISTS to_phone VARCHAR(30)`,
      `ALTER TABLE whatsapp_messages ADD COLUMN IF NOT EXISTS contact_name VARCHAR(255)`,
      `ALTER TABLE whatsapp_messages ADD COLUMN IF NOT EXISTS body TEXT`,
      `ALTER TABLE whatsapp_messages ADD COLUMN IF NOT EXISTS status VARCHAR(40) NOT NULL DEFAULT 'queued'`,
      `ALTER TABLE whatsapp_messages ADD COLUMN IF NOT EXISTS sent_by_user_id VARCHAR(150)`,
      `ALTER TABLE whatsapp_messages ADD COLUMN IF NOT EXISTS sent_by_user_name VARCHAR(200)`,
      `ALTER TABLE whatsapp_messages ADD COLUMN IF NOT EXISTS raw_payload JSONB`,
      `ALTER TABLE whatsapp_messages ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`,
    ]) {
      try { await client.query(col); } catch (_e: any) {}
    }
    try {
      await client.query(`
        ALTER TABLE whatsapp_messages
        ADD CONSTRAINT whatsapp_messages_client_id_fkey
        FOREIGN KEY (client_id) REFERENCES entities(id) ON DELETE SET NULL
      `);
    } catch (_e: any) {}
    for (const idx of [
      `CREATE INDEX IF NOT EXISTS idx_whatsapp_messages_client_created ON whatsapp_messages (client_id, created_at DESC)`,
      `CREATE INDEX IF NOT EXISTS idx_whatsapp_messages_from_phone ON whatsapp_messages (from_phone)`,
      `CREATE INDEX IF NOT EXISTS idx_whatsapp_messages_to_phone ON whatsapp_messages (to_phone)`,
      `CREATE INDEX IF NOT EXISTS idx_whatsapp_messages_status ON whatsapp_messages (status)`,
    ]) { try { await client.query(idx); } catch (_e: any) {} }
    try {
      await client.query(`
        CREATE OR REPLACE TRIGGER trg_whatsapp_messages_updated_at
          BEFORE UPDATE ON whatsapp_messages
          FOR EACH ROW EXECUTE FUNCTION update_updated_at();
      `);
    } catch (_e: any) {}

    await client.query(`
      CREATE TABLE IF NOT EXISTS whatsapp_schedules (
        id                UUID         PRIMARY KEY DEFAULT uuid_generate_v4(),
        client_id         UUID         REFERENCES entities(id) ON DELETE SET NULL,
        phone             VARCHAR(30)  NOT NULL,
        body              TEXT         NOT NULL,
        scheduled_for     TIMESTAMPTZ  NOT NULL,
        status            VARCHAR(30)  NOT NULL DEFAULT 'pending',
        created_by_user_id VARCHAR(150),
        created_by_user_name VARCHAR(200),
        created_at        TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
        updated_at        TIMESTAMPTZ  NOT NULL DEFAULT NOW()
      );
    `);
    for (const idx of [
      `CREATE INDEX IF NOT EXISTS idx_whatsapp_schedules_client ON whatsapp_schedules (client_id, scheduled_for DESC)`,
      `CREATE INDEX IF NOT EXISTS idx_whatsapp_schedules_status ON whatsapp_schedules (status, scheduled_for ASC)`,
    ]) { try { await client.query(idx); } catch (_e: any) {} }
    try {
      await client.query(`
        CREATE OR REPLACE TRIGGER trg_whatsapp_schedules_updated_at
          BEFORE UPDATE ON whatsapp_schedules
          FOR EACH ROW EXECUTE FUNCTION update_updated_at();
      `);
    } catch (_e: any) {}

    await client.query(`
      CREATE TABLE IF NOT EXISTS whatsapp_settings (
        id                   INTEGER      PRIMARY KEY DEFAULT 1,
        access_token         TEXT,
        phone_number_id      VARCHAR(255),
        verify_token         VARCHAR(255),
        graph_version        VARCHAR(20)  NOT NULL DEFAULT 'v23.0',
        webhook_base_url     TEXT,
        business_account_id  VARCHAR(255),
        updated_by_user_id   VARCHAR(150),
        updated_by_user_name VARCHAR(200),
        created_at           TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
        updated_at           TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
        CONSTRAINT whatsapp_settings_singleton CHECK (id = 1)
      );
    `);
    for (const col of [
      `ALTER TABLE whatsapp_settings ADD COLUMN IF NOT EXISTS access_token TEXT`,
      `ALTER TABLE whatsapp_settings ADD COLUMN IF NOT EXISTS phone_number_id VARCHAR(255)`,
      `ALTER TABLE whatsapp_settings ADD COLUMN IF NOT EXISTS verify_token VARCHAR(255)`,
      `ALTER TABLE whatsapp_settings ADD COLUMN IF NOT EXISTS graph_version VARCHAR(20) NOT NULL DEFAULT 'v23.0'`,
      `ALTER TABLE whatsapp_settings ADD COLUMN IF NOT EXISTS webhook_base_url TEXT`,
      `ALTER TABLE whatsapp_settings ADD COLUMN IF NOT EXISTS business_account_id VARCHAR(255)`,
      `ALTER TABLE whatsapp_settings ADD COLUMN IF NOT EXISTS updated_by_user_id VARCHAR(150)`,
      `ALTER TABLE whatsapp_settings ADD COLUMN IF NOT EXISTS updated_by_user_name VARCHAR(200)`,
      `ALTER TABLE whatsapp_settings ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`,
    ]) { try { await client.query(col); } catch (_e: any) {} }
    try {
      await client.query(`
        INSERT INTO whatsapp_settings (id)
        VALUES (1)
        ON CONFLICT (id) DO NOTHING
      `);
    } catch (_e: any) {}
    try {
      await client.query(`
        CREATE OR REPLACE TRIGGER trg_whatsapp_settings_updated_at
          BEFORE UPDATE ON whatsapp_settings
          FOR EACH ROW EXECUTE FUNCTION update_updated_at();
      `);
    } catch (_e: any) {}

    // WhatsApp por despacho: cada organización con su propia conexión (antes
    // una única fila global en whatsapp_settings, compartida por todos).
    try {
      await client.query(`
        CREATE TABLE IF NOT EXISTS whatsapp_org_settings (
          organizacion_id      UUID         PRIMARY KEY REFERENCES organizaciones(id) ON DELETE CASCADE,
          access_token         TEXT,
          phone_number_id      VARCHAR(255),
          verify_token         VARCHAR(255),
          graph_version        VARCHAR(20)  NOT NULL DEFAULT 'v23.0',
          webhook_base_url     TEXT,
          business_account_id  VARCHAR(255),
          updated_by_user_id   VARCHAR(150),
          updated_by_user_name VARCHAR(200),
          created_at           TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
          updated_at           TIMESTAMPTZ  NOT NULL DEFAULT NOW()
        );
      `);
    } catch (_e: any) {}
    try {
      await client.query(`CREATE UNIQUE INDEX IF NOT EXISTS uq_whatsapp_org_phone_number_id ON whatsapp_org_settings (phone_number_id) WHERE phone_number_id IS NOT NULL`);
    } catch (_e: any) {}

    // ── Tabla exp_notificaciones (cronología de notificaciones judiciales) ───
    await client.query(`
      CREATE TABLE IF NOT EXISTS exp_notificaciones (
        id              UUID         PRIMARY KEY DEFAULT uuid_generate_v4(),
        expediente_id   UUID         NOT NULL REFERENCES expedientes(id) ON DELETE CASCADE,
        tipo            VARCHAR(100) NOT NULL DEFAULT 'notificacion',
        titulo          VARCHAR(300) NOT NULL,
        descripcion     TEXT,
        fecha_recepcion DATE         NOT NULL DEFAULT CURRENT_DATE,
        fecha_limite    DATE,
        estado          VARCHAR(30)  NOT NULL DEFAULT 'pendiente'
                        CHECK (estado IN ('pendiente','respondida','archivada')),
        created_by      VARCHAR(150) NOT NULL DEFAULT 'SYSTEM',
        created_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
        updated_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW()
      );
    `);
    for (const idx of [
      `CREATE INDEX IF NOT EXISTS idx_exp_notificaciones_expediente ON exp_notificaciones (expediente_id, fecha_recepcion DESC)`,
      `CREATE INDEX IF NOT EXISTS idx_exp_notificaciones_estado     ON exp_notificaciones (estado)`,
    ]) { try { await client.query(idx); } catch (_e: any) {} }
    try {
      await client.query(`
        CREATE OR REPLACE TRIGGER trg_exp_notificaciones_updated_at
          BEFORE UPDATE ON exp_notificaciones
          FOR EACH ROW EXECUTE FUNCTION update_updated_at();
      `);
    } catch (_e: any) {}

    // ── Configuración de contadores de expedientes ─────────────────────────────
    await client.query(`
      CREATE TABLE IF NOT EXISTS expediente_counter_config (
        anio         INTEGER PRIMARY KEY,
        min_num      INTEGER NOT NULL DEFAULT 1,
        auto_fill    BOOLEAN NOT NULL DEFAULT TRUE,
        override_next INTEGER
      );
    `);
    for (const col of [
      `ALTER TABLE expediente_counter_config ADD COLUMN IF NOT EXISTS auto_fill BOOLEAN NOT NULL DEFAULT TRUE`,
      `ALTER TABLE expediente_counter_config ADD COLUMN IF NOT EXISTS override_next INTEGER`,
    ]) { try { await client.query(col); } catch (_e: any) {} }


    // ── Tabla expediente_apuntes (libro mayor / apuntes contables por expediente) ─
    await client.query(`
      CREATE TABLE IF NOT EXISTS expediente_apuntes (
        id              UUID          PRIMARY KEY DEFAULT uuid_generate_v4(),
        expediente_id   UUID          NOT NULL REFERENCES expedientes(id) ON DELETE CASCADE,
        concepto        VARCHAR(300)  NOT NULL,
        tipo            VARCHAR(10)   NOT NULL DEFAULT 'cargo'
                        CHECK (tipo IN ('cargo', 'abono')),
        importe         NUMERIC(12,2) NOT NULL DEFAULT 0,
        fecha           DATE          NOT NULL DEFAULT CURRENT_DATE,
        notas           TEXT,
        created_by      VARCHAR(150)  NOT NULL DEFAULT 'SYSTEM',
        created_at      TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
        updated_at      TIMESTAMPTZ   NOT NULL DEFAULT NOW()
      );
    `);
    for (const idx of [
      `CREATE INDEX IF NOT EXISTS idx_exp_apuntes_expediente ON expediente_apuntes (expediente_id, fecha DESC)`,
      `CREATE INDEX IF NOT EXISTS idx_exp_apuntes_tipo       ON expediente_apuntes (tipo)`,
    ]) { try { await client.query(idx); } catch (_e: any) {} }
    try {
      await client.query(`
        CREATE OR REPLACE TRIGGER trg_exp_apuntes_updated_at
          BEFORE UPDATE ON expediente_apuntes
          FOR EACH ROW EXECUTE FUNCTION update_updated_at();
      `);
    } catch (_e: any) {}

    // ── Cuentas bancarias manuales (independientes de Quipu) ───────────────────
    try {
      await client.query(`
        CREATE TABLE IF NOT EXISTS billing_bank_accounts (
          id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
          user_id     VARCHAR(150) NOT NULL,
          name        VARCHAR(255) NOT NULL,
          bank_name   VARCHAR(255),
          iban        VARCHAR(40),
          balance     NUMERIC(14,2) NOT NULL DEFAULT 0,
          currency    VARCHAR(10) NOT NULL DEFAULT 'EUR',
          notes       TEXT,
          created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `);
    } catch (_e: any) {}

    // ── Plantillas compartidas del despacho ────────────────────────────────────
    try {
      await client.query(`
        CREATE TABLE IF NOT EXISTS shared_templates (
          id          UUID         PRIMARY KEY DEFAULT uuid_generate_v4(),
          type        VARCHAR(50)  NOT NULL,
          name        VARCHAR(255) NOT NULL,
          data        JSONB        NOT NULL DEFAULT '{}',
          is_default  BOOLEAN      NOT NULL DEFAULT FALSE,
          created_by  VARCHAR(150),
          created_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
          updated_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
        )
      `);
      await client.query(`
        CREATE INDEX IF NOT EXISTS idx_shared_templates_type ON shared_templates(type)
      `);
    } catch (_e: any) {}

    // ── EmailEngine: columnas de integración ──────────────────────────────────
    try {
      await client.query(`ALTER TABLE emails ADD COLUMN IF NOT EXISTS engine_msg_id VARCHAR(200)`);
      await client.query(`ALTER TABLE emails ADD COLUMN IF NOT EXISTS thread_id VARCHAR(500)`);
      await client.query(`ALTER TABLE emails ADD COLUMN IF NOT EXISTS attachments_json TEXT`);
      await client.query(`
        CREATE UNIQUE INDEX IF NOT EXISTS idx_emails_engine_msg_id
          ON emails (engine_msg_id) WHERE engine_msg_id IS NOT NULL
      `);
      await client.query(`
        CREATE INDEX IF NOT EXISTS idx_emails_thread_id
          ON emails (thread_id) WHERE thread_id IS NOT NULL
      `);
    } catch (_e: any) {}

    // ── vantia_chat_history: añadir columna title ────────────────────────────
    try {
      await client.query(`ALTER TABLE vantia_chat_history ADD COLUMN IF NOT EXISTS title VARCHAR(255);`);
    } catch (_e: any) {}

    // ── Multi-organización: organizaciones + membresías + roles ────────────
    // Cada usuario pertenece a una o más organizaciones (organizacion_miembros)
    // con un rol (propietario/admin/miembro). Se siembra una organización por
    // defecto para no romper instalaciones existentes: todo lo que ya había en
    // la BD se backfillea a esa organización, así el comportamiento actual no
    // cambia hasta que alguien cree una segunda organización de verdad.
    await client.query(`
      CREATE TABLE IF NOT EXISTS organizaciones (
        id         UUID         PRIMARY KEY DEFAULT uuid_generate_v4(),
        nombre     VARCHAR(200) NOT NULL,
        created_at TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ  NOT NULL DEFAULT NOW()
      );
    `);
    // Personalización del despacho: datos fiscales, logo y texto legal para
    // facturas -- editable al crear la organización y en cualquier momento
    // después desde Configuración → Mi Despacho.
    for (const [col, def] of [
      ['nif_cif',               `VARCHAR(20)`],
      ['direccion_fiscal',      `TEXT`],
      ['logo_url',              `TEXT`],
      ['texto_legal_facturas',  `TEXT`],
    ] as [string, string][]) {
      try {
        await client.query(`ALTER TABLE organizaciones ADD COLUMN IF NOT EXISTS ${col} ${def};`);
      } catch (_e: any) {}
    }
    try {
      await client.query(`
        INSERT INTO organizaciones (nombre)
        SELECT 'Despacho principal'
        WHERE NOT EXISTS (SELECT 1 FROM organizaciones)
      `);
    } catch (_e: any) {}
    // En una instalación desde cero, task_etapas se crea (más arriba) antes que
    // organizaciones y su organizacion_id no llega a añadirse: Tareas daba 500.
    try {
      await client.query(`ALTER TABLE task_etapas ADD COLUMN IF NOT EXISTS organizacion_id UUID REFERENCES organizaciones(id);`);
      await client.query(`ALTER TABLE task_etapas DROP CONSTRAINT IF EXISTS task_etapas_nombre_key;`);
      await client.query(`CREATE UNIQUE INDEX IF NOT EXISTS idx_task_etapas_org_nombre ON task_etapas (organizacion_id, nombre);`);
    } catch (_e: any) {}
    // Códigos para unirse a un despacho (05/11/2026): los genera un
    // propietario/admin, caducan a los 10 minutos y sirven una sola vez. Solo
    // se guarda el hash, nunca el código.
    await client.query(`
      CREATE TABLE IF NOT EXISTS organizacion_codigos (
        id              UUID         PRIMARY KEY DEFAULT uuid_generate_v4(),
        organizacion_id UUID         NOT NULL REFERENCES organizaciones(id) ON DELETE CASCADE,
        codigo_hash     CHAR(64)     NOT NULL UNIQUE,
        creado_por      VARCHAR(150) NOT NULL,
        expira_at       TIMESTAMPTZ  NOT NULL,
        usado_por       VARCHAR(150),
        usado_at        TIMESTAMPTZ,
        created_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW()
      );
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS organizacion_miembros (
        id              UUID         PRIMARY KEY DEFAULT uuid_generate_v4(),
        organizacion_id UUID         NOT NULL REFERENCES organizaciones(id) ON DELETE CASCADE,
        user_id         VARCHAR(150) NOT NULL,
        rol             VARCHAR(20)  NOT NULL DEFAULT 'miembro'
                        CHECK (rol IN ('propietario','admin','miembro')),
        created_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW()
      );
    `);
    try {
      await client.query(`
        CREATE UNIQUE INDEX IF NOT EXISTS idx_organizacion_miembros_org_user
          ON organizacion_miembros (organizacion_id, user_id)
      `);
      await client.query(`
        CREATE INDEX IF NOT EXISTS idx_organizacion_miembros_user
          ON organizacion_miembros (user_id)
      `);
    } catch (_e: any) {}

    // ── Rol "soporte" (informático/soporte técnico) ──────────────────
    // Hasta ahora solo había propietario/admin/miembro -- un despacho con
    // alguien que administra el sistema pero no es abogado (el propio
    // informático) no tenía forma de reflejarlo: o le daban acceso total, o
    // se quedaba como "miembro" con acceso a Clientes/Expedientes que no
    // necesita. El rol "soporte" está pensado para eso: gestiona
    // Configuración/usuarios/integraciones, pero por defecto NO ve
    // Clientes/Expedientes (ver DEFAULT_PERMISSIONS en config/permissions.ts)
    // -- el secreto profesional no debería depender de confiar en el
    // informático, solo en los abogados.
    try {
      await client.query(`ALTER TABLE organizacion_miembros DROP CONSTRAINT IF EXISTS organizacion_miembros_rol_check;`);
      await client.query(`
        ALTER TABLE organizacion_miembros ADD CONSTRAINT organizacion_miembros_rol_check
          CHECK (rol IN ('propietario','admin','miembro','soporte'));
      `);
    } catch (_e: any) {}

    // ── Permisos por módulo (matriz configurable) ────────────────────
    // Guarda solo las DESVIACIONES respecto a la matriz por defecto
    // (DEFAULT_PERMISSIONS en config/permissions.ts) -- si un rol/módulo no
    // tiene fila aquí, se usa el valor por defecto. Así la tabla se queda
    // vacía mientras nadie toque nada en "Roles y permisos".
    await client.query(`
      CREATE TABLE IF NOT EXISTS organizacion_permisos (
        organizacion_id UUID         NOT NULL REFERENCES organizaciones(id) ON DELETE CASCADE,
        rol             VARCHAR(20)  NOT NULL,
        modulo          VARCHAR(40)  NOT NULL,
        nivel           VARCHAR(20)  NOT NULL CHECK (nivel IN ('ninguno','lectura','edicion')),
        updated_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
        PRIMARY KEY (organizacion_id, rol, modulo)
      );
    `);

    // ── Permisos por MIEMBRO concreto (excepciones sobre su rol) ─────
    // Mismo patrón sparse que organizacion_permisos (solo desviaciones), pero
    // por user_id en vez de por rol -- para el caso de "es admin, pero este
    // admin en concreto no debe ver Tesorería" sin tener que crear un rol
    // nuevo solo para él. Se resuelve DESPUÉS del override de rol: miembro >
    // rol > valor de fábrica (ver resolveEffectivePermission).
    await client.query(`
      CREATE TABLE IF NOT EXISTS organizacion_miembro_permisos (
        organizacion_id UUID         NOT NULL REFERENCES organizaciones(id) ON DELETE CASCADE,
        user_id         VARCHAR(150) NOT NULL,
        modulo          VARCHAR(40)  NOT NULL,
        nivel           VARCHAR(20)  NOT NULL CHECK (nivel IN ('ninguno','lectura','edicion')),
        updated_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
        PRIMARY KEY (organizacion_id, user_id, modulo)
      );
    `);

    // ── Un único propietario por organización ────────────────────────
    // Antes se podían dar de alta varios "propietario" a la vez en la misma
    // organización (sin límite real, solo una comprobación de "no dejar la
    // organización sin ninguno" al borrar). Ahora "propietario" es un cargo
    // singular que se transfiere (ver transferirPropiedad en
    // organizacionesController.ts), nunca se reparte -- este índice único
    // parcial lo garantiza también a nivel de base de datos, no solo en el
    // código de la aplicación.
    try {
      await client.query(`
        CREATE UNIQUE INDEX IF NOT EXISTS idx_organizacion_miembros_unico_propietario
          ON organizacion_miembros (organizacion_id) WHERE rol = 'propietario';
      `);
    } catch (_e: any) {}

    // ── Fase 2 de multi-organización: Agenda, Tareas y Directorio ────
    // Igual que Clientes/Expedientes en su momento (Fase 1) y el Chat interno
    // más tarde: columna nullable, backfill a la organización más antigua
    // (la sembrada), y SET NOT NULL. Antes de esto, agenda_events,
    // client_tasks y directorio_profesionales eran un único cajón global
    // compartido por todas las organizaciones a la vez -- cualquiera con
    // acceso al módulo veía los eventos/tareas/contactos de TODAS.
    for (const [table, col] of [
      ['agenda_events', 'organizacion_id'],
      ['client_tasks', 'organizacion_id'],
      ['directorio_profesionales', 'organizacion_id'],
    ] as [string, string][]) {
      try {
        await client.query(`ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS ${col} UUID REFERENCES organizaciones(id);`);
        await client.query(`
          UPDATE ${table} SET ${col} = (SELECT id FROM organizaciones ORDER BY created_at ASC LIMIT 1)
          WHERE ${col} IS NULL
        `);
        await client.query(`ALTER TABLE ${table} ALTER COLUMN ${col} SET NOT NULL;`);
        await client.query(`CREATE INDEX IF NOT EXISTS idx_${table}_organizacion_id ON ${table} (${col});`);
      } catch (_e: any) {}
    }

    // whatsapp_messages: distinto patrón a propósito -- un mensaje de
    // WhatsApp no lo crea nadie "dentro" de una organización, llega de un
    // número de teléfono que puede o no estar ya vinculado a un cliente. Se
    // backfillea a partir de la organización del cliente vinculado
    // (client_id -> entities.organizacion_id) cuando existe; los mensajes de
    // números todavía sin vincular a ningún cliente se quedan con
    // organizacion_id NULL a propósito (no hay forma de saber de cuál son
    // hasta que alguien los vincula) y siguen siendo visibles para
    // cualquier organización hasta entonces -- mejor visibles de más que
    // perdidos para siempre en un cajón que nadie mira.
    try {
      await client.query(`ALTER TABLE whatsapp_messages ADD COLUMN IF NOT EXISTS organizacion_id UUID REFERENCES organizaciones(id);`);
      await client.query(`
        UPDATE whatsapp_messages m SET organizacion_id = e.organizacion_id
        FROM entities e WHERE m.client_id = e.id AND m.organizacion_id IS NULL
      `);
      await client.query(`CREATE INDEX IF NOT EXISTS idx_whatsapp_messages_organizacion_id ON whatsapp_messages (organizacion_id);`);
    } catch (_e: any) {}

    // entities: columna organizacion_id + backfill a la organización sembrada
    try {
      await client.query(`ALTER TABLE entities ADD COLUMN IF NOT EXISTS organizacion_id UUID REFERENCES organizaciones(id);`);
      await client.query(`
        UPDATE entities SET organizacion_id = (SELECT id FROM organizaciones ORDER BY created_at LIMIT 1)
        WHERE organizacion_id IS NULL
      `);
      await client.query(`ALTER TABLE entities ALTER COLUMN organizacion_id SET NOT NULL;`);
    } catch (_e: any) {}
    try {
      await client.query(`CREATE INDEX IF NOT EXISTS idx_entities_organizacion_id ON entities (organizacion_id);`);
    } catch (_e: any) {}

    // nif_cif: la unicidad global ya no vale con varias organizaciones -- pasa
    // a ser única por organización (la misma persona puede ser cliente de dos
    // despachos distintos, con el mismo NIF en cada uno).
    try {
      await client.query(`
        DO $$ BEGIN
          IF EXISTS (
            SELECT 1 FROM pg_constraint
            WHERE conname = 'entities_nif_cif_key' AND conrelid = 'entities'::regclass
          ) THEN
            ALTER TABLE entities DROP CONSTRAINT entities_nif_cif_key;
          END IF;
        END $$;
      `);
      await client.query(`
        CREATE UNIQUE INDEX IF NOT EXISTS idx_entities_org_nif_cif
          ON entities (organizacion_id, nif_cif)
      `);
    } catch (_e: any) {}

    // expedientes: columna organizacion_id + backfill
    try {
      await client.query(`ALTER TABLE expedientes ADD COLUMN IF NOT EXISTS organizacion_id UUID REFERENCES organizaciones(id);`);
      await client.query(`
        UPDATE expedientes SET organizacion_id = (SELECT id FROM organizaciones ORDER BY created_at LIMIT 1)
        WHERE organizacion_id IS NULL
      `);
      await client.query(`ALTER TABLE expedientes ALTER COLUMN organizacion_id SET NOT NULL;`);
    } catch (_e: any) {}

    // Numeración de expediente (año + número) única por organización, no global.
    // idx_expedientes_anio_num nació como un CONSTRAINT UNIQUE de la tabla
    // (no un índice suelto) -- DROP INDEX no puede quitarlo, Postgres exige
    // DROP CONSTRAINT. Se intentan las dos formas por separado para que un
    // fallo en una no bloquee la otra ni la creación del índice compuesto.
    try {
      await client.query(`ALTER TABLE expedientes DROP CONSTRAINT IF EXISTS idx_expedientes_anio_num;`);
    } catch (_e: any) {}
    try {
      await client.query(`DROP INDEX IF EXISTS idx_expedientes_anio_num;`);
    } catch (_e: any) {}
    try {
      await client.query(`
        CREATE UNIQUE INDEX IF NOT EXISTS idx_expedientes_org_anio_num
          ON expedientes (organizacion_id, anio, num_exp)
      `);
      await client.query(`CREATE INDEX IF NOT EXISTS idx_expedientes_organizacion_id ON expedientes (organizacion_id);`);
    } catch (_e: any) {}

    // Lotes de importación CSV (clientes/expedientes): también se backfillean
    // a la organización sembrada -- si no, el historial de importaciones
    // (nombres de fichero, filas con datos de clientes) quedaría visible
    // entre organizaciones distintas.
    for (const table of ['entity_import_batches', 'expediente_import_batches']) {
      try {
        await client.query(`ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS organizacion_id UUID REFERENCES organizaciones(id);`);
        await client.query(`
          UPDATE ${table} SET organizacion_id = (SELECT id FROM organizaciones ORDER BY created_at LIMIT 1)
          WHERE organizacion_id IS NULL
        `);
        await client.query(`ALTER TABLE ${table} ALTER COLUMN organizacion_id SET NOT NULL;`);
        await client.query(`CREATE INDEX IF NOT EXISTS idx_${table}_organizacion_id ON ${table} (organizacion_id);`);
      } catch (_e: any) {}
    }

    // facturacion_facturas / facturacion_presupuestos / facturacion_gastos:
    // hasta ahora solo se filtraban por user_id, así que un usuario con varias
    // organizaciones veía la facturación de todas mezclada en un único total,
    // sin forma de saber qué pertenecía a cuál. Se backfillea a partir del
    // cliente o expediente vinculado (más preciso, cubre facturas y
    // presupuestos porque llevan client_id obligatorio) y, si no hay ninguno
    // de los dos -- caso de los gastos, que no llevan cliente ni expediente --
    // a la organización sembrada, igual que el resto de tablas de esta
    // migración.
    try {
      await client.query(`ALTER TABLE facturacion_facturas ADD COLUMN IF NOT EXISTS organizacion_id UUID REFERENCES organizaciones(id);`);
      await client.query(`
        UPDATE facturacion_facturas ff SET organizacion_id = e.organizacion_id
        FROM entities e WHERE ff.client_id = e.id AND ff.organizacion_id IS NULL
      `);
      await client.query(`
        UPDATE facturacion_facturas ff SET organizacion_id = ex.organizacion_id
        FROM expedientes ex WHERE ff.expediente_id = ex.id AND ff.organizacion_id IS NULL
      `);
      await client.query(`
        UPDATE facturacion_facturas SET organizacion_id = (SELECT id FROM organizaciones ORDER BY created_at ASC LIMIT 1)
        WHERE organizacion_id IS NULL
      `);
      await client.query(`ALTER TABLE facturacion_facturas ALTER COLUMN organizacion_id SET NOT NULL;`);
      await client.query(`CREATE INDEX IF NOT EXISTS idx_facturacion_facturas_organizacion_id ON facturacion_facturas (organizacion_id);`);
    } catch (_e: any) {}
    try {
      await client.query(`ALTER TABLE facturacion_presupuestos ADD COLUMN IF NOT EXISTS organizacion_id UUID REFERENCES organizaciones(id);`);
      await client.query(`
        UPDATE facturacion_presupuestos fp SET organizacion_id = e.organizacion_id
        FROM entities e WHERE fp.client_id = e.id AND fp.organizacion_id IS NULL
      `);
      await client.query(`
        UPDATE facturacion_presupuestos fp SET organizacion_id = ex.organizacion_id
        FROM expedientes ex WHERE fp.expediente_id = ex.id AND fp.organizacion_id IS NULL
      `);
      await client.query(`
        UPDATE facturacion_presupuestos SET organizacion_id = (SELECT id FROM organizaciones ORDER BY created_at ASC LIMIT 1)
        WHERE organizacion_id IS NULL
      `);
      await client.query(`ALTER TABLE facturacion_presupuestos ALTER COLUMN organizacion_id SET NOT NULL;`);
      await client.query(`CREATE INDEX IF NOT EXISTS idx_facturacion_presupuestos_organizacion_id ON facturacion_presupuestos (organizacion_id);`);
    } catch (_e: any) {}
    try {
      await client.query(`ALTER TABLE facturacion_gastos ADD COLUMN IF NOT EXISTS organizacion_id UUID REFERENCES organizaciones(id);`);
      await client.query(`
        UPDATE facturacion_gastos SET organizacion_id = (SELECT id FROM organizaciones ORDER BY created_at ASC LIMIT 1)
        WHERE organizacion_id IS NULL
      `);
      await client.query(`ALTER TABLE facturacion_gastos ALTER COLUMN organizacion_id SET NOT NULL;`);
      await client.query(`CREATE INDEX IF NOT EXISTS idx_facturacion_gastos_organizacion_id ON facturacion_gastos (organizacion_id);`);
    } catch (_e: any) {}

    // Facturación pasa de "privado por usuario" a "compartido por despacho" (ver
    // feedback del usuario 2026-10-01): hasta ahora, aunque dos administradores
    // del mismo despacho tuvieran permiso de edición sobre Tesorería, cada uno
    // solo veía lo que él mismo había creado -- la numeración de facturas
    // (num+serie) también era única solo "por usuario", así que dos personas
    // del mismo despacho podían crear sin querer dos facturas con el mismo
    // número. Se sustituye esa unicidad por una "por organización".
    try {
      await client.query(`DROP INDEX IF EXISTS ux_facturacion_facturas_user_serie_num;`);
      await client.query(`
        CREATE UNIQUE INDEX IF NOT EXISTS ux_facturacion_facturas_org_serie_num
        ON facturacion_facturas (organizacion_id, LOWER(COALESCE(serie, '')), LOWER(num))
      `);
    } catch (_e: any) {
      // Si ya hay dos facturas del mismo despacho con el mismo num+serie
      // (posible bajo la unicidad vieja, que era por usuario) el índice no se
      // crea -- no bloqueamos el arranque por esto, pero queda sin la
      // protección de unicidad hasta que alguien renombre el duplicado.
    }

    // billing_bank_accounts: mismo cambio -- de privado por usuario a
    // compartido por despacho. No tiene cliente/expediente al que agarrarse
    // para backfillear con precisión, así que cae a la organización sembrada
    // como el resto de tablas sin esa referencia.
    try {
      await client.query(`ALTER TABLE billing_bank_accounts ADD COLUMN IF NOT EXISTS organizacion_id UUID REFERENCES organizaciones(id);`);
      await client.query(`
        UPDATE billing_bank_accounts SET organizacion_id = (SELECT id FROM organizaciones ORDER BY created_at ASC LIMIT 1)
        WHERE organizacion_id IS NULL
      `);
      await client.query(`ALTER TABLE billing_bank_accounts ALTER COLUMN organizacion_id SET NOT NULL;`);
      await client.query(`CREATE INDEX IF NOT EXISTS idx_billing_bank_accounts_organizacion_id ON billing_bank_accounts (organizacion_id);`);
    } catch (_e: any) {}

    // Duplicados de la sincronización con Quipu: el índice de unicidad era
    // (user_id, quipu_id), así que si varias personas del MISMO despacho
    // conectaban por separado la misma cuenta de Quipu, cada una generaba su
    // propia copia de cada factura -- invisible mientras Facturación era
    // privada por usuario, pero al pasar a compartida por despacho (arriba)
    // las copias se ven todas a la vez y encima se regeneran solas cada 30
    // min (el auto-sync de Quipu). Se limpia una vez y se cambia la
    // unicidad a (organizacion_id, quipu_id) para que no vuelva a pasar --
    // la limpieza se repite en cada arranque por si el auto-sync ha creado
    // más duplicados entre deploy y deploy, hasta que todos los despachos
    // afectados queden sin ninguno.
    try {
      await client.query(`
        DELETE FROM facturacion_facturas
        WHERE quipu_id IS NOT NULL
          AND id NOT IN (
            SELECT DISTINCT ON (organizacion_id, quipu_id) id
            FROM facturacion_facturas
            WHERE quipu_id IS NOT NULL
            ORDER BY organizacion_id, quipu_id, created_at ASC
          )
      `);
      await client.query(`
        DELETE FROM facturacion_gastos
        WHERE quipu_id IS NOT NULL
          AND id NOT IN (
            SELECT DISTINCT ON (organizacion_id, quipu_id) id
            FROM facturacion_gastos
            WHERE quipu_id IS NOT NULL
            ORDER BY organizacion_id, quipu_id, created_at ASC
          )
      `);
    } catch (_e: any) {}
    try {
      await client.query(`DROP INDEX IF EXISTS ux_facturacion_facturas_quipu_id;`);
      await client.query(`
        CREATE UNIQUE INDEX IF NOT EXISTS ux_facturacion_facturas_org_quipu_id
        ON facturacion_facturas (organizacion_id, quipu_id)
        WHERE quipu_id IS NOT NULL
      `);
    } catch (_e: any) {}
    try {
      // facturacion_gastos nunca tuvo este índice -- el ON CONFLICT del
      // código apuntaba a una restricción que no existía, así que cada
      // intento de importar un gasto de Quipu fallaba en silencio (de ahí
      // que la tabla estuviera siempre vacía pese a sincronizar).
      await client.query(`
        CREATE UNIQUE INDEX IF NOT EXISTS ux_facturacion_gastos_org_quipu_id
        ON facturacion_gastos (organizacion_id, quipu_id)
        WHERE quipu_id IS NOT NULL
      `);
    } catch (_e: any) {}

    // ── Preferencias de usuario (tema de la interfaz, entre otras futuras) ──
    await client.query(`
      CREATE TABLE IF NOT EXISTS user_preferences (
        user_id            VARCHAR(150) PRIMARY KEY,
        theme              VARCHAR(20)  NOT NULL DEFAULT 'rojo',
        theme_custom_color VARCHAR(7),
        updated_at         TIMESTAMPTZ  NOT NULL DEFAULT NOW()
      );
    `);
    for (const col of [
      `ALTER TABLE user_preferences ADD COLUMN IF NOT EXISTS theme_custom_secondary VARCHAR(7)`,
      `ALTER TABLE user_preferences ADD COLUMN IF NOT EXISTS theme_custom_sidebar   VARCHAR(7)`,
    ]) {
      try { await client.query(col); } catch (_e: any) {}
    }

    // ── Feedback (👍/👎) sobre respuestas de Dominica ─────────────────────────
    await client.query(`
      CREATE TABLE IF NOT EXISTS vantia_message_feedback (
        id              UUID         PRIMARY KEY DEFAULT uuid_generate_v4(),
        user_id         VARCHAR(150) NOT NULL,
        module_id       VARCHAR(255) NOT NULL,
        message_index   INTEGER      NOT NULL,
        rating          VARCHAR(10)  NOT NULL CHECK (rating IN ('up','down')),
        message_excerpt TEXT,
        created_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW()
      );
    `);
    try {
      await client.query(`
        CREATE UNIQUE INDEX IF NOT EXISTS idx_vantia_feedback_unique
        ON vantia_message_feedback (user_id, module_id, message_index);
      `);
    } catch (_e: any) {}

    // ── Acciones sobre archivos que Dominica (el chat IA) propone pero NO
    // ejecuta sola -- borrar/renombrar/mover un documento de un expediente.
    // El tool-calling de Gemini solo puede crear una fila aquí ('pending');
    // la mutación real (Drive + BD) solo ocurre si el usuario la confirma
    // desde el botón de la tarjeta en el chat, contra confirmVantiaAction.
    await client.query(`
      CREATE TABLE IF NOT EXISTS vantia_pending_actions (
        id                UUID         PRIMARY KEY DEFAULT uuid_generate_v4(),
        organizacion_id   UUID         NOT NULL REFERENCES organizaciones(id) ON DELETE CASCADE,
        user_id           VARCHAR(150) NOT NULL,
        tipo              VARCHAR(20)  NOT NULL CHECK (tipo IN ('delete','rename','move')),
        file_id           UUID         NOT NULL,
        file_name         TEXT         NOT NULL,
        expediente_id     UUID         NOT NULL,
        expediente_label  TEXT,
        payload           JSONB        NOT NULL DEFAULT '{}'::jsonb,
        status            VARCHAR(20)  NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','confirmed','cancelled','expired')),
        created_at        TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
        resolved_at       TIMESTAMPTZ
      );
    `);
    try {
      await client.query(`CREATE INDEX IF NOT EXISTS idx_vantia_pending_actions_org_status ON vantia_pending_actions (organizacion_id, status)`);
    } catch (_e: any) {}
    // Amplía vantia_pending_actions a tipos que no son sobre un archivo
    // (cambiar la descripción de un expediente, crear una nota) -- file_id/
    // file_name dejan de ser obligatorios, y el CHECK de tipo se reescribe
    // para incluir los dos nuevos.
    try {
      await client.query(`ALTER TABLE vantia_pending_actions ALTER COLUMN file_id DROP NOT NULL`);
    } catch (_e: any) {}
    try {
      await client.query(`ALTER TABLE vantia_pending_actions ALTER COLUMN file_name DROP NOT NULL`);
    } catch (_e: any) {}
    try {
      await client.query(`ALTER TABLE vantia_pending_actions DROP CONSTRAINT IF EXISTS vantia_pending_actions_tipo_check`);
    } catch (_e: any) {}
    try {
      await client.query(`ALTER TABLE vantia_pending_actions ADD CONSTRAINT vantia_pending_actions_tipo_check CHECK (tipo IN ('delete','rename','move','update_expediente','create_note'))`);
    } catch (_e: any) {}

    // Uso diario de la API de Gemini -- Google no expone un endpoint de
    // "cuota restante" consultable con una API key normal, así que Dominica
    // lleva su propia cuenta (peticiones y tokens de hoy) para poder
    // enseñarla en el menú de propiedades del modelo. Una fila por día;
    // la API key es única para todo el despacho, no por organización.
    await client.query(`
      CREATE TABLE IF NOT EXISTS vantia_usage_daily (
        usage_date        DATE    PRIMARY KEY,
        requests          INTEGER NOT NULL DEFAULT 0,
        prompt_tokens     BIGINT  NOT NULL DEFAULT 0,
        completion_tokens BIGINT  NOT NULL DEFAULT 0,
        total_tokens      BIGINT  NOT NULL DEFAULT 0
      );
    `);

    // ── Chat: presencia real (conectado/ausente/desconectado) ──────
    // Antes el puntito verde de "conectado" era decorativo: en la lista de
    // DMs estaba cableado a "disponible" siempre (ni se leía el estado real),
    // y el estado manual (chat_miembros.status) se reseteaba a "disponible"
    // en cada recarga porque nunca se leía del servidor al entrar. Esta
    // tabla guarda un latido -- la pestaña manda "sigo aquí" cada pocos
    // segundos mientras está visible -- para poder calcular de verdad si
    // alguien está conectado ahora mismo, ausente (pestaña en segundo plano
    // un rato) o desconectado (sin latido desde hace bastante).
    await client.query(`
      CREATE TABLE IF NOT EXISTS chat_presence (
        user_id         VARCHAR(150) PRIMARY KEY,
        organizacion_id UUID         NOT NULL REFERENCES organizaciones(id) ON DELETE CASCADE,
        last_active_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
      );
    `);
    try {
      await client.query(`CREATE INDEX IF NOT EXISTS idx_chat_presence_org ON chat_presence (organizacion_id);`);
    } catch (_e: any) {}

    // ── Chat interno: aislamiento por organización ──────────────────
    // El chat (canales, DMs, mensajes...) se quedó fuera a propósito de la
    // Fase 1 de multi-organización -- era el único módulo todavía global,
    // compartido por todas las organizaciones del usuario a la vez. Se
    // añade organizacion_id a chat_canales (el resto de tablas de chat
    // cuelgan de canal_id, así que quedan aisladas transitivamente) con el
    // mismo patrón ya usado en entities/expedientes: columna nullable,
    // backfill a la organización sembrada, y SET NOT NULL.
    try {
      await client.query(`ALTER TABLE chat_canales ADD COLUMN IF NOT EXISTS organizacion_id UUID REFERENCES organizaciones(id);`);
      await client.query(`
        UPDATE chat_canales SET organizacion_id = (SELECT id FROM organizaciones ORDER BY created_at LIMIT 1)
        WHERE organizacion_id IS NULL
      `);
      await client.query(`ALTER TABLE chat_canales ALTER COLUMN organizacion_id SET NOT NULL;`);
    } catch (_e: any) {}
    try {
      await client.query(`CREATE INDEX IF NOT EXISTS idx_chat_canales_organizacion_id ON chat_canales (organizacion_id);`);
    } catch (_e: any) {}

    // ── Fusionar canales directos (DM) duplicados ──────────────────
    // getOrCreateDM tenía una condición de carrera (comprobar-si-existe +
    // crear no era atómico) que permitía crear dos canales 'directo' entre
    // las mismas dos personas si se pedían casi a la vez (doble clic, dos
    // pestañas...) -- se veían como contactos repetidos en "Mensajes
    // Directos". Ya está arreglado en el controlador (bloqueo consultivo),
    // pero esto limpia los duplicados que ya se llegaron a crear: por cada
    // pareja de usuarios CON LA MISMA ORGANIZACIÓN con más de un canal
    // directo, se queda el más antiguo, se mueven los mensajes de los demás
    // a ese, y se borran los sobrantes (sus miembros se van solos por el ON
    // DELETE CASCADE). Se agrupa también por organizacion_id a propósito:
    // dos personas SÍ pueden tener un DM en cada organización a la que
    // pertenezcan juntas -- eso ya no es un duplicado, es el diseño nuevo.
    // Idempotente: una vez fusionados, no vuelve a encontrar nada que hacer.
    try {
      await client.query(`
        DO $$
        DECLARE
          grp RECORD;
          keep_id UUID;
          dup_id UUID;
          i INT;
        BEGIN
          FOR grp IN
            SELECT org_pair, array_agg(canal_id ORDER BY created_at ASC) AS canal_ids
            FROM (
              SELECT c.id AS canal_id, c.created_at,
                     c.organizacion_id::text || ':' ||
                     (SELECT string_agg(m.user_id, ',' ORDER BY m.user_id) FROM chat_miembros m WHERE m.canal_id = c.id) AS org_pair,
                     (SELECT COUNT(*) FROM chat_miembros m WHERE m.canal_id = c.id) AS n_miembros
              FROM chat_canales c
              WHERE c.tipo = 'directo'
            ) t
            WHERE n_miembros = 2
            GROUP BY org_pair
            HAVING COUNT(*) > 1
          LOOP
            keep_id := grp.canal_ids[1];
            FOR i IN 2..array_length(grp.canal_ids, 1) LOOP
              dup_id := grp.canal_ids[i];
              UPDATE chat_mensajes SET canal_id = keep_id WHERE canal_id = dup_id;
              DELETE FROM chat_canales WHERE id = dup_id;
            END LOOP;
          END LOOP;
        END $$;
      `);
    } catch (_e: any) {}

    // ── Notificaciones push del navegador (Web Push) ────────────────
    // Una fila por dispositivo/navegador suscrito. `endpoint` identifica de
    // forma única la suscripción que da el navegador -- si el usuario se
    // suscribe otra vez desde el mismo dispositivo (p.ej. tras borrar datos),
    // se actualizan las claves en vez de duplicar la fila.
    await client.query(`
      CREATE TABLE IF NOT EXISTS push_subscriptions (
        id           UUID         PRIMARY KEY DEFAULT uuid_generate_v4(),
        user_id      VARCHAR(150) NOT NULL,
        endpoint     TEXT         NOT NULL UNIQUE,
        p256dh       TEXT         NOT NULL,
        auth         TEXT         NOT NULL,
        user_agent   VARCHAR(300),
        created_at   TIMESTAMPTZ  NOT NULL DEFAULT NOW()
      );
    `);
    try {
      await client.query(`CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user_id ON push_subscriptions (user_id);`);
    } catch (_e: any) {}

    // Marca de "ya avisado por push" para no reenviar el mismo aviso de plazo
    // en cada pasada del programador (se re-avisa una vez al día como mucho).
    try {
      await client.query(`ALTER TABLE client_tasks      ADD COLUMN IF NOT EXISTS plazo_push_sent_at TIMESTAMPTZ;`);
      await client.query(`ALTER TABLE exp_notificaciones ADD COLUMN IF NOT EXISTS push_sent_at       TIMESTAMPTZ;`);
    } catch (_e: any) {}

    // Botón "No volver a avisar" en el propio aviso push de un plazo: antes
    // la única forma de callarlo era completar la tarea. dismiss_token es un
    // valor aleatorio de un solo uso que viaja dentro del payload del push
    // (como enlace mágico, sin sesión) -- lo genera plazoPushScheduler al
    // enviar el aviso, y el endpoint público que llama el botón lo valida
    // antes de marcar dismissed=true.
    try {
      await client.query(`ALTER TABLE client_tasks      ADD COLUMN IF NOT EXISTS plazo_push_dismissed BOOLEAN NOT NULL DEFAULT false;`);
      await client.query(`ALTER TABLE client_tasks      ADD COLUMN IF NOT EXISTS plazo_push_dismiss_token VARCHAR(64);`);
      await client.query(`ALTER TABLE exp_notificaciones ADD COLUMN IF NOT EXISTS push_dismissed        BOOLEAN NOT NULL DEFAULT false;`);
      await client.query(`ALTER TABLE exp_notificaciones ADD COLUMN IF NOT EXISTS push_dismiss_token     VARCHAR(64);`);
    } catch (_e: any) {}

    // ── Fase 3 de multi-organización: Correo ──────────────────────
    // Correo se quedó fuera de las Fases 1 y 2: email_accounts y
    // email_oauth_profiles solo tenían user_id, así que la bandeja y (más
    // grave) el selector de "vincular a expediente" mezclaban organizaciones
    // sin darse cuenta -- un correo podía acabar vinculado a un expediente de
    // una organización que no era la suya. Igual que las fases anteriores:
    // columna nullable, backfill a la organización más antigua, SET NOT NULL.
    // A partir de aquí cada cuenta/perfil pertenece a una única organización
    // (la que estaba activa cuando se conectó) y todo lo que cuelga de ella
    // (mensajes, adjuntos) queda acotado a través de esa cuenta.
    for (const [table, col] of [
      ['email_accounts', 'organizacion_id'],
      ['email_oauth_profiles', 'organizacion_id'],
    ] as [string, string][]) {
      try {
        await client.query(`ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS ${col} UUID REFERENCES organizaciones(id);`);
        await client.query(`
          UPDATE ${table} SET ${col} = (SELECT id FROM organizaciones ORDER BY created_at ASC LIMIT 1)
          WHERE ${col} IS NULL
        `);
        await client.query(`ALTER TABLE ${table} ALTER COLUMN ${col} SET NOT NULL;`);
        await client.query(`CREATE INDEX IF NOT EXISTS idx_${table}_organizacion_id ON ${table} (${col});`);
      } catch (_e: any) {}
    }

    // ── WhatsApp -> Comunicación externa (multicanal) ────────────────
    // whatsapp_messages pasa a poder guardar mensajes de más de un canal
    // (de momento solo WhatsApp está realmente conectado; Instagram queda
    // preparado en el esquema para cuando haya cuenta de Instagram Business
    // y permiso de mensajería aprobado por Meta). channel por defecto
    // 'whatsapp' para todo lo existente -- cero impacto en los datos ya
    // guardados. external_contact_id es la identidad del contacto en
    // canales que no usan teléfono (usuario/PSID de Instagram, etc.);
    // en WhatsApp se sigue usando from_phone/to_phone como hasta ahora.
    try {
      await client.query(`ALTER TABLE whatsapp_messages ADD COLUMN IF NOT EXISTS channel VARCHAR(20) NOT NULL DEFAULT 'whatsapp';`);
      await client.query(`ALTER TABLE whatsapp_messages ADD COLUMN IF NOT EXISTS external_contact_id VARCHAR(200);`);
      await client.query(`CREATE INDEX IF NOT EXISTS idx_whatsapp_messages_channel ON whatsapp_messages (channel);`);
    } catch (_e: any) {}

    // ── Vistas "legibles" para mirar la BD a mano en Supabase ────────
    // organizacion_id es un UUID -- perfecto para el código, ilegible para
    // quien entra al editor de tablas de Supabase a mirar un dato suelto (no
    // hay forma de saber de un vistazo si "9d76ed9e-..." es el despacho A o
    // el B). Estas vistas son solo para eso: mismo contenido que la tabla
    // real + el nombre de la organización al lado, para que quien venga
    // detrás no tenga que ir a buscarlo a mano en la tabla organizaciones.
    // La app nunca las consulta -- solo existen para navegar por Supabase.
    try {
      await client.query(`
        CREATE OR REPLACE VIEW v_expedientes AS
        SELECT e.*, o.nombre AS organizacion_nombre
        FROM expedientes e
        JOIN organizaciones o ON o.id = e.organizacion_id;
      `);
      await client.query(`
        CREATE OR REPLACE VIEW v_entities AS
        SELECT en.*, o.nombre AS organizacion_nombre
        FROM entities en
        JOIN organizaciones o ON o.id = en.organizacion_id;
      `);
    } catch (_e: any) {}

    // VACUUM ANALYZE para mantener las estadísticas de consulta frescas
    try {
      await client.query(`ANALYZE entities;`);
      await client.query(`ANALYZE notes;`);
      await client.query(`ANALYZE client_files;`);
      await client.query(`ANALYZE activity_log;`);
      await client.query(`ANALYZE vantia_chat_history;`);
    } catch (_e: any) {}

    // ── chat_presence: clave primaria era solo user_id, no (user_id,
    // organizacion_id) -- un usuario en varias organizaciones solo podía
    // tener UNA fila de presencia en toda la tabla. Cada latido (ver
    // updateHeartbeat) hacía ON CONFLICT (user_id) DO UPDATE SET
    // organizacion_id = <la activa en ese momento>, así que en cuanto esa
    // persona cambiaba de organización (el selector "Seleccionar empresa"
    // del sidebar), su fila de presencia se "robaba" para la organización
    // nueva -- sus compañeros de la organización ORIGINAL dejaban de verla
    // en chat_presence del todo y la veían como "Desconectado" aunque
    // siguiera perfectamente conectada, solo que mirando otra organización
    // un momento. Esto era el bug de "el estado se queda mal" reportado.
    try {
      await client.query(`ALTER TABLE chat_presence DROP CONSTRAINT IF EXISTS chat_presence_pkey;`);
    } catch (_e: any) {}
    try {
      await client.query(`ALTER TABLE chat_presence ADD PRIMARY KEY (user_id, organizacion_id);`);
    } catch (_e: any) {}

    // ── Estados del chat por organización (09/10/2026) ──
    // El aviso manual ("En juicio"...) vivía en chat_miembros.status (una fila
    // por canal, sin organización: se perdía si no tenías canales y los demás
    // leían una fila cualquiera) y el estado personalizado solo en el
    // navegador de cada uno (nadie más lo veía). Ahora todo va aquí, por
    // (usuario, organización). last_seen_at = "tiene la app abierta" aunque
    // sea en segundo plano (last_active_at = pestaña visible).
    try {
      await client.query(`
        ALTER TABLE chat_presence
          ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMPTZ,
          ADD COLUMN IF NOT EXISTS estado VARCHAR(30),
          ADD COLUMN IF NOT EXISTS estado_texto VARCHAR(100),
          ADD COLUMN IF NOT EXISTS estado_emoji VARCHAR(16),
          ADD COLUMN IF NOT EXISTS estado_color VARCHAR(20),
          ADD COLUMN IF NOT EXISTS estado_hasta TIMESTAMPTZ;
      `);
      // Los avisos que ya había puestos se pasan una vez a su organización y
      // se vacían en chat_miembros (si no, volverían tras quitarlos).
      await client.query(`
        INSERT INTO chat_presence (user_id, organizacion_id, last_active_at, last_seen_at, estado)
        SELECT DISTINCT ON (m.user_id, c.organizacion_id) m.user_id, c.organizacion_id, NOW() - INTERVAL '1 day', NOW() - INTERVAL '1 day', m.status
          FROM chat_miembros m JOIN chat_canales c ON c.id = m.canal_id
         WHERE m.status IN ('ocupado', 'no_molestar', 'en_juicio', 'en_reunion')
        ON CONFLICT (user_id, organizacion_id) DO UPDATE SET estado = COALESCE(chat_presence.estado, EXCLUDED.estado);
      `);
      await client.query(`UPDATE chat_miembros SET status = NULL WHERE status IS NOT NULL;`);
    } catch (_e: any) {}
    // Foto de cada grupo/canal (subida por /api/chat/uploads/image).
    try {
      await client.query(`ALTER TABLE chat_canales ADD COLUMN IF NOT EXISTS foto_url TEXT;`);
    } catch (_e: any) {}

    // ── Avisos (13/10/2026): preferencias por persona (qué tipos quiere y
    // horario de silencio) y avisos de la campana ya descartados, para que
    // descartar en un equipo valga en todos. Ver utils/avisoPreferencias.ts.
    try {
      await client.query(`
        CREATE TABLE IF NOT EXISTS aviso_preferencias (
          user_id      VARCHAR(150) PRIMARY KEY,
          prefs        JSONB        NOT NULL DEFAULT '{}'::jsonb,
          descartados  JSONB        NOT NULL DEFAULT '[]'::jsonb,
          updated_at   TIMESTAMPTZ  NOT NULL DEFAULT NOW()
        );
      `);
    } catch (_e: any) {}
    // ── Ajustes (14/10/2026) ──
    // Preferencias personales nuevas (modo oscuro, página de inicio, primer día
    // de la semana, atajos, cargo, teléfono) en un JSON aparte del tema.
    try {
      await client.query(`ALTER TABLE user_preferences ADD COLUMN IF NOT EXISTS extras JSONB NOT NULL DEFAULT '{}'::jsonb;`);
    } catch (_e: any) {}
    // Sin tema personalizado (15/10/2026): quien lo tenía pasa a Rojo y Negro.
    try {
      await client.query(`UPDATE user_preferences SET theme = 'rojo', theme_custom_color = NULL, theme_custom_secondary = NULL, theme_custom_sidebar = NULL WHERE theme = 'custom';`);
    } catch (_e: any) {}
    // Cuántos meses se guarda la trazabilidad de la organización (NULL = sin límite).
    try {
      await client.query(`ALTER TABLE organizaciones ADD COLUMN IF NOT EXISTS trazabilidad_retencion_meses INTEGER;`);
    } catch (_e: any) {}

    // ── Trazabilidad: action_type era VARCHAR(60) y entity_name VARCHAR(300);
    // cualquier registro más largo ("Correo enviado: <asunto largo>"...) fallaba
    // y se perdía en silencio (14/10/2026). varchar → text no reescribe la tabla.
    try {
      await client.query(`ALTER TABLE activity_log ALTER COLUMN action_type TYPE TEXT;`);
      await client.query(`ALTER TABLE activity_log ALTER COLUMN entity_name TYPE TEXT;`);
    } catch (_e: any) {}

    // ── Trazabilidad (14/10/2026): acceso completo temporal para soporte ──
    // Soporte ve por defecto la trazabilidad "técnica" (sesiones y tipos de
    // acción, sin datos de clientes). El propietario o un administrador puede
    // darle acceso completo durante unas horas; queda registrado aquí.
    try {
      await client.query(`
        CREATE TABLE IF NOT EXISTS trazabilidad_accesos (
          id               UUID         PRIMARY KEY DEFAULT uuid_generate_v4(),
          organizacion_id  UUID         NOT NULL REFERENCES organizaciones(id) ON DELETE CASCADE,
          user_id          VARCHAR(150) NOT NULL,
          concedido_por    VARCHAR(150) NOT NULL,
          hasta            TIMESTAMPTZ  NOT NULL,
          revocado_at      TIMESTAMPTZ,
          created_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW()
        );
      `);
      await client.query(`CREATE INDEX IF NOT EXISTS idx_trazabilidad_accesos_org_user ON trazabilidad_accesos (organizacion_id, user_id);`);
    } catch (_e: any) {}

    // Plantillas Word (15/10/2026): valores escritos a mano para campos que
    // Dominica no guarda (WIZINK_*, CLÁUSULAS_*... de MN Program). Con
    // expediente_id NULL valen para todo el despacho (los de Empresa).
    try {
      await client.query(`
        CREATE TABLE IF NOT EXISTS plantillas_valores (
          id               BIGSERIAL    PRIMARY KEY,
          organizacion_id  UUID         NOT NULL REFERENCES organizaciones(id) ON DELETE CASCADE,
          expediente_id    UUID         REFERENCES expedientes(id) ON DELETE CASCADE,
          clave            VARCHAR(120) NOT NULL,
          valor            TEXT         NOT NULL,
          updated_by       VARCHAR(150),
          updated_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW()
        );
      `);
      await client.query(`CREATE UNIQUE INDEX IF NOT EXISTS idx_plantillas_valores_unico ON plantillas_valores (organizacion_id, (COALESCE(expediente_id, '00000000-0000-0000-0000-000000000000'::uuid)), clave);`);
    } catch (e: any) { console.error('[migrations] plantillas_valores:', e?.message); }

    // Variables de documentos (25/11/2026): cómo rellena el despacho cada
    // variable de sus plantillas. Una fila solo si se aparta de lo normal:
    // desactivada, con valor fijo, o creada por el despacho (propia).
    try {
      await client.query(`
        CREATE TABLE IF NOT EXISTS plantillas_variables (
          id               BIGSERIAL    PRIMARY KEY,
          organizacion_id  UUID         NOT NULL REFERENCES organizaciones(id) ON DELETE CASCADE,
          clave            VARCHAR(120) NOT NULL,
          nombre           VARCHAR(150) NOT NULL,
          etiqueta         VARCHAR(150),
          propia           BOOLEAN      NOT NULL DEFAULT FALSE,
          activa           BOOLEAN      NOT NULL DEFAULT TRUE,
          modo             VARCHAR(20)  NOT NULL DEFAULT 'auto',
          valor            TEXT,
          updated_by       VARCHAR(150),
          created_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
          updated_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
          UNIQUE (organizacion_id, clave)
        );
      `);
    } catch (e: any) { console.error('[migrations] plantillas_variables:', e?.message); }
    // Tipo de campo, opciones y valor por defecto de las variables propias (26/11/2026).
    try {
      await client.query(`ALTER TABLE plantillas_variables ADD COLUMN IF NOT EXISTS formato JSONB`);
    } catch (e: any) { console.error('[migrations] plantillas_variables.formato:', e?.message); }

    // Etiquetas de Dominica para el correo (27/11/2026): iguales para Gmail e IMAP,
    // de cada persona en cada organización (controllers/correoEtiquetasController.ts).
    try {
      await client.query(`
        CREATE TABLE IF NOT EXISTS correo_etiquetas (
          id              UUID         PRIMARY KEY DEFAULT uuid_generate_v4(),
          organizacion_id UUID         NOT NULL REFERENCES organizaciones(id) ON DELETE CASCADE,
          user_id         VARCHAR(150) NOT NULL,
          nombre          VARCHAR(60)  NOT NULL,
          color           VARCHAR(7)   NOT NULL DEFAULT '#3b82f6',
          created_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW()
        )`);
      await client.query(`CREATE UNIQUE INDEX IF NOT EXISTS uq_correo_etiquetas_nombre ON correo_etiquetas (organizacion_id, user_id, (lower(nombre)))`);
      await client.query(`
        CREATE TABLE IF NOT EXISTS correo_etiquetas_emails (
          etiqueta_id UUID        NOT NULL REFERENCES correo_etiquetas(id) ON DELETE CASCADE,
          email_id    UUID        NOT NULL REFERENCES emails(id) ON DELETE CASCADE,
          created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          PRIMARY KEY (etiqueta_id, email_id)
        )`);
      await client.query(`CREATE INDEX IF NOT EXISTS idx_correo_etiquetas_emails_email ON correo_etiquetas_emails (email_id)`);
    } catch (e: any) { console.error('[migrations] correo_etiquetas:', e?.message); }

    // Variables de una sola plantilla (25/11/2026): "en esta plantilla, esta
    // variable va desactivada / con este valor / activa aunque en general no".
    // plantilla = la misma referencia que usa el relleno ("nube:<id>" o la ruta).
    try {
      await client.query(`
        CREATE TABLE IF NOT EXISTS plantillas_variables_plantilla (
          id               BIGSERIAL    PRIMARY KEY,
          organizacion_id  UUID         NOT NULL REFERENCES organizaciones(id) ON DELETE CASCADE,
          plantilla        VARCHAR(500) NOT NULL,
          clave            VARCHAR(120) NOT NULL,
          nombre           VARCHAR(150) NOT NULL,
          estado           VARCHAR(10)  NOT NULL,
          valor            TEXT,
          updated_by       VARCHAR(150),
          updated_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
          UNIQUE (organizacion_id, plantilla, clave)
        );
      `);
    } catch (e: any) { console.error('[migrations] plantillas_variables_plantilla:', e?.message); }

    // Documentos base de cada expediente (15/10/2026): LOPD, toma de requisitos y
    // hoja de encargo, generados al crear/abrir el expediente si la organización
    // tiene activada la automatización (ver services/docsBaseExpediente).
    try {
      await client.query(`ALTER TABLE organizaciones ADD COLUMN IF NOT EXISTS docs_base_config JSONB NOT NULL DEFAULT '{}'::jsonb`);
      // Carpeta de plantillas del despacho en su nube (ver services/plantillasNube).
      await client.query(`ALTER TABLE organizaciones ADD COLUMN IF NOT EXISTS plantillas_config JSONB NOT NULL DEFAULT '{}'::jsonb`);
      // Permisos que dio Google al conectar Drive (lectura completa para elegir carpeta de plantillas).
      await client.query(`ALTER TABLE organizaciones ADD COLUMN IF NOT EXISTS google_drive_scopes TEXT`);
      // Contacto del despacho (Mi Despacho): sale en las plantillas («Empresa_Teléfono»...).
      await client.query(`ALTER TABLE organizaciones ADD COLUMN IF NOT EXISTS telefono TEXT`);
      await client.query(`ALTER TABLE organizaciones ADD COLUMN IF NOT EXISTS email_contacto TEXT`);
      await client.query(`ALTER TABLE organizaciones ADD COLUMN IF NOT EXISTS web TEXT`);
      // Ficha del cliente: datos bancarios / mandato SEPA y referencia (salen en las plantillas).
      for (const col of ['iban', 'bic', 'mandato_numero', 'referencia_cliente']) {
        await client.query(`ALTER TABLE entities ADD COLUMN IF NOT EXISTS ${col} TEXT`);
      }
      // Texto "AAAA-MM-DD" (no DATE): así la zona horaria nunca mueve el día.
      await client.query(`ALTER TABLE entities ADD COLUMN IF NOT EXISTS mandato_fecha TEXT`);
      await client.query(`
        CREATE TABLE IF NOT EXISTS expediente_docs_base (
          id               BIGSERIAL    PRIMARY KEY,
          organizacion_id  UUID         NOT NULL REFERENCES organizaciones(id) ON DELETE CASCADE,
          expediente_id    UUID         NOT NULL REFERENCES expedientes(id) ON DELETE CASCADE,
          tipo             VARCHAR(30)  NOT NULL,
          estado           VARCHAR(20)  NOT NULL DEFAULT 'generando',
          plantilla        TEXT,
          file_id          UUID         REFERENCES client_files(id) ON DELETE SET NULL,
          pendientes       INTEGER,
          error            TEXT,
          generado_at      TIMESTAMPTZ,
          generado_por     VARCHAR(150),
          updated_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
          UNIQUE (expediente_id, tipo)
        );
      `);
    } catch (e: any) { console.error('[migrations] expediente_docs_base:', e?.message); }

    // Errores de la app en el navegador (16/10/2026): ver erroresClienteController.
    try {
      await client.query(`
        CREATE TABLE IF NOT EXISTS errores_cliente (
          id               BIGSERIAL    PRIMARY KEY,
          organizacion_id  UUID         REFERENCES organizaciones(id) ON DELETE CASCADE,
          user_id          VARCHAR(150) NOT NULL,
          tipo             VARCHAR(30)  NOT NULL DEFAULT 'pantalla',
          mensaje          TEXT         NOT NULL,
          stack            TEXT,
          component_stack  TEXT,
          ruta             TEXT,
          version          VARCHAR(80),
          user_agent       TEXT,
          created_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW()
        );
      `);
      await client.query(`CREATE INDEX IF NOT EXISTS idx_errores_cliente_org_fecha ON errores_cliente (organizacion_id, created_at DESC);`);
    } catch (e: any) { console.error('[migrations] errores_cliente:', e?.message); }

    // Plazos: en qué "fase" se avisó por última vez (pronto / mañana / hoy /
    // vencida) y cuántas veces ya vencida -- antes se repetía cada ~20 h para
    // siempre (también de madrugada).
    try {
      await client.query(`ALTER TABLE client_tasks ADD COLUMN IF NOT EXISTS plazo_push_fase VARCHAR(20);`);
      await client.query(`ALTER TABLE client_tasks ADD COLUMN IF NOT EXISTS plazo_push_vencida_n INTEGER NOT NULL DEFAULT 0;`);
      await client.query(`ALTER TABLE exp_notificaciones ADD COLUMN IF NOT EXISTS push_fase VARCHAR(20);`);
      await client.query(`ALTER TABLE exp_notificaciones ADD COLUMN IF NOT EXISTS push_vencida_n INTEGER NOT NULL DEFAULT 0;`);
    } catch (_e: any) {}

    // ── Correo de bienvenida al cliente: asunto/cuerpo personalizables ──
    // Antes el texto estaba fijo en el código (sendClientWelcomeEmail). Si
    // están vacías (NULL), se usa el texto por defecto -- no hace falta que
    // el propietario configure nada para que siga funcionando como hasta
    // ahora.
    try {
      await client.query(`ALTER TABLE organizaciones ADD COLUMN IF NOT EXISTS client_welcome_email_subject TEXT;`);
    } catch (_e: any) {}
    try {
      await client.query(`ALTER TABLE organizaciones ADD COLUMN IF NOT EXISTS client_welcome_email_body TEXT;`);
    } catch (_e: any) {}
    // Firma opcional que se añade al final del correo de bienvenida (nombre
    // del despacho, cargo, teléfono...). Independiente del cuerpo para que
    // no haya que repetirla si se cambia el mensaje.
    try {
      await client.query(`ALTER TABLE organizaciones ADD COLUMN IF NOT EXISTS client_welcome_email_signature TEXT;`);
    } catch (_e: any) {}

    // ── Gmail: refresh token para no depender del token corto del navegador ──
    // Hasta ahora email_oauth_profiles solo guardaba el access_token (dura
    // ~1h) sin forma de renovarlo por su cuenta -- el perfil "con enlace" se
    // quedaba muerto en silencio en cuanto pasaba esa hora sin que el
    // navegador volviera a hacer una llamada en vivo a Gmail. Con un refresh
    // token de verdad (flujo de código de autorización, access_type=offline)
    // el backend puede renovar el acceso solo, indefinidamente.
    try {
      await client.query(`ALTER TABLE email_oauth_profiles ADD COLUMN IF NOT EXISTS refresh_token_enc TEXT;`);
    } catch (_e: any) {}

    // ── Google Drive: documentos de expedientes ─────────────────────────
    // El disco del contenedor de Railway es efímero (se borra en cada
    // despliegue) -- los documentos de expedientes se movieron a Google
    // Drive para que sobrevivan a los despliegues. Conexión por
    // organización (igual que Gmail: refresh token real, access_type=
    // offline), una carpeta raíz del despacho, y una carpeta por
    // expediente dentro de ella.
    try {
      await client.query(`ALTER TABLE organizaciones ADD COLUMN IF NOT EXISTS google_drive_access_token_enc TEXT;`);
    } catch (_e: any) {}
    try {
      await client.query(`ALTER TABLE organizaciones ADD COLUMN IF NOT EXISTS google_drive_refresh_token_enc TEXT;`);
    } catch (_e: any) {}
    try {
      await client.query(`ALTER TABLE organizaciones ADD COLUMN IF NOT EXISTS google_drive_token_expiry TIMESTAMPTZ;`);
    } catch (_e: any) {}
    try {
      await client.query(`ALTER TABLE organizaciones ADD COLUMN IF NOT EXISTS google_drive_root_folder_id TEXT;`);
    } catch (_e: any) {}
    // Estructura: <Despacho> / Expedientes / <expediente> / adjuntos.
    try {
      await client.query(`ALTER TABLE organizaciones ADD COLUMN IF NOT EXISTS google_drive_expedientes_folder_id TEXT;`);
    } catch (_e: any) {}
    try {
      await client.query(`ALTER TABLE organizaciones ADD COLUMN IF NOT EXISTS google_drive_email TEXT;`);
    } catch (_e: any) {}
    // Diagnóstico: guarda el último error real al subir/crear carpetas en
    // Drive, para poder verlo con una consulta directa a la BD sin depender
    // de los logs de Railway.
    try {
      await client.query(`ALTER TABLE organizaciones ADD COLUMN IF NOT EXISTS google_drive_last_error TEXT;`);
    } catch (_e: any) {}
    try {
      await client.query(`ALTER TABLE organizaciones ADD COLUMN IF NOT EXISTS google_drive_last_error_at TIMESTAMPTZ;`);
    } catch (_e: any) {}
    // Quien registro el ultimo error (sync = sondeo de cambios, op = subida/edicion): el sondeo,
    // que corre cada pocos segundos, solo puede borrar SUS errores, no los de una subida fallida.
    try {
      await client.query(`ALTER TABLE organizaciones ADD COLUMN IF NOT EXISTS google_drive_last_error_source TEXT;`);
    } catch (_e: any) {}
    // Cursor de la Google Drive Changes API -- permite detectar cambios
    // hechos DIRECTAMENTE en Drive (renombrar, borrar/mover a papelera) y
    // reflejarlos en Dominica mediante un sondeo periódico (ver
    // utils/googleDriveSync.ts), en vez de solo Dominica -> Drive.
    try {
      await client.query(`ALTER TABLE organizaciones ADD COLUMN IF NOT EXISTS google_drive_changes_page_token TEXT;`);
    } catch (_e: any) {}
    // ── Dropbox: fase 1, solo vinculación (conectar/desconectar) -- todavía
    // no se usa para guardar documentos de expedientes. Mismo patrón que
    // Drive: refresh_token cifrado, access_token cacheado con su caducidad.
    for (const col of [
      `ALTER TABLE organizaciones ADD COLUMN IF NOT EXISTS dropbox_access_token_enc TEXT;`,
      `ALTER TABLE organizaciones ADD COLUMN IF NOT EXISTS dropbox_refresh_token_enc TEXT;`,
      `ALTER TABLE organizaciones ADD COLUMN IF NOT EXISTS dropbox_token_expiry TIMESTAMPTZ;`,
      `ALTER TABLE organizaciones ADD COLUMN IF NOT EXISTS dropbox_email TEXT;`,
      `ALTER TABLE organizaciones ADD COLUMN IF NOT EXISTS dropbox_account_id TEXT;`,
      `ALTER TABLE organizaciones ADD COLUMN IF NOT EXISTS dropbox_last_error TEXT;`,
      `ALTER TABLE organizaciones ADD COLUMN IF NOT EXISTS dropbox_last_error_at TIMESTAMPTZ;`,
    ]) {
      try { await client.query(col); } catch (_e: any) {}
    }
    // ── Dropbox: fase 2, guardar documentos de expedientes ahí ──────────────
    // El scope de la app en Dropbox es "App folder": todos los paths que se
    // usan aquí son relativos a esa carpeta propia dentro del Dropbox del
    // usuario (no hace falta una carpeta raíz "Dominica - <org>" como en Drive,
    // Dropbox ya aísla la app en su propia carpeta).
    try {
      await client.query(`ALTER TABLE expedientes ADD COLUMN IF NOT EXISTS dropbox_folder_path TEXT;`);
    } catch (_e: any) {}
    try {
      await client.query(`ALTER TABLE client_files ADD COLUMN IF NOT EXISTS dropbox_file_id TEXT;`);
    } catch (_e: any) {}
    // Elegir dónde se guarda cada documento nuevo de expediente: 'auto' usa
    // siempre la misma nube (document_storage_default_provider) sin
    // preguntar; 'ask' le pide al usuario que elija en cada subida entre
    // Drive/Dropbox/OneDrive (OneDrive solo estará disponible cuando esté
    // conectada de verdad).
    try {
      await client.query(`ALTER TABLE organizaciones ADD COLUMN IF NOT EXISTS document_storage_mode TEXT NOT NULL DEFAULT 'auto';`);
    } catch (_e: any) {}
    try {
      await client.query(`ALTER TABLE organizaciones ADD COLUMN IF NOT EXISTS document_storage_default_provider TEXT NOT NULL DEFAULT 'drive';`);
    } catch (_e: any) {}
    try {
      await client.query(`ALTER TABLE expedientes ADD COLUMN IF NOT EXISTS google_drive_folder_id TEXT;`);
    } catch (_e: any) {}
    // client_files: de qué proveedor viene cada archivo -- 'local' (disco,
    // el comportamiento de siempre, para no romper nada de lo ya existente)
    // o 'drive' (Google Drive, nuevo). drive_file_id solo se rellena para
    // los que sí están en Drive.
    try {
      await client.query(`ALTER TABLE client_files ADD COLUMN IF NOT EXISTS storage_provider TEXT NOT NULL DEFAULT 'local';`);
    } catch (_e: any) {}
    try {
      await client.query(`ALTER TABLE client_files ADD COLUMN IF NOT EXISTS drive_file_id TEXT;`);
    } catch (_e: any) {}

    // ── Historial de Dominica (chat IA): registra CADA herramienta que la IA
    // ejecuta -- tanto las de solo lectura (buscar_clientes, listar_...) como
    // las que solo proponen una acción (preparar_...). Antes solo quedaba
    // rastro en activity_log, y solo para las acciones YA confirmadas por el
    // usuario -- no había forma de ver qué había consultado o propuesto la IA.
    // pending_action_id enlaza con vantia_pending_actions para las que son
    // una propuesta, así el historial puede mostrar si acabó confirmándose.
    await client.query(`
      CREATE TABLE IF NOT EXISTS vantia_tool_log (
        id                 UUID         PRIMARY KEY DEFAULT uuid_generate_v4(),
        organizacion_id    UUID         NOT NULL REFERENCES organizaciones(id) ON DELETE CASCADE,
        user_id            VARCHAR(150) NOT NULL,
        tool_name          VARCHAR(80)  NOT NULL,
        kind               VARCHAR(10)  NOT NULL DEFAULT 'read' CHECK (kind IN ('read','write')),
        args               JSONB,
        summary            TEXT,
        ok                 BOOLEAN      NOT NULL DEFAULT true,
        pending_action_id  UUID         REFERENCES vantia_pending_actions(id) ON DELETE SET NULL,
        created_at         TIMESTAMPTZ  NOT NULL DEFAULT NOW()
      );
    `);
    for (const idx of [
      `CREATE INDEX IF NOT EXISTS idx_vantia_tool_log_org_created  ON vantia_tool_log (organizacion_id, created_at DESC)`,
      `CREATE INDEX IF NOT EXISTS idx_vantia_tool_log_user_created ON vantia_tool_log (user_id, created_at DESC)`,
    ]) {
      try { await client.query(idx); } catch (_e: any) {}
    }

    // Amplía los tipos de acción que Dominica puede proponer: crear/completar/
    // borrar una tarea, crear una cita de agenda. create_note ya admitía
    // cliente_id; ahora su payload puede llevar target_type:'expediente' para
    // crear la nota sobre un expediente en vez de un cliente (la tabla notes
    // ya admite ambos desde antes).
    try {
      await client.query(`ALTER TABLE vantia_pending_actions DROP CONSTRAINT IF EXISTS vantia_pending_actions_tipo_check`);
    } catch (_e: any) {}
    try {
      await client.query(`ALTER TABLE vantia_pending_actions ADD CONSTRAINT vantia_pending_actions_tipo_check CHECK (tipo IN ('delete','rename','move','update_expediente','create_note','create_task','update_task','delete_task','create_event'))`);
    } catch (_e: any) {}
    // update_task/delete_task/create_event no siempre tienen un expediente de
    // verdad detrás (una tarea o cita puede ir suelta, solo del usuario) --
    // antes esta columna era NOT NULL porque todo lo que existía hasta ahora
    // (archivos, descripción de expediente, nota de cliente) siempre tenía
    // algún id que guardar aquí.
    try {
      await client.query(`ALTER TABLE vantia_pending_actions ALTER COLUMN expediente_id DROP NOT NULL`);
    } catch (_e: any) {}

    // ── Archivos del chat interno guardados en la base de datos, no en disco ──
    // El disco de Railway es efímero: cada redeploy/reinicio lo borra, y las
    // imágenes/archivos que la gente sube al chat vivían solo ahí (a
    // diferencia de los documentos de expediente, que ya pueden ir a Google
    // Drive/Dropbox). Resultado real: documentos adjuntos en el chat que
    // dejaban de abrir de un día para otro ("Cannot GET /uploads/chat/...").
    // Al guardar el propio contenido en Postgres (que si es persistente),
    // sobrevive a cualquier reinicio del backend.
    await client.query(`
      CREATE TABLE IF NOT EXISTS chat_uploads (
        filename       TEXT        PRIMARY KEY,
        kind           VARCHAR(10) NOT NULL CHECK (kind IN ('image','file')),
        original_name  TEXT,
        mimetype       TEXT,
        size_bytes     INTEGER,
        data           BYTEA       NOT NULL,
        created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    // ── Correo: acelerar bandejas UNREAD/STARRED y la búsqueda ──────
    // Las carpetas especiales (no leídos, destacados) y la búsqueda por texto
    // libre filtran siempre por cuenta/perfil + is_read/is_starred, pero solo
    // había índices sueltos de una columna (idx_emails_is_read/is_starred) --
    // valen poco cuando además hay que ordenar por sent_at, y ninguno cubre
    // la combinación real de la consulta (cuenta + estado + orden). La
    // búsqueda (ILIKE '%texto%') tampoco podía usar los índices normales, así
    // que con muchos correos degenera en un escaneo completo.
    for (const idx of [
      `CREATE INDEX IF NOT EXISTS idx_emails_account_starred ON emails (account_id, is_starred, sent_at DESC)`,
      `CREATE INDEX IF NOT EXISTS idx_emails_account_unread  ON emails (account_id, is_read, sent_at DESC)`,
      `CREATE INDEX IF NOT EXISTS idx_emails_gmail_starred   ON emails (gmail_profile_id, is_starred, sent_at DESC) WHERE gmail_profile_id IS NOT NULL`,
      `CREATE INDEX IF NOT EXISTS idx_emails_gmail_unread    ON emails (gmail_profile_id, is_read, sent_at DESC) WHERE gmail_profile_id IS NOT NULL`,
    ]) {
      try { await client.query(idx); } catch (_e: any) {}
    }
    try {
      await client.query(`CREATE EXTENSION IF NOT EXISTS pg_trgm;`);
      for (const idx of [
        `CREATE INDEX IF NOT EXISTS idx_emails_subject_trgm    ON emails USING gin (subject gin_trgm_ops)`,
        `CREATE INDEX IF NOT EXISTS idx_emails_from_email_trgm ON emails USING gin (from_email gin_trgm_ops)`,
        `CREATE INDEX IF NOT EXISTS idx_emails_from_name_trgm  ON emails USING gin (from_name gin_trgm_ops)`,
        `CREATE INDEX IF NOT EXISTS idx_emails_snippet_trgm    ON emails USING gin (snippet gin_trgm_ops)`,
      ]) {
        try { await client.query(idx); } catch (_e: any) {}
      }
    } catch (_e: any) {}

    // ── Fotos de DNI y logos de organización guardados en la base de datos ──
    // Mismo motivo que chat_uploads: el disco de Railway es efímero. Estos
    // dos eran los dos casos que quedaban sin ninguna copia -- un logo
    // perdido es solo feo, pero un DNI perdido es un documento de identidad
    // de un cliente real que desaparece sin avisar en el próximo redeploy.
    await client.query(`
      CREATE TABLE IF NOT EXISTS misc_uploads (
        filename       TEXT        PRIMARY KEY,
        kind           VARCHAR(20) NOT NULL CHECK (kind IN ('dni','org_logo')),
        original_name  TEXT,
        mimetype       TEXT,
        size_bytes     INTEGER,
        data           BYTEA       NOT NULL,
        created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    // ── Centro de soporte: tickets por organización ─────────────────
    // Cada organización tiene su propio correo de soporte (soporte_email) al
    // que llegan los tickets nuevos y las respuestas de quien lo abrió --
    // editable desde Centro de soporte → Configuración. Se precargan los dos
    // despachos conocidos solo si todavía no tienen ninguno configurado, así
    // un cambio hecho después desde la app nunca se pisa en un redeploy.
    try {
      await client.query(`ALTER TABLE organizaciones ADD COLUMN IF NOT EXISTS soporte_email TEXT;`);
      await client.query(`
        UPDATE organizaciones SET soporte_email = 'informatico@avalentia.com'
        WHERE soporte_email IS NULL AND nombre ILIKE '%avalentia%'
      `);
      await client.query(`
        UPDATE organizaciones SET soporte_email = 'informatico1@animalegis.es'
        WHERE soporte_email IS NULL AND nombre ILIKE '%anima%legis%'
      `);
    } catch (_e: any) {}

    await client.query(`
      CREATE TABLE IF NOT EXISTS soporte_tickets (
        id               UUID         PRIMARY KEY DEFAULT uuid_generate_v4(),
        organizacion_id  UUID         NOT NULL REFERENCES organizaciones(id) ON DELETE CASCADE,
        numero           INTEGER      NOT NULL,
        asunto           VARCHAR(200) NOT NULL,
        descripcion      TEXT         NOT NULL,
        categoria        VARCHAR(20)  NOT NULL DEFAULT 'incidencia'
                         CHECK (categoria IN ('incidencia','consulta','peticion','otro')),
        prioridad        VARCHAR(20)  NOT NULL DEFAULT 'media'
                         CHECK (prioridad IN ('baja','media','alta','urgente')),
        estado           VARCHAR(20)  NOT NULL DEFAULT 'abierto'
                         CHECK (estado IN ('abierto','en_progreso','esperando','resuelto','cerrado')),
        created_by       VARCHAR(150) NOT NULL,
        created_by_name  TEXT,
        created_by_email TEXT,
        enviado_a        TEXT,
        email_error      TEXT,
        created_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
        updated_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW()
      );
    `);
    try {
      await client.query(`CREATE UNIQUE INDEX IF NOT EXISTS idx_soporte_tickets_org_numero ON soporte_tickets (organizacion_id, numero);`);
      await client.query(`CREATE INDEX IF NOT EXISTS idx_soporte_tickets_org_estado ON soporte_tickets (organizacion_id, estado, updated_at DESC);`);
    } catch (_e: any) {}
    // Datos extra para que el informático tenga el contexto completo en el
    // correo: cuándo ocurrió de verdad la incidencia (no siempre coincide con
    // cuándo se abre el ticket), en qué módulo, y desde qué navegador/equipo.
    for (const [col, def] of [
      ['fecha_incidencia', `TIMESTAMPTZ`],
      ['modulo',           `VARCHAR(40)`],
      ['created_by_rol',   `VARCHAR(20)`],
      ['user_agent',       `TEXT`],
      // Retención: los tickets cerrados se borran a los 15 días de cerrarse,
      // siempre después de haber avisado por correo (con el CSV adjunto) --
      // ver services/soporteRetencion.ts.
      ['cerrado_at',       `TIMESTAMPTZ`],
      ['aviso_borrado_at', `TIMESTAMPTZ`],
      // Campana de notificaciones del ERP: hay aviso para quien abrió el
      // ticket si soporte lo ha actualizado (respuesta o cambio de estado)
      // después de la última vez que él lo abrió.
      ['soporte_actualizado_at', `TIMESTAMPTZ`],
      ['soporte_resumen',        `TEXT`],
      ['creador_visto_at',       `TIMESTAMPTZ`],
      // Lo mismo en sentido contrario, para los informáticos (rol soporte):
      // ticket nuevo o respuesta de quien lo abrió que soporte aún no ha
      // abierto. Compartido entre todos los de soporte de la organización.
      ['usuario_actualizado_at', `TIMESTAMPTZ`],
      ['usuario_resumen',        `TEXT`],
      ['soporte_visto_at',       `TIMESTAMPTZ`],
    ] as [string, string][]) {
      try {
        await client.query(`ALTER TABLE soporte_tickets ADD COLUMN IF NOT EXISTS ${col} ${def};`);
      } catch (_e: any) {}
    }
    try {
      await client.query(`
        UPDATE soporte_tickets SET cerrado_at = updated_at
        WHERE estado = 'cerrado' AND cerrado_at IS NULL
      `);
      await client.query(`CREATE INDEX IF NOT EXISTS idx_soporte_tickets_cerrado_at ON soporte_tickets (cerrado_at) WHERE estado = 'cerrado';`);
      await client.query(`CREATE INDEX IF NOT EXISTS idx_soporte_tickets_creador_novedades ON soporte_tickets (created_by, soporte_actualizado_at DESC) WHERE soporte_actualizado_at IS NOT NULL;`);
      await client.query(`CREATE INDEX IF NOT EXISTS idx_soporte_tickets_soporte_novedades ON soporte_tickets (organizacion_id, usuario_actualizado_at DESC) WHERE usuario_actualizado_at IS NOT NULL;`);
    } catch (_e: any) {}

    // Recuento mensual de tickets cerrados que ya se han borrado -- al borrar
    // un ticket por retención se suma aquí (mes de cierre, hora de Madrid),
    // así las estadísticas mensuales no pierden nada aunque el ticket ya no
    // exista. Las estadísticas = esta tabla + los cerrados que aún siguen vivos.
    await client.query(`
      CREATE TABLE IF NOT EXISTS soporte_cierres_mensuales (
        organizacion_id       UUID        NOT NULL REFERENCES organizaciones(id) ON DELETE CASCADE,
        mes                   DATE        NOT NULL,
        categoria             VARCHAR(20) NOT NULL,
        total                 INTEGER     NOT NULL DEFAULT 0,
        suma_horas_resolucion DOUBLE PRECISION NOT NULL DEFAULT 0,
        PRIMARY KEY (organizacion_id, mes, categoria)
      );
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS soporte_ticket_mensajes (
        id          UUID        PRIMARY KEY DEFAULT uuid_generate_v4(),
        ticket_id   UUID        NOT NULL REFERENCES soporte_tickets(id) ON DELETE CASCADE,
        user_id     VARCHAR(150) NOT NULL,
        user_name   TEXT,
        es_soporte  BOOLEAN     NOT NULL DEFAULT false,
        mensaje     TEXT        NOT NULL,
        created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);
    try {
      await client.query(`CREATE INDEX IF NOT EXISTS idx_soporte_ticket_mensajes_ticket ON soporte_ticket_mensajes (ticket_id, created_at);`);
    } catch (_e: any) {}

    // ── Vinculación de expedientes con Plaud (webhook de Zapier) ──────────────
    // Cada expediente puede tener un enlace propio y secreto al que Zapier
    // manda la transcripción/resumen/audio cuando Plaud termina de procesar
    // una grabación. La seguridad es el propio token de la URL (como los
    // enlaces públicos de reserva de agenda) -- no requiere sesión de Clerk,
    // así que el webhook en sí vive fuera del aislamiento por organizacion_id
    // habitual, pero el token ya lleva la organización/expediente amarrados
    // desde que se generó.
    await client.query(`
      CREATE TABLE IF NOT EXISTS expediente_plaud_links (
        id              UUID         PRIMARY KEY DEFAULT uuid_generate_v4(),
        expediente_id   UUID         NOT NULL,
        organizacion_id UUID         NOT NULL REFERENCES organizaciones(id) ON DELETE CASCADE,
        token           VARCHAR(64)  NOT NULL UNIQUE,
        created_by      VARCHAR(150),
        active          BOOLEAN      NOT NULL DEFAULT true,
        created_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW()
      );
    `);
    try {
      await client.query(`CREATE UNIQUE INDEX IF NOT EXISTS idx_expediente_plaud_links_expediente ON expediente_plaud_links (expediente_id);`);
      await client.query(`CREATE INDEX IF NOT EXISTS idx_expediente_plaud_links_token ON expediente_plaud_links (token);`);
    } catch (_e: any) {}

    // ── Automatización de vistas por correo (toggle por organización) ─────────
    // vistas_auto_config guarda el buzón vigilado, el abogado responsable, la
    // duración por defecto y las plantillas de respuesta (ver
    // services/vistasAutomation.ts). vistas_auto_activated_at marca desde
    // cuándo se procesan correos -- nunca se toca la bandeja histórica.
    for (const sql of [
      `ALTER TABLE organizaciones ADD COLUMN IF NOT EXISTS vistas_auto_enabled BOOLEAN NOT NULL DEFAULT false`,
      `ALTER TABLE organizaciones ADD COLUMN IF NOT EXISTS vistas_auto_config JSONB NOT NULL DEFAULT '{}'::jsonb`,
      `ALTER TABLE organizaciones ADD COLUMN IF NOT EXISTS vistas_auto_activated_at TIMESTAMPTZ`,
      `ALTER TABLE organizaciones ADD COLUMN IF NOT EXISTS vistas_auto_last_run_at TIMESTAMPTZ`,
      `ALTER TABLE organizaciones ADD COLUMN IF NOT EXISTS vistas_auto_last_error TEXT`,
    ]) {
      try { await client.query(sql); } catch (_e: any) {}
    }
    // Una fila por correo analizado (también los descartados, para no volver
    // a analizarlos en cada pasada). email_id sin FK a propósito: si alguien
    // borra el correo de la bandeja, la solicitud conserva su copia de los
    // datos y sigue siendo legible.
    try {
      await client.query(`
        CREATE TABLE IF NOT EXISTS vistas_solicitudes (
          id                     UUID         PRIMARY KEY DEFAULT uuid_generate_v4(),
          organizacion_id        UUID         NOT NULL REFERENCES organizaciones(id) ON DELETE CASCADE,
          email_id               UUID         NOT NULL,
          account_id             UUID,
          gmail_profile_id       UUID,
          mailbox_user_id        VARCHAR(150),
          estado                 VARCHAR(30)  NOT NULL DEFAULT 'pendiente',
          from_email             VARCHAR(300),
          from_name              VARCHAR(300),
          subject                VARCHAR(1000),
          message_id             VARCHAR(500),
          body_text              TEXT,
          received_at            TIMESTAMPTZ,
          datos                  JSONB        NOT NULL DEFAULT '{}'::jsonb,
          extraccion_origen      VARCHAR(20),
          fecha_vista            TIMESTAMPTZ,
          duracion_min           INTEGER,
          responsable_user_id    VARCHAR(150),
          responsable_nombre     VARCHAR(200),
          conflictos             JSONB        NOT NULL DEFAULT '[]'::jsonb,
          expediente_id          UUID,
          agenda_event_id        UUID,
          recordatorio_event_id  UUID,
          recordatorio_at        TIMESTAMPTZ,
          recordatorio_enviado_at TIMESTAMPTZ,
          pasos                  JSONB        NOT NULL DEFAULT '[]'::jsonb,
          error                  TEXT,
          decidido_por           VARCHAR(150),
          decidido_por_nombre    VARCHAR(200),
          decidido_at            TIMESTAMPTZ,
          created_at             TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
          updated_at             TIMESTAMPTZ  NOT NULL DEFAULT NOW()
        );
      `);
    } catch (_e: any) {}
    // tipo: 'vista' (señalamiento nuevo), 'cambio' (mismo procedimiento que una
    // vista ya aceptada, con otra fecha) o 'documentacion' (correo de un
    // procedimiento que ya tiene expediente). relacion: expediente/vista
    // existentes con el mismo nº de autos o NIG.
    for (const sql of [
      `ALTER TABLE vistas_solicitudes ADD COLUMN IF NOT EXISTS tipo VARCHAR(20) NOT NULL DEFAULT 'vista'`,
      `ALTER TABLE vistas_solicitudes ADD COLUMN IF NOT EXISTS relacion JSONB`,
      `ALTER TABLE vistas_solicitudes ADD COLUMN IF NOT EXISTS aviso_email_at TIMESTAMPTZ`,
    ]) {
      try { await client.query(sql); } catch (_e: any) {}
    }
    for (const idx of [
      `CREATE UNIQUE INDEX IF NOT EXISTS idx_vistas_solicitudes_email ON vistas_solicitudes (email_id)`,
      `CREATE INDEX IF NOT EXISTS idx_vistas_solicitudes_org_estado ON vistas_solicitudes (organizacion_id, estado, created_at DESC)`,
      `CREATE INDEX IF NOT EXISTS idx_vistas_solicitudes_recordatorio ON vistas_solicitudes (recordatorio_at) WHERE recordatorio_at IS NOT NULL AND recordatorio_enviado_at IS NULL`,
    ]) {
      try { await client.query(idx); } catch (_e: any) {}
    }

    // ── Latido de los procesos de fondo ──────────────────────────────────────
    // Cada programador (sincronización de carpetas, vistas, escucha IMAP)
    // anota aquí cuándo arrancó/terminó y qué hizo. Antes, si uno no llegaba a
    // ejecutarse (p.ej. desactivado por una variable de entorno) nadie se
    // enteraba: el correo simplemente dejaba de actualizarse.
    try {
      await client.query(`
        CREATE TABLE IF NOT EXISTS scheduler_heartbeats (
          name         VARCHAR(60) PRIMARY KEY,
          started_at   TIMESTAMPTZ,
          finished_at  TIMESTAMPTZ,
          last_error   TEXT,
          details      JSONB,
          updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )`);
    } catch (_e: any) {}

    // ── Trazabilidad por organización ────────────────────────────────────────
    // activity_log no guardaba la organización: la página de Trazabilidad y el
    // widget del dashboard mostraban la actividad de TODAS las organizaciones
    // (con nombres de clientes/expedientes de otros despachos). A partir de
    // ahora cada registro lleva la organización activa de quien actúa; el
    // histórico se asigna deduciéndola de la entidad afectada. Lo que no se
    // puede deducir (inicios de sesión antiguos, arranques del servidor) se
    // queda sin organización y no aparece en ninguna.
    try { await client.query(`ALTER TABLE activity_log ADD COLUMN IF NOT EXISTS organizacion_id UUID`); } catch (_e: any) {}
    try { await client.query(`CREATE INDEX IF NOT EXISTS idx_activity_log_org_created ON activity_log (organizacion_id, created_at DESC)`); } catch (_e: any) {}
    for (const [entityTypes, source] of [
      [`'CLIENT','CLIENTE'`, `SELECT organizacion_id FROM entities WHERE id::text = al.entity_id`],
      [`'CLIENT','CLIENTE','EXPEDIENTE'`, `SELECT organizacion_id FROM expedientes WHERE id::text = al.entity_id`],
      [`'AGENDA'`, `SELECT organizacion_id FROM agenda_events WHERE id::text = al.entity_id`],
      [`'TASK'`, `SELECT organizacion_id FROM client_tasks WHERE id::text = al.entity_id`],
      [`'FACTURACION_FACTURA'`, `SELECT organizacion_id FROM facturacion_facturas WHERE id::text = al.entity_id`],
      [`'DIRECTORIO'`, `SELECT organizacion_id FROM directorio_profesionales WHERE id::text = al.entity_id`],
      [`'EMAIL'`, `SELECT organizacion_id FROM email_accounts WHERE id::text = al.entity_id`],
      [`'ORGANIZACION'`, `SELECT id FROM organizaciones WHERE id::text = al.entity_id`],
    ] as const) {
      try {
        await client.query(
          `UPDATE activity_log al SET organizacion_id = (${source})
            WHERE al.organizacion_id IS NULL AND al.entity_type IN (${entityTypes}) AND al.entity_id IS NOT NULL`,
        );
      } catch (_e: any) {}
    }

    // ── Quipu pertenece a una organización ───────────────────────────────────
    // La conexión era solo por usuario y sus facturas/contactos/cuentas se
    // mostraban en la organización que estuviera abierta (las facturas de un
    // despacho aparecían como dinero de otro). Decisión del usuario: Quipu es
    // de la organización en la que se añade. Las conexiones anteriores se
    // quedan SIN organización (no aparecen en ninguna) hasta que alguien pulse
    // "Conectar" desde la organización a la que pertenecen.
    try { await client.query(`ALTER TABLE quipu_settings ADD COLUMN IF NOT EXISTS organizacion_id UUID REFERENCES organizaciones(id) ON DELETE SET NULL`); } catch (_e: any) {}

    // ── Estado de la sincronización IMAP por cuenta ─────────────────────────
    // Cualquier anomalía (búsqueda rechazada por el servidor, plan B usado,
    // carpeta con error) queda aquí y Correo la muestra -- antes una carpeta
    // podía dejar de actualizarse sin que nada lo indicara.
    for (const sql of [
      `ALTER TABLE email_accounts ADD COLUMN IF NOT EXISTS sync_warning TEXT`,
      `ALTER TABLE email_accounts ADD COLUMN IF NOT EXISTS sync_warning_at TIMESTAMPTZ`,
      // Último sondeo completo del buzón ("Diagnosticar buzón"): estructura de
      // carpetas + estado de cada una frente a lo guardado en Dominica.
      `ALTER TABLE email_accounts ADD COLUMN IF NOT EXISTS probe_report JSONB`,
      `ALTER TABLE email_accounts ADD COLUMN IF NOT EXISTS probe_at TIMESTAMPTZ`,
      // El servidor rechaza la contraseña (o Google retiró el permiso): se
      // deja de reintentar en segundo plano -- muchos inicios de sesión
      // fallidos seguidos acaban bloqueando la cuenta en el proveedor -- y
      // Correo pide actualizar la contraseña o volver a conectar.
      `ALTER TABLE email_accounts ADD COLUMN IF NOT EXISTS auth_error TEXT`,
      `ALTER TABLE email_accounts ADD COLUMN IF NOT EXISTS auth_error_at TIMESTAMPTZ`,
      `ALTER TABLE email_oauth_profiles ADD COLUMN IF NOT EXISTS auth_error TEXT`,
      `ALTER TABLE email_oauth_profiles ADD COLUMN IF NOT EXISTS auth_error_at TIMESTAMPTZ`,
    ]) {
      try { await client.query(sql); } catch (_e: any) {}
    }

    // ── Directorio: partes contrarias ────────────────────────────────
    // Además de procuradores y abogados, el Directorio guarda las partes
    // contrarias habituales (aseguradoras, bancos, comunidades...) con su
    // correo y datos básicos, para no tener que buscarlos cada vez. Reutiliza
    // la misma tabla: ya tiene NIF/CIF, correo, teléfonos, dirección y notas.
    try {
      await client.query(`ALTER TABLE directorio_profesionales DROP CONSTRAINT IF EXISTS directorio_profesionales_tipo_check;`);
      await client.query(`
        ALTER TABLE directorio_profesionales ADD CONSTRAINT directorio_profesionales_tipo_check
          CHECK (tipo IN ('PROCURADOR','ABOGADO','CONTRARIO'));
      `);
    } catch (_e: any) {}

    // ── Base de datos del despacho (03/12/2026) ─────────────────────
    // Como «Bases de Datos» de MN Program: fichas que no dependen de ningún
    // expediente (trabajadores, contactos, proveedores, juzgados, notarías…)
    // y que luego se eligen al crear un expediente. Misma tabla que el
    // Directorio; los datos propios de cada tipo van en «extra». Borrar manda
    // a la papelera (deleted_at) y desde ahí se recupera o se borra del todo.
    try {
      await client.query(`ALTER TABLE directorio_profesionales DROP CONSTRAINT IF EXISTS directorio_profesionales_tipo_check;`);
      await client.query(`
        ALTER TABLE directorio_profesionales ADD CONSTRAINT directorio_profesionales_tipo_check
          CHECK (tipo IN ('PROCURADOR','ABOGADO','CONTRARIO','TRABAJADOR','CONTACTO','PROVEEDOR','FINANCIADOR',
                          'PERSONA_CONTACTO','JUZGADO','PODER','COLIGANTE','COLABORADOR','ORGANISMO','NOTARIA'));
      `);
      for (const sql of [
        `ALTER TABLE directorio_profesionales ADD COLUMN IF NOT EXISTS extra JSONB NOT NULL DEFAULT '{}'::jsonb`,
        `ALTER TABLE directorio_profesionales ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ`,
        `ALTER TABLE directorio_profesionales ADD COLUMN IF NOT EXISTS deleted_by VARCHAR(150)`,
        `ALTER TABLE directorio_profesionales ADD COLUMN IF NOT EXISTS origen VARCHAR(30)`,
        `CREATE INDEX IF NOT EXISTS idx_directorio_org_tipo ON directorio_profesionales (organizacion_id, tipo) WHERE deleted_at IS NULL`,
      ]) await client.query(sql);
    } catch (e: any) { console.warn('⚠️  base de datos (directorio):', e?.message || e); }

    // Plantillas añadidas por el despacho (03/12/2026) cuando no tiene carpeta
    // en la nube: el Word se guarda aquí, solo para esa organización.
    try {
      await client.query(`
        CREATE TABLE IF NOT EXISTS plantillas_despacho (
          id               BIGSERIAL    PRIMARY KEY,
          organizacion_id  UUID         NOT NULL REFERENCES organizaciones(id) ON DELETE CASCADE,
          carpeta          VARCHAR(200) NOT NULL DEFAULT '',
          nombre           VARCHAR(255) NOT NULL,
          contenido        BYTEA        NOT NULL,
          tamano           INTEGER      NOT NULL DEFAULT 0,
          subida_por       VARCHAR(150),
          created_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
          updated_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW()
        );
      `);
      await client.query(`CREATE UNIQUE INDEX IF NOT EXISTS idx_plantillas_despacho_unica ON plantillas_despacho (organizacion_id, carpeta, nombre)`);
    } catch (e: any) { console.warn('⚠️  plantillas_despacho:', e?.message || e); }

    // ── Cargas de datos de una sola vez ──────────────────────────────
    // Para altas de datos concretos que deben hacerse UNA vez: si después
    // alguien borra el registro desde la app, no debe reaparecer en el
    // siguiente arranque del backend.
    await client.query(`
      CREATE TABLE IF NOT EXISTS app_seeds (
        key        TEXT        PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);
    // Plantillas integradas (DocPlant) (07/12/2026): un despacho nuevo empieza sin
    // plantillas. Los que ya existían las siguen viendo (plantillas_config.integradas).
    try {
      const { rows: hecho } = await client.query(`SELECT 1 FROM app_seeds WHERE key = 'plantillas_integradas_existentes'`);
      if (!hecho.length) {
        await client.query(`UPDATE organizaciones SET plantillas_config = COALESCE(plantillas_config, '{}'::jsonb) || '{"integradas": true}'::jsonb
                             WHERE NOT (COALESCE(plantillas_config, '{}'::jsonb) ? 'integradas')`);
        await client.query(`INSERT INTO app_seeds (key) VALUES ('plantillas_integradas_existentes') ON CONFLICT DO NOTHING`);
      }
    } catch (e: any) { console.warn('⚠️  plantillas integradas de los despachos existentes:', e?.message || e); }
    try {
      const { rows: seedHecho } = await client.query(`SELECT 1 FROM app_seeds WHERE key = 'procurador_constantino_gutierrez_avalentia'`);
      const { rows: orgAvalentia } = await client.query(`SELECT 1 FROM organizaciones WHERE nombre ILIKE '%avalentia%' LIMIT 1`);
      if (!seedHecho.length && orgAvalentia.length) {
        // Procurador habitual de AVALENTIA. Solo si no está ya dado de alta
        // (por nombre y apellidos, sin tildes ni mayúsculas).
        await client.query(`
          INSERT INTO directorio_profesionales (tipo, first_name, last_name, organizacion_id, created_by, estado, address_country)
          SELECT 'PROCURADOR', 'Constantino Manuel', 'Gutiérrez Sarmiento', o.id, 'SYSTEM', 'Alta', 'España'
            FROM organizaciones o
           WHERE o.nombre ILIKE '%avalentia%'
             AND NOT EXISTS (
               SELECT 1 FROM directorio_profesionales d
                WHERE d.organizacion_id = o.id AND d.tipo = 'PROCURADOR'
                  AND unaccent(lower(COALESCE(d.first_name, '') || ' ' || COALESCE(d.last_name, '')))
                      LIKE '%constantino%gutierrez%sarmiento%'
             )
        `);
        await client.query(`INSERT INTO app_seeds (key) VALUES ('procurador_constantino_gutierrez_avalentia') ON CONFLICT DO NOTHING`);
      }
    } catch (e: any) {
      console.warn('⚠️  No se pudo dar de alta al procurador Constantino Manuel Gutiérrez Sarmiento:', e?.message || e);
    }

    // ── Firmas, plantillas y grupos de correo por organización (06/10/2026) ──
    // shared_templates no tenía organizacion_id: lo creado en una organización
    // se veía en todas. Lo existente pasa a la organización más antigua, igual
    // que el resto de datos anteriores al multi-organización.
    try {
      await client.query(`ALTER TABLE shared_templates ADD COLUMN IF NOT EXISTS organizacion_id UUID REFERENCES organizaciones(id) ON DELETE CASCADE;`);
      await client.query(`
        UPDATE shared_templates SET organizacion_id = (SELECT id FROM organizaciones ORDER BY created_at ASC LIMIT 1)
        WHERE organizacion_id IS NULL
      `);
      await client.query(`ALTER TABLE shared_templates ALTER COLUMN organizacion_id SET NOT NULL;`);
      await client.query(`CREATE INDEX IF NOT EXISTS idx_shared_templates_org_type ON shared_templates (organizacion_id, type);`);
    } catch (e: any) {
      console.warn('⚠️  shared_templates.organizacion_id:', e?.message || e);
    }

    // ── Imágenes de las firmas de correo (07/10/2026) ──
    // Logo, fondo o firma completa en imagen. En la BD porque el disco del
    // servidor es efímero; se sirven públicamente (routes/firmaImagenes.ts).
    try {
      await client.query(`
        CREATE TABLE IF NOT EXISTS firma_imagenes (
          id               UUID         PRIMARY KEY DEFAULT uuid_generate_v4(),
          organizacion_id  UUID         NOT NULL REFERENCES organizaciones(id) ON DELETE CASCADE,
          mimetype         VARCHAR(50)  NOT NULL,
          size_bytes       INTEGER      NOT NULL,
          data             BYTEA        NOT NULL,
          created_by       VARCHAR(150),
          created_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW()
        )
      `);
    } catch (e: any) {
      console.warn('⚠️  firma_imagenes:', e?.message || e);
    }

    // ── Numeración de clientes y expedientes por despacho (01/12/2026) ──
    // 01/12/2026: la configuración era UNA para todos los despachos (fila id=1):
    // el «siguiente número» que fijaba un despacho lo gastaba otro. Ahora va por
    // despacho. Al crearla, cada despacho hereda el mínimo y el modo que tenía
    // (era el que se le aplicaba); el «siguiente número» de un solo uso no se
    // copia, porque no se sabe de qué despacho era.
    try {
      const nueva = !(await client.query(`SELECT to_regclass('client_counter_config_org') AS t`)).rows[0].t;
      await client.query(`
        CREATE TABLE IF NOT EXISTS client_counter_config_org (
          organizacion_id UUID     PRIMARY KEY REFERENCES organizaciones(id) ON DELETE CASCADE,
          min_num         INTEGER  NOT NULL DEFAULT 1,
          auto_fill       BOOLEAN  NOT NULL DEFAULT TRUE,
          override_next   INTEGER
        )`);
      if (nueva) {
        await client.query(`
          INSERT INTO client_counter_config_org (organizacion_id, min_num, auto_fill)
          SELECT o.id, c.min_num, c.auto_fill FROM organizaciones o CROSS JOIN client_counter_config c
           WHERE c.id = 1 AND (c.min_num <> 1 OR c.auto_fill = false)
          ON CONFLICT DO NOTHING`);
      }
    } catch (e: any) { console.warn('⚠️  client_counter_config_org:', e?.message || e); }
    // 01/12/2026: por despacho (antes, una por año para todos; ver client_counter_config_org).
    try {
      const nueva = !(await client.query(`SELECT to_regclass('expediente_counter_config_org') AS t`)).rows[0].t;
      await client.query(`
        CREATE TABLE IF NOT EXISTS expediente_counter_config_org (
          organizacion_id UUID    NOT NULL REFERENCES organizaciones(id) ON DELETE CASCADE,
          anio            INTEGER NOT NULL,
          min_num         INTEGER NOT NULL DEFAULT 1,
          auto_fill       BOOLEAN NOT NULL DEFAULT TRUE,
          override_next   INTEGER,
          PRIMARY KEY (organizacion_id, anio)
        )`);
      if (nueva) {
        await client.query(`
          INSERT INTO expediente_counter_config_org (organizacion_id, anio, min_num, auto_fill)
          SELECT o.id, c.anio, c.min_num, c.auto_fill FROM organizaciones o CROSS JOIN expediente_counter_config c
           WHERE c.min_num <> 1 OR c.auto_fill = false
          ON CONFLICT DO NOTHING`);
      }
    } catch (e: any) { console.warn('⚠️  expediente_counter_config_org:', e?.message || e); }

    // ── CRM: oportunidades de clientes potenciales (23/10/2026) ──
    // Del primer contacto hasta que se hace cliente (o se pierde), con su
    // historial de llamadas, notas y cambios de etapa (controllers/crmController.ts).
    try {
      await client.query(`
        CREATE TABLE IF NOT EXISTS crm_oportunidades (
          id                  UUID          PRIMARY KEY DEFAULT uuid_generate_v4(),
          organizacion_id     UUID          NOT NULL REFERENCES organizaciones(id) ON DELETE CASCADE,
          nombre              VARCHAR(200)  NOT NULL,
          telefono            VARCHAR(40),
          email               VARCHAR(200),
          origen              VARCHAR(30)   NOT NULL DEFAULT 'otro',
          asunto              TEXT,
          area                VARCHAR(120),
          etapa               VARCHAR(30)   NOT NULL DEFAULT 'contacto'
                              CHECK (etapa IN ('contacto','consulta_agendada','consulta_hecha','propuesta_enviada','ganada','perdida')),
          valor_estimado      NUMERIC(12,2),
          responsable_user_id VARCHAR(150),
          responsable_nombre  VARCHAR(200),
          proxima_accion      TEXT,
          proxima_accion_at   TIMESTAMPTZ,
          motivo_perdida      TEXT,
          cliente_id          UUID          REFERENCES entities(id) ON DELETE SET NULL,
          expediente_id       UUID          REFERENCES expedientes(id) ON DELETE SET NULL,
          created_by          VARCHAR(150),
          created_at          TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
          updated_at          TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
          cerrada_at          TIMESTAMPTZ
        )
      `);
      await client.query(`
        CREATE TABLE IF NOT EXISTS crm_actividades (
          id              UUID          PRIMARY KEY DEFAULT uuid_generate_v4(),
          oportunidad_id  UUID          NOT NULL REFERENCES crm_oportunidades(id) ON DELETE CASCADE,
          organizacion_id UUID          NOT NULL REFERENCES organizaciones(id) ON DELETE CASCADE,
          tipo            VARCHAR(20)   NOT NULL DEFAULT 'nota',
          texto           TEXT          NOT NULL,
          user_id         VARCHAR(150),
          user_name       VARCHAR(200),
          created_at      TIMESTAMPTZ   NOT NULL DEFAULT NOW()
        )
      `);
      await client.query(`CREATE INDEX IF NOT EXISTS idx_crm_oportunidades_org_etapa ON crm_oportunidades (organizacion_id, etapa, updated_at DESC)`);
      await client.query(`CREATE INDEX IF NOT EXISTS idx_crm_actividades_oportunidad ON crm_actividades (oportunidad_id, created_at DESC)`);

      // 23/10/2026: estructura como la del CRM de GoHighLevel del despacho --
      // embudos con sus etapas (y reglas por etapa), estado aparte de la
      // etapa, etiquetas y un cuestionario de captación configurable.
      await client.query(`
        CREATE TABLE IF NOT EXISTS crm_embudos (
          id              UUID          PRIMARY KEY DEFAULT uuid_generate_v4(),
          organizacion_id UUID          NOT NULL REFERENCES organizaciones(id) ON DELETE CASCADE,
          nombre          VARCHAR(120)  NOT NULL,
          orden           INTEGER       NOT NULL DEFAULT 0,
          created_at      TIMESTAMPTZ   NOT NULL DEFAULT NOW()
        )
      `);
      await client.query(`
        CREATE TABLE IF NOT EXISTS crm_etapas (
          id                 UUID          PRIMARY KEY DEFAULT uuid_generate_v4(),
          embudo_id          UUID          NOT NULL REFERENCES crm_embudos(id) ON DELETE CASCADE,
          organizacion_id    UUID          NOT NULL REFERENCES organizaciones(id) ON DELETE CASCADE,
          nombre             VARCHAR(120)  NOT NULL,
          orden              INTEGER       NOT NULL DEFAULT 0,
          tipo               VARCHAR(20)   NOT NULL DEFAULT 'abierta' CHECK (tipo IN ('abierta','ganada','perdida')),
          color              VARCHAR(20),
          aviso_responsable  BOOLEAN       NOT NULL DEFAULT false,
          accion_texto       VARCHAR(300),
          accion_horas       INTEGER,
          mover_horas        INTEGER,
          mover_a_etapa_id   UUID          REFERENCES crm_etapas(id) ON DELETE SET NULL
        )
      `);
      await client.query(`
        CREATE TABLE IF NOT EXISTS crm_campos (
          id              UUID          PRIMARY KEY DEFAULT uuid_generate_v4(),
          organizacion_id UUID          NOT NULL REFERENCES organizaciones(id) ON DELETE CASCADE,
          nombre          VARCHAR(300)  NOT NULL,
          tipo            VARCHAR(20)   NOT NULL DEFAULT 'opcion' CHECK (tipo IN ('opcion','texto','fecha','numero')),
          opciones        JSONB         NOT NULL DEFAULT '[]',
          carpeta         VARCHAR(80)   NOT NULL DEFAULT 'Formulario',
          orden           INTEGER       NOT NULL DEFAULT 0
        )
      `);
      for (const col of [
        `embudo_id   UUID REFERENCES crm_embudos(id) ON DELETE SET NULL`,
        `etapa_id    UUID REFERENCES crm_etapas(id) ON DELETE SET NULL`,
        `estado      VARCHAR(20) NOT NULL DEFAULT 'abierta'`,
        `etiquetas   TEXT[] NOT NULL DEFAULT '{}'`,
        `campos      JSONB NOT NULL DEFAULT '{}'`,
        `etapa_desde TIMESTAMPTZ NOT NULL DEFAULT NOW()`,
        // 01/12/2026: conversación de Instagram de la que salió (Comunicación Externa → «Añadir al CRM»).
        `instagram_igsid VARCHAR(64)`,
      ]) await client.query(`ALTER TABLE crm_oportunidades ADD COLUMN IF NOT EXISTS ${col}`);
      await client.query(`CREATE INDEX IF NOT EXISTS idx_crm_oportunidades_igsid ON crm_oportunidades (organizacion_id, instagram_igsid) WHERE instagram_igsid IS NOT NULL`);
      await client.query(`CREATE INDEX IF NOT EXISTS idx_crm_oportunidades_cliente ON crm_oportunidades (organizacion_id, cliente_id) WHERE cliente_id IS NOT NULL`);
      await client.query(`CREATE INDEX IF NOT EXISTS idx_crm_etapas_embudo ON crm_etapas (embudo_id, orden)`);
      await client.query(`CREATE INDEX IF NOT EXISTS idx_crm_oportunidades_etapa ON crm_oportunidades (etapa_id, estado)`);
      // Seguimientos del Dashboard (16/12/2026): lo consulta cada usuario cada minuto.
      await client.query(`CREATE INDEX IF NOT EXISTS idx_crm_oportunidades_seguimientos ON crm_oportunidades (organizacion_id, responsable_user_id, proxima_accion_at) WHERE estado = 'abierta'`);
    } catch (e: any) {
      console.warn('⚠️  crm:', e?.message || e);
    }

    // ── Dosier para Claude (27/10/2026): texto ya leído de cada adjunto (para
    // no volver a leer PDF y Word en cada dosier) y cuándo se descargó cada
    // dosier (para avisar de lo que ha llegado después).
    try {
      await client.query(`
        CREATE TABLE IF NOT EXISTS documento_textos (
          file_id     UUID PRIMARY KEY REFERENCES client_files(id) ON DELETE CASCADE,
          stored_name VARCHAR(300) NOT NULL,
          texto       TEXT,
          aviso       TEXT,
          updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )`);
      await client.query(`
        CREATE TABLE IF NOT EXISTS dosier_claude_descargas (
          id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
          expediente_id   UUID NOT NULL,
          organizacion_id UUID NOT NULL,
          user_id         VARCHAR(150) NOT NULL,
          user_name       VARCHAR(200),
          created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )`);
      await client.query(`CREATE INDEX IF NOT EXISTS idx_dosier_claude_exp ON dosier_claude_descargas (expediente_id, organizacion_id, created_at DESC)`);
    } catch (e: any) {
      console.warn('⚠️  dosier claude:', e?.message || e);
    }

    // ── TikTok (Comunicación Externa): una cuenta por organización, con los
    // tokens cifrados como Dropbox, y los "state" pendientes del OAuth (el
    // callback de TikTok llega sin sesión y por ellos sabe de qué
    // organización y usuario es).
    try {
      await client.query(`
        CREATE TABLE IF NOT EXISTS tiktok_cuentas (
          organizacion_id   UUID PRIMARY KEY,
          open_id           VARCHAR(100) NOT NULL,
          display_name      TEXT,
          username          TEXT,
          avatar_url        TEXT,
          scopes            TEXT,
          access_token_enc  TEXT NOT NULL,
          refresh_token_enc TEXT NOT NULL,
          token_expiry      TIMESTAMPTZ,
          refresh_expiry    TIMESTAMPTZ,
          connected_by      VARCHAR(150),
          connected_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )`);
      await client.query(`
        CREATE TABLE IF NOT EXISTS tiktok_oauth_states (
          state           VARCHAR(64) PRIMARY KEY,
          organizacion_id UUID NOT NULL,
          user_id         VARCHAR(150) NOT NULL,
          return_origin   TEXT NOT NULL,
          created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )`);
    } catch (e: any) {
      console.warn('⚠️  tiktok:', e?.message || e);
    }

    // ── Instagram (Comunicación Externa, 02/11/2026) ──
    // API de Instagram con inicio de sesión de Instagram (graph.instagram.com):
    // una cuenta profesional por despacho, sus conversaciones de mensajes
    // directos (recibidas por webhook) y las publicaciones que se suben desde
    // Dominica (el archivo se sirve en una URL pública temporal hasta que Meta
    // lo descarga).
    try {
      await client.query(`
        CREATE TABLE IF NOT EXISTS instagram_cuentas (
          organizacion_id   UUID PRIMARY KEY,
          ig_user_id        VARCHAR(64) NOT NULL,
          username          VARCHAR(200),
          name              VARCHAR(300),
          profile_picture   TEXT,
          scopes            TEXT,
          access_token_enc  TEXT NOT NULL,
          token_expiry      TIMESTAMPTZ,
          token_refreshed_at TIMESTAMPTZ,
          webhook_ok        BOOLEAN NOT NULL DEFAULT FALSE,
          webhook_error     TEXT,
          connected_by      VARCHAR(150),
          connected_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )`);
      await client.query(`CREATE UNIQUE INDEX IF NOT EXISTS idx_instagram_cuentas_ig ON instagram_cuentas (ig_user_id)`);
      await client.query(`ALTER TABLE instagram_cuentas ADD COLUMN IF NOT EXISTS client_business_id VARCHAR(64)`);
      await client.query(`ALTER TABLE instagram_cuentas ADD COLUMN IF NOT EXISTS page_id VARCHAR(64)`);
      await client.query(`
        CREATE TABLE IF NOT EXISTS instagram_oauth_states (
          state           VARCHAR(64) PRIMARY KEY,
          organizacion_id UUID NOT NULL,
          user_id         VARCHAR(150) NOT NULL,
          return_origin   TEXT NOT NULL,
          created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )`);
      await client.query(`
        CREATE TABLE IF NOT EXISTS instagram_contactos (
          organizacion_id   UUID NOT NULL,
          igsid             VARCHAR(64) NOT NULL,
          username          VARCHAR(200),
          name              VARCHAR(300),
          profile_pic       TEXT,
          client_id         UUID REFERENCES entities(id) ON DELETE SET NULL,
          last_inbound_at   TIMESTAMPTZ,
          last_message_at   TIMESTAMPTZ,
          last_message_text TEXT,
          no_leidos         INTEGER NOT NULL DEFAULT 0,
          perfil_leido_at   TIMESTAMPTZ,
          PRIMARY KEY (organizacion_id, igsid)
        )`);
      await client.query(`CREATE INDEX IF NOT EXISTS idx_instagram_contactos_reciente ON instagram_contactos (organizacion_id, last_message_at DESC)`);
      await client.query(`
        CREATE TABLE IF NOT EXISTS instagram_mensajes (
          id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
          organizacion_id UUID NOT NULL,
          igsid           VARCHAR(64) NOT NULL,
          mid             VARCHAR(400),
          direccion       VARCHAR(10) NOT NULL,
          texto           TEXT,
          adjuntos        JSONB,
          enviado_por     VARCHAR(200),
          estado          VARCHAR(20) NOT NULL DEFAULT 'ok',
          error           TEXT,
          created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )`);
      await client.query(`CREATE UNIQUE INDEX IF NOT EXISTS idx_instagram_mensajes_mid ON instagram_mensajes (organizacion_id, mid) WHERE mid IS NOT NULL`);
      await client.query(`CREATE INDEX IF NOT EXISTS idx_instagram_mensajes_hilo ON instagram_mensajes (organizacion_id, igsid, created_at)`);
      await client.query(`
        CREATE TABLE IF NOT EXISTS instagram_subidas (
          token           VARCHAR(64) PRIMARY KEY,
          organizacion_id UUID NOT NULL,
          archivo         TEXT NOT NULL,
          mimetype        VARCHAR(100) NOT NULL,
          container_id    VARCHAR(64),
          media_id        VARCHAR(64),
          estado          VARCHAR(20) NOT NULL DEFAULT 'subiendo',
          error           TEXT,
          created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )`);
    } catch (e: any) {
      console.warn('⚠️  instagram:', e?.message || e);
    }

    // ── Documentos (editor de texto) y skills de la IA (30/10/2026) ──
    // documentos: textos del despacho escritos en el editor de Dominica (HTML
    // de TipTap), opcionalmente ligados a un expediente. ia_skills:
    // instrucciones reutilizables que la IA sigue al redactar (en el editor y
    // en Chat IA); cada despacho tiene las suyas, sembradas la primera vez.
    try {
      await client.query(`
        CREATE TABLE IF NOT EXISTS ia_skills (
          id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
          organizacion_id UUID NOT NULL,
          nombre          VARCHAR(120) NOT NULL,
          descripcion     VARCHAR(400),
          instrucciones   TEXT NOT NULL DEFAULT '',
          categoria       VARCHAR(40) NOT NULL DEFAULT 'documento',
          activa          BOOLEAN NOT NULL DEFAULT TRUE,
          en_chat         BOOLEAN NOT NULL DEFAULT TRUE,
          created_by      VARCHAR(150),
          updated_by_name VARCHAR(200),
          created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )`);
      await client.query(`CREATE INDEX IF NOT EXISTS idx_ia_skills_org ON ia_skills (organizacion_id, nombre)`);
      await client.query(`
        CREATE TABLE IF NOT EXISTS ia_skills_sembradas (
          organizacion_id UUID PRIMARY KEY,
          created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )`);
      await client.query(`
        CREATE TABLE IF NOT EXISTS documentos (
          id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
          organizacion_id UUID NOT NULL,
          titulo          VARCHAR(300) NOT NULL DEFAULT 'Documento sin título',
          contenido       TEXT NOT NULL DEFAULT '',
          expediente_id   UUID REFERENCES expedientes(id) ON DELETE SET NULL,
          skill_id        UUID REFERENCES ia_skills(id) ON DELETE SET NULL,
          created_by      VARCHAR(150),
          created_by_name VARCHAR(200),
          updated_by_name VARCHAR(200),
          created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )`);
      await client.query(`CREATE INDEX IF NOT EXISTS idx_documentos_org ON documentos (organizacion_id, updated_at DESC)`);
      await client.query(`CREATE INDEX IF NOT EXISTS idx_documentos_exp ON documentos (expediente_id)`);
      // Conversación de Chat IA en la que la IA creó el documento (para abrirlo desde ese chat).
      await client.query(`ALTER TABLE documentos ADD COLUMN IF NOT EXISTS chat_module_id VARCHAR(255)`);
      await client.query(`CREATE INDEX IF NOT EXISTS idx_documentos_chat ON documentos (organizacion_id, chat_module_id)`);
    } catch (e: any) {
      console.warn('⚠️  documentos/skills:', e?.message || e);
    }

    // ── Pago al procurador en efectivo → recibo ─────────────────────
    // Un gasto puede ser un pago a un procurador del Directorio. Si se le paga
    // en efectivo, el despacho necesita su recibo firmado: recibo_estado lo
    // sigue (pendiente → solicitado → recibido). NULL = no hace falta recibo.
    try {
      for (const col of [
        `ALTER TABLE facturacion_gastos ADD COLUMN IF NOT EXISTS forma_pago VARCHAR(30)`,
        `ALTER TABLE facturacion_gastos ADD COLUMN IF NOT EXISTS procurador_id UUID REFERENCES directorio_profesionales(id) ON DELETE SET NULL`,
        `ALTER TABLE facturacion_gastos ADD COLUMN IF NOT EXISTS expediente_id UUID REFERENCES expedientes(id) ON DELETE SET NULL`,
        `ALTER TABLE facturacion_gastos ADD COLUMN IF NOT EXISTS concepto VARCHAR(300)`,
        `ALTER TABLE facturacion_gastos ADD COLUMN IF NOT EXISTS recibo_estado VARCHAR(20)`,
        `ALTER TABLE facturacion_gastos ADD COLUMN IF NOT EXISTS recibo_solicitado_at TIMESTAMPTZ`,
        `ALTER TABLE facturacion_gastos ADD COLUMN IF NOT EXISTS recibo_recibido_at TIMESTAMPTZ`,
      ]) await client.query(col);
    } catch (e: any) {
      console.warn('⚠️  facturacion_gastos (recibo procurador):', e?.message || e);
    }

    // ── Idioma de comunicación del cliente ─────────────────────────
    // Código ISO 639-1 ('es', 'en', 'fr'...). Si no es español, los correos
    // que el despacho le manda salen en los dos idiomas.
    try {
      await client.query(`ALTER TABLE entities ADD COLUMN IF NOT EXISTS idioma VARCHAR(5) NOT NULL DEFAULT 'es'`);
    } catch (e: any) {
      console.warn('⚠️  entities.idioma:', e?.message || e);
    }

    // ── Escala de honorarios del despacho (calculadora) ────────────
    try {
      await client.query(`ALTER TABLE organizaciones ADD COLUMN IF NOT EXISTS escala_honorarios JSONB`);
    } catch (e: any) {
      console.warn('⚠️  organizaciones.escala_honorarios:', e?.message || e);
    }

    // ── Tipos de expediente propios / ocultos del despacho (23/12/2026) ──
    try {
      await client.query(`ALTER TABLE organizaciones ADD COLUMN IF NOT EXISTS tipos_expediente_config JSONB`);
    } catch (e: any) {
      console.warn('⚠️  organizaciones.tipos_expediente_config:', e?.message || e);
    }

    // ── Normas del despacho para expedientes (30/12/2026) ──
    // Qué normas automáticas tiene activas cada despacho (ver
    // services/normasExpedientes.ts) y las marcas que evitan crear dos veces
    // la misma tarea, aunque haya varios servidores a la vez.
    try {
      await client.query(`ALTER TABLE organizaciones ADD COLUMN IF NOT EXISTS normas_expedientes JSONB NOT NULL DEFAULT '{}'::jsonb`);
      await client.query(`
        CREATE TABLE IF NOT EXISTS expediente_normas_marcas (
          expediente_id   UUID        NOT NULL REFERENCES expedientes(id) ON DELETE CASCADE,
          regla           VARCHAR(40) NOT NULL,
          periodo         VARCHAR(20) NOT NULL,
          organizacion_id UUID        NOT NULL,
          created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          PRIMARY KEY (expediente_id, regla, periodo)
        )`);
      await client.query(`CREATE INDEX IF NOT EXISTS idx_normas_marcas_ultima ON expediente_normas_marcas (expediente_id, regla, created_at DESC)`);
    } catch (e: any) {
      console.warn('⚠️  normas_expedientes:', e?.message || e);
    }

    // ── Automatizaciones (12/11/2026) ──────────────────────────────
    // Ajustes de las automatizaciones que no tienen columna propia
    // (bienvenida al cliente, recordatorios a clientes), su registro de
    // ejecuciones y los recordatorios ya enviados (para no repetir).
    try {
      await client.query(`ALTER TABLE organizaciones ADD COLUMN IF NOT EXISTS automatizaciones JSONB NOT NULL DEFAULT '{}'::jsonb`);
      await client.query(`
        CREATE TABLE IF NOT EXISTS automatizaciones_registro (
          id              UUID         PRIMARY KEY DEFAULT uuid_generate_v4(),
          organizacion_id UUID         NOT NULL REFERENCES organizaciones(id) ON DELETE CASCADE,
          clave           VARCHAR(40)  NOT NULL,
          ok              BOOLEAN      NOT NULL DEFAULT true,
          detalle         TEXT,
          created_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW()
        )`);
      await client.query(`CREATE INDEX IF NOT EXISTS idx_autom_registro_org ON automatizaciones_registro (organizacion_id, clave, created_at DESC)`);
      await client.query(`
        CREATE TABLE IF NOT EXISTS recordatorios_clientes_enviados (
          event_id        UUID         NOT NULL,
          start_at        TIMESTAMPTZ  NOT NULL,
          organizacion_id UUID         NOT NULL REFERENCES organizaciones(id) ON DELETE CASCADE,
          destinatario    VARCHAR(320),
          ok              BOOLEAN      NOT NULL DEFAULT true,
          created_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
          PRIMARY KEY (event_id, start_at)
        )`);
    } catch (e: any) {
      console.warn('⚠️  automatizaciones:', e?.message || e);
    }

    // ── Automatizaciones propias (editor de flujos, 12/11/2026) ────
    // Cada flujo: nodos y conexiones (JSONB) que ejecuta
    // services/motorAutomatizaciones.ts. «vinculada» = pasos añadidos al final
    // de una automatización de serie (vistas, docsBase, bienvenida,
    // recordatorios); su «layout» guarda también dónde se colocaron los pasos
    // de serie en el lienzo.
    try {
      await client.query(`
        CREATE TABLE IF NOT EXISTS automatizaciones_flujos (
          id              UUID         PRIMARY KEY DEFAULT uuid_generate_v4(),
          organizacion_id UUID         NOT NULL REFERENCES organizaciones(id) ON DELETE CASCADE,
          nombre          VARCHAR(120) NOT NULL,
          descripcion     TEXT,
          activo          BOOLEAN      NOT NULL DEFAULT false,
          evento          VARCHAR(40)  NOT NULL,
          flujo           JSONB        NOT NULL DEFAULT '{}'::jsonb,
          vinculada       VARCHAR(20),
          proxima_at      TIMESTAMPTZ,
          ultima_at       TIMESTAMPTZ,
          ejecuciones     INTEGER      NOT NULL DEFAULT 0,
          created_by      VARCHAR(150),
          created_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
          updated_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW()
        )`);
      await client.query(`CREATE INDEX IF NOT EXISTS idx_autom_flujos_evento ON automatizaciones_flujos (organizacion_id, evento) WHERE activo`);
      await client.query(`CREATE UNIQUE INDEX IF NOT EXISTS uq_autom_flujos_vinculada ON automatizaciones_flujos (organizacion_id, vinculada) WHERE vinculada IS NOT NULL`);
      await client.query(`
        CREATE TABLE IF NOT EXISTS automatizaciones_ejecuciones (
          id              UUID         PRIMARY KEY DEFAULT uuid_generate_v4(),
          flujo_id        UUID         NOT NULL REFERENCES automatizaciones_flujos(id) ON DELETE CASCADE,
          organizacion_id UUID         NOT NULL REFERENCES organizaciones(id) ON DELETE CASCADE,
          estado          VARCHAR(20)  NOT NULL DEFAULT 'ok',
          disparo         TEXT,
          pasos           JSONB        NOT NULL DEFAULT '[]'::jsonb,
          created_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
          updated_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW()
        )`);
      await client.query(`CREATE INDEX IF NOT EXISTS idx_autom_ejec_flujo ON automatizaciones_ejecuciones (flujo_id, created_at DESC)`);
      await client.query(`
        CREATE TABLE IF NOT EXISTS automatizaciones_esperas (
          id              UUID         PRIMARY KEY DEFAULT uuid_generate_v4(),
          ejecucion_id    UUID         NOT NULL REFERENCES automatizaciones_ejecuciones(id) ON DELETE CASCADE,
          flujo_id        UUID         NOT NULL REFERENCES automatizaciones_flujos(id) ON DELETE CASCADE,
          organizacion_id UUID         NOT NULL REFERENCES organizaciones(id) ON DELETE CASCADE,
          nodos           JSONB        NOT NULL,
          contexto        JSONB        NOT NULL,
          reanudar_at     TIMESTAMPTZ  NOT NULL,
          created_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW()
        )`);
      await client.query(`CREATE INDEX IF NOT EXISTS idx_autom_esperas_at ON automatizaciones_esperas (reanudar_at)`);
      // Disparadores que se buscan (plazos, facturas vencidas, correo
      // recibido): cada cosa dispara una sola vez por flujo; el correo, desde
      // que se activó (cursor).
      await client.query(`ALTER TABLE automatizaciones_flujos ADD COLUMN IF NOT EXISTS cursor_at TIMESTAMPTZ`);
      // 16/11/2026: los avisos de «Avisar al equipo» quedan en la campana (no
      // solo como push), y las tareas de una automatización pueden no tener cliente.
      await client.query(`
        CREATE TABLE IF NOT EXISTS avisos_internos (
          id              UUID         PRIMARY KEY DEFAULT uuid_generate_v4(),
          organizacion_id UUID         NOT NULL REFERENCES organizaciones(id) ON DELETE CASCADE,
          user_id         VARCHAR(150) NOT NULL,
          titulo          VARCHAR(300) NOT NULL,
          cuerpo          TEXT,
          url             VARCHAR(300),
          created_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW()
        )`);
      await client.query(`CREATE INDEX IF NOT EXISTS idx_avisos_internos_user ON avisos_internos (user_id, organizacion_id, created_at DESC)`);
      await client.query(`ALTER TABLE client_tasks ALTER COLUMN client_id DROP NOT NULL`);
      await client.query(`
        CREATE TABLE IF NOT EXISTS automatizaciones_disparos (
          flujo_id   UUID         NOT NULL REFERENCES automatizaciones_flujos(id) ON DELETE CASCADE,
          clave      VARCHAR(120) NOT NULL,
          created_at TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
          PRIMARY KEY (flujo_id, clave)
        )`);
    } catch (e: any) {
      console.warn('⚠️  automatizaciones_flujos:', e?.message || e);
    }

    // ── Ficha del expediente encadenada (01/12/2026) ───────────────
    // Notificación → plazo → tarea/agenda; etapas con tareas de plantilla;
    // festivos del despacho; actuaciones con horas y facturación; apuntes
    // por categoría (provisión, gasto, honorarios); firma de documentos.
    try {
      for (const sql of [
        `ALTER TABLE client_tasks ADD COLUMN IF NOT EXISTS horas NUMERIC(8,2)`,
        `ALTER TABLE client_tasks ADD COLUMN IF NOT EXISTS factura_id UUID`,
        `ALTER TABLE client_tasks ADD COLUMN IF NOT EXISTS notificacion_id UUID`,
        `ALTER TABLE client_tasks ADD COLUMN IF NOT EXISTS plantilla_id UUID`,
        `CREATE INDEX IF NOT EXISTS idx_client_tasks_expediente ON client_tasks (expediente_id) WHERE expediente_id IS NOT NULL`,
        `ALTER TABLE exp_notificaciones ADD COLUMN IF NOT EXISTS plazo_dias INTEGER`,
        `ALTER TABLE exp_notificaciones ADD COLUMN IF NOT EXISTS plazo_unidad VARCHAR(10)`,
        `ALTER TABLE exp_notificaciones ADD COLUMN IF NOT EXISTS task_id UUID`,
        `ALTER TABLE exp_notificaciones ADD COLUMN IF NOT EXISTS email_id UUID`,
        `ALTER TABLE expediente_apuntes ADD COLUMN IF NOT EXISTS categoria VARCHAR(20) NOT NULL DEFAULT 'otro'`,
        `ALTER TABLE expediente_apuntes ADD COLUMN IF NOT EXISTS factura_id UUID`,
        `ALTER TABLE expedientes ADD COLUMN IF NOT EXISTS contrario_nif VARCHAR(30)`,
        `CREATE TABLE IF NOT EXISTS org_plazos_config (
           organizacion_id UUID PRIMARY KEY REFERENCES organizaciones(id) ON DELETE CASCADE,
           excluir_agosto  BOOLEAN NOT NULL DEFAULT true,
           excluir_navidad BOOLEAN NOT NULL DEFAULT true,
           updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW())`,
        `CREATE TABLE IF NOT EXISTS org_festivos (
           organizacion_id UUID NOT NULL REFERENCES organizaciones(id) ON DELETE CASCADE,
           fecha           DATE NOT NULL,
           nombre          VARCHAR(120),
           PRIMARY KEY (organizacion_id, fecha))`,
        `CREATE TABLE IF NOT EXISTS expediente_etapas (
           id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
           organizacion_id UUID NOT NULL REFERENCES organizaciones(id) ON DELETE CASCADE,
           tipo            VARCHAR(60) NOT NULL,
           nombre          VARCHAR(200) NOT NULL,
           orden           INTEGER NOT NULL DEFAULT 0,
           UNIQUE (organizacion_id, tipo, nombre))`,
        `CREATE TABLE IF NOT EXISTS expediente_plantillas_tareas (
           id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
           organizacion_id UUID NOT NULL REFERENCES organizaciones(id) ON DELETE CASCADE,
           tipo            VARCHAR(60) NOT NULL,
           etapa           VARCHAR(200),
           titulo          VARCHAR(300) NOT NULL,
           tipo_tarea      VARCHAR(50) NOT NULL DEFAULT 'otro',
           dias            INTEGER,
           habiles         BOOLEAN NOT NULL DEFAULT true,
           prioridad       VARCHAR(10) NOT NULL DEFAULT 'media',
           orden           INTEGER NOT NULL DEFAULT 0)`,
        `CREATE INDEX IF NOT EXISTS idx_exp_plantillas_tareas ON expediente_plantillas_tareas (organizacion_id, tipo)`,
        `CREATE TABLE IF NOT EXISTS firmas_documentos (
           id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
           organizacion_id UUID NOT NULL REFERENCES organizaciones(id) ON DELETE CASCADE,
           expediente_id   UUID NOT NULL REFERENCES expedientes(id) ON DELETE CASCADE,
           file_id         UUID NOT NULL,
           documento       VARCHAR(300) NOT NULL,
           token           VARCHAR(64) NOT NULL UNIQUE,
           estado          VARCHAR(20) NOT NULL DEFAULT 'pendiente',
           firmante_nombre VARCHAR(200) NOT NULL,
           firmante_email  VARCHAR(200),
           firmante_nif    VARCHAR(30),
           hash_original   VARCHAR(64),
           pdf_original    BYTEA,
           firmado_at      TIMESTAMPTZ,
           firmado_ip      VARCHAR(80),
           firmado_agente  TEXT,
           signed_file_id  UUID,
           expires_at      TIMESTAMPTZ NOT NULL DEFAULT NOW() + INTERVAL '30 days',
           created_by      VARCHAR(150),
           created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW())`,
        `CREATE INDEX IF NOT EXISTS idx_firmas_documentos_exp ON firmas_documentos (expediente_id, created_at DESC)`,
      ]) {
        await client.query(sql);
      }
    } catch (e: any) {
      console.warn('⚠️  ficha del expediente encadenada:', e?.message || e);
    }

    // ── Rutas de tramitación (16/12/2026) ────────────────────────────────
    // Etapas y tareas por procedimiento (juicio ordinario, medidas de apoyo,
    // despido…) que se eligen en cada expediente (services/rutasExpediente.ts).
    try {
      for (const sql of [
        `CREATE TABLE IF NOT EXISTS expediente_rutas (
           id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
           organizacion_id UUID NOT NULL REFERENCES organizaciones(id) ON DELETE CASCADE,
           clave           VARCHAR(60),
           nombre          VARCHAR(200) NOT NULL,
           descripcion     TEXT NOT NULL DEFAULT '',
           tipo            VARCHAR(60),
           palabras        JSONB NOT NULL DEFAULT '[]',
           etapas          JSONB NOT NULL DEFAULT '[]',
           al_abrir        JSONB NOT NULL DEFAULT '[]',
           orden           INTEGER NOT NULL DEFAULT 0,
           archivada       BOOLEAN NOT NULL DEFAULT false,
           created_by      VARCHAR(150),
           created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
           updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW())`,
        `CREATE UNIQUE INDEX IF NOT EXISTS idx_expediente_rutas_clave ON expediente_rutas (organizacion_id, clave) WHERE clave IS NOT NULL`,
        `CREATE INDEX IF NOT EXISTS idx_expediente_rutas_org ON expediente_rutas (organizacion_id, archivada, orden)`,
        `ALTER TABLE expedientes ADD COLUMN IF NOT EXISTS ruta_id UUID`,
        `CREATE INDEX IF NOT EXISTS idx_expedientes_ruta ON expedientes (ruta_id) WHERE ruta_id IS NOT NULL`,
        // Ruta que se pone sola según el tipo de asunto («asunto:…») o, si no
        // tiene, el tipo de expediente («tipo:…») (17/12/2026).
        `CREATE TABLE IF NOT EXISTS expediente_rutas_auto (
           organizacion_id UUID NOT NULL REFERENCES organizaciones(id) ON DELETE CASCADE,
           clave           VARCHAR(200) NOT NULL,
           ruta_id         UUID NOT NULL REFERENCES expediente_rutas(id) ON DELETE CASCADE,
           updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
           PRIMARY KEY (organizacion_id, clave))`,
        `CREATE TABLE IF NOT EXISTS expediente_rutas_auto_inicio (
           organizacion_id UUID PRIMARY KEY REFERENCES organizaciones(id) ON DELETE CASCADE,
           created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW())`,
      ]) {
        await client.query(sql);
      }
    } catch (e: any) {
      console.warn('⚠️  rutas de tramitación:', e?.message || e);
    }

    // ── Cuenta del cliente (21/12/2026) ──
    // Además de la cuenta de cada expediente, la general del cliente: lo que
    // no es de un asunto concreto (provisiones generales, honorarios por
    // cliente como los lleva MN Program…). Se ve junto con las de sus
    // expedientes y en «Pendiente de cobro» cuenta una sola vez.
    try {
      await client.query(
        `CREATE TABLE IF NOT EXISTS cliente_apuntes (
           id              UUID          PRIMARY KEY DEFAULT uuid_generate_v4(),
           organizacion_id UUID          NOT NULL REFERENCES organizaciones(id) ON DELETE CASCADE,
           cliente_id      UUID          NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
           concepto        VARCHAR(300)  NOT NULL,
           categoria       VARCHAR(20)   NOT NULL DEFAULT 'otro',
           tipo            VARCHAR(10)   NOT NULL DEFAULT 'cargo' CHECK (tipo IN ('cargo', 'abono')),
           importe         NUMERIC(12,2) NOT NULL DEFAULT 0,
           fecha           DATE          NOT NULL DEFAULT CURRENT_DATE,
           notas           TEXT,
           factura_id      UUID,
           created_by      VARCHAR(150)  NOT NULL DEFAULT 'SYSTEM',
           created_at      TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
           updated_at      TIMESTAMPTZ   NOT NULL DEFAULT NOW())`);
      await client.query(`CREATE INDEX IF NOT EXISTS idx_cliente_apuntes ON cliente_apuntes (organizacion_id, cliente_id, fecha DESC)`);
    } catch (e: any) {
      console.warn('⚠️  cuenta del cliente:', e?.message || e);
    }

    // ── Tarjetas del despacho (21/12/2026) ──
    // Las tarjetas de crédito/débito del despacho y lo que se paga con ellas.
    // Del número solo se guardan los 4 últimos dígitos (nunca el número
    // completo). Un cargo puede pasarse a la cuenta de un expediente como
    // gasto/suplido: entonces se crea su apunte y se mantiene sincronizado.
    try {
      await client.query(
        `CREATE TABLE IF NOT EXISTS tesoreria_tarjetas (
           id              UUID          PRIMARY KEY DEFAULT uuid_generate_v4(),
           organizacion_id UUID          NOT NULL REFERENCES organizaciones(id) ON DELETE CASCADE,
           nombre          VARCHAR(120)  NOT NULL,
           banco           VARCHAR(120),
           ultimos4        CHAR(4),
           titular         VARCHAR(150),
           tipo            VARCHAR(10)   NOT NULL DEFAULT 'credito' CHECK (tipo IN ('credito', 'debito')),
           limite          NUMERIC(12,2),
           dia_cargo       SMALLINT      CHECK (dia_cargo BETWEEN 1 AND 31),
           activa          BOOLEAN       NOT NULL DEFAULT TRUE,
           notas           TEXT,
           created_by      VARCHAR(150)  NOT NULL DEFAULT 'SYSTEM',
           created_at      TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
           updated_at      TIMESTAMPTZ   NOT NULL DEFAULT NOW())`);
      await client.query(`CREATE INDEX IF NOT EXISTS idx_tes_tarjetas_org ON tesoreria_tarjetas (organizacion_id)`);
      await client.query(
        `CREATE TABLE IF NOT EXISTS tesoreria_tarjeta_cargos (
           id              UUID          PRIMARY KEY DEFAULT uuid_generate_v4(),
           organizacion_id UUID          NOT NULL REFERENCES organizaciones(id) ON DELETE CASCADE,
           tarjeta_id      UUID          NOT NULL REFERENCES tesoreria_tarjetas(id) ON DELETE CASCADE,
           fecha           DATE          NOT NULL DEFAULT CURRENT_DATE,
           concepto        VARCHAR(300)  NOT NULL,
           importe         NUMERIC(12,2) NOT NULL DEFAULT 0,
           categoria       VARCHAR(20)   NOT NULL DEFAULT 'despacho',
           expediente_id   UUID          REFERENCES expedientes(id) ON DELETE SET NULL,
           apunte_id       UUID,
           justificante    BOOLEAN       NOT NULL DEFAULT FALSE,
           notas           TEXT,
           created_by      VARCHAR(150)  NOT NULL DEFAULT 'SYSTEM',
           created_at      TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
           updated_at      TIMESTAMPTZ   NOT NULL DEFAULT NOW())`);
      await client.query(`CREATE INDEX IF NOT EXISTS idx_tes_cargos ON tesoreria_tarjeta_cargos (organizacion_id, tarjeta_id, fecha DESC)`);
    } catch (e: any) {
      console.warn('⚠️  tarjetas del despacho:', e?.message || e);
    }

    // ── Tareas de etapa que volvían a aparecer (17/12/2026) ──
    // Para no repetir una tarea de plantilla se miraba si existía la tarea:
    // si alguien la borraba, al volver a la etapa o cambiar de ruta se creaba
    // otra vez. Ahora queda apuntado que esa plantilla ya generó su tarea.
    try {
      await client.query(
        `CREATE TABLE IF NOT EXISTS expediente_tareas_generadas (
           expediente_id UUID NOT NULL REFERENCES expedientes(id) ON DELETE CASCADE,
           plantilla_id  UUID NOT NULL,
           created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
           PRIMARY KEY (expediente_id, plantilla_id))`);
      await client.query(
        `INSERT INTO expediente_tareas_generadas (expediente_id, plantilla_id)
         SELECT DISTINCT t.expediente_id, t.plantilla_id FROM client_tasks t
           JOIN expedientes e ON e.id = t.expediente_id
          WHERE t.plantilla_id IS NOT NULL
         ON CONFLICT DO NOTHING`);
    } catch (e: any) {
      console.warn('⚠️  tareas generadas:', e?.message || e);
    }

    // ── Instagram: adjuntos, reacciones y «visto» en los mensajes (02/12/2026) ──
    try {
      for (const sql of [
        `CREATE TABLE IF NOT EXISTS instagram_dm_archivos (
           token           VARCHAR(64) PRIMARY KEY,
           organizacion_id UUID NOT NULL,
           nombre          VARCHAR(300),
           mimetype        VARCHAR(120) NOT NULL,
           tamano          INTEGER NOT NULL,
           datos           BYTEA NOT NULL,
           created_by      VARCHAR(150),
           created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW())`,
        `ALTER TABLE instagram_mensajes ADD COLUMN IF NOT EXISTS reaccion_cliente VARCHAR(40)`,
        `ALTER TABLE instagram_mensajes ADD COLUMN IF NOT EXISTS reaccion_nuestra VARCHAR(40)`,
        `ALTER TABLE instagram_contactos ADD COLUMN IF NOT EXISTS visto_at TIMESTAMPTZ`,
        `ALTER TABLE instagram_cuentas ADD COLUMN IF NOT EXISTS webhook_campos VARCHAR(40)`,
        // Respuestas a un mensaje concreto y borrados detectados al sincronizar (02/12/2026).
        `ALTER TABLE instagram_mensajes ADD COLUMN IF NOT EXISTS responde_a_mid VARCHAR(400)`,
        `ALTER TABLE instagram_mensajes ADD COLUMN IF NOT EXISTS visto_en_sync BOOLEAN NOT NULL DEFAULT FALSE`,
        // Asistente con IA de Instagram (03/12/2026): services/instagramBot.ts.
        `ALTER TABLE instagram_mensajes ADD COLUMN IF NOT EXISTS automatico BOOLEAN NOT NULL DEFAULT FALSE`,
        `ALTER TABLE instagram_contactos ADD COLUMN IF NOT EXISTS bot_desactivado BOOLEAN NOT NULL DEFAULT FALSE`,
        `ALTER TABLE instagram_contactos ADD COLUMN IF NOT EXISTS bot_ultimo_mid VARCHAR(400)`,
        `ALTER TABLE instagram_contactos ADD COLUMN IF NOT EXISTS bot_dia DATE`,
        `ALTER TABLE instagram_contactos ADD COLUMN IF NOT EXISTS bot_respuestas_dia INTEGER NOT NULL DEFAULT 0`,
        `ALTER TABLE instagram_contactos ADD COLUMN IF NOT EXISTS abogado_turno VARCHAR(150)`,
        `ALTER TABLE instagram_contactos ADD COLUMN IF NOT EXISTS bot_reactivado_at TIMESTAMPTZ`,
        `ALTER TABLE instagram_contactos ADD COLUMN IF NOT EXISTS equipo_escribiendo_at TIMESTAMPTZ`,
      ]) {
        await client.query(sql);
      }
    } catch (e: any) {
      console.warn('⚠️  instagram adjuntos:', e?.message || e);
    }

    // ── Pagos y cobros en efectivo del expediente (03/12/2026) ────────────
    // Recibo firmado por la persona que recibe o entrega el dinero (en
    // pantalla o con una tableta Wacom STU). Numerado por despacho y año;
    // el PDF firmado se guarda aquí y además en los adjuntos del expediente.
    try {
      for (const sql of [
        `CREATE TABLE IF NOT EXISTS recibos_efectivo (
           id               UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
           organizacion_id  UUID NOT NULL REFERENCES organizaciones(id) ON DELETE CASCADE,
           expediente_id    UUID NOT NULL REFERENCES expedientes(id) ON DELETE CASCADE,
           anio             INTEGER NOT NULL,
           numero           INTEGER NOT NULL,
           tipo             VARCHAR(10) NOT NULL CHECK (tipo IN ('pago','cobro')),
           persona_origen   VARCHAR(20) NOT NULL DEFAULT 'otro',
           persona_ref      UUID,
           persona_nombre   VARCHAR(250) NOT NULL,
           persona_documento VARCHAR(30),
           concepto         VARCHAR(300) NOT NULL,
           importe          NUMERIC(12,2) NOT NULL CHECK (importe > 0),
           lugar            VARCHAR(120),
           texto            TEXT NOT NULL,
           estado           VARCHAR(12) NOT NULL DEFAULT 'firmado',
           dispositivo      VARCHAR(30),
           firma_png        BYTEA,
           pdf              BYTEA,
           hash_pdf         VARCHAR(64),
           file_id          UUID,
           apunte_id        UUID,
           firmado_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
           firmado_ip       VARCHAR(80),
           anulado_at       TIMESTAMPTZ,
           anulado_por      VARCHAR(150),
           created_by       VARCHAR(150),
           created_by_nombre VARCHAR(200),
           created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
           UNIQUE (organizacion_id, anio, numero))`,
        `CREATE INDEX IF NOT EXISTS idx_recibos_efectivo_exp ON recibos_efectivo (expediente_id, created_at DESC)`,
        `CREATE TABLE IF NOT EXISTS recibos_efectivo_plantillas (
           organizacion_id  UUID NOT NULL REFERENCES organizaciones(id) ON DELETE CASCADE,
           tipo             VARCHAR(10) NOT NULL CHECK (tipo IN ('pago','cobro')),
           texto            TEXT NOT NULL,
           updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
           PRIMARY KEY (organizacion_id, tipo))`,
      ]) {
        await client.query(sql);
      }
    } catch (e: any) {
      console.warn('⚠️  recibos en efectivo:', e?.message || e);
    }

    // ── Movimientos bancarios en Dominica (09/12/2026) ─────────────────────
    // Las cuentas son las de Tesorería (billing_bank_accounts). Los movimientos
    // entran importando el extracto (Norma 43 o Excel/CSV) y, más adelante,
    // por un agregador PSD2 (origen = 'psd2'). «huella» evita duplicados al
    // volver a importar el mismo periodo.
    try {
      for (const sql of [
        `ALTER TABLE billing_bank_accounts ADD COLUMN IF NOT EXISTS n43_cuenta VARCHAR(20)`,
        `ALTER TABLE billing_bank_accounts ADD COLUMN IF NOT EXISTS saldo_fecha DATE`,
        `ALTER TABLE billing_bank_accounts ADD COLUMN IF NOT EXISTS origen VARCHAR(20) NOT NULL DEFAULT 'manual'`,
        `ALTER TABLE billing_bank_accounts ADD COLUMN IF NOT EXISTS proveedor VARCHAR(40)`,
        `ALTER TABLE billing_bank_accounts ADD COLUMN IF NOT EXISTS proveedor_cuenta_id VARCHAR(200)`,
        `CREATE TABLE IF NOT EXISTS bank_importaciones (
           id               UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
           organizacion_id  UUID NOT NULL REFERENCES organizaciones(id) ON DELETE CASCADE,
           archivo          VARCHAR(300),
           formato          VARCHAR(20) NOT NULL,
           nuevos           INTEGER NOT NULL DEFAULT 0,
           duplicados       INTEGER NOT NULL DEFAULT 0,
           created_by       VARCHAR(150),
           created_by_nombre VARCHAR(200),
           created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW())`,
        `CREATE TABLE IF NOT EXISTS bank_movimientos (
           id               UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
           organizacion_id  UUID NOT NULL REFERENCES organizaciones(id) ON DELETE CASCADE,
           cuenta_id        UUID NOT NULL REFERENCES billing_bank_accounts(id) ON DELETE CASCADE,
           importacion_id   UUID REFERENCES bank_importaciones(id) ON DELETE SET NULL,
           origen           VARCHAR(20) NOT NULL DEFAULT 'n43',
           fecha            DATE NOT NULL,
           fecha_valor      DATE,
           concepto         TEXT NOT NULL DEFAULT '',
           concepto_comun   VARCHAR(4),
           referencia1      VARCHAR(40),
           referencia2      VARCHAR(40),
           documento        VARCHAR(20),
           importe          NUMERIC(14,2) NOT NULL,
           saldo            NUMERIC(14,2),
           huella           VARCHAR(64) NOT NULL,
           estado           VARCHAR(12) NOT NULL DEFAULT 'pendiente',
           categoria        VARCHAR(60),
           expediente_id    UUID REFERENCES expedientes(id) ON DELETE SET NULL,
           factura_id       UUID REFERENCES facturacion_facturas(id) ON DELETE SET NULL,
           apunte_id        UUID,
           notas            TEXT,
           gestionado_por   VARCHAR(200),
           gestionado_at    TIMESTAMPTZ,
           created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
           UNIQUE (cuenta_id, huella))`,
        `CREATE INDEX IF NOT EXISTS idx_bank_mov_org_fecha ON bank_movimientos (organizacion_id, fecha DESC)`,
        `CREATE INDEX IF NOT EXISTS idx_bank_mov_cuenta ON bank_movimientos (cuenta_id, fecha DESC)`,
        `CREATE INDEX IF NOT EXISTS idx_bank_mov_expediente ON bank_movimientos (expediente_id) WHERE expediente_id IS NOT NULL`,
      ]) {
        await client.query(sql);
      }
    } catch (e: any) {
      console.warn('⚠️  movimientos bancarios:', e?.message || e);
    }

    // ── Expedientes y Dashboard: funciones nuevas (15/12/2026) ──
    // expediente_contrarios: varias partes contrarias por expediente. Los campos
    // de siempre (expedientes.contrario, contrario_nif, abogado_contrario y
    // procurador_contrario) se mantienen al día desde aquí, porque los leen las
    // plantillas, Vistas, la IA, la búsqueda y la migración.
    // expedientes.abogado_user_id: abogado responsable como usuario de Dominica
    // (abogado_propio sigue guardando el nombre, para las plantillas).
    // expediente_vistas_guardadas: filtros guardados de la lista de cada usuario.
    // resumen_semanal_envios: un resumen por persona y semana, nunca dos.
    try {
      for (const sql of [
        `CREATE TABLE IF NOT EXISTS expediente_contrarios (
           id               UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
           organizacion_id  UUID NOT NULL REFERENCES organizaciones(id) ON DELETE CASCADE,
           expediente_id    UUID NOT NULL REFERENCES expedientes(id) ON DELETE CASCADE,
           orden            INTEGER NOT NULL DEFAULT 0,
           nombre           VARCHAR(300) NOT NULL,
           nif              VARCHAR(30),
           rol              VARCHAR(40),
           abogado          VARCHAR(200),
           procurador       VARCHAR(200),
           notas            TEXT,
           created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
           updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
         )`,
        `CREATE INDEX IF NOT EXISTS idx_exp_contrarios_exp ON expediente_contrarios (expediente_id, orden)`,
        `ALTER TABLE expedientes ADD COLUMN IF NOT EXISTS abogado_user_id VARCHAR(150)`,
        `CREATE INDEX IF NOT EXISTS idx_expedientes_abogado_user ON expedientes (organizacion_id, abogado_user_id) WHERE abogado_user_id IS NOT NULL`,
        `CREATE TABLE IF NOT EXISTS expediente_vistas_guardadas (
           id               UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
           organizacion_id  UUID NOT NULL REFERENCES organizaciones(id) ON DELETE CASCADE,
           user_id          VARCHAR(150) NOT NULL,
           nombre           VARCHAR(80) NOT NULL,
           filtros          JSONB NOT NULL DEFAULT '{}'::jsonb,
           created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
         )`,
        `CREATE INDEX IF NOT EXISTS idx_exp_vistas_user ON expediente_vistas_guardadas (organizacion_id, user_id)`,
        // Idioma del correo y de la página de firma (16/12/2026)
        `ALTER TABLE firmas_documentos ADD COLUMN IF NOT EXISTS idioma VARCHAR(5)`,
        // Varios firmantes por envío (18/12/2026): misma «grupo_id», orden de
        // firma (si en_orden, cada uno espera al anterior), la firma de cada
        // uno hasta que firman todos y se genera un único PDF, y el correo
        // que queda pendiente de mandar cuando le llega el turno.
        `ALTER TABLE firmas_documentos ADD COLUMN IF NOT EXISTS grupo_id UUID`,
        `ALTER TABLE firmas_documentos ADD COLUMN IF NOT EXISTS orden INTEGER NOT NULL DEFAULT 1`,
        `ALTER TABLE firmas_documentos ADD COLUMN IF NOT EXISTS en_orden BOOLEAN NOT NULL DEFAULT FALSE`,
        `ALTER TABLE firmas_documentos ADD COLUMN IF NOT EXISTS firma_png BYTEA`,
        `ALTER TABLE firmas_documentos ADD COLUMN IF NOT EXISTS correo_pendiente BOOLEAN NOT NULL DEFAULT FALSE`,
        `ALTER TABLE firmas_documentos ADD COLUMN IF NOT EXISTS mensaje TEXT`,
        `ALTER TABLE firmas_documentos ADD COLUMN IF NOT EXISTS enlace_base VARCHAR(300)`,
        `CREATE INDEX IF NOT EXISTS idx_firmas_documentos_grupo ON firmas_documentos (grupo_id) WHERE grupo_id IS NOT NULL`,
        // Adjuntos de tareas también en Drive/Dropbox del despacho (16/12/2026)
        `ALTER TABLE task_files ADD COLUMN IF NOT EXISTS storage_provider VARCHAR(20)`,
        `ALTER TABLE task_files ADD COLUMN IF NOT EXISTS drive_file_id VARCHAR(200)`,
        `ALTER TABLE task_files ADD COLUMN IF NOT EXISTS dropbox_file_id VARCHAR(300)`,
        `CREATE TABLE IF NOT EXISTS resumen_semanal_envios (
           organizacion_id  UUID NOT NULL REFERENCES organizaciones(id) ON DELETE CASCADE,
           user_id          VARCHAR(150) NOT NULL,
           semana           DATE NOT NULL,
           enviado_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
           PRIMARY KEY (organizacion_id, user_id, semana)
         )`,
      ]) {
        await client.query(sql);
      }
    } catch (e: any) {
      console.warn('⚠️  expedientes/dashboard 15-12:', e?.message || e);
    }
    // Con varias partes contrarias, «contrario» guarda todos los nombres y 200
    // caracteres se quedan cortos. La vista v_expedientes (solo para mirar la BD
    // en Supabase; la app no la usa) depende de la columna: se quita, se amplía
    // la columna y se vuelve a crear igual. Solo la primera vez.
    try {
      const { rows: [col] } = await client.query(
        `SELECT character_maximum_length AS n FROM information_schema.columns WHERE table_name = 'expedientes' AND column_name = 'contrario' AND table_schema = current_schema()`,
      );
      if (col && col.n !== null && Number(col.n) < 1000) {
        await client.query(`DROP VIEW IF EXISTS v_expedientes`);
        await client.query(`ALTER TABLE expedientes ALTER COLUMN contrario TYPE VARCHAR(1000)`);
        await client.query(`CREATE OR REPLACE VIEW v_expedientes AS SELECT e.*, o.nombre AS organizacion_nombre FROM expedientes e JOIN organizaciones o ON o.id = e.organizacion_id`);
      }
    } catch (e: any) {
      console.warn('⚠️  ampliar expedientes.contrario:', e?.message || e);
    }

    // ── Correos adjuntos, clientes vinculados y migraciones (11/12/2026) ──
    // correos_adjuntos: correos archivados en la ficha de un cliente o de un
    // expediente (los traídos de MN Program o subidos como .eml). No son los
    // del buzón conectado (tabla emails): estos no se sincronizan con nada.
    // expediente_clientes: otros clientes del despacho que intervienen en un
    // expediente además del titular (expedientes.cliente_id).
    // migracion_lotes / migracion_items: cada importación desde otro programa
    // y qué creó, con la fila original, para poder rastrearla y deshacerla.
    try {
      for (const sql of [
        `CREATE TABLE IF NOT EXISTS correos_adjuntos (
           id               UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
           organizacion_id  UUID NOT NULL REFERENCES organizaciones(id) ON DELETE CASCADE,
           cliente_id       UUID REFERENCES entities(id) ON DELETE CASCADE,
           expediente_id    UUID REFERENCES expedientes(id) ON DELETE CASCADE,
           direccion        VARCHAR(12) NOT NULL DEFAULT 'recibido',
           de               TEXT,
           para             TEXT,
           cc               TEXT,
           cco              TEXT,
           asunto           TEXT,
           fecha            TIMESTAMPTZ,
           cuerpo_html      TEXT,
           cuerpo_texto     TEXT,
           message_id       TEXT,
           adjuntos         JSONB NOT NULL DEFAULT '[]'::jsonb,
           origen           VARCHAR(20) NOT NULL DEFAULT 'manual',
           origen_ref       JSONB,
           created_by       VARCHAR(150),
           created_by_nombre VARCHAR(200),
           created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
           CHECK (cliente_id IS NOT NULL OR expediente_id IS NOT NULL))`,
        `CREATE INDEX IF NOT EXISTS idx_correos_adj_exp ON correos_adjuntos (expediente_id, fecha DESC) WHERE expediente_id IS NOT NULL`,
        `CREATE INDEX IF NOT EXISTS idx_correos_adj_cli ON correos_adjuntos (cliente_id, fecha DESC) WHERE cliente_id IS NOT NULL`,
        `CREATE TABLE IF NOT EXISTS expediente_clientes (
           expediente_id    UUID NOT NULL REFERENCES expedientes(id) ON DELETE CASCADE,
           cliente_id       UUID NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
           rol              VARCHAR(80),
           created_by       VARCHAR(200),
           created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
           PRIMARY KEY (expediente_id, cliente_id))`,
        `CREATE INDEX IF NOT EXISTS idx_expediente_clientes_cli ON expediente_clientes (cliente_id)`,
        `CREATE TABLE IF NOT EXISTS migracion_lotes (
           id               UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
           organizacion_id  UUID NOT NULL REFERENCES organizaciones(id) ON DELETE CASCADE,
           origen           VARCHAR(60) NOT NULL,
           descripcion      TEXT,
           estado           VARCHAR(20) NOT NULL DEFAULT 'en_curso',
           resumen          JSONB,
           avisos           JSONB,
           created_by       VARCHAR(150),
           created_by_nombre VARCHAR(200),
           created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
           deshecho_at      TIMESTAMPTZ,
           deshecho_por     VARCHAR(200))`,
        `CREATE TABLE IF NOT EXISTS migracion_items (
           id               UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
           lote_id          UUID NOT NULL REFERENCES migracion_lotes(id) ON DELETE CASCADE,
           orden            INTEGER NOT NULL,
           tabla_destino    VARCHAR(60) NOT NULL,
           registro_id      TEXT NOT NULL,
           origen_tabla     VARCHAR(80),
           origen_clave     TEXT,
           origen_datos     JSONB,
           created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW())`,
        `CREATE INDEX IF NOT EXISTS idx_migracion_items_lote ON migracion_items (lote_id, orden)`,
        `CREATE INDEX IF NOT EXISTS idx_migracion_items_registro ON migracion_items (tabla_destino, registro_id)`,
      ]) {
        await client.query(sql);
      }
    } catch (e: any) {
      console.warn('⚠️  correos adjuntos / migraciones:', e?.message || e);
    }

    // ── Permisos en schema public (requerido en PostgreSQL 15+) ────
    for (const grant of [
      `GRANT USAGE ON SCHEMA public TO admin`,
      `GRANT ALL ON ALL TABLES    IN SCHEMA public TO admin`,
      `GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO admin`,
    ]) {
      try { await client.query(grant); } catch (_e: any) {}
    }

    console.log('✅ Migraciones completadas correctamente.');
  } catch (error: any) {
       console.error('❌ Error durante las migraciones:', error?.message || String(error));
  } finally {
    if (client) client.release();
  }
}
