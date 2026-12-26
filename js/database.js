/**
 * Database Module - IndexedDB para almacenamiento local
 * Gestión de clientes y reparaciones offline
 */

const DB_NAME = 'GestionAppDB';
const DB_VERSION = 27;

function ensureDataUrl(val) {
    if (!val || typeof val !== 'string') return '';
    const trimmed = val.trim();
    if (!trimmed) return '';
    if (trimmed.startsWith('data:') || trimmed.startsWith('http://') || trimmed.startsWith('https://')) return trimmed;
    if (trimmed.startsWith('/') || trimmed.startsWith('file:') || trimmed.startsWith('content:')) return '';
    return 'data:image/png;base64,' + trimmed;
}

const CHECKLIST_KEY_MAP = {
  // Español
  "Pantalla": "screen", "Táctil": "touch", "Altavoz": "speaker",
  "Micrófono": "mic", "Botones": "buttons", "Cámara Trasera": "back_camera",
  "Cámara Frontal": "front_camera", "WiFi": "wifi", "Bluetooth": "bluetooth",
  "Batería": "battery", "Puerto Carga": "charging_port", "Auricular": "earpiece",
  "Vibración": "vibration", "Flash": "flash", "Sensores": "sensors",
  // English
  "Screen": "screen", "Touch": "touch", "Speaker": "speaker",
  "Microphone": "mic", "Buttons": "buttons", "Back Camera": "back_camera",
  "Front Camera": "front_camera", "WiFi": "wifi", "Bluetooth": "bluetooth",
  "Battery": "battery", "Charging Port": "charging_port", "Earpiece": "earpiece",
  "Vibration": "vibration", "Flash": "flash", "Sensors": "sensors",
  // Deutsch
  "Display": "screen", "Touch": "touch", "Lautsprecher": "speaker",
  "Mikrofon": "mic", "Tasten": "buttons", "Rückkamera": "back_camera",
  "Frontkamera": "front_camera", "WiFi": "wifi", "Bluetooth": "bluetooth",
  "Akku": "battery", "Ladeport": "charging_port", "Hörer": "earpiece",
  "Vibration": "vibration", "Blitz": "flash", "Sensoren": "sensors",
  // Français
  "Écran": "screen", "Tactile": "touch", "Haut-parleur": "speaker",
  "Micro": "mic", "Boutons": "buttons", "Caméra Arrière": "back_camera",
  "Caméra Avant": "front_camera", "WiFi": "wifi", "Bluetooth": "bluetooth",
  "Batterie": "battery", "Port de Charge": "charging_port", "Écouteur": "earpiece",
  "Vibration": "vibration", "Flash": "flash", "Capteurs": "sensors",
  // Português
  "Ecrã": "screen", "Tátil": "touch", "Altifalante": "speaker",
  "Microfone": "mic", "Botões": "buttons", "Câmara Traseira": "back_camera",
  "Câmara Frontal": "front_camera", "WiFi": "wifi", "Bluetooth": "bluetooth",
  "Bateria": "battery", "Porta de Carga": "charging_port", "Auscultador": "earpiece",
  "Vibração": "vibration", "Flash": "flash", "Sensores": "sensors"
};
const REV_CHECKLIST_KEY_MAP = {};
const UNIQUE_CANONICAL = new Set(Object.values(CHECKLIST_KEY_MAP));
for (const canonical of UNIQUE_CANONICAL) {
  REV_CHECKLIST_KEY_MAP[canonical] = canonical;
}
window.CHECKLIST_KEY_MAP = CHECKLIST_KEY_MAP;
window.REV_CHECKLIST_KEY_MAP = REV_CHECKLIST_KEY_MAP;

/**
 * Bidirectional status mapper delegates to shared module
 */
function cloudToLocalStatus(status) {
    return window.statusMapper.cloudToLocalStatus(status);
}

function localToCloudStatus(status) {
    return window.statusMapper.localToCloudStatus(status);
}

class Database {
    constructor() {
        this.db = null;
        this.isReady = false;
    }

    /**
     * Inicializa la base de datos IndexedDB
     */
    async init() {
        return new Promise((resolve, reject) => {
            const request = indexedDB.open(DB_NAME, DB_VERSION);

            request.onerror = () => {
                console.error('Error opening database:', request.error);
                reject(request.error);
            };

            request.onsuccess = async () => {
                this.db = request.result;
                this.isReady = true;

                // Asegurar que todos los registros tienen el campo deleted: 0 para ser indexados
                await this.repairMissingDeletedMarkers();

                // DEBUG: Mostrar datos de firma guardados durante la última importación
                try {
                    const _debugSig = localStorage.getItem('_debug_sig');
                    if (_debugSig) {
                        console.log('===== DEBUG FIRMAS (importación anterior) =====');
                        console.table(JSON.parse(_debugSig));
                        console.log('================================================');
                        localStorage.removeItem('_debug_sig');
                    }
                } catch (_e) {}

                this.ensureDefaultClient(); // Create default client if missing
                this.ensureDefaultConfig(); // Create default configs if missing
                await this.migrateLegacyCaja(); // v15: migrate old caja store to sessions + movimientos
                await this.syncExistingInvoiceRepairPrices(); // backfill repair prices from existing invoices
                await this.migrateLegacySucursalIds(); // migrate legacy duplicate branch UUIDs to central REPARALO UUID
                resolve(this.db);
            };

            request.onblocked = () => {
                console.warn('Database open BLOCKED. Please close other tabs/windows.');
                reject(new Error('Database blocked: Close other app instances and reload.'));
            };

            request.onupgradeneeded = (event) => {
                const db = event.target.result;

                // Crear store de clientes
                if (!db.objectStoreNames.contains('clientes')) {
                    const clientesStore = db.createObjectStore('clientes', { keyPath: 'id' });
                    clientesStore.createIndex('nombre', 'nombre', { unique: false });
                    clientesStore.createIndex('telefono', 'telefono', { unique: false });
                    clientesStore.createIndex('ultima_modificacion', 'ultima_modificacion', { unique: false });
                }

                // Crear store de reparaciones
                if (!db.objectStoreNames.contains('reparaciones')) {
                    const reparacionesStore = db.createObjectStore('reparaciones', { keyPath: 'id' });
                    reparacionesStore.createIndex('cliente_id', 'cliente_id', { unique: false });
                    reparacionesStore.createIndex('estado', 'estado', { unique: false });
                    reparacionesStore.createIndex('ultima_modificacion', 'ultima_modificacion', { unique: false });
                }

                // Crear store de facturas
                if (!db.objectStoreNames.contains('facturas')) {
                    const facturasStore = db.createObjectStore('facturas', { keyPath: 'id' });
                    facturasStore.createIndex('cliente_id', 'cliente_id', { unique: false });
                    facturasStore.createIndex('numero', 'numero', { unique: false });
                    facturasStore.createIndex('fecha', 'fecha', { unique: false });
                    facturasStore.createIndex('ultima_modificacion', 'ultima_modificacion', { unique: false });
                }

                // Crear store de productos (INVENTARIO)
                if (!db.objectStoreNames.contains('products')) {
                    const productsStore = db.createObjectStore('products', { keyPath: 'id' });
                    productsStore.createIndex('name', 'name', { unique: false });
                    productsStore.createIndex('sku', 'sku', { unique: false });
                    productsStore.createIndex('category', 'category', { unique: false });
                    productsStore.createIndex('stock', 'stock', { unique: false });
                    productsStore.createIndex('ultima_modificacion', 'ultima_modificacion', { unique: false });
                }

                // Crear store de usuarios (Gestion de Personal)
                if (!db.objectStoreNames.contains('users')) {
                    const usersStore = db.createObjectStore('users', { keyPath: 'id' });
                    usersStore.createIndex('role', 'role', { unique: false });
                    usersStore.createIndex('pin', 'pin', { unique: true });
                }

                // Crear store de configuración
                if (!db.objectStoreNames.contains('config')) {
                    db.createObjectStore('config', { keyPath: 'key' });
                }
                if (!db.objectStoreNames.contains('gastos')) {
                    const gastosStore = db.createObjectStore('gastos', { keyPath: 'id', autoIncrement: true });
                    gastosStore.createIndex('fecha', 'fecha', { unique: false });
                    gastosStore.createIndex('trimestre', 'trimestre', { unique: false });
                }
                if (!db.objectStoreNames.contains('ingresos_extra')) {
                    const ingresosStore = db.createObjectStore('ingresos_extra', { keyPath: 'id', autoIncrement: true });
                    ingresosStore.createIndex('fecha', 'fecha', { unique: false });
                    ingresosStore.createIndex('trimestre', 'trimestre', { unique: false });
                }

                // Crear store para handles (File System Access API)
                if (!db.objectStoreNames.contains('handles')) {
                    db.createObjectStore('handles', { keyPath: 'id' });
                }

                // Crear store de CITAS (NEW)
                if (!db.objectStoreNames.contains('citas')) {
                    const citasStore = db.createObjectStore('citas', { keyPath: 'id' });
                    citasStore.createIndex('fecha', 'fecha', { unique: false }); // TIMESTAMP
                    citasStore.createIndex('cliente_id', 'cliente_id', { unique: false });
                    citasStore.createIndex('ultima_modificacion', 'ultima_modificacion', { unique: false });
                }

                // Store para reparacion_items (sync independiente)
                if (!db.objectStoreNames.contains('reparacion_items')) {
                    const riStore = db.createObjectStore('reparacion_items', { keyPath: 'id' });
                    riStore.createIndex('reparacion_id', 'reparacion_id', { unique: false });
                    riStore.createIndex('ultima_modificacion', 'ultima_modificacion', { unique: false });
                }

                if (!db.objectStoreNames.contains('caja')) {
                    const cajaStore = db.createObjectStore('caja', { keyPath: 'id' });
                    cajaStore.createIndex('fecha', 'fecha', { unique: false });
                    cajaStore.createIndex('tipo', 'tipo', { unique: false }); // IN, OUT, OPEN, CLOSE
                    cajaStore.createIndex('ultima_modificacion', 'ultima_modificacion', { unique: false });
                }

                if (!db.objectStoreNames.contains('sucursales')) {
                    const sucursalesStore = db.createObjectStore('sucursales', { keyPath: 'id' });
                    sucursalesStore.createIndex('nombre', 'nombre', { unique: false });
                    sucursalesStore.createIndex('deleted', 'deleted', { unique: false });
                    sucursalesStore.createIndex('ultima_modificacion', 'ultima_modificacion', { unique: false });
                }

                // v15: Caja Sessions + Movimientos (Android-compatible)
                if (!db.objectStoreNames.contains('caja_sessions')) {
                    const csStore = db.createObjectStore('caja_sessions', { keyPath: 'id' });
                    csStore.createIndex('fechaApertura', 'fechaApertura', { unique: false });
                    csStore.createIndex('estado', 'estado', { unique: false }); // ABIERTA / CERRADA
                    csStore.createIndex('sucursalId', 'sucursalId', { unique: false });
                }
                if (!db.objectStoreNames.contains('caja_movimientos')) {
                    const cmStore = db.createObjectStore('caja_movimientos', { keyPath: 'id' });
                    cmStore.createIndex('sesionId', 'sesionId', { unique: false });
                    cmStore.createIndex('fecha', 'fecha', { unique: false });
                    cmStore.createIndex('tipo', 'tipo', { unique: false });
                }

                if (!db.objectStoreNames.contains('proveedores')) {
                    const proveedoresStore = db.createObjectStore('proveedores', { keyPath: 'id' });
                    proveedoresStore.createIndex('nombre', 'nombre', { unique: false });
                    proveedoresStore.createIndex('deleted', 'deleted', { unique: false });
                    proveedoresStore.createIndex('ultima_modificacion', 'ultima_modificacion', { unique: false });
                }

                // v16: Recordatorios
                if (!db.objectStoreNames.contains('recordatorios')) {
                    const recStore = db.createObjectStore('recordatorios', { keyPath: 'id' });
                    recStore.createIndex('fecha', 'fecha', { unique: false });
                    recStore.createIndex('completado', 'completado', { unique: false });
                    recStore.createIndex('ultima_modificacion', 'ultima_modificacion', { unique: false });
                }

                // v16: Stock movements
                if (!db.objectStoreNames.contains('stock_movements')) {
                    const smStore = db.createObjectStore('stock_movements', { keyPath: 'id' });
                    smStore.createIndex('productId', 'productId', { unique: false });
                    smStore.createIndex('fecha', 'fecha', { unique: false });
                    smStore.createIndex('tipo', 'tipo', { unique: false }); // ENTRADA / SALIDA / AJUSTE
                }

                // v17: Presupuestos (separate entity from facturas)
                if (!db.objectStoreNames.contains('presupuestos')) {
                    const psStore = db.createObjectStore('presupuestos', { keyPath: 'id' });
                    psStore.createIndex('clienteId', 'clienteId', { unique: false });
                    psStore.createIndex('fecha', 'fecha', { unique: false });
                    psStore.createIndex('estado', 'estado', { unique: false }); // pendiente / aprobado / rechazado / convertido
                    psStore.createIndex('numero', 'numero', { unique: false });
                    psStore.createIndex('ultima_modificacion', 'ultima_modificacion', { unique: false });
                }

                // v20: Fiscal periods store (Modelo 303/130 carry-forward)
                if (!db.objectStoreNames.contains('fiscal_periods')) {
                    const fpStore = db.createObjectStore('fiscal_periods', { keyPath: 'id' });
                    fpStore.createIndex('period', 'period', { unique: false }); // "2026-1T"
                    fpStore.createIndex('year', 'year', { unique: false });
                }

                // v22: Veri*Factu fiscal events store (Ley Antifraude)
                if (!db.objectStoreNames.contains('verifactu_eventos')) {
                    const vfStore = db.createObjectStore('verifactu_eventos', { keyPath: 'id' });
                    vfStore.createIndex('secuencia', 'secuencia', { unique: false });
                    vfStore.createIndex('numeroFactura', 'numeroFactura', { unique: false });
                    vfStore.createIndex('fechaEvento', 'fechaEvento', { unique: false });
                    vfStore.createIndex('tipo', 'tipo', { unique: false });
                }
                // v26: permitir múltiples tipos por periodo/sucursal (Android) y secuencias por sucursal
                if (db.objectStoreNames.contains('fiscal_periods')) {
                    const fpStore = event.target.transaction.objectStore('fiscal_periods');
                    if (fpStore.indexNames.contains('period')) fpStore.deleteIndex('period');
                    fpStore.createIndex('period', 'period', { unique: false });
                    fpStore.createIndex('sucursal_id', 'sucursal_id', { unique: false });
                }
                if (db.objectStoreNames.contains('verifactu_eventos')) {
                    const vfStore = event.target.transaction.objectStore('verifactu_eventos');
                    if (vfStore.indexNames.contains('secuencia')) vfStore.deleteIndex('secuencia');
                    vfStore.createIndex('secuencia', 'secuencia', { unique: false });
                    vfStore.createIndex('sucursalId', 'sucursalId', { unique: false });
                }

                // v23: Store de reclamaciones (Hojas de Reclamaciones)
                if (!db.objectStoreNames.contains('reclamaciones')) {
                    const recStore = db.createObjectStore('reclamaciones', { keyPath: 'id' });
                    recStore.createIndex('cliente_id', 'cliente_id', { unique: false });
                    recStore.createIndex('numero', 'numero', { unique: false });
                    recStore.createIndex('fecha', 'fecha', { unique: false });
                    recStore.createIndex('estado', 'estado', { unique: false });
                    recStore.createIndex('deleted', 'deleted', { unique: false });
                    recStore.createIndex('ultima_modificacion', 'ultima_modificacion', { unique: false });
                }

                // v24: Reservas de stock (compatibilidad sync Android)
                if (!db.objectStoreNames.contains('stock_reservations')) {
                    const srStore = db.createObjectStore('stock_reservations', { keyPath: 'id' });
                    srStore.createIndex('item_id', 'item_id', { unique: false });
                    srStore.createIndex('reparacion_id', 'reparacion_id', { unique: false });
                    srStore.createIndex('sucursal_id', 'sucursal_id', { unique: false });
                    srStore.createIndex('ultima_modificacion', 'ultima_modificacion', { unique: false });
                }

                // v25: Reclamaciones RMA (Android) + cierres fiscales
                if (!db.objectStoreNames.contains('reclamaciones_rma')) {
                    const rrStore = db.createObjectStore('reclamaciones_rma', { keyPath: 'id' });
                    rrStore.createIndex('reparacion_original_id', 'reparacion_original_id', { unique: false });
                    rrStore.createIndex('sucursal_id', 'sucursal_id', { unique: false });
                    rrStore.createIndex('estado', 'estado', { unique: false });
                    rrStore.createIndex('ultima_modificacion', 'ultima_modificacion', { unique: false });
                }
                if (!db.objectStoreNames.contains('fiscal_closings')) {
                    const fcStore = db.createObjectStore('fiscal_closings', { keyPath: 'id' });
                    fcStore.createIndex('sucursalId', 'sucursalId', { unique: false });
                    fcStore.createIndex('year', 'year', { unique: false });
                    fcStore.createIndex('quarter', 'quarter', { unique: false });
                    fcStore.createIndex('tipo', 'tipo', { unique: false });
                }
                if (!db.objectStoreNames.contains('fixed_assets')) {
                    const faStore = db.createObjectStore('fixed_assets', { keyPath: 'id' });
                    faStore.createIndex('sucursalId', 'sucursalId', { unique: false });
                    faStore.createIndex('fechaAdquisicion', 'fechaAdquisicion', { unique: false });
                }

                // ESTRUCTURAL: Asegurar índices 'deleted' y 'ultima_modificacion' en todos los stores para sync
                const storesToIndex = [
                    { name: 'clientes', fields: ['deleted'] },
                    { name: 'reparaciones', fields: ['deleted'] },
                    { name: 'facturas', fields: ['deleted'] },
                    { name: 'products', fields: ['deleted'] },
                    { name: 'citas', fields: ['deleted'] },
                    { name: 'reparacion_items', fields: ['deleted'] },
                    { name: 'sucursales', fields: ['deleted'] },
                    { name: 'proveedores', fields: ['deleted'] },
                    { name: 'presupuestos', fields: ['deleted'] },
                    { name: 'recordatorios', fields: ['deleted'] },
                    { name: 'stock_movements', fields: ['deleted', 'ultima_modificacion'] },
                    { name: 'users', fields: ['deleted', 'ultima_modificacion'] },
                    { name: 'config', fields: ['ultima_modificacion'] },
                    { name: 'gastos', fields: ['deleted', 'ultima_modificacion'] },
                    { name: 'ingresos_extra', fields: ['deleted', 'ultima_modificacion'] },
                    { name: 'caja_sessions', fields: ['deleted', 'ultima_modificacion'] },
                    { name: 'caja_movimientos', fields: ['deleted', 'ultima_modificacion'] }
                ];
                storesToIndex.forEach(({ name, fields }) => {
                    if (db.objectStoreNames.contains(name)) {
                        const store = event.target.transaction.objectStore(name);
                        fields.forEach(field => {
                            if (!store.indexNames.contains(field)) {
                                store.createIndex(field, field, { unique: false });
                            }
                        });
                    }
                });
            };
        });
    }

    /**
     * MIGRACIÓN: Asegurar que registros antiguos tengan deleted = 0 para ser indexados
     * Esto se ejecuta DESPUÉS de que la DB se abre.
     * FIX: Ahora es más agresivo recuperando datos con deleted nulo, string o false.
     */
    async repairMissingDeletedMarkers() {
        if (!this.db) return;

        const storesToOptimize = ['clientes', 'reparaciones', 'facturas', 'products', 'citas', 'reparacion_items', 'sucursales', 'proveedores', 'presupuestos', 'recordatorios', 'stock_movements', 'users', 'gastos', 'ingresos_extra', 'caja_sessions', 'caja_movimientos'];

        for (const storeName of storesToOptimize) {
            if (this.db.objectStoreNames.contains(storeName)) {
                try {
                    const transaction = this.db.transaction([storeName], 'readwrite');
                    const store = transaction.objectStore(storeName);
                    const request = store.openCursor();
                    let fixedCount = 0;

                    await new Promise((resolve, reject) => {
                        request.onsuccess = (e) => {
                            const cursor = e.target.result;
                            if (cursor) {
                                const record = cursor.value;
                                let needsUpdate = false;

                                // Check for missing or invalid 'deleted' flag
                                // We want strict number 0 or 1.
                                // If it is anything else (null, undefined, false, "0", "1", true), we fix it.
                                if (record.deleted === undefined || record.deleted === null) {
                                    record.deleted = 0; // Default to active
                                    needsUpdate = true;
                                } else if (typeof record.deleted !== 'number') {
                                    // Handle strings "0", "1" or booleans
                                    if (record.deleted == 1 || record.deleted === true || record.deleted === 'true') {
                                        record.deleted = 1;
                                    } else {
                                        record.deleted = 0;
                                    }
                                    needsUpdate = true;
                                }

                                if (needsUpdate) {
                                    cursor.update(record);
                                    fixedCount++;
                                }
                                cursor.continue();
                            } else {
                                resolve();
                            }
                        };
                        request.onerror = (e) => {
                            console.error(`Error repairing deleted markers in ${storeName}:`, e.target.error);
                            reject(e.target.error);
                        };
                        transaction.oncomplete = () => {
                            if (fixedCount > 0) console.log(`Fixed ${fixedCount} records in ${storeName}`);
                            resolve();
                        };
                        transaction.onerror = (e) => {
                            console.error(`Transaction error during repair in ${storeName}:`, e.target.error);
                            reject(e.target.error);
                        };
                    });
                } catch (e) {
                    console.error(`Failed to repair deleted markers for store ${storeName}:`, e);
                }
            }
        }
    }

    /**
     * Genera un UUID v4
     */
    generateUUID() {
        return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
            const r = Math.random() * 16 | 0;
            const v = c === 'x' ? r : (r & 0x3 | 0x8);
            return v.toString(16);
        });
    }

    /**
     * File System Handles Support
     */
    async saveDirectoryHandle(handle, key = 'backup_dir') {
        if (!this.db) await this.init();
        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction(['handles'], 'readwrite');
            const store = transaction.objectStore('handles');
            const request = store.put({ id: key, handle: handle });
            request.onsuccess = () => resolve();
            request.onerror = () => reject(request.error);
        });
    }

    async getDirectoryHandle(key = 'backup_dir') {
        if (!this.db) await this.init();
        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction(['handles'], 'readonly');
            const store = transaction.objectStore('handles');
            const request = store.get(key);
            request.onsuccess = () => resolve(request.result ? request.result.handle : null);
            request.onerror = () => reject(request.error);
        });
    }

    /**
     * Obtiene el timestamp actual en milisegundos
     */
    getTimestamp() {
        return Date.now();
    }

    /** Lee un registro crudo (incluye soft-deleted) para fusionar campos no presentes en formularios. */
    async getRawFromStore(storeName, id) {
        if (!this.db) await this.init();
        return new Promise((resolve, reject) => {
            try {
                const tx = this.db.transaction([storeName], 'readonly');
                const req = tx.objectStore(storeName).get(id);
                req.onsuccess = () => resolve(req.result || null);
                req.onerror = () => reject(req.error);
            } catch (e) { resolve(null); }
        });
    }

    // ==================== CLIENTES ====================

    /**
     * Obtiene todos los clientes
     */
    async getAllClientes() {
        return this.getAllActive('clientes');
    }

    /**
     * Obtiene un cliente por ID
     */
    async getCliente(id) {
        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction(['clientes'], 'readonly');
            const store = transaction.objectStore('clientes');
            const request = store.get(id);

            request.onsuccess = () => {
                const cliente = request.result;
                // Limpiar DNI concatenado por error durante la sincronización antigua
                if (cliente && cliente.nombre && cliente.dni) {
                    const dniRegex = new RegExp(`\\s*\\(DNI:${cliente.dni}\\)`, 'gi');
                    cliente.nombre = cliente.nombre.replace(dniRegex, '').trim();
                }
                resolve(cliente);
            };
            request.onerror = () => reject(request.error);
        });
    }

    /**
     * Crea o actualiza un cliente
     */
    async saveCliente(cliente) {
        const now = this.getTimestamp();
        const incoming = { ...cliente };

        if (cliente.id) {
            const existing = await this.getRawFromStore('clientes', cliente.id);
            if (existing) {
                cliente = { ...existing, ...cliente };
                if (incoming.apellido !== undefined && incoming.apellidos === undefined) cliente.apellidos = incoming.apellido || '';
                if (incoming.apellidos !== undefined && incoming.apellido === undefined) cliente.apellido = incoming.apellidos || '';
                if (incoming.apellido !== undefined) cliente.apellido = incoming.apellido || '';
            }
        }

        if (!cliente.id) {
            // Nuevo cliente
            cliente.id = this.generateUUID();
            cliente.fecha_creacion = now;
        }

        // Asignar user_id si hay sesión activa
        if (!cliente.user_id && typeof supabaseClient !== 'undefined') {
            try {
                const user = await supabaseClient.getUser();
                if (user) cliente.user_id = user.id;
            } catch (e) {
                console.warn('Could not set user_id', e);
            }
        }

        cliente.ultima_modificacion = now;

        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction(['clientes'], 'readwrite');
            const store = transaction.objectStore('clientes');
            const request = store.put(cliente);

            request.onsuccess = () => {
                if (typeof fileSync !== 'undefined') fileSync.syncTable('clientes');

                // Active Sync Trigger
                if (window.syncManager && !window.syncManager.isSyncing) {
                    setTimeout(() => window.syncManager.sync(false), 1000);
                }
                resolve(cliente);
            };
            request.onerror = () => reject(request.error);
        });
    }

    /**
     * Elimina un cliente
     */
    async deleteCliente(id) {
        // Proteger clientes del sistema contra borrado accidental
        if (id === 'CLIENTE_GENERAL') {
            console.warn('Intento de borrar Cliente General bloqueado');
            return;
        }

        // Primero eliminar reparaciones asociadas (Soft Delete también)
        const reparaciones = await this.getReparacionesByCliente(id);
        for (const rep of reparaciones) {
            await this.deleteReparacion(rep.id);
        }

        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction(['clientes'], 'readwrite');
            const store = transaction.objectStore('clientes');

            // Soft Delete: Get, Modify, Put
            const getReq = store.get(id);

            getReq.onsuccess = () => {
                const record = getReq.result;
                if (record) {
                    record.deleted = 1;
                    record.ultima_modificacion = this.getTimestamp();

                    const putReq = store.put(record);
                    putReq.onsuccess = () => {
                        if (typeof fileSync !== 'undefined') fileSync.syncTable('clientes');

                        // Active Sync Trigger
                        if (window.syncManager && !window.syncManager.isSyncing) {
                            setTimeout(() => window.syncManager.sync(false), 1000);
                        }
                        resolve(true);
                    };
                    putReq.onerror = () => reject(putReq.error);
                } else {
                    resolve(true); // Already gone
                }
            };
            getReq.onerror = () => reject(getReq.error);
        });
    }

    /**
     * Busca clientes por nombre o teléfono
     */
    async searchClientes(query) {
        if (!query) return this.getAllClientes();
        const clientes = await this.getAllClientes();
        const lowerQuery = query.toLowerCase();

        const results = clientes.filter(cliente => {
            const nameMatch = cliente.nombre && cliente.nombre.toLowerCase().includes(lowerQuery);
            const emailMatch = cliente.email && cliente.email.toLowerCase().includes(lowerQuery);
            const phoneMatch = cliente.telefono && cliente.telefono.includes(query);
            const dniMatch = cliente.dni && cliente.dni.toLowerCase().includes(lowerQuery);

            return nameMatch || emailMatch || phoneMatch || dniMatch;
        });

        return results.sort((a, b) => a.nombre.localeCompare(b.nombre));
    }

    /**
     * Obtiene solo los registros activos (no eliminados)
     * FIX: Bypass index completely to ensure visibility. Filter manually in memory.
     */
    async getAllActive(storeName) {
        return new Promise((resolve, reject) => {
            if (!this.db) { resolve([]); return; }
            const transaction = this.db.transaction([storeName], 'readonly');
            const store = transaction.objectStore(storeName);

            // We fetch ALL and filter manually. This is safer if the index is out of sync or data types are mixed.
            const request = store.getAll();

            request.onsuccess = () => {
                const results = request.result || [];
                // Filter safely: Exclude only if explicitly deleted
                const active = results.filter(r =>
                    r.deleted !== 1 &&
                    r.deleted !== true &&
                    r.deleted !== '1'
                );

                // Normalizar firmas en reparaciones al leer de IndexedDB
                if (storeName === 'reparaciones') {
                    active.forEach(r => {
                        const isDelivered = ['listo', 'entregado'].includes(r.estado);
                        const sigRaw = r.signature || r.signature_url || r.firma_url;
                        const fe = ensureDataUrl(r.firmaEntrada || r.firma_entrada || (!isDelivered ? sigRaw : null));
                        if (fe) { r.firmaEntrada = fe; r.firma_entrada = fe; }
                        const fr = ensureDataUrl(r.firmaRecogida || r.firma_recogida || (isDelivered ? sigRaw : null));
                        if (fr) { r.firmaRecogida = fr; r.firma_recogida = fr; }
                    });
                }

                // Limpiar DNI concatenado por error en los clientes
                if (storeName === 'clientes') {
                    active.forEach(c => {
                        if (c.nombre && c.dni) {
                            const dniRegex = new RegExp(`\\s*\\(DNI:${c.dni}\\)`, 'gi');
                            c.nombre = c.nombre.replace(dniRegex, '').trim();
                        }
                    });
                }

                // Filtrar clientes del sistema para que no aparezcan en la UI
                if (storeName === 'clientes') {
                    const filtered = active.filter(c => {
                        if (c.id === 'CLIENTE_GENERAL') return false;
                        const fullName = ((c.nombre || '') + ' ' + (c.apellido || '')).trim().toLowerCase();
                        return fullName !== 'cliente general';
                    });
                    resolve(filtered);
                } else {
                    resolve(active);
                }
            };
            request.onerror = () => reject(request.error);
        });
    }

    async ensureDefaultClient() {
        if (!this.db) return;
        try {
            // Buscar directamente por ID para evitar el filtro de getAllClientes/getAllActive
            const existing = await new Promise((resolve, reject) => {
                const tx = this.db.transaction(['clientes'], 'readonly');
                const store = tx.objectStore('clientes');
                const req = store.get('CLIENTE_GENERAL');
                req.onsuccess = () => resolve(req.result);
                req.onerror = () => reject(req.error);
            });

            if (existing && existing.deleted !== 1 && existing.deleted !== true && existing.deleted !== '1') {
                // Ya existe, no hacer nada
                return;
            }

            // No existe o está borrado, crear uno nuevo
            console.log('Creating default Walk-in Client...');
            const tx = this.db.transaction(['clientes'], 'readwrite');
            const store = tx.objectStore('clientes');
            store.put({
                id: 'CLIENTE_GENERAL',
                nombre: 'Cliente',
                apellido: 'General',
                telefono: '000000000',
                email: '',
                dni: '00000000T',
                direccion: 'Venta en Mostrador',
                notas: 'Cliente por defecto para ventas rápidas',
                fecha_creacion: this.getTimestamp(),
                ultima_modificacion: this.getTimestamp(),
                deleted: 0
            });
            await new Promise(r => tx.oncomplete = r);
        } catch (e) {
            console.error('Error ensuring default client:', e);
        }
    }

    /**
     * Asegura que existan configuraciones básicas
     */
    async ensureDefaultConfig() {
        if (!this.db) return;
        try {
            const printer = await this.getConfig('pos_printer_name');
            if (!printer) {
                console.log('DB: Setting default printer config...');
                await this.saveConfig('pos_printer_name', 'POS-58');
            }
        } catch (e) {
            console.error('Error ensuring default config:', e);
        }
    }

    // ===== MIGRATE LEGACY CAJA STORE (v15) =====
    async migrateLegacyCaja() {
        if (!this.db) return;
        try {
            // Check if migration already done
            const migrated = await this.getConfig('_caja_migrated_v15').catch(() => null);
            if (migrated === 'true') return;

            // Check if old caja store exists and has data
            if (!this.db.objectStoreNames.contains('caja')) return;
            const oldData = await this.getAllFromStore('caja');
            if (!oldData || oldData.length === 0) return;

            // Group old movements by session (OPEN/CLOSE pairs)
            const sorted = [...oldData].sort((a, b) => (a.fecha || 0) - (b.fecha || 0));
            let currentSession = null;
            const orphanMovs = [];

            for (const m of sorted) {
                const tipo = (m.tipo || '').toUpperCase();
                if (tipo === 'OPEN') {
                    // Start new session
                    const session = {
                        id: this.generateUUID(),
                        fechaApertura: m.fecha || Date.now(),
                        fechaCierre: null,
                        saldoInicial: Number(m.importe || 0),
                        saldoFinalEsperado: Number(m.importe || 0),
                        saldoFinalReal: null,
                        diferencia: null,
                        estado: 'ABIERTA',
                        notaCierre: '',
                        sucursalId: m.sucursalId || 'default'
                    };
                    await this.createCajaSession(Number(m.importe || 0), m.sucursalId || 'default');
                    currentSession = session;

                    // Add APERTURA movement
                    await this.addCajaMovimiento({
                        sesionId: session.id,
                        fecha: m.fecha || Date.now(),
                        tipo: 'APERTURA',
                        cantidad: Number(m.importe || 0),
                        concepto: m.concepto || 'Apertura de caja',
                        referenciaId: ''
                    });
                } else if (tipo === 'CLOSE' && currentSession) {
                    // Close session
                    currentSession.fechaCierre = m.fecha || Date.now();
                    currentSession.saldoFinalReal = Number(m.importe || 0);
                    currentSession.saldoFinalEsperado = await this._computeExpectedBalance(currentSession.id, currentSession.saldoInicial);
                    currentSession.diferencia = currentSession.saldoFinalReal - currentSession.saldoFinalEsperado;
                    currentSession.estado = 'CERRADA';
                    currentSession.notaCierre = m.concepto || '';
                    await this.closeCajaSession(currentSession.id, Number(m.importe || 0), m.concepto || '');
                    currentSession = null;
                } else {
                    orphanMovs.push(m);
                }
            }

            // Process orphan movements (create a default closed session for them)
            if (orphanMovs.length > 0) {
                const minDate = Math.min(...orphanMovs.map(m => m.fecha || Date.now()));
                const maxDate = Math.max(...orphanMovs.map(m => m.fecha || Date.now()));
                const orphanSession = {
                    id: this.generateUUID(),
                    fechaApertura: minDate,
                    fechaCierre: maxDate,
                    saldoInicial: 0,
                    saldoFinalEsperado: 0,
                    saldoFinalReal: 0,
                    diferencia: 0,
                    estado: 'CERRADA',
                    notaCierre: 'Migración automática',
                    sucursalId: orphanMovs[0].sucursalId || 'default'
                };
                await this.createCajaSession(0, orphanMovs[0].sucursalId || 'default');

                for (const m of orphanMovs) {
                    const tipo = (m.tipo || '').toUpperCase();
                    let mappedTipo = 'INGRESO';
                    if (tipo === 'IN') mappedTipo = 'INGRESO';
                    else if (tipo === 'OUT') mappedTipo = 'RETIRO';
                    else mappedTipo = 'AJUSTE';

                    await this.addCajaMovimiento({
                        sesionId: orphanSession.id,
                        fecha: m.fecha || Date.now(),
                        tipo: mappedTipo,
                        cantidad: Number(m.importe || 0),
                        concepto: m.concepto || '',
                        referenciaId: m.referenciaId || ''
                    });
                }

                // Close orphan session
                await this.closeCajaSession(orphanSession.id, 0, 'Migración automática');
            }

            // Mark migration done
            await this.saveConfig('_caja_migrated_v15', 'true');
            console.log(`DB: Migrated ${oldData.length} legacy caja entries to sessions + movimientos.`);
        } catch (e) {
            console.error('DB: Legacy caja migration error (non-fatal):', e);
        }
    }

    // ==================== REPARACIONES ====================

    /**
     * Obtiene todas las reparaciones
     */
    async getAllReparaciones() {
        return this.getAllActive('reparaciones');
    }

    /**
     * Obtiene una reparación por ID
     */
    async getReparacion(id) {
        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction(['reparaciones'], 'readonly');
            const store = transaction.objectStore('reparaciones');
            const request = store.get(id);

            request.onsuccess = () => {
                const r = request.result;
                if (r) {
                    const isDelivered = ['listo', 'entregado'].includes(r.estado);
                    const sigRaw = r.signature || r.signature_url || r.firma_url;
                    const fe = ensureDataUrl(r.firmaEntrada || r.firma_entrada || (!isDelivered ? sigRaw : null));
                    if (fe) { r.firmaEntrada = fe; r.firma_entrada = fe; }
                    const fr = ensureDataUrl(r.firmaRecogida || r.firma_recogida || (isDelivered ? sigRaw : null));
                    if (fr) { r.firmaRecogida = fr; r.firma_recogida = fr; }
                }
                resolve(r);
            };
            request.onerror = () => reject(request.error);
        });
    }

    /**
     * Crea o actualiza una reparación
     */
    async saveReparacion(reparacion) {
        if (reparacion.id) {
            const existing = await this.getRawFromStore('reparaciones', reparacion.id);
            if (existing) reparacion = { ...existing, ...reparacion };
        }
        if (reparacion.estado) {
            reparacion.estado = cloudToLocalStatus(reparacion.estado);
        }
        const now = this.getTimestamp();

        if (!reparacion.id) {
            reparacion.id = this.generateUUID();
            reparacion.fecha_creacion = now;
            reparacion.estado = 'pendiente'; // Default
        }

        // Asignar user_id si hay sesión activa (con timeout para evitar bloqueos)
        if (!reparacion.user_id && typeof supabaseClient !== 'undefined') {
            try {
                // Race condition protection: timeout after 2 seconds
                const userPromise = supabaseClient.getUser();
                const timeoutPromise = new Promise((_, reject) => setTimeout(() => reject(new Error('Timeout')), 2000));

                const user = await Promise.race([userPromise, timeoutPromise]);
                if (user) reparacion.user_id = user.id;
            } catch (e) {
                console.warn('Could not set user_id (non-blocking):', e);
            }
        }

        // Auto-asignar sucursal activa si no está definida
        if ((!reparacion.sucursal_id || reparacion.sucursal_id === 'default') && window.sucursalesUI) {
            const activeBranch = window.sucursalesUI.getSelectedId();
            if (activeBranch && activeBranch !== 'all' && activeBranch !== 'default') {
                reparacion.sucursal_id = activeBranch;
            }
        }
        if (!reparacion.sucursal_id || reparacion.sucursal_id === 'default') {
            try {
                const cfgBranch = await this.getConfig('sucursal_id');
                if (cfgBranch) reparacion.sucursal_id = cfgBranch;
            } catch (e) { /* noop */ }
        }

        reparacion.ultima_modificacion = now;

        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction(['reparaciones'], 'readwrite');
            const store = transaction.objectStore('reparaciones');

            // Timeout para transacciones colgadas
            const txTimeout = setTimeout(() => {
                console.error('Transaction timed out!');
                reject(new Error('Database Transaction Timeout'));
            }, 5000);

            const request = store.put(reparacion);

            request.onsuccess = () => {
                clearTimeout(txTimeout);
                // Ejecutar sync de forma asíncrona sin bloquear la UI
                if (typeof fileSync !== 'undefined') {
                    setTimeout(() => {
                        try {
                            fileSync.syncTable('reparaciones');
                        } catch (err) {
                            console.error('Sync error (ignored):', err);
                        }
                    }, 0);
                }

                // TRIGGER EXTENDED: Cloud Sync (Supabase)
                if (window.syncManager && !window.syncManager.isSyncing) {
                    setTimeout(() => {
                        window.syncManager.sync(false).catch(e => console.warn('Auto-sync failed:', e));
                    }, 1000);
                }

                resolve(reparacion);
            };
            request.onerror = (e) => {
                clearTimeout(txTimeout);
                console.error('DB Request Error:', e);
                reject(request.error);
            };
            transaction.onerror = (e) => {
                clearTimeout(txTimeout);
                console.error('DB Transaction Error:', e);
                reject(transaction.error);
            };
        });
    }

    /**
     * Guarda una reparación en IndexedDB preservando su timestamp y sin disparar auto-sync
     */
    async saveReparacionPreservingTimestamp(reparacion) {
        if (!this.db) await this.init();
        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction(['reparaciones'], 'readwrite');
            const store = transaction.objectStore('reparaciones');
            const request = store.put(reparacion);
            request.onsuccess = () => resolve(reparacion);
            request.onerror = () => reject(request.error);
        });
    }

    /**
     * Obtiene reparaciones de un cliente
     */
    async getReparacionesByCliente(clienteId) {
        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction(['reparaciones'], 'readonly');
            const store = transaction.objectStore('reparaciones');
            const index = store.index('cliente_id');
            const request = index.getAll(clienteId);

            request.onsuccess = () => {
                const active = request.result.filter(r => !r.deleted);
                active.forEach(r => {
                    const isDelivered = ['listo', 'entregado'].includes(r.estado);
                    const sigRaw = r.signature || r.signature_url || r.firma_url;
                    const fe = ensureDataUrl(r.firmaEntrada || r.firma_entrada || (!isDelivered ? sigRaw : null));
                    if (fe) { r.firmaEntrada = fe; r.firma_entrada = fe; }
                    const fr = ensureDataUrl(r.firmaRecogida || r.firma_recogida || (isDelivered ? sigRaw : null));
                    if (fr) { r.firmaRecogida = fr; r.firma_recogida = fr; }
                });
                resolve(active);
            };
            request.onerror = () => reject(request.error);
        });
    }

    /**
     * Elimina una reparación
     */
    async deleteReparacion(id) {
        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction(['reparaciones'], 'readwrite');
            const store = transaction.objectStore('reparaciones');

            // Soft Delete
            const getReq = store.get(id);
            getReq.onsuccess = () => {
                const record = getReq.result;
                if (record) {
                    record.deleted = 1;
                    record.ultima_modificacion = this.getTimestamp();
                    const putReq = store.put(record);
                    putReq.onsuccess = () => {
                        if (typeof fileSync !== 'undefined') fileSync.syncTable('reparaciones');

                        // Active Sync Trigger
                        if (window.syncManager && !window.syncManager.isSyncing) {
                            setTimeout(() => window.syncManager.sync(false), 1000);
                        }
                        resolve(true);
                    };
                    putReq.onerror = () => reject(putReq.error);
                } else {
                    resolve(true);
                }
            };
            getReq.onerror = () => reject(getReq.error);
        });
    }

    /**
     * Busca reparaciones
     */
    async searchReparaciones(query, estado = null) {
        // PERF: Usar getAllActive que ya usa el índice 'deleted'
        let reparaciones = await this.getAllReparaciones();

        if (estado) {
            reparaciones = reparaciones.filter(r => r.estado === estado);
        }

        if (query) {
            const lowerQuery = query.toLowerCase();

            // PERF: Cachear clientes SOLO UNA VEZ. 
            // Si ya los tenemos en memoria (vía RepairsUI), los usamos.
            let clients = [];
            if (window.repairsUI && window.repairsUI.clientes && window.repairsUI.clientes.length > 0) {
                clients = window.repairsUI.clientes;
            } else {
                clients = await this.getAllActive('clientes');
            }

            const clientMap = new Map();
            clients.forEach(c => {
                if (c.id) clientMap.set(c.id, c.nombre.toLowerCase());
            });

            reparaciones = reparaciones.filter(r => {
                // StartsWith es más rápido que includes
                const descMatch = r.descripcion && r.descripcion.toLowerCase().includes(lowerQuery);
                const brandMatch = r.marca && r.marca.toLowerCase().includes(lowerQuery);
                const modelMatch = r.modelo && r.modelo.toLowerCase().includes(lowerQuery);
                const imeiMatch = r.imei && r.imei.toLowerCase().includes(lowerQuery);

                const clientName = clientMap.get(r.cliente_id);
                const clientMatch = clientName && clientName.includes(lowerQuery);

                return descMatch || brandMatch || modelMatch || imeiMatch || clientMatch;
            });
        }

        return reparaciones;
    }

    // ==================== REPARACION ITEMS ====================

    async getAllReparacionItems() {
        return this.getAllFromStore('reparacion_items');
    }

    async saveReparacionItem(item) {
        if (!item.id) item.id = this.generateUUID();
        if (!item.ultima_modificacion) item.ultima_modificacion = Date.now();
        return this.addToStore('reparacion_items', item);
    }

    async deleteReparacionItem(id) {
        return this.deleteFromStore('reparacion_items', id);
    }

    async getReparacionItemsModifiedAfter(timestamp) {
        const all = await this.getAllReparacionItems();
        return all.filter(i => i.ultima_modificacion > timestamp);
    }

    // ==================== CITAS ====================

    /**
     * Obtiene todas las citas
     */
    async getAllCitas() {
        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction(['citas'], 'readonly');
            const store = transaction.objectStore('citas');
            const request = store.getAll();

            request.onsuccess = () => {
                const active = request.result.filter(r => !r.deleted);
                resolve(active);
            };
            request.onerror = () => reject(request.error);
        });
    }

    /**
     * Guarda una cita
     */
    async saveCita(cita) {
        if (cita.id) {
            const existing = await this.getRawFromStore('citas', cita.id);
            if (existing) cita = { ...existing, ...cita };
        }
        const now = this.getTimestamp();

        if (!cita.id) {
            cita.id = this.generateUUID();
            cita.fecha_creacion = now;
        }

        // Normalize fields: compute fechaInicio/fechaFin from fecha+hora if missing
        if (!cita.fechaInicio && cita.fecha) {
            const dateStr = cita.fecha;
            const timeStr = cita.hora || '00:00';
            cita.fechaInicio = new Date(dateStr + 'T' + timeStr).getTime();
        }
        if (cita.fechaInicio && !cita.fechaFin) {
            const duracion = cita.duracion || cita.duracionMinutos || 60;
            cita.fechaFin = cita.fechaInicio + duracion * 60_000;
            cita.duracionMinutos = duracion;
        }
        if (!cita.fecha && cita.fechaInicio) {
            const d = new Date(cita.fechaInicio);
            cita.fecha = d.toISOString().split('T')[0];
            cita.hora = d.toTimeString().substring(0, 5);
        }
        if (!cita.duracionMinutos && cita.duracion) {
            cita.duracionMinutos = cita.duracion;
        }
        if (!cita.duracionMinutos) cita.duracionMinutos = 60;
        if (!cita.estado) cita.estado = 'pendiente';

        // Asignar user_id si hay sesión activa
        if (!cita.user_id && typeof supabaseClient !== 'undefined') {
            try {
                const user = await supabaseClient.getUser();
                if (user) cita.user_id = user.id;
            } catch (e) {
                console.warn('Could not set user_id', e);
            }
        }

        cita.ultima_modificacion = now;

        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction(['citas'], 'readwrite');
            const store = transaction.objectStore('citas');
            const request = store.put(cita);

            request.onsuccess = () => {
                if (typeof fileSync !== 'undefined') fileSync.syncTable('citas');
                resolve(cita);
            };
            request.onerror = () => reject(request.error);
        });
    }

    /**
     * Actualiza el estado de una cita
     */
    async updateCitaEstado(id, estado) {
        const cita = await this.getCita(id);
        if (!cita) return;
        cita.estado = estado;
        cita.ultima_modificacion = this.getTimestamp();
        return this.saveCita(cita);
    }

    /**
     * Obtiene citas filtradas por estado
     */
    async getCitasByEstado(estado) {
        const all = await this.getAllCitas();
        if (!estado || estado === 'todas') return all;
        return all.filter(c => c.estado === estado);
    }

    /**
     * Obtiene citas para un cliente específico
     */
    async getCitasByClientId(clienteId) {
        const all = await this.getAllCitas();
        return all.filter(c => c.cliente_id === clienteId);
    }

    async getCita(id) {
        if (!this.db) await this.init();
        return new Promise((resolve, reject) => {
            const tx = this.db.transaction(['citas'], 'readonly');
            const store = tx.objectStore('citas');
            const req = store.get(id);
            req.onsuccess = () => resolve(req.result || null);
            req.onerror = () => reject(req.error);
        });
    }

    /**
     * Elimina una cita
     */
    async deleteCita(id) {
        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction(['citas'], 'readwrite');
            const store = transaction.objectStore('citas');

            // Soft Delete
            const getReq = store.get(id);
            getReq.onsuccess = () => {
                const record = getReq.result;
                if (record) {
                    record.deleted = 1;
                    record.ultima_modificacion = this.getTimestamp();
                    const putReq = store.put(record);
                    putReq.onsuccess = () => {
                        if (typeof fileSync !== 'undefined') fileSync.syncTable('citas');
                        resolve(true);
                    };
                    putReq.onerror = () => reject(putReq.error);
                } else {
                    resolve(true); // Already gone
                }
            };
            getReq.onerror = () => reject(getReq.error);
        });
    }

    /**
     * Obtiene citas en un rango de fechas
     */
    async getCitasByDateRange(start, end) {
        const all = await this.getAllCitas();
        return all.filter(c => {
            const date = new Date(c.fecha).getTime();
            return date >= start && date <= end;
        });
    }

    // ==================== CONFIG / SYNC ====================

    /**
     * Obtiene un valor de configuración
     */
    async getConfig(key) {
        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction(['config'], 'readonly');
            const store = transaction.objectStore('config');
            const request = store.get(key);

            request.onsuccess = () => resolve(request.result?.value);
            request.onerror = () => reject(request.error);
        });
    }

    /**
     * Obtiene TODA la configuración para backup
     */
    async getAllConfig() {
        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction(['config'], 'readonly');
            const store = transaction.objectStore('config');
            const request = store.getAll();

            request.onsuccess = () => {
                // Convertir array de objetos {key, value} a objeto simple {key: value}
                const configMap = {};
                request.result.forEach(item => {
                    if (item.key && item.value) configMap[item.key] = item.value;
                });
                resolve(configMap);
            };
            request.onerror = () => reject(request.error);
        });
    }

    /**
     * Guarda un valor de configuración
     */
    async setConfig(key, value) {
        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction(['config'], 'readwrite');
            const store = transaction.objectStore('config');
            const request = store.put({ key, value });

            request.onsuccess = () => resolve(true);
            request.onerror = () => reject(request.error);
        });
    }

    /**
     * Obtiene clientes modificados después de un timestamp
     */
    async getClientesModifiedAfter(timestamp) {
        // We need ALL records (including deleted) to push changes
        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction(['clientes'], 'readonly');
            const store = transaction.objectStore('clientes');
            const request = store.getAll();

            request.onsuccess = () => {
                // Filter by modification time ONLY
                const modified = request.result.filter(c => c.ultima_modificacion > timestamp);
                resolve(modified);
            };
            request.onerror = () => reject(request.error);
        });
    }

    /**
     * Obtiene reparaciones modificadas después de un timestamp
     */
    /**
     * Obtiene reparaciones modificadas después de un timestamp
     */
    async getReparacionesModifiedAfter(timestamp) {
        // We need ALL records (including deleted) to push changes
        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction(['reparaciones'], 'readonly');
            const store = transaction.objectStore('reparaciones');
            const request = store.getAll();

            request.onsuccess = () => {
                const modified = request.result.filter(r => r.ultima_modificacion > timestamp);
                resolve(modified);
            };
            request.onerror = () => reject(request.error);
        });
    }

    /**
     * Elimina registros locales que ya no existen en la nube (borrados hechos en Android/otro equipo).
     * Solo poda filas antiguas (ultima_modificacion <= cutoffTs) para no tocar cambios locales pendientes.
     */
    async pruneMissingFromStore(storeName, keepIdSet, cutoffTs = 0, alwaysKeepIds = []) {
        if (!this.db) await this.init();
        if (!this.db.objectStoreNames.contains(storeName)) return 0;
        const keep = keepIdSet instanceof Set ? keepIdSet : new Set(keepIdSet || []);
        const always = new Set((alwaysKeepIds || []).map(String));
        return new Promise((resolve, reject) => {
            const tx = this.db.transaction([storeName], 'readwrite');
            const store = tx.objectStore(storeName);
            const req = store.getAll();
            let removed = 0;
            req.onsuccess = () => {
                const rows = req.result || [];
                for (const row of rows) {
                    const id = String(row.id);
                    if (keep.has(id) || always.has(id)) continue;
                    const ts = Number(row.ultima_modificacion) || 0;
                    if (cutoffTs > 0 && ts > cutoffTs) continue;
                    store.delete(row.id);
                    removed++;
                }
            };
            req.onerror = () => reject(req.error);
            tx.oncomplete = () => resolve(removed);
            tx.onerror = () => reject(tx.error);
        });
    }

    /**
     * Obtiene facturas modificadas después de un timestamp
     */
    async getFacturasModifiedAfter(timestamp) {
        // We need ALL records (including deleted) to push changes
        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction(['facturas'], 'readonly');
            const store = transaction.objectStore('facturas');
            const request = store.getAll();

            request.onsuccess = () => {
                const modified = request.result.filter(f => f.ultima_modificacion > timestamp);
                resolve(modified);
            };
            request.onerror = () => reject(request.error);
        });
    }

    /**
     * Importa datos del servidor (para sincronización)
     */
    async importFromServer(clientes, reparaciones, facturas = [], cajaSessions = [], cajaMovimientos = [], products = [], gastos = [], ingresosExtra = [], proveedores = [], recordatorios = [], stockMovements = [], presupuestos = [], citas = [], reparacionItems = [], users = [], fiscalPeriods = [], stockReservations = [], reclamacionesRma = [], fiscalClosings = [], verifactuEventos = []) {
        const importBatch = async (items, storeName) => {
            if (!items || items.length === 0) return;

            const transaction = this.db.transaction([storeName], 'readwrite');
            const store = transaction.objectStore(storeName);

            // Get all existing items in this store to compare timestamps in memory
            const existingItems = await new Promise(r => {
                const req = store.getAll();
                req.onsuccess = () => r(req.result);
                req.onerror = () => r([]);
            });

            const localMap = new Map(existingItems.map(i => [i.id, i]));

            for (const item of items) {
                const local = localMap.get(item.id);
                const localTs = local && local.ultima_modificacion ? local.ultima_modificacion : 0;
                const incomingTs = item.ultima_modificacion || 0;
                if (!local || incomingTs >= localTs || (item.sucursal_id && local.sucursal_id !== item.sucursal_id)) {
                    const mergedItem = { ...item };
                    if (storeName === 'reparaciones') {
                        if (mergedItem.estado) {
                            mergedItem.estado = cloudToLocalStatus(mergedItem.estado);
                        }
                        // Normalize IMEI/Serial so both are available locally
                        const imeiVal = mergedItem.imei || mergedItem.imei_serial;
                        if (imeiVal) {
                            mergedItem.imei = imeiVal;
                            mergedItem.imei_serial = imeiVal;
                        }
                        // Normalize problema and descripcion so both are available locally
                        const probVal = mergedItem.problema || mergedItem.descripcion;
                        if (probVal) {
                            mergedItem.problema = probVal;
                            mergedItem.descripcion = probVal;
                        }
                        // Normalize items/componentes/piezas so all are available locally
                        const itemsVal = mergedItem.items || mergedItem.componentes || mergedItem.piezas;
                        if (Array.isArray(itemsVal) && itemsVal.length > 0) {
                            mergedItem.items = itemsVal;
                            mergedItem.componentes = itemsVal;
                            mergedItem.piezas = itemsVal;
                        }
                        // Filter out non-dataURL photos from cloud (Android file paths won't render in Electron)
                        if (Array.isArray(mergedItem.photos)) {
                            mergedItem.photos = mergedItem.photos.filter(p => typeof p === 'string' && p.startsWith('data:'));
                        }
                        // Convert OK/FALLA checklist format from Android to boolean, and Spanish keys to English
                        if (mergedItem.checklist && typeof mergedItem.checklist === 'object') {
                            const boolMap = {};
                            for (const [key, val] of Object.entries(mergedItem.checklist)) {
                                const enKey = CHECKLIST_KEY_MAP[key] || key;
                                if (val === 'OK') boolMap[enKey] = true;
                                else if (val === 'FALLA') boolMap[enKey] = false;
                                else boolMap[enKey] = val;
                            }
                            mergedItem.checklist = boolMap;
                        }
                        // Normalize Google Drive fields (snake_case from server → camelCase local)
                        if (mergedItem.fotos_drive_ids != null) { mergedItem.fotosDriveIds = mergedItem.fotos_drive_ids; }
                        if (mergedItem.drive_folder_id != null) { mergedItem.driveFolderId = mergedItem.drive_folder_id; }
                        if (mergedItem.drive_sync_status != null) { mergedItem.driveSyncStatus = mergedItem.drive_sync_status; }
                        if (mergedItem.firma_entrada_drive_id != null) { mergedItem.firmaEntradaDriveId = mergedItem.firma_entrada_drive_id; }
                        if (mergedItem.firma_recogida_drive_id != null) { mergedItem.firmaRecogidaDriveId = mergedItem.firma_recogida_drive_id; }
                        // Also support the opposite direction for push (camelCase local → snake_case server)
                        if (mergedItem.fotosDriveIds != null) { mergedItem.fotos_drive_ids = mergedItem.fotosDriveIds; }
                        if (mergedItem.driveFolderId != null) { mergedItem.drive_folder_id = mergedItem.driveFolderId; }
                        if (mergedItem.driveSyncStatus != null) { mergedItem.drive_sync_status = mergedItem.driveSyncStatus; }
                        if (mergedItem.firmaEntradaDriveId != null) { mergedItem.firma_entrada_drive_id = mergedItem.firmaEntradaDriveId; }
                        if (mergedItem.firmaRecogidaDriveId != null) { mergedItem.firma_recogida_drive_id = mergedItem.firmaRecogidaDriveId; }

                        // Reconciliar caché local de fotos con los Drive IDs canónicos de la nube.
                        // mergedItem.photos queda alineado índice a índice con fotosDriveIds
                        // (null = foto aún no descargada de Drive en este dispositivo).
                        try {
                            const parseDriveIds = (v) => {
                                if (Array.isArray(v)) return v.filter(x => x !== null && x !== undefined && x !== '');
                                if (typeof v === 'string') { try { const p = JSON.parse(v); return Array.isArray(p) ? p.filter(x => x !== null && x !== undefined && x !== '') : []; } catch (e) { return []; } }
                                return [];
                            };
                            const remoteIds = parseDriveIds(mergedItem.fotosDriveIds ?? mergedItem.fotos_drive_ids);
                            const localPhotos = Array.isArray(local.photos) ? local.photos : [];
                            const localIds = parseDriveIds(local.fotosDriveIds ?? local.fotos_drive_ids);
                            const cloudDataPhotos = Array.isArray(mergedItem.photos) ? mergedItem.photos.filter(p => typeof p === 'string' && p.startsWith('data:')) : [];
                            if (remoteIds.length === 0) {
                                mergedItem.photos = cloudDataPhotos;
                                mergedItem.fotosDriveIds = [];
                            } else {
                                const cacheById = new Map();
                                if (localIds.length === localPhotos.length) {
                                    localIds.forEach((id, i) => { if (id && localPhotos[i]) cacheById.set(String(id), localPhotos[i]); });
                                } else if (localPhotos.length === remoteIds.length) {
                                    remoteIds.forEach((id, i) => { if (localPhotos[i]) cacheById.set(String(id), localPhotos[i]); });
                                }
                                if (cloudDataPhotos.length === remoteIds.length) {
                                    remoteIds.forEach((id, i) => { if (cloudDataPhotos[i] && !cacheById.has(String(id))) cacheById.set(String(id), cloudDataPhotos[i]); });
                                }
                                mergedItem.fotosDriveIds = remoteIds;
                                mergedItem.photos = remoteIds.map(id => cacheById.get(String(id)) || null);
                            }
                        } catch (e) { console.warn('Reconciliación fotos Drive falló:', e); }

                        // Normalize Base64 / raw signature fields from server (Android parity)
                        const isDelivered = ['listo', 'entregado'].includes(mergedItem.estado);
                        const sigRaw = mergedItem.signature || mergedItem.signature_url || mergedItem.firma_url;
                        const fEntrada = ensureDataUrl(mergedItem.firmaEntrada || mergedItem.firma_entrada || (!isDelivered ? sigRaw : null));
                        if (fEntrada) {
                            mergedItem.firmaEntrada = fEntrada;
                            mergedItem.firma_entrada = fEntrada;
                        }
                        const fRecogida = ensureDataUrl(mergedItem.firmaRecogida || mergedItem.firma_recogida || (isDelivered ? sigRaw : null));
                        if (fRecogida) {
                            mergedItem.firmaRecogida = fRecogida;
                            mergedItem.firma_recogida = fRecogida;
                        }
                        if (sigRaw && !mergedItem.signature) {
                            mergedItem.signature = ensureDataUrl(sigRaw);
                        }
                    }
                    if (storeName === 'facturas') {
                        // Normalize itemsJson/items → lineas for compatibility with Android cloud format
                        if (mergedItem.itemsJson && typeof mergedItem.itemsJson === 'string') {
                            try {
                                const safeJson = mergedItem.itemsJson.replace(/\n/g, "\\n").replace(/\r/g, "").replace(/\t/g, "\\t");
                                const rawItems = JSON.parse(safeJson);
                                mergedItem.lineas = rawItems.map(i => ({
                                    concepto: i.descripcion || i.description || i.concepto || 'Item',
                                    cantidad: i.quantity || i.cantidad || 1,
                                    precio: i.unitPrice || i.precio || 0
                                }));
                            } catch (e) {
                                mergedItem.lineas = mergedItem.lineas || [];
                            }
                        } else if (mergedItem.items && Array.isArray(mergedItem.items)) {
                            mergedItem.lineas = mergedItem.items.map(i => ({
                                concepto: i.descripcion || i.description || i.concepto || 'Item',
                                cantidad: i.cantidad || i.quantity || 1,
                                precio: i.precio || i.unitPrice || 0
                            }));
                        }
                        // Normalize notes
                        if (mergedItem.notes && !mergedItem.notas) mergedItem.notas = mergedItem.notes;
                        // Moneda defaults (Android parity)
                        if (!mergedItem.monedaSimbolo) mergedItem.monedaSimbolo = '€';
                        if (!mergedItem.monedaCodigo) mergedItem.monedaCodigo = 'EUR';
                    }
                    if (storeName === 'products') {
                        if (mergedItem.nombre && !mergedItem.name) mergedItem.name = mergedItem.nombre;
                        if (mergedItem.name && !mergedItem.nombre) mergedItem.nombre = mergedItem.name;
                        if (mergedItem.categoria && !mergedItem.category) mergedItem.category = mergedItem.categoria;
                        if (mergedItem.category && !mergedItem.categoria) mergedItem.categoria = mergedItem.category;
                        if (mergedItem.subcategoria && !mergedItem.subCategory) mergedItem.subCategory = mergedItem.subcategoria;
                        if (mergedItem.subCategory && !mergedItem.subcategoria) mergedItem.subcategoria = mergedItem.subCategory;
                        if (mergedItem.precio_venta != null && mergedItem.price == null) mergedItem.price = Number(mergedItem.precio_venta);
                        if (mergedItem.precio != null && mergedItem.price == null) mergedItem.price = Number(mergedItem.precio);
                        if (mergedItem.price != null && mergedItem.precio == null) mergedItem.precio = mergedItem.price;
                        if (mergedItem.precio_compra != null && mergedItem.cost == null) mergedItem.cost = Number(mergedItem.precio_compra);
                        if (mergedItem.precioCompra != null && mergedItem.cost == null) mergedItem.cost = Number(mergedItem.precioCompra);
                        if (mergedItem.cost != null && mergedItem.precioCompra == null) mergedItem.precioCompra = mergedItem.cost;
                        if (mergedItem.cantidad != null && mergedItem.stock == null) mergedItem.stock = Number(mergedItem.cantidad);
                        if (mergedItem.stock != null && mergedItem.cantidad == null) mergedItem.cantidad = mergedItem.stock;
                        if (mergedItem.stock_minimo != null && mergedItem.minStock == null) mergedItem.minStock = Number(mergedItem.stock_minimo);
                        if (mergedItem.stockMinimo != null && mergedItem.minStock == null) mergedItem.minStock = Number(mergedItem.stockMinimo);
                        if (mergedItem.minStock != null && mergedItem.stockMinimo == null) mergedItem.stockMinimo = mergedItem.minStock;
                        if (mergedItem.barcode && !mergedItem.sku) mergedItem.sku = mergedItem.barcode;
                        if (mergedItem.sku && !mergedItem.barcode) mergedItem.barcode = mergedItem.sku;
                        if (mergedItem.codigoBarras && !mergedItem.sku) mergedItem.sku = mergedItem.codigoBarras;
                        if (mergedItem.es_servicio) mergedItem.type = 'service';
                    }
                    // Preservar datos locales que no viajan a la nube (trazos de firma y RGPD)
                    if (local) {
                        if (local.signatureStrokes && !mergedItem.signatureStrokes) mergedItem.signatureStrokes = local.signatureStrokes;
                        if (local.signatureStrokesEntry && !mergedItem.signatureStrokesEntry) mergedItem.signatureStrokesEntry = local.signatureStrokesEntry;
                        if (local.signatureStrokesPickup && !mergedItem.signatureStrokesPickup) mergedItem.signatureStrokesPickup = local.signatureStrokesPickup;
                        if (local.rgpd_accepted && !mergedItem.rgpd_accepted) mergedItem.rgpd_accepted = local.rgpd_accepted;
                        if (local.rgpd_accepted_date && !mergedItem.rgpd_accepted_date) mergedItem.rgpd_accepted_date = local.rgpd_accepted_date;
                    }
                    if (storeName === 'facturas' && local) {
                        const _isAeatEnv = (v) => typeof v === 'string' && /"aeat"\s*:/.test(v);
                        const _localEnv = local.desgloseIva || local.desglose_iva || null;
                        const _remoteEnv = mergedItem.desgloseIva || mergedItem.desglose_iva || null;
                        if (_isAeatEnv(_localEnv) && !_isAeatEnv(_remoteEnv)) {
                            // La nube aún tiene el desglose antiguo (array) pero local conserva el registro AEAT oficial.
                            mergedItem.desgloseIva = local.desgloseIva || _localEnv;
                            mergedItem.desglose_iva = local.desglose_iva || _localEnv;
                            mergedItem.hashVerifactu = local.hashVerifactu || mergedItem.hashVerifactu;
                            mergedItem.hashEventoId = local.hashEventoId || mergedItem.hashEventoId;
                            mergedItem.hash_evento_id = local.hash_evento_id || mergedItem.hash_evento_id;
                            if (local.tipoDocumento) mergedItem.tipoDocumento = local.tipoDocumento;
                            if (local.tipo_documento) mergedItem.tipo_documento = local.tipo_documento;
                            if (local.tipo) mergedItem.tipo = local.tipo;
                        }
                        if (local.hashVerifactu && !mergedItem.hashVerifactu) mergedItem.hashVerifactu = local.hashVerifactu;
                        if (local.hashEventoId && !mergedItem.hashEventoId) mergedItem.hashEventoId = local.hashEventoId;
                        if (local.hash_evento_id && !mergedItem.hash_evento_id) mergedItem.hash_evento_id = local.hash_evento_id;
                        if (local.verifactuSecuencia && !mergedItem.verifactuSecuencia) mergedItem.verifactuSecuencia = local.verifactuSecuencia;
                        if (local.desgloseIva && !mergedItem.desgloseIva) mergedItem.desgloseIva = local.desgloseIva;
                        if (local.desglose_iva && !mergedItem.desglose_iva) mergedItem.desglose_iva = local.desglose_iva;
                    }
                    if (storeName === 'presupuestos' && local) {
                        if (local.estado) mergedItem.estado = local.estado;
                        if (local.validez) mergedItem.validez = local.validez;
                    }
                    let recordToPut = mergedItem;
                    if (storeName === 'verifactu_eventos' && local) {
                        recordToPut = { ...local, ...mergedItem };
                        ['base', 'iva', 'total', 'nifEmisor', 'desgloseIva'].forEach(k => {
                            if ((recordToPut[k] === undefined || recordToPut[k] === null) && local[k] !== undefined && local[k] !== null) {
                                recordToPut[k] = local[k];
                            }
                        });
                    }
                    if (storeName === 'verifactu_eventos') {
                        const seqConflict = existingItems.find(e => e.id !== recordToPut.id && Number(e.secuencia) === Number(recordToPut.secuencia));
                        if (seqConflict) {
                            console.warn(`[Sync] Evento ${recordToPut.id} omitido: secuencia ${recordToPut.secuencia} ya usada por ${seqConflict.id}`);
                            continue;
                        }
                    }
                    if (storeName === 'users') {
                        const pinConflict = existingItems.find(e => e.id !== recordToPut.id && e.pin === recordToPut.pin);
                        if (pinConflict) {
                            console.warn(`[Sync] Usuario ${recordToPut.id} omitido: PIN duplicado con ${pinConflict.id}`);
                            continue;
                        }
                    }
                    store.put(recordToPut);
                } else if (storeName === 'reparaciones' && local && item.checklist &&
                           typeof item.checklist === 'object' && Object.keys(item.checklist).length > 0 &&
                           (!local.checklist || typeof local.checklist !== 'object' || Object.keys(local.checklist).length === 0)) {
                    // Checklist de Android no llegó por tener timestamp más antiguo — fusionar solo el checklist
                    const boolMap = {};
                    for (const [key, val] of Object.entries(item.checklist)) {
                        const enKey = CHECKLIST_KEY_MAP[key] || key;
                        boolMap[enKey] = val === 'OK' ? true : (val === 'FALLA' ? false : val);
                    }
                    local.checklist = { ...(local.checklist || {}), ...boolMap };
                    store.put(local);
                    console.log(`Checklist importado para ${item.id?.slice(0,8)} (${Object.keys(boolMap).length} items)`);
                }
            }

            return new Promise((resolve, reject) => {
                transaction.oncomplete = () => resolve();
                transaction.onerror = () => reject(transaction.error);
            });
        };

        await importBatch(clientes, 'clientes');
        await importBatch(reparaciones, 'reparaciones');
        await importBatch(facturas, 'facturas');
        await importBatch(cajaSessions, 'caja_sessions');
        await importBatch(cajaMovimientos, 'caja_movimientos');
        await importBatch(products, 'products');
        await importBatch(gastos, 'gastos');
        await importBatch(ingresosExtra, 'ingresos_extra');
        await importBatch(proveedores, 'proveedores');
        await importBatch(recordatorios, 'recordatorios');
        await importBatch(stockMovements, 'stock_movements');
        await importBatch(presupuestos, 'presupuestos');
        await importBatch(citas, 'citas');
        await importBatch(reparacionItems, 'reparacion_items');
        await importBatch(users, 'users');
        await importBatch(fiscalPeriods, 'fiscal_periods');
        await importBatch(stockReservations, 'stock_reservations');
        await importBatch(verifactuEventos, 'verifactu_eventos');
        await importBatch(reclamacionesRma, 'reclamaciones_rma');
        await importBatch(fiscalClosings, 'fiscal_closings');
    }

    // ==================== ESTADÍSTICAS ====================

    /**
     * Obtiene estadísticas generales
     */
    async getStats() {
        let clientes = await this.getAllClientes();
        let reparaciones = await this.getAllReparaciones();
        let facturas = await this.getAllFacturas();
        let citas = await this.getAllCitas();
        let ingresosExtra = await this.getAllIngresosExtra();

        if (window.sucursalesUI) {
            clientes = window.sucursalesUI.filterByBranch(clientes);
            reparaciones = window.sucursalesUI.filterByBranch(reparaciones);
            facturas = window.sucursalesUI.filterByBranch(facturas);
            citas = window.sucursalesUI.filterByBranch(citas);
            ingresosExtra = window.sucursalesUI.filterByBranch(ingresosExtra);
        }

        const today = new Date();
        const todayStr = today.toISOString().split('T')[0];
        const citasHoy = citas.filter(c => c.fecha && c.fecha.startsWith(todayStr));

        // Ventas hoy: facturas + ingresos extra de hoy
        const todayStart = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
        const todayEnd = todayStart + 86400000;
        const dailyRevenue = facturas
            .filter(f => f.fecha >= todayStart && f.fecha < todayEnd)
            .reduce((sum, f) => sum + (parseFloat(f.total) || 0), 0)
            + ingresosExtra
            .filter(i => (i.created_at || i.fecha || 0) >= todayStart && (i.created_at || i.fecha || 0) < todayEnd)
            .reduce((sum, i) => sum + (parseFloat(i.total) || 0), 0);

        // Caja actual: saldo de sesión abierta
        let currentCash = 0;
        try {
            let cashBranch = window.sucursalesUI ? window.sucursalesUI.getSelectedId() : null;
            if (!cashBranch || cashBranch === 'all') cashBranch = await this.getConfig('sucursal_id');
            const activeSession = await this.getActiveSession(cashBranch);
            if (activeSession) {
                const initial = Number(activeSession.saldoInicial ?? activeSession.saldo_inicial ?? 0) || 0;
                try {
                    currentCash = await this._computeExpectedBalance(activeSession.id, initial, activeSession.sucursal_id || activeSession.sucursalId || cashBranch);
                } catch (e) {
                    currentCash = activeSession.saldoFinalEsperado || initial || 0;
                }
            }
        } catch (e) {}

        // Pendientes: reparaciones no terminadas ni canceladas
        const pendingRepairs = reparaciones.filter(r =>
            r.estado !== 'listo' && r.estado !== 'entregado' && r.estado !== 'cancelado'
        ).length;

        return {
            totalClientes: clientes.length,
            totalReparaciones: reparaciones.length,
            totalFacturas: facturas.length,
            totalCitasHoy: citasHoy.length,
            totalCitas: citas.length,
            citasPendientes: citas.filter(c => c.estado === 'pendiente').length,
            citasConfirmadas: citas.filter(c => c.estado === 'confirmada').length,
            citasCompletadas: citas.filter(c => c.estado === 'completada').length,
            citasCanceladas: citas.filter(c => c.estado === 'cancelada').length,
            recibido: reparaciones.filter(r => r.estado === 'recibido').length,
            diagnostico: reparaciones.filter(r => r.estado === 'diagnostico').length,
            reparando: reparaciones.filter(r => r.estado === 'reparando').length,
            completadas: reparaciones.filter(r => r.estado === 'listo' || r.estado === 'entregado').length,
            canceladas: reparaciones.filter(r => r.estado === 'cancelado').length,
            dailyRevenue,
            currentCash,
            pendingRepairs
        };
    }

    // ==================== FACTURAS ====================

    /**
     * Obtiene todas las facturas
     */
    /**
     * Obtiene todas las facturas
     */
    async getAllFacturas() {
        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction(['facturas'], 'readonly');
            const store = transaction.objectStore('facturas');
            const request = store.getAll();

            request.onsuccess = () => {
                const active = request.result.filter(r => !r.deleted);
                resolve(active);
            };
            request.onerror = () => reject(request.error);
        });
    }

    /**
     * Obtiene una factura por ID
     */
    async getFactura(id) {
        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction(['facturas'], 'readonly');
            const store = transaction.objectStore('facturas');
            const request = store.get(id);

            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
    }

    /**
     * Crea o actualiza una factura
     */
    async saveFactura(factura) {
        if (factura.id) {
            const existing = await this.getRawFromStore('facturas', factura.id);
            if (existing) factura = { ...existing, ...factura };
        }
        const now = this.getTimestamp();

        if (!factura.id) {
            factura.id = this.generateUUID();
            factura.fecha = now;
        }

        // Asignar user_id si hay sesión activa
        if (!factura.user_id && typeof supabaseClient !== 'undefined') {
            try {
                const user = await supabaseClient.getUser();
                if (user) factura.user_id = user.id;
            } catch (e) {
                console.warn('Could not set user_id', e);
            }
        }

        // Auto-asignar sucursal activa si no está definida
        if ((!factura.sucursal_id || factura.sucursal_id === 'default') && window.sucursalesUI) {
            const activeBranch = window.sucursalesUI.getSelectedId();
            if (activeBranch && activeBranch !== 'all' && activeBranch !== 'default') {
                factura.sucursal_id = activeBranch;
            }
        }
        if (!factura.sucursal_id || factura.sucursal_id === 'default') {
            try {
                const cfgBranch = await this.getConfig('sucursal_id');
                if (cfgBranch) factura.sucursal_id = cfgBranch;
            } catch (e) { /* noop */ }
        }

        // Set moneda defaults (Android parity)
        if (!factura.monedaSimbolo) factura.monedaSimbolo = '€';
        if (!factura.monedaCodigo) factura.monedaCodigo = 'EUR';
        // Trimestre/año local (el gestor filtra por '1T'..'4T' y año)
        if (factura.fecha) {
            const fDate = new Date(factura.fecha);
            if (!isNaN(fDate.getTime())) {
                if (!factura.anio) factura.anio = fDate.getFullYear();
                if (!factura.trimestre) factura.trimestre = ['1T', '2T', '3T', '4T'][Math.floor(fDate.getMonth() / 3)];
                else if (typeof factura.trimestre === 'number') factura.trimestre = `${factura.trimestre}T`;
            }
        }

        // Auto-calculate costeTotalRepuestos and margenNeto
        if (factura.lineas && Array.isArray(factura.lineas) && factura.lineas.length > 0) {
            let costeSum = 0;
            // Attempt to match each line item to a stock product by name to get cost price
            const allProducts = await this.getAllProducts().catch(() => []);
            for (const linea of factura.lineas) {
                if (linea.costeUnitario !== undefined) {
                    costeSum += (Number(linea.costeUnitario) || 0) * (Number(linea.cantidad) || 1);
                } else if (linea.concepto && allProducts.length > 0) {
                    const match = allProducts.find(p =>
                        (p.nombre || '').toLowerCase() === linea.concepto.toLowerCase() ||
                        (p.name || '').toLowerCase() === linea.concepto.toLowerCase()
                    );
                    if (match) {
                        const costeUnit = Number(match.precioCompra || match.cost || 0);
                        costeSum += costeUnit * (Number(linea.cantidad) || 1);
                    }
                }
            }
            factura.costeTotalRepuestos = Math.round(costeSum * 100) / 100;
            const base = Number(factura.subtotal || factura.base || 0);
            factura.margenNeto = Math.round((base - costeSum) * 100) / 100;
        } else {
            factura.costeTotalRepuestos = factura.costeTotalRepuestos || 0;
            factura.margenNeto = factura.margenNeto || 0;
        }

        factura.ultima_modificacion = now;

        return new Promise((resolve, reject) => {
            const stores = factura.reparacion_id ? ['facturas', 'reparaciones'] : ['facturas'];
            const transaction = this.db.transaction(stores, 'readwrite');
            const facturaStore = transaction.objectStore('facturas');
            const request = facturaStore.put(factura);

            request.onsuccess = () => {
                if (factura.reparacion_id) {
                    try {
                        const repairStore = transaction.objectStore('reparaciones');
                        const getRepairReq = repairStore.get(factura.reparacion_id);
                        getRepairReq.onsuccess = () => {
                            const repair = getRepairReq.result;
                            if (repair) {
                                repair.precio_final = Number(factura.total || 0);
                                repair.ultima_modificacion = now;
                                repairStore.put(repair);
                                if (typeof fileSync !== 'undefined') fileSync.syncTable('reparaciones');
                            }
                        };
                    } catch (e) {
                        console.warn('Could not update repair price from invoice:', e);
                    }
                }

                if (typeof fileSync !== 'undefined') fileSync.syncTable('facturas');
                if (window.syncManager && !window.syncManager.isSyncing) {
                    setTimeout(() => window.syncManager.sync(false), 1000);
                }
                resolve(factura);
            };
            request.onerror = () => reject(request.error);
        });
    }

    /**
     * Elimina una factura
     */
    async deleteFactura(id) {
        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction(['facturas', 'reparaciones'], 'readwrite');
            const store = transaction.objectStore('facturas');

            const getReq = store.get(id);
            getReq.onsuccess = () => {
                const record = getReq.result;
                if (record) {
                    // Reset linked repair price to 0
                    if (record.reparacion_id) {
                        try {
                            const repairStore = transaction.objectStore('reparaciones');
                            const getRepairReq = repairStore.get(record.reparacion_id);
                            getRepairReq.onsuccess = () => {
                                const repair = getRepairReq.result;
                                if (repair) {
                                    repair.precio_final = 0;
                                    repair.ultima_modificacion = this.getTimestamp();
                                    repairStore.put(repair);
                                    if (typeof fileSync !== 'undefined') fileSync.syncTable('reparaciones');
                                }
                            };
                        } catch (e) {
                            console.warn('Could not reset repair price on invoice delete:', e);
                        }
                    }

                    record.deleted = 1;
                    record.ultima_modificacion = this.getTimestamp();
                    const putReq = store.put(record);
                    putReq.onsuccess = () => {
                        if (typeof fileSync !== 'undefined') fileSync.syncTable('facturas');
                        if (window.syncManager && !window.syncManager.isSyncing) {
                            setTimeout(() => window.syncManager.sync(false), 1000);
                        }
                        resolve(true);
                    };
                    putReq.onerror = () => reject(putReq.error);
                } else {
                    resolve(true);
                }
            };
            getReq.onerror = () => reject(getReq.error);
        });
    }

    // ==================== BACKUP / EXPORT ====================

    /**
     * Exporta todos los datos de la base de datos
     */
    async exportData() {
        const clientes = await this.getAllClientes();
        const reparaciones = await this.getAllReparaciones();
        const facturas = await this.getAllFacturas();
        const products = await this.getAllProducts(); // Include inventory

        return {
            version: DB_VERSION,
            timestamp: Date.now(),
            data: {
                clientes,
                reparaciones,
                facturas,
                products
            }
        };
    }

    /**
     * Exporta datos en formato UNIVERSAL (Compatible con Android ReparApp)
     * Maps internal fields back to Legacy CamelCase + Structure
     */
    async exportUniversalData() {
        const clientes = await this.getAllClientes();
        const reparaciones = await this.getAllReparaciones();
        const facturas = await this.getAllFacturas();

        // 1. Map Clientes
        const clientesLegacy = clientes.map(c => ({
            id: c.legacy_id || (isNaN(Number(c.id)) ? c.id : Number(c.id)), // Use Legacy ID if available
            nombre: c.nombre || '',
            apellido: c.apellido || '',
            telefono: c.telefono || '',
            email: c.email || '',
            dni: c.dni || '',
            direccion: c.direccion || '',
            fechaRegistro: c.fecha_creacion || Date.now(),
            // Legacy apps might ignore extra fields, which is fine
        }));

        // 2. Map Reparaciones
        const reparacionesLegacy = reparaciones.map(r => {
            let estadoLegacy = 'PENDIENTE';
            if (['listo', 'completada'].includes(r.estado)) estadoLegacy = 'LISTO';
            else if (['diagnostico', 'reparando', 'en_proceso'].includes(r.estado)) estadoLegacy = 'EN PROCESO';
            else if (r.estado === 'cancelado') estadoLegacy = 'CANCELADO';

            return {
                id: r.legacy_id || (isNaN(Number(r.id)) ? r.id : Number(r.id)), // Use Legacy ID
                clienteId: (r.legacy_id && r.cliente_id) ?
                    (clientes.find(c => c.id === r.cliente_id)?.legacy_id || r.cliente_id) :
                    (isNaN(Number(r.cliente_id)) ? r.cliente_id : Number(r.cliente_id)),
                tipoDispositivo: (r.dispositivo || 'OTROS').toUpperCase(),
                marca: r.marca || '',
                modelo: r.modelo || '',
                descripcionProblema: r.problema || r.descripcion || '',
                descripcionSolucion: r.solucion || '',
                codigoPin: r.pin || '',
                costoEstimado: Number(r.precio || 0),
                costoFinal: Number(r.precio || 0),
                estado: estadoLegacy,
                fechaAdmision: r.fecha_creacion || Date.now(),
                fechaEntrega: r.fecha_creacion || Date.now(), // Fallback
                notas: r.notas || ''
            };
        });

        // 3. Map Facturas
        const facturasLegacy = facturas.map(f => {
            // Convert Lines back to itemsJson String
            const items = (f.lineas || []).map(l => ({
                description: l.concepto,
                quantity: Number(l.cantidad || 1),
                unitPrice: Number(l.precio || 0)
            }));

            return {
                id: f.legacy_id || (isNaN(Number(f.id)) ? f.id : Number(f.id)), // Use Legacy ID
                clienteId: (f.legacy_id && f.cliente_id) ?
                    (clientes.find(c => c.id === f.cliente_id)?.legacy_id || f.cliente_id) :
                    (isNaN(Number(f.cliente_id)) ? f.cliente_id : Number(f.cliente_id)),
                numero: f.numero || '',
                fecha: f.fecha || Date.now(),
                total: Number(f.total || 0),
                notes: f.notas || '',
                itemsJson: JSON.stringify(items), // CRITICAL for Android compatibility
                filePath: f.archivo_url || ''
            };
        });

        return {
            version: 2, // Legacy Version
            timestamp: Date.now(),
            data: {
                clientes: clientesLegacy,
                reparaciones: reparacionesLegacy,
                facturas: facturasLegacy
            }
        };
    }

    /**
     * Importa datos y sobrescribe/actualiza la base de datos
     * @param {Object} backupData - Datos del backup JSON
     */
    /**
     * Importa datos y sobrescribe/actualiza la base de datos
     * @param {Object} backupData - Datos del backup JSON
     */
    async importData(backupData, onProgress) {
        if (!backupData || !backupData.data) {
            throw new Error('Formato de copia de seguridad inválido');
        }

        const data = backupData.data;
        let clientes = [];
        let reparaciones = [];
        let facturas = [];
        let productos = [];

        // 1. Detect Structure Version
        // Robust check: Version 3 OR presence of V3 specific keys
        const isV3 = (backupData.version && backupData.version >= 3) ||
            (data.reparaciones_huerfanas !== undefined) ||
            (data.facturas_huerfanas !== undefined) ||
            (data.inventario !== undefined) ||
            (Array.isArray(data.clientes) && data.clientes.length > 0 && (data.clientes[0].reparaciones || data.clientes[0].facturas));

        if (isV3) {
            // HIERARCHICAL STRUCTURE (v3+)

            // Flatten Clients
            if (Array.isArray(data.clientes)) {
                data.clientes.forEach(c => {
                    // Support legacy _id
                    if (!c.id && c._id) c.id = c._id;

                    // Extract nested arrays
                    if (c.reparaciones && Array.isArray(c.reparaciones)) {
                        c.reparaciones.forEach(r => {
                            // Support legacy _id in repair
                            if (!r.id && r._id) r.id = r._id;
                            // FORCE LINK: Ensure repair belongs to this client
                            if (c.id) r.cliente_id = String(c.id);
                            reparaciones.push(r);
                        });
                    }
                    if (c.facturas && Array.isArray(c.facturas)) {
                        c.facturas.forEach(f => {
                            // Support legacy _id in invoice
                            if (!f.id && f._id) f.id = f._id;
                            // FORCE LINK: Ensure invoice belongs to this client
                            if (c.id) f.cliente_id = String(c.id);
                            facturas.push(f);
                        });
                    }

                    // Clean client object (remove large arrays before save)
                    const clientClean = { ...c };
                    delete clientClean.reparaciones;
                    delete clientClean.facturas;
                    clientes.push(clientClean);
                });
            }

            // Add orphans if present
            if (data.reparaciones_huerfanas && Array.isArray(data.reparaciones_huerfanas)) {
                reparaciones = reparaciones.concat(data.reparaciones_huerfanas);
            }
            if (data.facturas_huerfanas && Array.isArray(data.facturas_huerfanas)) {
                facturas = facturas.concat(data.facturas_huerfanas);
            }

            // Add inventory
            if (data.inventario && Array.isArray(data.inventario)) {
                productos = data.inventario;
            }

        } else {
            // FLAT STRUCTURE (v1/v2)
            clientes = Array.isArray(data.clientes) ? data.clientes : [];
            reparaciones = Array.isArray(data.reparaciones) ? data.reparaciones : [];
            facturas = Array.isArray(data.facturas) ? data.facturas : [];
            productos = Array.isArray(data.products) || Array.isArray(data.inventario) ? (data.products || data.inventario) : [];
        }

        let errors = 0;

        // --- Helper de Mapeo (Legacy Android -> Web) ---
        // --- Helper de Mapeo (Legacy Android -> Web) ---
        const normalizeCliente = (c) => {
            if (c.fechaRegistro) c.fecha_creacion = c.fechaRegistro;

            // Support legacy _id
            if (!c.id && c._id) c.id = c._id;

            // CRITICAL FIX: Do NOT regenerate ID if it exists. 
            // Only generate if absolutely missing.
            if (!c.id) {
                console.warn('Cliente sin ID encontrado, generando uno nuevo:', c.nombre);
                c.id = this.generateUUID();
            }

            // Force String ID
            c.id = String(c.id);
            return c;
        };

        const normalizeReparacion = (r) => {
            // Support legacy _id
            if (!r.id && r._id) r.id = r._id;

            if (r.clienteId) r.cliente_id = r.clienteId;
            if (r.id) r.id = String(r.id);
            if (r.cliente_id) r.cliente_id = String(r.cliente_id);
            if (r.tipoDispositivo) r.dispositivo = r.tipoDispositivo.toLowerCase();
            if (r.fechaAdmision) r.fecha_creacion = r.fechaAdmision;
            if (r.descripcionProblema) r.problema = r.descripcionProblema;
            if (r.descripcionProblema && !r.descripcion) r.descripcion = r.descripcionProblema;
            if (r.descripcionSolucion) r.solucion = r.descripcionSolucion;
            if (r.codigoPin) r.pin = r.codigoPin;
            if (r.contrasena) r.pin = r.contrasena;
            if (r.costoFinal) r.precio = r.costoFinal;
            if (r.imei_serial) r.imei = r.imei_serial;
            if (r.garantia_meses !== undefined) r.garantia_meses = Number(r.garantia_meses);
            if (r.fechaEntrega) r.fecha_entrega = r.fechaEntrega;
            if (r.fechaFinGarantia) r.fecha_fin_garantia = r.fechaFinGarantia;
            if (r.diagnosticoHw || r.diagnostico_hw) {
                const diagStr = r.diagnosticoHw || r.diagnostico_hw;
                if (typeof diagStr === 'string') {
                    try {
                        const parsed = JSON.parse(diagStr);
                        if (typeof parsed === 'object' && !Array.isArray(parsed)) {
                            const boolMap = {};
                            for (const [key, val] of Object.entries(parsed)) {
                                const enKey = CHECKLIST_KEY_MAP[key] || key;
                                boolMap[enKey] = val === 'OK' || val === true;
                            }
                            r.checklist = { ...(r.checklist || {}), ...boolMap };
                        }
                    } catch (e) {}
                } else if (typeof diagStr === 'object') {
                    const boolMap = {};
                    for (const [key, val] of Object.entries(diagStr)) {
                        const enKey = CHECKLIST_KEY_MAP[key] || key;
                        boolMap[enKey] = val === 'OK' || val === true;
                    }
                    r.checklist = { ...(r.checklist || {}), ...boolMap };
                }
            }

            // Normalize items/componentes/piezas so all are available locally
            const itemsVal = r.items || r.componentes || r.piezas;
            if (Array.isArray(itemsVal) && itemsVal.length > 0) {
                r.items = itemsVal;
                r.componentes = itemsVal;
                r.piezas = itemsVal;
            }

            if (r.estado) {
                const s = r.estado.toUpperCase();
                if (s === 'LISTO' || s === 'TERMINADO' || s === 'COMPLETADA') r.estado = 'listo';
                else if (s === 'ENTREGADO') r.estado = 'entregado';
                else if (s === 'EN PROCESO' || s === 'EN_PROCESO') r.estado = 'en_proceso';
                else if (s === 'REPARANDO' || s === 'EN_REPARACION') r.estado = 'en_reparacion';
                else if (s === 'RECIBIDO' || s === 'PENDIENTE') r.estado = 'recibido';
                else if (s === 'CANCELADO') r.estado = 'cancelado';
                else if (s === 'DIAGNOSTICO') r.estado = 'diagnostico';
                else if (s === 'PRESUPUESTO') r.estado = 'presupuesto';
                else if (s === 'GARANTIA') r.estado = 'garantia';
            }
            return r;
        };

        const normalizeFactura = (f) => {
            if (f.clienteId) f.cliente_id = f.clienteId;
            if (f.id) f.id = String(f.id);
            if (f.cliente_id) f.cliente_id = String(f.cliente_id);

            if (f.itemsJson && typeof f.itemsJson === 'string') {
                try {
                    const safeJson = f.itemsJson.replace(/\n/g, "\\n").replace(/\r/g, "").replace(/\t/g, "\\t");
                    const rawItems = JSON.parse(safeJson);
                    f.lineas = rawItems.map(i => ({
                        concepto: i.descripcion || i.description || i.concepto || 'Item',
                        cantidad: i.quantity || i.cantidad || 1,
                        precio: i.unitPrice || i.precio || 0
                    }));
                } catch (e) {
                    f.lineas = [];
                }
            } else if (f.items && Array.isArray(f.items)) {
                f.lineas = f.items.map(i => ({
                    concepto: i.descripcion || i.description || i.concepto || 'Item',
                    cantidad: i.cantidad || i.quantity || 1,
                    precio: i.precio || i.unitPrice || 0
                }));
            }
            // Ensure totals
            if (f.total && (!f.subtotal || !f.iva)) {
                const taxRate = window.app_tax_rate || 21;
                f.subtotal = f.total / (1 + taxRate / 100);
                f.iva = f.total - f.subtotal;
            }
            // Notes mapping
            if (f.notes) f.notas = f.notes;

            // Moneda defaults (Android parity)
            if (!f.monedaSimbolo) f.monedaSimbolo = '€';
            if (!f.monedaCodigo) f.monedaCodigo = 'EUR';

            return f;
        };

        // --- IMPORTACIÓN CON PROGRESO ---
        const totalSteps = clientes.length + reparaciones.length + facturas.length + productos.length;
        let currentStep = 0;

        const report = () => {
            if (onProgress && totalSteps > 0) {
                const pct = Math.min(100, Math.round((currentStep / totalSteps) * 100));
                onProgress(pct, `Restaurando datos (${currentStep}/${totalSteps})...`);
            }
        };

        // Importar clientes
        for (const c of clientes) {
            try {
                await this.saveCliente(normalizeCliente(c));
            } catch (e) { errors++; console.error("Error import client:", c, e); }
            currentStep++;
            if (currentStep % 10 === 0) report();
        }

        // Importar Reparaciones
        for (const r of reparaciones) {
            try {
                await this.saveReparacion(normalizeReparacion(r));
            } catch (e) { errors++; console.error("Error import repair:", r, e); }
            currentStep++;
            if (currentStep % 10 === 0) report();
        }

        // Importar Facturas
        for (const f of facturas) {
            try {
                await this.saveFactura(normalizeFactura(f));
            } catch (e) { errors++; console.error("Error import invoice:", f, e); }
            currentStep++;
            if (currentStep % 10 === 0) report();
        }

        // Importar Inventario
        for (const p of productos) {
            try {
                const prod = { ...p };
                if (!prod.id) prod.id = this.generateUUID();
                await this.saveProduct(prod);
            } catch (e) { errors++; console.error("Error import product:", p, e); }
            currentStep++;
            if (currentStep % 10 === 0) report();
        }

        // Restore Config
        if (backupData.config) {
            for (const [key, value] of Object.entries(backupData.config)) {
                await this.saveConfig(key, value);
            }
        }

        return {
            totalClientes: clientes.length,
            totalReparaciones: reparaciones.length,
            totalFacturas: facturas.length,
            totalProductos: productos.length,
            errors
        };
    }

    /**
     * Elimina TODOS los datos de negocio (Clientes, Reparaciones, Facturas)
     * Mantiene la configuración (Logo, PIN, Datos Empresa)
     */
    async wipeDatabase() {
        if (!this.db) await this.init();

        try {
            await this.setConfig('last_sync', 0);
        } catch (e) {
            console.error('Failed to reset sync timestamp during wipe:', e);
        }

        return new Promise((resolve, reject) => {
            const allPossibleStores = ['clientes', 'reparaciones', 'reparacion_items', 'facturas', 'products', 'citas', 'gastos', 'ingresos_extra', 'caja', 'caja_sessions', 'caja_movimientos', 'users', 'handles', 'sucursales', 'proveedores', 'config', 'recordatorios', 'stock_movements', 'stock_reservations', 'presupuestos', 'fiscal_periods', 'fiscal_closings', 'fixed_assets', 'verifactu_eventos', 'reclamaciones', 'reclamaciones_rma'];
            const storesToClear = allPossibleStores.filter(name => this.db.objectStoreNames.contains(name));

            if (storesToClear.length === 0) {
                resolve();
                return;
            }

            const transaction = this.db.transaction(storesToClear, 'readwrite');

            transaction.oncomplete = () => {
                resolve();
            };

            transaction.onerror = (event) => {
                console.error('Error wiping database:', event.target.error);
                reject(event.target.error);
            };

            storesToClear.forEach(storeName => {
                transaction.objectStore(storeName).clear();
            });
        });
    }

    /**
     * Elimina TODOS los datos de negocio (Clientes, Reparaciones, Facturas)
     * Realiza un SOFT DELETE masivo para que se propague a la nube
     */
    // ==================== PRODUCTOS (INVENTARIO) ====================

    /**
     * Obtiene todos los productos (excluyendo eliminados)
     */
    async getAllProducts() {
        const products = await this.getAllActive('products');
        const hierarchyMap = {
            "Móviles": ["Pantallas", "Baterías", "Puertos de Carga", "Cámaras", "Cristales Traseros", "Chasis / Marco", "Altavoces / Auriculares", "Flex", "Placa Base", "Accesorios"],
            "Consolas": ["Mandos / Joysticks", "Lectores / Lentes", "Puerto HDMI", "Fuentes de Alimentación", "Ventiladores / Disipadores", "SSD/HDD", "Accesorios"],
            "Ordenadores": ["Pantallas / Paneles", "Teclados / Touchpads", "Baterías Laptop", "SSD/HDD", "Memorias RAM", "Cargadores / Adaptadores", "Bisagras / Carcasas", "Accesorios"],
            "Dispositivos": ["Móviles Nuevos", "Móviles Reacondicionados", "Tablets / iPads", "Ordenadores / Portátiles", "Consolas", "Smartwatches / Wearables"],
            "Servicios": ["Reparaciones", "Mantenimiento", "Limpieza", "Diagnósticos", "Software"],
            "Otros": ["Accesorios", "Limpieza y Mantenimiento", "Software y Desbloqueos", "Herramientas"]
        };

        return products.map(p => {
            if (p.nombre && !p.name) p.name = p.nombre;
            if (p.name && !p.nombre) p.nombre = p.name;
            if (p.categoria && !p.category) p.category = p.categoria;
            if (p.category && !p.categoria) p.categoria = p.category;
            if (p.subcategoria && !p.subCategory) p.subCategory = p.subcategoria;
            if (p.subCategory && !p.subcategoria) p.subcategoria = p.subCategory;
            if (p.precio_venta != null && p.price == null) p.price = Number(p.precio_venta);
            if (p.precio != null && p.price == null) p.price = Number(p.precio);
            if (p.price != null && p.precio == null) p.precio = p.price;
            if (p.precio_compra != null && p.cost == null) p.cost = Number(p.precio_compra);
            if (p.precioCompra != null && p.cost == null) p.cost = Number(p.precioCompra);
            if (p.cost != null && p.precioCompra == null) p.precioCompra = p.cost;
            if (p.cantidad != null && p.stock == null) p.stock = Number(p.cantidad);
            if (p.stock != null && p.cantidad == null) p.cantidad = p.stock;
            if (p.stock_minimo != null && p.minStock == null) p.minStock = Number(p.stock_minimo);
            if (p.stockMinimo != null && p.minStock == null) p.minStock = Number(p.stockMinimo);
            if (p.minStock != null && p.stockMinimo == null) p.stockMinimo = p.minStock;
            if (p.barcode && !p.sku) p.sku = p.barcode;
            if (p.sku && !p.barcode) p.barcode = p.sku;
            if (p.codigoBarras && !p.sku) p.sku = p.codigoBarras;
            if (p.es_servicio && !p.type) p.type = 'service';

            // Auto-map legacy subcategory names stored in category field to parent category
            let cat = (p.category || '').trim();
            let subcat = (p.subcategoria || '').trim();

            if (cat && !subcat) {
                for (const [parent, subList] of Object.entries(hierarchyMap)) {
                    if (subList.some(s => s.toLowerCase() === cat.toLowerCase())) {
                        p.subcategoria = cat;
                        p.subCategory = cat;
                        p.category = parent;
                        p.categoria = parent;
                        break;
                    }
                }
            }

            return p;
        });
    }

    /**
     * Guarda o actualiza un producto
     */
    async saveProduct(product) {
        const incoming = { ...product };
        if (product.id) {
            const existing = await this.getRawFromStore('products', product.id);
            if (existing) product = { ...existing, ...product };
        }
        if (!product.id) {
            product.id = this.generateUUID();
        }
        if (incoming.price !== undefined || incoming.precio !== undefined) {
            const p = incoming.price !== undefined ? incoming.price : incoming.precio;
            product.price = p; product.precio = p; product.precio_venta = p;
        }
        if (incoming.name !== undefined || incoming.nombre !== undefined) {
            const n = incoming.name !== undefined ? incoming.name : incoming.nombre;
            product.name = n; product.nombre = n;
        }
        if (incoming.category !== undefined || incoming.categoria !== undefined) {
            const cat = incoming.category !== undefined ? incoming.category : incoming.categoria;
            product.category = cat; product.categoria = cat;
        }
        if (incoming.subcategoria !== undefined || incoming.subCategory !== undefined) {
            const sub = incoming.subcategoria !== undefined ? incoming.subcategoria : incoming.subCategory;
            product.subcategoria = sub; product.subCategory = sub;
        }
        if (incoming.descripcion !== undefined || incoming.description !== undefined) {
            const d = incoming.descripcion !== undefined ? incoming.descripcion : incoming.description;
            product.descripcion = d; product.description = d;
        }
        if (incoming.sku !== undefined || incoming.barcode !== undefined || incoming.codigo_barras !== undefined) {
            const b = incoming.barcode !== undefined ? incoming.barcode : (incoming.sku !== undefined ? incoming.sku : incoming.codigo_barras);
            product.barcode = b; product.sku = b; product.codigo_barras = b;
        }
        if (incoming.type !== undefined) {
            product.type = incoming.type;
            product.es_servicio = incoming.type === 'service';
        }
        if (incoming.proveedor_id !== undefined || incoming.supplier !== undefined) {
            const prov = incoming.proveedor_id !== undefined ? incoming.proveedor_id : incoming.supplier;
            product.proveedor_id = prov; product.provider = prov;
        }
        if (incoming.sucursal_id !== undefined || incoming.sucursalId !== undefined) {
            product.sucursal_id = incoming.sucursal_id !== undefined ? incoming.sucursal_id : incoming.sucursalId;
        }
        if (incoming.cost !== undefined || incoming.precioCompra !== undefined || incoming.precio_compra !== undefined) {
            const c = incoming.cost !== undefined ? incoming.cost : (incoming.precioCompra !== undefined ? incoming.precioCompra : incoming.precio_compra);
            product.cost = c; product.precioCompra = c; product.precio_compra = c;
        }
        if (incoming.stock !== undefined || incoming.cantidad !== undefined) {
            const s = incoming.stock !== undefined ? incoming.stock : incoming.cantidad;
            product.stock = s; product.cantidad = s;
        }
        if (incoming.minStock !== undefined || incoming.stock_minimo !== undefined || incoming.stockMinimo !== undefined) {
            const m = incoming.minStock !== undefined ? incoming.minStock : (incoming.stock_minimo !== undefined ? incoming.stock_minimo : incoming.stockMinimo);
            product.minStock = m; product.stock_minimo = m; product.stockMinimo = m;
        }
        // Normalize field names: English <-> Spanish
        if (!product.nombre && product.name) product.nombre = product.name;
        if (!product.name && product.nombre) product.name = product.nombre;
        if (!product.categoria && product.category) product.categoria = product.category;
        if (!product.category && product.categoria) product.category = product.categoria;
        if (!product.subcategoria && product.subCategory) product.subcategoria = product.subCategory;
        if (!product.subCategory && product.subcategoria) product.subCategory = product.subcategoria;
        if (product.precio == null && product.price != null) product.precio = product.price;
        if (product.precio_venta == null && product.price != null) product.precio_venta = product.price;
        if (product.precioCompra == null && product.cost != null) product.precioCompra = product.cost;
        if (product.precio_compra == null && product.cost != null) product.precio_compra = product.cost;
        if (product.cantidad == null && product.stock != null) product.cantidad = product.stock;
        if (product.stock_minimo == null && product.minStock != null) product.stock_minimo = product.minStock;
        if (!product.descripcion && product.description) product.descripcion = product.description;
        if (!product.codigo_barras && product.barcode) product.codigo_barras = product.barcode;
        if (!product.barcode && product.sku) product.barcode = product.sku;
        if (!product.proveedor_id && product.supplier) product.proveedor_id = product.supplier;
        product.ultima_modificacion = this.getTimestamp();

        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction(['products'], 'readwrite');
            const store = transaction.objectStore('products');
            const request = store.put(product);

            request.onsuccess = () => resolve(product);
            request.onerror = () => reject(request.error);
        });
    }

    /**
     * Elimina un producto (Soft Delete)
     */
    async deleteProduct(id) {
        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction(['products'], 'readwrite');
            const store = transaction.objectStore('products');
            const getRequest = store.get(id);

            getRequest.onsuccess = () => {
                const product = getRequest.result;
                if (product) {
                    product.deleted = true;
                    product.ultima_modificacion = this.getTimestamp();
                    const updateRequest = store.put(product);
                    updateRequest.onsuccess = () => resolve(true);
                    updateRequest.onerror = () => reject(updateRequest.error);
                } else {
                    resolve(false);
                }
            };
            getRequest.onerror = () => reject(getRequest.error);
        });
    }

    // ==================== USUARIOS (GESTIÓN DE PERSONAL) ====================

    /**
     * Obtiene todos los usuarios
     */
    async getAllUsers() {
        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction(['users'], 'readonly');
            const store = transaction.objectStore('users');
            const request = store.getAll();

            request.onsuccess = () => resolve(request.result || []);
            request.onerror = () => reject(request.error);
        });
    }

    /**
     * Guarda o actualiza un usuario
     */
    async saveUser(user) {
        if (!this.db) await this.init();
        if (user.id) {
            const existing = await this.getRawFromStore('users', user.id);
            if (existing) user = { ...existing, ...user };
        }
        if (!user.pin || !user.nombre) throw new Error("Datos incompletos");

        if (!user.id) {
            user.id = this.generateUUID();
            user.fecha_creacion = Date.now();
        }

        // Hash bcrypt del PIN (compatible con Android SecurityUtils.hashPin)
        if (!this._isBcryptHash(user.pin)) {
            const rawPin = String(user.pin).trim();
            if (!/^\d{4,6}$/.test(rawPin)) throw new Error('PIN inválido');
            const all = await this.getAllUsers().catch(() => []);
            for (const other of all) {
                if (other.id === user.id) continue;
                if (other.activo === false) continue;
                const oh = String(other.pin || '');
                let same = false;
                if (this._isBcryptHash(oh)) {
                    try { same = await window.api.crypto.verifyPin(rawPin, oh); } catch (_) { same = false; }
                } else same = oh === rawPin;
                if (same) throw new Error('El PIN ya está en uso');
            }
            if (!window.api?.crypto?.hashPin) throw new Error('Servicio de cifrado no disponible');
            user.pin = await window.api.crypto.hashPin(rawPin);
        }

        user.ultima_modificacion = Date.now();

        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction(['users'], 'readwrite');
            const store = transaction.objectStore('users');
            const request = store.put(user);

            request.onsuccess = () => resolve(user);
            request.onerror = () => {
                // Probablemente error de constraint (PIN duplicado)
                reject(request.error);
            };
        });
    }

    async deleteUser(id) {
        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction(['users'], 'readwrite');
            const store = transaction.objectStore('users');
            const request = store.delete(id);

            request.onsuccess = () => resolve(true);
            request.onerror = () => reject(request.error);
        });
    }

    /**
     * Verifica un PIN y devuelve el usuario si coincide
     * Si no hay usuarios en la base de datos, permite acceso con 1234 (Rescue Mode)
     */
    _isBcryptHash(v) {
        return /^\$2[aby]\$\d{2}\$/.test(String(v || ''));
    }

    async migrateUserPins() {
        if (!this.db) await this.init();
        if (!window.api?.crypto?.hashPin) return;
        try {
            const users = await this.getAllUsers();
            for (const u of users) {
                const p = String(u.pin || '');
                if (!p || this._isBcryptHash(p)) continue;
                try {
                    const hash = await window.api.crypto.hashPin(p);
                    await new Promise((resolve, reject) => {
                        const tx = this.db.transaction(['users'], 'readwrite');
                        const store = tx.objectStore('users');
                        store.put({ ...u, pin: hash, ultima_modificacion: Date.now() });
                        tx.oncomplete = () => resolve();
                        tx.onerror = () => reject(tx.error);
                    });
                } catch (e) { console.warn('No se pudo migrar PIN de usuario:', u.nombre, e.message); }
            }
        } catch (e) { console.warn('migrateUserPins:', e.message); }
    }

    async verifyPin(pin) {
        if (!this.db) await this.init();
        const raw = String(pin || '').trim();
        if (!/^\d{4,6}$/.test(raw)) return null;
        const users = await this.getAllUsers();
        for (const u of users) {
            if (u.activo === false || u.activo === 0 || u.activo === 'false') continue;
            const stored = String(u.pin || '');
            let ok = false;
            if (this._isBcryptHash(stored)) {
                try { ok = await window.api.crypto.verifyPin(raw, stored); } catch (_) { ok = false; }
            } else if (stored === raw) {
                ok = true;
                // Migrar PIN heredado en claro a bcrypt
                try {
                    const hash = await window.api.crypto.hashPin(raw);
                    await this.saveUser({ ...u, pin: hash });
                } catch (_) { /* noop */ }
            }
            if (ok) return { ...u, pin: this._isBcryptHash(stored) ? stored : (u.pin || '') };
        }
        return null;
    }

    // ==================== CONFIGURACIÓN ====================

    /**
     * Obtiene una configuración por clave
     */
    async getConfig(key) {
        if (!this.db) await this.init();
        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction(['config'], 'readonly');
            const store = transaction.objectStore('config');
            const request = store.get(key);
            request.onsuccess = () => resolve(request.result ? request.result.value : null);
            request.onerror = () => reject(request.error);
        });
    }

    /**
     * Guarda una configuración
     */
    async saveConfig(key, value) {
        if (!this.db) await this.init();
        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction(['config'], 'readwrite');
            const store = transaction.objectStore('config');
            const request = store.put({ key, value, ultima_modificacion: Date.now() });
            request.onsuccess = () => resolve(true);
            request.onerror = () => reject(request.error);
        });
    }

    /**
     * Elimina TODOS los datos de negocio (Clientes, Reparaciones, Facturas, Productos)
     * Realiza un SOFT DELETE masivo para que se propague a la nube
     */
    async clearAllData() {
        // 1. Clientes
        const clientes = await this.getAllClientes(); // Esto trae los activos
        // Necesitamos borrarlos uno a uno para activar el soft-delete logic
        for (const c of clientes) {
            await this.deleteCliente(c.id);
        }

        // 2. Reparaciones
        const reparaciones = await this.getAllReparaciones();
        for (const r of reparaciones) {
            await this.deleteReparacion(r.id);
        }

        // 3. Facturas
        const facturas = await this.getAllFacturas();
        for (const f of facturas) {
            await this.deleteFactura(f.id);
        }

        return true;
    }

    async generateNextInvoiceNumber(prefixOverride = null) {
        const rawPrefix = prefixOverride != null ? prefixOverride : ((await this.getConfig('invoice_prefix')) || 'F');
        const prefix = String(rawPrefix || 'F').replace(/-+$/, '') || 'F'; // Strip trailing dashes
        const digitsStr = await this.getConfig('invoice_digits') || '4';
        let digits = parseInt(digitsStr, 10);
        if (isNaN(digits) || digits <= 0) {
            digits = (digitsStr.length > 0) ? digitsStr.length : 4;
        }
        const rawModel = await this.getConfig('numbering_model') || 'PREFIX-YEAR-SEQUENCE';
        
        // Backward compatibility mapping
        let model = rawModel;
        if (rawModel === 'prefix-num') model = 'PREFIX-SEQUENCE';
        else if (rawModel === 'prefix-year-num') model = 'PREFIX-YEAR-SEQUENCE';
        else if (rawModel === 'prefix-year-month-num') model = 'PREFIX-YEAR-MONTH-SEQUENCE';

        const allDocs = await this.getAllFacturas();
        const facturas = (allDocs || []).filter(f => {
            const td = String(f.tipo_documento || f.tipoDocumento || '').toUpperCase();
            if (td) return td === 'FAC' || td === 'FACTURA' || td === 'F';
            return String(f.tipo || '').toLowerCase() === 'factura';
        });
        
        const now = new Date();
        const year = String(now.getFullYear());
        const month = String(now.getMonth() + 1).padStart(2, '0');
        
        const shouldResetYearly = model.includes('YEAR');
        const shouldResetMonthly = model.includes('MONTH');

        let maxSeq = 0;
        facturas.forEach(f => {
            if (!f.numero) return;

            const fDate = new Date(f.fecha || f.fecha_creacion || Date.now());
            const fYear = String(fDate.getFullYear());
            const fMonth = String(fDate.getMonth() + 1).padStart(2, '0');

            const isSameYear = fYear === year;
            const isSameMonth = fMonth === month;

            let needsReset = false;
            if (shouldResetMonthly) {
                needsReset = !isSameYear || !isSameMonth;
            } else if (shouldResetYearly) {
                needsReset = !isSameYear;
            }

            if (!needsReset) {
                const match = f.numero.match(/(\d+)$/);
                if (match) {
                    const seq = parseInt(match[1], 10);
                    if (!isNaN(seq) && seq > maxSeq) {
                        maxSeq = seq;
                    }
                }
            }
        });

        const nextSeq = maxSeq + 1;
        const seqStr = nextSeq.toString().padStart(digits, '0');

        switch (model) {
            case 'YEAR-SEQUENCE':
                return `${year}-${seqStr}`;
            case 'YEAR-MONTH-SEQUENCE':
                return `${year}-${month}-${seqStr}`;
            case 'PREFIX-SEQUENCE':
                return `${prefix}-${seqStr}`;
            case 'PREFIX-YEAR-MONTH-SEQUENCE':
                return `${prefix}-${year}-${month}-${seqStr}`;
            default: // PREFIX-YEAR-SEQUENCE
                return `${prefix}-${year}-${seqStr}`;
        }
    }

    async generateNextTicketNumber() {
        const ticketPrefixRaw = await this.getConfig('ticket_prefix');
        const rawPrefix = String(ticketPrefixRaw == null ? '' : ticketPrefixRaw).trim() || 'T';
        return this.generateDocumentNumber(rawPrefix, (f) => {
            const td = String(f.tipo_documento || f.tipoDocumento || '').toUpperCase();
            if (td) return td === 'T' || td === 'TICKET' || td === 'RECIBO' || td === 'R';
            return String(f.tipo || '').toLowerCase() === 'ticket';
        });
    }

    async generateDocumentNumber(rawPrefixInput, docFilter = null) {
        const rawPrefix = rawPrefixInput != null ? rawPrefixInput : ((await this.getConfig('invoice_prefix')) || 'F');
        const prefix = String(rawPrefix || 'F').replace(/-+$/, '') || 'F';
        const digitsStr = await this.getConfig('invoice_digits') || '4';
        let digits = parseInt(digitsStr, 10);
        if (isNaN(digits) || digits <= 0) digits = (digitsStr.length > 0) ? digitsStr.length : 4;
        const rawModel = await this.getConfig('numbering_model') || 'PREFIX-YEAR-SEQUENCE';
        let model = rawModel;
        if (rawModel === 'prefix-num') model = 'PREFIX-SEQUENCE';
        else if (rawModel === 'prefix-year-num') model = 'PREFIX-YEAR-SEQUENCE';
        else if (rawModel === 'prefix-year-month-num') model = 'PREFIX-YEAR-MONTH-SEQUENCE';
        const allDocs = await this.getAllFacturas();
        const facturas = typeof docFilter === 'function' ? (allDocs || []).filter(docFilter) : (allDocs || []);
        const now = new Date();
        const year = String(now.getFullYear());
        const month = String(now.getMonth() + 1).padStart(2, '0');
        const shouldResetYearly = model.includes('YEAR');
        const shouldResetMonthly = model.includes('MONTH');
        let maxSeq = 0;
        facturas.forEach(f => {
            if (!f.numero) return;
            const fDate = new Date(f.fecha || f.fecha_creacion || Date.now());
            const fYear = String(fDate.getFullYear());
            const fMonth = String(fDate.getMonth() + 1).padStart(2, '0');
            const isSameYear = fYear === year;
            const isSameMonth = fMonth === month;
            let needsReset = false;
            if (shouldResetMonthly) needsReset = !isSameYear || !isSameMonth;
            else if (shouldResetYearly) needsReset = !isSameYear;
            if (!needsReset) {
                const match = String(f.numero).match(/(\d+)$/);
                if (match) {
                    const seq = parseInt(match[1], 10);
                    if (!isNaN(seq) && seq > maxSeq) maxSeq = seq;
                }
            }
        });
        const nextSeq = maxSeq + 1;
        const seqStr = nextSeq.toString().padStart(digits, '0');
        switch (model) {
            case 'YEAR-SEQUENCE': return `${year}-${seqStr}`;
            case 'YEAR-MONTH-SEQUENCE': return `${year}-${month}-${seqStr}`;
            case 'PREFIX-SEQUENCE': return `${prefix}-${seqStr}`;
            case 'PREFIX-YEAR-MONTH-SEQUENCE': return `${prefix}-${year}-${month}-${seqStr}`;
            default: return `${prefix}-${year}-${seqStr}`;
        }
    }

    // ==================== USUARIOS (Staff) ====================

    /**
     * Obtiene todos los usuarios
     */
    async getAllUsers() {
        if (!this.db) await this.init();
        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction(['users'], 'readonly');
            const store = transaction.objectStore('users');
            const request = store.getAll();

            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
    }

    // ==================== PRODUCTOS (INVENTARIO) ====================


    /**
     * Obtiene un producto por ID
     */
    async getProduct(id) {
        if (!this.db) await this.init();
        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction(['products'], 'readonly');
            const store = transaction.objectStore('products');
            const request = store.get(id);

            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
    }

    // ==================== CAJA (TPV) ====================

    // ==================== CAJA SESSIONS (v15) ====================

    async createCajaSession(saldoInicial, sucursalId = 'default', notaApertura = '') {
        if (!this.db) await this.init();
        const session = {
            id: this.generateUUID(),
            fechaApertura: Date.now(),
            fechaCierre: null,
            saldoInicial: Number(saldoInicial) || 0,
            saldoFinalEsperado: Number(saldoInicial) || 0,
            saldoFinalReal: null,
            diferencia: null,
            estado: 'ABIERTA',
            notaCierre: '',
            notaApertura: notaApertura || '',
            nota_apertura: notaApertura || '',
            sucursalId,
            sucursal_id: sucursalId,
            ultima_modificacion: Date.now()
        };
        return new Promise((resolve, reject) => {
            const tx = this.db.transaction(['caja_sessions'], 'readwrite');
            const store = tx.objectStore('caja_sessions');
            const req = store.put(session);
            req.onsuccess = () => resolve(session);
            req.onerror = () => reject(req.error);
        });
    }

    async closeCajaSession(sessionId, saldoFinalReal, notaCierre = '') {
        if (!this.db) await this.init();
        const session = await this.getCajaSession(sessionId);
        if (!session) throw new Error('Sesión no encontrada');
        session.fechaCierre = Date.now();
        session.saldoFinalReal = Number(saldoFinalReal) || 0;
        session.saldoFinalEsperado = await this._computeExpectedBalance(sessionId, session.saldoInicial, session.sucursal_id || session.sucursalId || null);
        session.diferencia = session.saldoFinalReal - session.saldoFinalEsperado;
        session.estado = 'CERRADA';
        session.notaCierre = notaCierre;
        session.ultima_modificacion = Date.now();
        return new Promise((resolve, reject) => {
            const tx = this.db.transaction(['caja_sessions'], 'readwrite');
            const store = tx.objectStore('caja_sessions');
            const req = store.put(session);
            req.onsuccess = () => resolve(session);
            req.onerror = () => reject(req.error);
        });
    }

    async _computeExpectedBalance(sessionId, saldoInicial, branchId = null) {
        let movs = await this.getMovimientosBySession(sessionId);
        if (branchId && branchId !== 'all' && branchId !== 'default') {
            movs = movs.filter(m => {
                const mb = m.sucursal_id || m.sucursalId;
                return !mb || mb === 'default' || mb === branchId;
            });
        }
        let balance = saldoInicial;
        for (const m of movs) {
            const tipo = m.tipo;
            if (tipo === 'VENTA_EFECTIVO' || tipo === 'INGRESO' || tipo === 'APERTURA') {
                balance += Number(m.cantidad) || 0;
            } else if (tipo === 'RETIRO' || tipo === 'CIERRE') {
                balance -= Number(m.cantidad) || 0;
            } else if (tipo === 'VENTA_TARJETA' || tipo === 'VENTA_TRANSFERENCIA' || tipo === 'VENTA_BIZUM') {
                // No-cash methods don't affect cash balance
            } else if (tipo === 'AJUSTE') {
                balance += Number(m.cantidad) || 0;
            }
        }
        return balance;
    }

    async getCajaSession(id) {
        if (!this.db) await this.init();
        return new Promise((resolve, reject) => {
            const tx = this.db.transaction(['caja_sessions'], 'readonly');
            const store = tx.objectStore('caja_sessions');
            const req = store.get(id);
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error);
        });
    }

    async getActiveSession(sucursalId = null) {
        if (!this.db) await this.init();
        if (!sucursalId) {
            try {
                sucursalId = await this.getConfig('selected_sucursal_id');
                if (!sucursalId || sucursalId === 'all') sucursalId = await this.getConfig('sucursal_id');
            } catch (e) { sucursalId = null; }
        }
        return new Promise((resolve, reject) => {
            const tx = this.db.transaction(['caja_sessions'], 'readonly');
            const store = tx.objectStore('caja_sessions');
            const index = store.index('estado');
            const req = index.getAll('ABIERTA');
            req.onsuccess = () => {
                const sessions = req.result || [];
                if (sessions.length === 0) {
                    resolve(null);
                    return;
                }
                if (!sucursalId || sucursalId === 'all') {
                    resolve(sessions[0] || null);
                    return;
                }
                const match = sessions.find(s =>
                    s.sucursalId === sucursalId ||
                    s.sucursal_id === sucursalId ||
                    (!s.sucursalId && !s.sucursal_id) ||
                    sucursalId === 'default'
                );
                resolve(match || null);
            };
            req.onerror = () => reject(req.error);
        });
    }

    async getAllCajaSessions(limit = 50) {
        if (!this.db) await this.init();
        return new Promise((resolve, reject) => {
            const tx = this.db.transaction(['caja_sessions'], 'readonly');
            const store = tx.objectStore('caja_sessions');
            const req = store.getAll();
            req.onsuccess = () => {
                const all = req.result || [];
                all.sort((a, b) => (b.fechaApertura || 0) - (a.fechaApertura || 0));
                resolve(all.slice(0, limit));
            };
            req.onerror = () => reject(req.error);
        });
    }

    async addCajaMovimiento(mov) {
        if (!this.db) await this.init();
        if (!mov.id) mov.id = this.generateUUID();
        if (!mov.fecha) mov.fecha = Date.now();
        mov.ultima_modificacion = Date.now();
        return new Promise((resolve, reject) => {
            const tx = this.db.transaction(['caja_movimientos'], 'readwrite');
            const store = tx.objectStore('caja_movimientos');
            const req = store.put(mov);
            req.onsuccess = () => resolve(mov);
            req.onerror = () => reject(req.error);
        });
    }

    async getMovimientosBySession(sessionId) {
        if (!this.db) await this.init();
        return new Promise((resolve, reject) => {
            const tx = this.db.transaction(['caja_movimientos'], 'readonly');
            const store = tx.objectStore('caja_movimientos');
            const index = store.index('sesionId');
            const req = index.getAll(sessionId);
            req.onsuccess = () => resolve(req.result || []);
            req.onerror = () => reject(req.error);
        });
    }

    async getAllCajaMovimientos() {
        if (!this.db) await this.init();
        return new Promise((resolve, reject) => {
            const tx = this.db.transaction(['caja_movimientos'], 'readonly');
            const store = tx.objectStore('caja_movimientos');
            const req = store.getAll();
            req.onsuccess = () => resolve(req.result || []);
            req.onerror = () => reject(req.error);
        });
    }

    async getCajaSessionsModifiedAfter(timestamp) {
        if (!this.db) await this.init();
        const all = await this.getAllCajaSessions(9999);
        return all.filter(s => s.ultima_modificacion > timestamp);
    }

    async getCajaMovimientosModifiedAfter(timestamp) {
        if (!this.db) await this.init();
        const all = await this.getAllCajaMovimientos();
        return all.filter(m => m.ultima_modificacion > timestamp);
    }

    /**
     * Legacy caja methods (kept for migration, no longer used for new data)
     */
    async addCajaMovement(movement) {
        if (!this.db) await this.init();
        if (!movement.id) movement.id = this.generateUUID();
        if (!movement.fecha) movement.fecha = Date.now();
        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction(['caja'], 'readwrite');
            const store = transaction.objectStore('caja');
            const request = store.put(movement);
            request.onsuccess = () => resolve(movement);
            request.onerror = () => reject(request.error);
        });
    }

    async getCajaMovements() {
        if (!this.db) await this.init();
        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction(['caja'], 'readonly');
            const store = transaction.objectStore('caja');
            const request = store.getAll();
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
    }

    // ==================== HELPERS GENÉRICOS ====================

    async addToStore(storeName, item) {
        if (!this.db) await this.init();
        // Ensure ID
        if (!item.id) item.id = Date.now();

        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction([storeName], 'readwrite');
            const store = transaction.objectStore(storeName);
            const request = store.put(item);
            request.onsuccess = () => resolve(item);
            request.onerror = () => reject(request.error);
        });
    }

    async getAllFromStore(storeName) {
        if (!this.db) await this.init();
        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction([storeName], 'readonly');
            const store = transaction.objectStore(storeName);
            const request = store.getAll();
            request.onsuccess = () => resolve(request.result || []);
            request.onerror = () => reject(request.error);
        });
    }

    async deleteFromStore(storeName, id) {
        if (!this.db) await this.init();
        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction([storeName], 'readwrite');
            const store = transaction.objectStore(storeName);
            const request = store.delete(id);
            request.onsuccess = () => resolve(true);
            request.onerror = () => reject(request.error);
        });
    }

    // --- GESTOR (HACIENDA) CRUD ---
    async addGasto(gasto) {
        if (!gasto.id || typeof gasto.id === 'number') {
            gasto.id = this.generateUUID();
        } else {
            const existing = await this.getRawFromStore('gastos', gasto.id);
            if (existing) gasto = { ...existing, ...gasto };
        }
        gasto.ultima_modificacion = Date.now();
        // Android parity: default 100% deductible
        if (gasto.porcentajeDeducible === undefined) gasto.porcentajeDeducible = 100;
        return this.addToStore('gastos', gasto);
    }
    async getAllGastos() {
        const all = await this.getAllFromStore('gastos');
        return all.filter(g => g.deleted !== 1 && g.deleted !== true && g.deleted !== '1');
    }
    async deleteGasto(id) {
        const rec = await this.getRawFromStore('gastos', id);
        if (!rec) return true;
        rec.deleted = 1;
        rec.ultima_modificacion = Date.now();
        await this.addToStore('gastos', rec);
        return true;
    }

    async addIngresoExtra(ingreso) {
        if (!ingreso.id || typeof ingreso.id === 'number') {
            ingreso.id = this.generateUUID();
        } else {
            const existing = await this.getRawFromStore('ingresos_extra', ingreso.id);
            if (existing) ingreso = { ...existing, ...ingreso };
        }
        ingreso.ultima_modificacion = Date.now();
        if (ingreso.deleted === undefined) ingreso.deleted = 0;
        return this.addToStore('ingresos_extra', ingreso);
    }
    async getAllIngresosExtra() {
        const all = await this.getAllFromStore('ingresos_extra');
        return all.filter(i => i.deleted !== 1 && i.deleted !== true && i.deleted !== '1');
    }
    async deleteIngresoExtra(id) {
        const rec = await this.getRawFromStore('ingresos_extra', id);
        if (!rec) return true;
        rec.deleted = 1;
        rec.ultima_modificacion = Date.now();
        await this.addToStore('ingresos_extra', rec);
        return true;
    }

    async getGastosByQuarter(year, quarter) {
        const all = await this.getAllGastos();
        return all.filter(g => g.anio === year && g.trimestre === quarter);
    }

    /**
     * Guarda un usuario (Admin/Empleado)
     */
    async saveUser(user) {
        if (!this.db) await this.init();
        if (user.id) {
            const existing = await this.getRawFromStore('users', user.id);
            if (existing) user = { ...existing, ...user };
        }
        if (!user.pin || !user.nombre) throw new Error("Datos incompletos");

        if (!user.id) {
            user.id = this.generateUUID();
            user.fecha_creacion = Date.now();
        }

        if (!this._isBcryptHash(user.pin)) {
            const rawPin = String(user.pin).trim();
            if (!/^\d{4,6}$/.test(rawPin)) throw new Error('PIN inválido');
            const all = await this.getAllUsers().catch(() => []);
            for (const other of all) {
                if (other.id === user.id || other.activo === false) continue;
                const oh = String(other.pin || '');
                let same = false;
                if (this._isBcryptHash(oh)) {
                    try { same = await window.api.crypto.verifyPin(rawPin, oh); } catch (_) { same = false; }
                } else same = oh === rawPin;
                if (same) throw new Error('El PIN ya está en uso');
            }
            if (!window.api?.crypto?.hashPin) throw new Error('Servicio de cifrado no disponible');
            user.pin = await window.api.crypto.hashPin(rawPin);
        }

        user.ultima_modificacion = Date.now();

        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction(['users'], 'readwrite');
            const store = transaction.objectStore('users');
            const request = store.put(user);
            request.onsuccess = () => resolve(user);
            request.onerror = () => reject(request.error);
        });
    }

    async deleteUser(id) {
        if (!this.db) await this.init();
        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction(['users'], 'readwrite');
            const store = transaction.objectStore('users');
            const request = store.delete(id);

            request.onsuccess = () => resolve();
            request.onerror = () => reject(request.error);
        });
    }

    // ==================== SUCURSALES (Multisitio) ====================

    async getSelectedSucursalId() {
        const val = await this.getConfig('selected_sucursal_id');
        if (val && val !== 'default') return val;
        const sucursales = await this.getAllSucursales();
        const main = sucursales.find(s => s.esCentral) || sucursales[0];
        return main ? main.id : 'all';
    }

    async setSelectedSucursalId(id) {
        return this.setConfig('selected_sucursal_id', id);
    }

    async getAllSucursales() {
        if (!this.db) await this.init();
        let sucursales = await this.getAllActive('sucursales');

        // Filtrar la sucursal vacia 'default' si existen sucursales reales
        if (sucursales.length > 1) {
            sucursales = sucursales.filter(s => s.id !== 'default');
        }
        
        if (sucursales.length === 0) {
            const central = {
                id: 'default',
                nombre: 'Sucursal Central',
                direccion: '',
                telefono: '',
                esCentral: true,
                deleted: 0,
                ultima_modificacion: this.getTimestamp()
            };
            await this.saveSucursal(central);
            sucursales = [central];
        } else {
            // Si ninguna está marcada como central, asignar a REPARAL0 o primera
            if (!sucursales.some(s => s.esCentral)) {
                const main = sucursales.find(s => s.id !== 'test-uuid-0000-0000-000000000000') || sucursales[0];
                if (main) main.esCentral = true;
            }
        }
        return sucursales;
    }

    async getSucursal(id) {
        const sucursales = await this.getAllSucursales();
        return sucursales.find(s => s.id === id) || null;
    }

    async saveSucursal(sucursal, preserveTimestamp = false) {
        if (!this.db) await this.init();
        const now = this.getTimestamp();
        if (!sucursal.id) {
            sucursal.id = this.generateUUID();
        }
        if (!preserveTimestamp) sucursal.ultima_modificacion = now;
        if (sucursal.deleted === undefined) sucursal.deleted = 0;

        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction(['sucursales'], 'readwrite');
            const store = transaction.objectStore('sucursales');
            const request = store.put(sucursal);
            request.onsuccess = () => {
                // Trigger sync if syncManager exists
                if (window.syncManager && !window.syncManager.isSyncing) {
                    setTimeout(() => window.syncManager.sync(false), 1000);
                }
                resolve(sucursal);
            };
            request.onerror = () => reject(request.error);
        });
    }

    async deleteSucursal(id) {
        if (!this.db) await this.init();
        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction(['sucursales'], 'readwrite');
            const store = transaction.objectStore('sucursales');
            const request = store.get(id);
            request.onsuccess = () => {
                const record = request.result;
                if (record) {
                    record.deleted = 1;
                    record.ultima_modificacion = this.getTimestamp();
                    const putRequest = store.put(record);
                    putRequest.onsuccess = () => {
                        if (window.syncManager && !window.syncManager.isSyncing) {
                            setTimeout(() => window.syncManager.sync(false), 1000);
                        }
                        resolve(true);
                    };
                    putRequest.onerror = () => reject(putRequest.error);
                } else {
                    resolve(true);
                }
            };
            request.onerror = () => reject(request.error);
        });
    }

    async migrateDefaultSucursal(targetSucursalId) {
        return true;
    }

    async migrateLegacySucursalIds() {
        if (!this.db) return;
        const LEGACY_IDS = [
            '161cfda2-f8d2-45cd-8744-08a88470a2e4',
            '24fe7c9c-4735-453e-9bb8-4a6540920a8b',
            '3855d9b8-f048-4fdb-8c0d-f660517fa2b6',
            'ecf77f38-dcb8-456d-8bda-ce89d803625f',
            'default'
        ];
        const TARGET_ID = 'df0e8586-0ee4-4f93-8f06-d3dd3fd1a29e';
        const TEST_ID = 'test-uuid-0000-0000-000000000000';
        const TEST_CLIENT_IDS = ['b9692952-0d32-4c02-812a-c6282fbf03ef', '6f247304-f82a-4403-9169-f841dbf624c0', '617c77c3-7c3f-42f6-8f72-3ce399ae070f', '54a85dbd-fc9b-48bd-a954-cd18e7f2ac17'];
        const stores = ['clientes', 'reparaciones', 'facturas', 'products', 'citas', 'gastos', 'ingresos_extra', 'caja_sessions', 'caja_movimientos'];

        for (const storeName of stores) {
            if (!this.db.objectStoreNames.contains(storeName)) continue;
            try {
                const tx = this.db.transaction([storeName], 'readwrite');
                const store = tx.objectStore(storeName);
                const items = await new Promise(r => {
                    const req = store.getAll();
                    req.onsuccess = () => r(req.result || []);
                    req.onerror = () => r([]);
                });

                for (const item of items) {
                    const bId = item.sucursal_id || item.sucursalId;
                    if (LEGACY_IDS.includes(bId)) {
                        const isTestItem = TEST_CLIENT_IDS.includes(item.id) || TEST_CLIENT_IDS.includes(item.cliente_id);
                        const assignedBranch = isTestItem ? TEST_ID : TARGET_ID;
                        if (item.sucursal_id !== undefined || item.sucursalId === undefined) item.sucursal_id = assignedBranch;
                        if (item.sucursalId !== undefined) item.sucursalId = assignedBranch;
                        store.put(item);
                    }
                }
            } catch (e) {
                console.warn(`Migration of legacy branch IDs in ${storeName} skipped:`, e);
            }
        }

        const sel = await this.getConfig('selected_sucursal_id');
        if (LEGACY_IDS.includes(sel)) {
            await this.setConfig('selected_sucursal_id', TARGET_ID);
        }
        const activeSucursal = await this.getConfig('sucursal_id');
        if (LEGACY_IDS.includes(activeSucursal)) {
            await this.setConfig('sucursal_id', TARGET_ID);
        }
    }

    // ==================== PROVEEDORES (SUPPLIERS) ====================
    async getAllProveedores() {
        return this.getAllActive('proveedores');
    }

    async getProveedor(id) {
        if (!this.db) await this.init();
        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction(['proveedores'], 'readonly');
            const store = transaction.objectStore('proveedores');
            const request = store.get(id);
            request.onsuccess = () => resolve(request.result || null);
            request.onerror = () => reject(request.error);
        });
    }

    async saveProveedor(proveedor) {
        if (!this.db) await this.init();
        if (proveedor.id) {
            const existing = await this.getRawFromStore('proveedores', proveedor.id);
            if (existing) proveedor = { ...existing, ...proveedor };
        }
        const now = this.getTimestamp();
        if (!proveedor.id) {
            proveedor.id = this.generateUUID();
        }
        proveedor.ultima_modificacion = now;
        if (proveedor.deleted === undefined) proveedor.deleted = 0;

        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction(['proveedores'], 'readwrite');
            const store = transaction.objectStore('proveedores');
            const request = store.put(proveedor);
            request.onsuccess = () => {
                if (window.syncManager && !window.syncManager.isSyncing) {
                    setTimeout(() => window.syncManager.sync(false), 1000);
                }
                resolve(proveedor);
            };
            request.onerror = () => reject(request.error);
        });
    }

    async deleteProveedor(id) {
        if (!this.db) await this.init();
        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction(['proveedores'], 'readwrite');
            const store = transaction.objectStore('proveedores');
            const request = store.get(id);
            request.onsuccess = () => {
                const record = request.result;
                if (record) {
                    record.deleted = 1;
                    record.ultima_modificacion = this.getTimestamp();
                    const putRequest = store.put(record);
                    putRequest.onsuccess = () => {
                        if (window.syncManager && !window.syncManager.isSyncing) {
                            setTimeout(() => window.syncManager.sync(false), 1000);
                        }
                        resolve(true);
                    };
                    putRequest.onerror = () => reject(putRequest.error);
                } else {
                    resolve(true);
                }
            };
            request.onerror = () => reject(request.error);
        });
    }

    // ── Recordatorios ──

    async getAllRecordatorios() {
        return this.getAllActive('recordatorios');
    }

    async getRecordatorio(id) {
        if (!this.db) await this.init();
        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction(['recordatorios'], 'readonly');
            const store = transaction.objectStore('recordatorios');
            const request = store.get(id);
            request.onsuccess = () => resolve(request.result || null);
            request.onerror = () => reject(request.error);
        });
    }

    async getRecordatoriosPendientes() {
        if (!this.db) await this.init();
        const ahora = Date.now();
        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction(['recordatorios'], 'readonly');
            const store = transaction.objectStore('recordatorios');
            const request = store.getAll();
            request.onsuccess = () => {
                const all = request.result || [];
                resolve(all.filter(r => !r.deleted && !r.completado && (r.fecha || r.triggerDate || 0) <= ahora));
            };
            request.onerror = () => reject(request.error);
        });
    }

    async saveRecordatorio(recordatorio) {
        if (!this.db) await this.init();
        if (recordatorio.id) {
            const existing = await this.getRawFromStore('recordatorios', recordatorio.id);
            if (existing) recordatorio = { ...existing, ...recordatorio };
        }
        const now = this.getTimestamp();
        if (!recordatorio.id) {
            recordatorio.id = this.generateUUID();
        }
        recordatorio.ultima_modificacion = now;
        if (recordatorio.deleted === undefined) recordatorio.deleted = 0;
        if (recordatorio.completado === undefined) recordatorio.completado = 0;

        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction(['recordatorios'], 'readwrite');
            const store = transaction.objectStore('recordatorios');
            const request = store.put(recordatorio);
            request.onsuccess = () => {
                resolve(recordatorio);
            };
            request.onerror = () => reject(request.error);
        });
    }

    async deleteRecordatorio(id) {
        if (!this.db) await this.init();
        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction(['recordatorios'], 'readwrite');
            const store = transaction.objectStore('recordatorios');
            const request = store.get(id);
            request.onsuccess = () => {
                const record = request.result;
                if (record) {
                    record.deleted = 1;
                    record.ultima_modificacion = this.getTimestamp();
                    const putRequest = store.put(record);
                    putRequest.onsuccess = () => resolve(true);
                    putRequest.onerror = () => reject(putRequest.error);
                } else {
                    resolve(true);
                }
            };
            request.onerror = () => reject(request.error);
        });
    }

    async completarRecordatorio(id) {
        if (!this.db) await this.init();
        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction(['recordatorios'], 'readwrite');
            const store = transaction.objectStore('recordatorios');
            const request = store.get(id);
            request.onsuccess = () => {
                const record = request.result;
                if (record) {
                    record.completado = 1;
                    record.completed = true;
                    record.ultima_modificacion = this.getTimestamp();
                    const putRequest = store.put(record);
                    putRequest.onsuccess = () => resolve(true);
                    putRequest.onerror = () => reject(putRequest.error);
                } else {
                    resolve(true);
                }
            };
            request.onerror = () => reject(request.error);
        });
    }

    // ── Stock Movements ──

    async getAllStockMovements(productId) {
        if (!this.db) await this.init();
        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction(['stock_movements'], 'readonly');
            const store = transaction.objectStore('stock_movements');
            if (productId) {
                const index = store.index('productId');
                const request = index.getAll(productId);
                request.onsuccess = () => resolve(request.result || []);
                request.onerror = () => reject(request.error);
            } else {
                const request = store.getAll();
                request.onsuccess = () => resolve(request.result || []);
                request.onerror = () => reject(request.error);
            }
        });
    }

    async addStockMovement(movement) {
        if (!this.db) await this.init();
        if (!movement.id) movement.id = this.generateUUID();
        if (!movement.fecha) movement.fecha = Date.now();
        movement.ultima_modificacion = Date.now();
        movement.deleted = movement.deleted || 0;
        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction(['stock_movements'], 'readwrite');
            const store = transaction.objectStore('stock_movements');
            const request = store.add(movement);
            request.onsuccess = () => resolve(movement);
            request.onerror = () => reject(request.error);
        });
    }

    // ── Presupuestos ──

    async getAllPresupuestos() {
        return this.getAllActive('presupuestos');
    }

    async getPresupuesto(id) {
        if (!this.db) await this.init();
        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction(['presupuestos'], 'readonly');
            const store = transaction.objectStore('presupuestos');
            const request = store.get(id);
            request.onsuccess = () => resolve(request.result || null);
            request.onerror = () => reject(request.error);
        });
    }

    async savePresupuesto(presupuesto) {
        if (!this.db) await this.init();
        if (presupuesto.id) {
            const existing = await this.getRawFromStore('presupuestos', presupuesto.id);
            if (existing) presupuesto = { ...existing, ...presupuesto };
        }
        const now = this.getTimestamp();
        if (!presupuesto.id) presupuesto.id = this.generateUUID();
        presupuesto.ultima_modificacion = now;
        if (presupuesto.deleted === undefined) presupuesto.deleted = 0;
        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction(['presupuestos'], 'readwrite');
            const store = transaction.objectStore('presupuestos');
            const request = store.put(presupuesto);
            request.onsuccess = () => resolve(presupuesto);
            request.onerror = () => reject(request.error);
        });
    }

    async deletePresupuesto(id) {
        if (!this.db) await this.init();
        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction(['presupuestos'], 'readwrite');
            const store = transaction.objectStore('presupuestos');
            const request = store.get(id);
            request.onsuccess = () => {
                const record = request.result;
                if (record) {
                    record.deleted = 1;
                    record.ultima_modificacion = this.getTimestamp();
                    const putRequest = store.put(record);
                    putRequest.onsuccess = () => resolve(true);
                    putRequest.onerror = () => reject(putRequest.error);
                } else {
                    resolve(true);
                }
            };
            request.onerror = () => reject(request.error);
        });
    }

    // ── Sync helpers: getXxxModifiedAfter ──

    async getProductsModifiedAfter(timestamp) {
        if (!this.db) await this.init();
        const all = await this.getAllFromStore('products');
        return all.filter(p => p.ultima_modificacion > timestamp);
    }

    async getGastosModifiedAfter(timestamp) {
        if (!this.db) await this.init();
        const all = await this.getAllFromStore('gastos');
        return all.filter(g => g.ultima_modificacion > timestamp);
    }

    async getIngresosExtraModifiedAfter(timestamp) {
        if (!this.db) await this.init();
        const all = await this.getAllFromStore('ingresos_extra');
        return all.filter(i => i.ultima_modificacion > timestamp);
    }

    async getProveedoresModifiedAfter(timestamp) {
        if (!this.db) await this.init();
        const all = await this.getAllFromStore('proveedores');
        return all.filter(p => p.ultima_modificacion > timestamp);
    }

    async getRecordatoriosModifiedAfter(timestamp) {
        if (!this.db) await this.init();
        const all = await this.getAllFromStore('recordatorios');
        return all.filter(r => r.ultima_modificacion > timestamp);
    }

    async getStockMovementsModifiedAfter(timestamp) {
        if (!this.db) await this.init();
        const all = await this.getAllFromStore('stock_movements');
        return all.filter(m => m.ultima_modificacion > timestamp);
    }

    async getStockReservationsModifiedAfter(timestamp) {
        if (!this.db) await this.init();
        const all = await this.getAllFromStore('stock_reservations');
        return all.filter(r => r.ultima_modificacion > timestamp);
    }

    async getPresupuestosModifiedAfter(timestamp) {
        if (!this.db) await this.init();
        const all = await this.getAllFromStore('presupuestos');
        return all.filter(p => p.ultima_modificacion > timestamp);
    }

    async getCitasModifiedAfter(timestamp) {
        if (!this.db) await this.init();
        const all = await this.getAllFromStore('citas');
        return all.filter(c => c.ultima_modificacion > timestamp);
    }

    async getUsersModifiedAfter(timestamp) {
        if (!this.db) await this.init();
        const all = await this.getAllFromStore('users');
        return all.filter(u => u.ultima_modificacion > timestamp);
    }

    async getFiscalPeriodsModifiedAfter(timestamp) {
        if (!this.db) await this.init();
        const all = await this.getAllFromStore('fiscal_periods');
        return all.filter(p => p.ultima_modificacion > timestamp);
    }

    // ── Fiscal Periods (Modelo 303/130 carry-forward) ──

    async saveFiscalPeriod(data) {
        if (!this.db) await this.init();
        if (!data.id) data.id = data.period;
        if (!data.ultima_modificacion) data.ultima_modificacion = Date.now();
        return new Promise((resolve, reject) => {
            const tx = this.db.transaction(['fiscal_periods'], 'readwrite');
            const store = tx.objectStore('fiscal_periods');
            const req = store.put(data);
            req.onsuccess = () => resolve(data);
            req.onerror = () => reject(req.error);
        });
    }

    async getFiscalPeriod(period, type = null) {
        if (!this.db) await this.init();
        const all = await this.getAllFromStore('fiscal_periods');
        if (type) {
            const exact = all.find(p => p.period === period && p.type === type);
            if (exact) return exact;
            const ids = all.find(p => (p.id === `${period}|${type}` || p.period === period) && (!p.type || p.type === type));
            if (ids) return ids;
        }
        return all.find(p => p.period === period) || null;
    }

    async getFiscalPeriodsByYear(year) {
        if (!this.db) await this.init();
        const all = await this.getAllFromStore('fiscal_periods');
        return all.filter(p => p.year === year).sort((a, b) => (a.quarter || '').localeCompare(b.quarter || ''));
    }

    async deleteFiscalPeriod(period) {
        return this.deleteFromStore('fiscal_periods', period);
    }

    /**
     * Backfill: sincroniza precio_final de reparaciones desde facturas existentes
     */
    async syncExistingInvoiceRepairPrices() {
        const migrated = await this.getConfig('_invoice_repair_price_migrated').catch(() => null);
        if (migrated === 'true') return;
        try {
            const facturas = await this.getAllActive('facturas');
            const toUpdate = facturas.filter(f => f.reparacion_id);
            if (toUpdate.length === 0) {
                await this.saveConfig('_invoice_repair_price_migrated', 'true');
                return;
            }
            const tx = this.db.transaction(['reparaciones'], 'readwrite');
            const store = tx.objectStore('reparaciones');
            let updated = 0;
            for (const fac of toUpdate) {
                try {
                    const repair = await new Promise((res, rej) => {
                        const r = store.get(fac.reparacion_id);
                        r.onsuccess = () => res(r.result);
                        r.onerror = () => rej(r.error);
                    });
                    if (repair) {
                        repair.precio_final = Number(fac.total || 0);
                        repair.ultima_modificacion = Date.now();
                        await new Promise((res, rej) => {
                            const p = store.put(repair);
                            p.onsuccess = () => res();
                            p.onerror = () => rej(p.error);
                        });
                        updated++;
                    }
                } catch (e) {
                    console.warn('syncExistingInvoiceRepairPrices: skip factura', fac.id, e);
                }
            }
            await new Promise((resolve, reject) => {
                tx.oncomplete = () => resolve();
                tx.onerror = () => reject(tx.error);
            });
            console.log(`syncExistingInvoiceRepairPrices: updated ${updated}/${toUpdate.length} repairs`);
            await this.saveConfig('_invoice_repair_price_migrated', 'true');
        } catch (e) {
            console.warn('syncExistingInvoiceRepairPrices error:', e);
        }
    }

    async addVerifactuEvento(evento) {
        if (!evento.ultima_modificacion) evento.ultima_modificacion = Date.now();
        return new Promise((resolve, reject) => {
            const tx = this.db.transaction(['verifactu_eventos'], 'readwrite');
            const store = tx.objectStore('verifactu_eventos');
            const req = store.add(evento);
            req.onsuccess = () => {
                resolve(req.result);
                setTimeout(() => { try { window.VerifactuRemittance?.onNewEvent?.(evento); } catch (_) {} }, 80);
            };
            req.onerror = () => reject(req.error);
        });
    }

    async putVerifactuEvento(evento) {
        if (!evento.ultima_modificacion) evento.ultima_modificacion = Date.now();
        return new Promise((resolve, reject) => {
            const tx = this.db.transaction(['verifactu_eventos'], 'readwrite');
            const store = tx.objectStore('verifactu_eventos');
            const req = store.put(evento);
            req.onsuccess = () => resolve(evento);
            req.onerror = () => reject(req.error);
        });
    }

    async getVerifactuEventos() {
        return new Promise((resolve, reject) => {
            const tx = this.db.transaction(['verifactu_eventos'], 'readonly');
            const store = tx.objectStore('verifactu_eventos');
            const index = store.index('secuencia');
            const req = index.getAll();
            req.onsuccess = () => resolve(req.result || []);
            req.onerror = () => reject(req.error);
        });
    }

    async getLastVerifactuEvento(sucursalId = null) {
        const eventos = await this.getVerifactuEventos();
        let list = eventos;
        if (sucursalId) {
            list = eventos.filter(e => String(e.sucursalId || e.sucursal_id || 'default') === String(sucursalId));
        }
        list = [...list].sort((a, b) => Number(a.secuencia || 0) - Number(b.secuencia || 0));
        return list.length ? list[list.length - 1] : null;
    }

    async getAllReclamaciones() {
        return new Promise((resolve, reject) => {
            const tx = this.db.transaction(['reclamaciones'], 'readonly');
            const store = tx.objectStore('reclamaciones');
            const req = store.getAll();
            req.onsuccess = () => {
                const list = (req.result || []).filter(r => r.deleted !== 1);
                resolve(list);
            };
            req.onerror = () => reject(req.error);
        });
    }

    async getReclamacion(id) {
        return new Promise((resolve, reject) => {
            const tx = this.db.transaction(['reclamaciones'], 'readonly');
            const store = tx.objectStore('reclamaciones');
            const req = store.get(id);
            req.onsuccess = () => resolve(req.result || null);
            req.onerror = () => reject(req.error);
        });
    }

    async saveReclamacion(rec) {
        return new Promise((resolve, reject) => {
            const tx = this.db.transaction(['reclamaciones'], 'readwrite');
            const store = tx.objectStore('reclamaciones');
            rec.ultima_modificacion = Date.now();
            if (!rec.id) rec.id = 'rec_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6);
            if (!rec.deleted) rec.deleted = 0;
            const req = store.put(rec);
            req.onsuccess = () => resolve(rec);
            req.onerror = () => reject(req.error);
        });
    }

    async deleteReclamacion(id) {
        const rec = await this.getReclamacion(id);
        if (rec) {
            rec.deleted = 1;
            await this.saveReclamacion(rec);
        }
    }

    async generateNextReclamacionNumber() {
        const all = await this.getAllReclamaciones();
        const year = new Date().getFullYear();
        const count = all.filter(r => new Date(r.fecha).getFullYear() === year).length + 1;
        return `REC-${year}-${String(count).padStart(3, '0')}`;
    }

    // ── Reclamaciones RMA (modelo Android) ──

    async getAllReclamacionesRma() {
        const all = await this.getAllFromStore('reclamaciones_rma');
        return all.filter(r => !r.deleted);
    }

    async getReclamacionRma(id) {
        return this.getRawFromStore('reclamaciones_rma', id);
    }

    async saveReclamacionRma(rec) {
        if (!rec.id) rec.id = this.generateUUID();
        rec.ultima_modificacion = rec.ultima_modificacion || Date.now();
        if (rec.deleted === undefined) rec.deleted = 0;
        await this.addToStore('reclamaciones_rma', rec);
        return rec;
    }

    async deleteReclamacionRma(id) {
        const rec = await this.getRawFromStore('reclamaciones_rma', id);
        if (!rec) return true;
        rec.deleted = 1;
        rec.ultima_modificacion = Date.now();
        await this.addToStore('reclamaciones_rma', rec);
        return true;
    }

    async getReclamacionesRmaModifiedAfter(timestamp) {
        const all = await this.getAllFromStore('reclamaciones_rma');
        return all.filter(r => (r.ultima_modificacion || 0) > timestamp);
    }

    // ── Cierres fiscales ──

    async getAllFiscalClosings() {
        return this.getAllFromStore('fiscal_closings');
    }

    async saveFiscalClosing(c) {
        if (!c.id) c.id = this.generateUUID();
        c.ultima_modificacion = c.ultima_modificacion || Date.now();
        await this.addToStore('fiscal_closings', c);
        return c;
    }

    async deleteFiscalClosing(id) {
        return this.deleteFromStore('fiscal_closings', id);
    }

    async getFiscalClosingsModifiedAfter(timestamp) {
        const all = await this.getAllFromStore('fiscal_closings');
        return all.filter(c => (c.ultima_modificacion || 0) > timestamp);
    }

    async getFiscalClosing(sucursalId, year, quarter, tipo) {
        const all = await this.getAllFromStore('fiscal_closings');
        const tipoNorm = String(tipo).padStart(2, '0');
        return all.find(c =>
            String(c.sucursalId || c.sucursal_id || 'default') === String(sucursalId || 'default') &&
            Number(c.year) === Number(year) &&
            Number(c.quarter) === Number(quarter) &&
            String(c.tipo).padStart(2, '0') === tipoNorm
        ) || null;
    }

    // ── Inmovilizado (amortizaciones) ──

    async getAllFixedAssets(sucursalId = null) {
        const all = await this.getAllFromStore('fixed_assets');
        return all.filter(a => a.deleted !== 1 && a.deleted !== true && a.deleted !== '1' &&
            (!sucursalId || !a.sucursalId || a.sucursalId === 'default' || a.sucursalId === sucursalId));
    }

    async getFixedAsset(id) {
        return this.getRawFromStore('fixed_assets', id);
    }

    async saveFixedAsset(asset) {
        if (!this.db) await this.init();
        if (!asset.id) asset.id = this.generateUUID();
        const existing = !asset._skipExistingLoad ? await this.getRawFromStore('fixed_assets', asset.id).catch(() => null) : null;
        if (existing) asset = { ...existing, ...asset };
        if (!asset.sucursalId) {
            try {
                asset.sucursalId = await this.getSelectedSucursalId() || await this.getConfig('sucursal_id') || 'default';
            } catch (e) { asset.sucursalId = 'default'; }
        }
        const cat = String(asset.categoria || 'INFORMATICA').toUpperCase();
        const pctByCat = { INFORMATICA: 25, EQUIPOS: 25, MOBILIARIO: 10, VEHICULOS: 16, OTROS: 20 };
        asset.categoria = cat;
        asset.nombre = String(asset.nombre || '').trim() || 'Bien';
        asset.fechaAdquisicion = Number(asset.fechaAdquisicion) || Date.now();
        asset.valorAdquisicion = Number(asset.valorAdquisicion) || 0;
        asset.valorResidual = Number(asset.valorResidual) || 0;
        asset.porcentajeAnual = Number(asset.porcentajeAnual) || pctByCat[cat] || 25;
        asset.ivaSoportado = Number(asset.ivaSoportado) || 0;
        if (asset.activo === undefined) asset.activo = true;
        asset.deleted = 0;
        if (asset.synced === undefined) asset.synced = false;
        if (!asset.ultima_modificacion) asset.ultima_modificacion = Date.now();
        await this.addToStore('fixed_assets', asset);
        return asset;
    }

    async deleteFixedAsset(id) {
        const rec = await this.getRawFromStore('fixed_assets', id).catch(() => null);
        if (!rec) return true;
        rec.deleted = 1;
        rec.synced = false;
        rec.ultima_modificacion = Date.now();
        await this.addToStore('fixed_assets', rec);
        return true;
    }

    async getVerifactuEventosModifiedAfter(timestamp) {
        const all = await this.getVerifactuEventos();
        return all.filter(e => (e.ultima_modificacion || 0) > timestamp);
    }
}

// Instancia global
const db = new Database();
