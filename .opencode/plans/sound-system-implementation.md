# Plan: Sistema de Sonidos (Android fix + Windows implementation)

## 1. Android — Fix `SoundFilePicker` (botón "+" desaparecido)

**Archivo:** `AjustesScreen.kt`

**Problema:** El `SoundFilePicker` composable (línea 65) solo muestra los botones de acción (PlayArrow, Delete, FolderOpen) cuando `selectedPath != null` (línea 95). Cuando no hay sonido configurado, se ve "No configurado" pero **no hay ningún botón** para seleccionar un archivo.

**Fix:**
```kotlin
// Cambiar de:
if (!selectedPath.isNullOrEmpty()) {
    IconButton(onClick = onPreview, ...) { ... }
    IconButton(onClick = onDelete, ...) { ... }
    IconButton(onClick = onClick, ...) { ... }  // <- este solo se ve si hay path
}

// A:
if (!selectedPath.isNullOrEmpty()) {
    IconButton(onClick = onPreview, ...) { ... }
    IconButton(onClick = onDelete, ...) { ... }
}
IconButton(onClick = onClick, ...) { ... }  // <- siempre visible, incluso cuando no hay path
```

**Además:** Añadir `takePersistableUriPermission()` después de cada `GetContent` para que el permiso de lectura sobreviva al reinicio de la app:
```kotlin
val cajaVentaLauncher = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
    uri?.let {
        context.contentResolver.takePersistableUriPermission(it, Intent.FLAG_GRANT_READ_URI_PERMISSION)
        viewModel.updateSoundPath("caja_venta", it.toString())
    }
}
```

---

## 2. Windows — Sistema de Sonidos

### 2a. `js/utils/sound-manager.js` (nuevo)

Módulo singleton `SoundManager` con:

- `init()` — carga paths desde IndexedDB
- `setEnabled(bool)` — activa/desactiva
- `setSoundPath(type, path)` — guarda en DB y cache
- `playCash()`, `playScan()`, `playRepair()`, `playError()` — reproduce o fallback
- Fallback: Web Audio API `OscillatorNode` genera tonos simples
- `previewSound(path)` — reproduce un archivo completo vía `HTMLAudioElement`

Claves IndexedDB (config store):
| Clave | Tipo | Descripción |
|-------|------|-------------|
| `system_sounds_enabled` | boolean | Ya existe |
| `sound_cash_path` | string\|null | Ruta archivo caja/venta |
| `sound_scan_path` | string\|null | Ruta archivo escaneo |
| `sound_repair_path` | string\|null | Ruta archivo guardar reparación |
| `sound_error_path` | string\|null | Ruta archivo error |

### 2b. IPC — preload.js y main.js

**main.js**: Añadir handler `select-sound-file` que lanza `dialog.showOpenDialog` con filtro:
```javascript
{ name: 'Audio', extensions: ['mp3', 'wav', 'ogg', 'm4a', 'wma'] }
```

**preload.js**: Exponer `window.electronAPI.selectSoundFile()` vía `ipcRenderer.invoke`.

### 2c. HTML — Selectores de sonido

En `index.html`, dentro de la card "Apariencia", después del toggle general (línea 2380), añadir 4 filas (una por sonido):

```
[Sonidos del Sistema toggle]
─────────────────────────────────
Caja y Venta           [No configurado]  📂 ▶ 🗑
Escaneo                [No configurado]  📂 ▶ 🗑
Guardado Reparación    [No configurado]  📂 ▶ 🗑
Aviso de Error         [No configurado]  📂 ▶ 🗑
─────────────────────────────────
```

Cada fila:
- Label con el nombre del sonido
- Nombre del archivo seleccionado o "No configurado" en gris
- Botón 📂 → llama a `electronAPI.selectSoundFile()` → actualiza path
- Botón ▶ → reproduce preview del sonido
- Botón 🗑 → borra path (solo visible si hay path)

### 2d. settings.js — Carga/guarda en IndexedDB

En `loadSettings()` de la pestaña Sistema:
```javascript
const soundCashPath = await db.getConfig('sound_cash_path');
const soundScanPath = await db.getConfig('sound_scan_path');
const soundRepairPath = await db.getConfig('sound_repair_path');
const soundErrorPath = await db.getConfig('sound_error_path');
// Asignar valores a los inputs/span
```

Añadir método `saveSoundPath(type, path)` y `deleteSoundPath(type)`.

### 2e. Disparadores (trigger points)

Buscar y añadir llamadas:

| Archivo | Evento | Llamada |
|---------|--------|---------|
| `js/ui/caja.js` — `saveMovement()` o similar | Guardar movimiento caja | `SoundManager.playCash()` |
| `js/ui/inventory.js` — después de escaneo exitoso | Escaneo código barras | `SoundManager.playScan()` |
| `js/ui/repairs_v2.js` — `saveReparacion()` | Guardar reparación | `SoundManager.playRepair()` |
| En bloques `catch` de operaciones críticas | Error | `SoundManager.playError()` |
