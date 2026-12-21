/**
 * PhotoEditor - Editor Gráfico de Fotos e Incidencias en Reparaciones
 * Permite dibujar trazos, círculos, flechas y marcas sobre la foto del dispositivo.
 */
class PhotoEditor {
    constructor() {
        this.modal = null;
        this.canvas = null;
        this.ctx = null;
        this.currentColor = '#ff0055'; // Red/Pink neon by default
        this.currentLineWidth = 4;
        this.currentTool = 'freehand'; // 'freehand', 'circle', 'arrow'
        this.isDrawing = false;
        this.startX = 0;
        this.startY = 0;
        this.history = [];
        this.historyStep = -1;
        this.resolvePromise = null;
        this.bgImage = null;
    }

    initUI() {
        const existing = document.getElementById('modal-photo-editor');
        if (existing) {
            // Si ya es el modal propio del editor (con canvas pe-canvas), reutilizarlo.
            if (existing.querySelector('#pe-canvas')) return;
            // El modal heredado de index.html usa otros IDs; se reemplaza por el del editor completo.
            existing.remove();
        }

        const html = `
            <div class="modal-overlay" id="modal-photo-editor" style="z-index: 105000;">
                <div class="modal" style="max-width: 900px; width: 95%; height: 90vh; display: flex; flex-direction: column;">
                    <div class="modal-header" style="padding: 12px 20px;">
                        <h3 class="modal-title">🎨 Editor de Fotos e Incidencias</h3>
                        <button class="modal-close" id="btn-pe-close">&times;</button>
                    </div>

                    <!-- Toolbar -->
                    <div style="background: var(--bg-card); padding: 10px 15px; border-bottom: 1px solid var(--border-color); display: flex; flex-wrap: wrap; gap: 12px; align-items: center; justify-content: space-between;">
                        <!-- Tools -->
                        <div style="display: flex; gap: 6px; align-items: center;">
                            <button class="btn btn-sm pe-tool-btn active" data-tool="freehand" title="Lápiz / Trazo Libre">✏️ Lápiz</button>
                            <button class="btn btn-sm pe-tool-btn" data-tool="circle" title="Encerrar / Círculo">⭕ Círculo</button>
                            <button class="btn btn-sm pe-tool-btn" data-tool="arrow" title="Flecha">🏹 Flecha</button>
                        </div>

                        <!-- Colors -->
                        <div style="display: flex; gap: 6px; align-items: center;">
                            <span style="font-size: 0.8rem; color: var(--text-muted);">Color:</span>
                            <button class="pe-color-btn active" data-color="#ff0055" style="background:#ff0055; width:24px; height:24px; border-radius:50%; border:2px solid white; cursor:pointer;"></button>
                            <button class="pe-color-btn" data-color="#ffcc00" style="background:#ffcc00; width:24px; height:24px; border-radius:50%; border:2px solid transparent; cursor:pointer;"></button>
                            <button class="pe-color-btn" data-color="#00f0ff" style="background:#00f0ff; width:24px; height:24px; border-radius:50%; border:2px solid transparent; cursor:pointer;"></button>
                            <button class="pe-color-btn" data-color="#39ff14" style="background:#39ff14; width:24px; height:24px; border-radius:50%; border:2px solid transparent; cursor:pointer;"></button>
                            <button class="pe-color-btn" data-color="#ffffff" style="background:#ffffff; width:24px; height:24px; border-radius:50%; border:2px solid transparent; cursor:pointer;"></button>
                        </div>

                        <!-- Grosor -->
                        <div style="display: flex; gap: 6px; align-items: center;">
                            <span style="font-size: 0.8rem; color: var(--text-muted);">Grosor:</span>
                            <input type="range" id="pe-stroke-width" min="2" max="12" value="4" style="width: 80px;">
                        </div>

                        <!-- Actions -->
                        <div style="display: flex; gap: 6px; align-items: center;">
                            <button class="btn btn-sm btn-secondary" id="btn-pe-undo" title="Deshacer">↩️ Deshacer</button>
                            <button class="btn btn-sm btn-secondary" id="btn-pe-clear" title="Limpiar todo">🗑️ Limpiar</button>
                        </div>
                    </div>

                    <!-- Canvas Area -->
                    <div style="flex: 1; background: #000; display: flex; align-items: center; justify-content: center; overflow: hidden; position: relative; padding: 10px;">
                        <canvas id="pe-canvas" style="max-width: 100%; max-height: 100%; border: 1px solid #333; cursor: crosshair; touch-action: none;"></canvas>
                    </div>

                    <!-- Footer -->
                    <div class="modal-footer" style="padding: 12px 20px;">
                        <button type="button" class="btn btn-secondary" id="btn-pe-cancel">Cancelar</button>
                        <button type="button" class="btn btn-primary" id="btn-pe-save">✅ Guardar Foto Anotada</button>
                    </div>
                </div>
            </div>
        `;

        document.body.insertAdjacentHTML('beforeend', html);
        this.bindEvents();
    }

    bindEvents() {
        this.canvas = document.getElementById('pe-canvas');
        this.ctx = this.canvas.getContext('2d');

        // Tool buttons
        document.querySelectorAll('.pe-tool-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                document.querySelectorAll('.pe-tool-btn').forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
                this.currentTool = btn.dataset.tool;
            });
        });

        // Color buttons
        document.querySelectorAll('.pe-color-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                document.querySelectorAll('.pe-color-btn').forEach(b => b.style.borderColor = 'transparent');
                btn.style.borderColor = 'white';
                this.currentColor = btn.dataset.color;
            });
        });

        // Stroke width
        document.getElementById('pe-stroke-width')?.addEventListener('input', (e) => {
            this.currentLineWidth = parseInt(e.target.value);
        });

        // Actions
        document.getElementById('btn-pe-undo')?.addEventListener('click', () => this.undo());
        document.getElementById('btn-pe-clear')?.addEventListener('click', () => this.resetToOriginal());
        document.getElementById('btn-pe-close')?.addEventListener('click', () => this.close(null));
        document.getElementById('btn-pe-cancel')?.addEventListener('click', () => this.close(null));
        document.getElementById('btn-pe-save')?.addEventListener('click', () => this.save());

        // Drawing events (Mouse & Touch)
        this.canvas.addEventListener('mousedown', (e) => this.startDrawing(e));
        this.canvas.addEventListener('mousemove', (e) => this.draw(e));
        this.canvas.addEventListener('mouseup', (e) => this.stopDrawing(e));
        this.canvas.addEventListener('mouseleave', (e) => this.stopDrawing(e));

        this.canvas.addEventListener('touchstart', (e) => {
            const touch = e.touches[0];
            this.startDrawing(touch);
        });
        this.canvas.addEventListener('touchmove', (e) => {
            const touch = e.touches[0];
            this.draw(touch);
        });
        this.canvas.addEventListener('touchend', (e) => this.stopDrawing(e));
    }

    getCanvasPos(e) {
        const rect = this.canvas.getBoundingClientRect();
        const scaleX = this.canvas.width / rect.width;
        const scaleY = this.canvas.height / rect.height;
        return {
            x: (e.clientX - rect.left) * scaleX,
            y: (e.clientY - rect.top) * scaleY
        };
    }

    open(imageSource) {
        return new Promise((resolve) => {
            this.resolvePromise = resolve;
            this.initUI();

            const modal = document.getElementById('modal-photo-editor');
            modal.classList.add('active');

            const img = new Image();
            img.crossOrigin = 'anonymous';
            img.onload = () => {
                this.bgImage = img;
                this.canvas.width = img.naturalWidth || 800;
                this.canvas.height = img.naturalHeight || 600;
                this.resetToOriginal();
            };
            img.src = imageSource;
        });
    }

    resetToOriginal() {
        if (!this.bgImage) return;
        this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
        this.ctx.drawImage(this.bgImage, 0, 0, this.canvas.width, this.canvas.height);
        this.history = [];
        this.historyStep = -1;
        this.saveState();
    }

    saveState() {
        this.historyStep++;
        if (this.historyStep < this.history.length) {
            this.history.length = this.historyStep;
        }
        this.history.push(this.ctx.getImageData(0, 0, this.canvas.width, this.canvas.height));
    }

    undo() {
        if (this.historyStep > 0) {
            this.historyStep--;
            this.ctx.putImageData(this.history[this.historyStep], 0, 0);
        }
    }

    startDrawing(e) {
        this.isDrawing = true;
        const pos = this.getCanvasPos(e);
        this.startX = pos.x;
        this.startY = pos.y;

        this.ctx.strokeStyle = this.currentColor;
        this.ctx.fillStyle = this.currentColor;
        this.ctx.lineWidth = this.currentLineWidth;
        this.ctx.lineCap = 'round';
        this.ctx.lineJoin = 'round';

        if (this.currentTool === 'freehand') {
            this.ctx.beginPath();
            this.ctx.moveTo(pos.x, pos.y);
        }
    }

    draw(e) {
        if (!this.isDrawing) return;
        const pos = this.getCanvasPos(e);

        if (this.currentTool === 'freehand') {
            this.ctx.lineTo(pos.x, pos.y);
            this.ctx.stroke();
        } else {
            // Re-render la última imagen guardada para dibujo dinámico de formas (círculo / flecha)
            if (this.historyStep >= 0) {
                this.ctx.putImageData(this.history[this.historyStep], 0, 0);
            }
            if (this.currentTool === 'circle') {
                const rx = Math.abs(pos.x - this.startX) / 2;
                const ry = Math.abs(pos.y - this.startY) / 2;
                const cx = Math.min(this.startX, pos.x) + rx;
                const cy = Math.min(this.startY, pos.y) + ry;
                this.ctx.beginPath();
                this.ctx.ellipse(cx, cy, rx, ry, 0, 0, 2 * Math.PI);
                this.ctx.stroke();
            } else if (this.currentTool === 'arrow') {
                this.drawArrow(this.startX, this.startY, pos.x, pos.y);
            }
        }
    }

    stopDrawing() {
        if (!this.isDrawing) return;
        this.isDrawing = false;
        this.saveState();
    }

    drawArrow(fromX, fromY, toX, toY) {
        const headLength = 15 + this.currentLineWidth * 2;
        const dx = toX - fromX;
        const dy = toY - fromY;
        const angle = Math.atan2(dy, dx);

        this.ctx.beginPath();
        this.ctx.moveTo(fromX, fromY);
        this.ctx.lineTo(toX, toY);
        this.ctx.stroke();

        this.ctx.beginPath();
        this.ctx.moveTo(toX, toY);
        this.ctx.lineTo(toX - headLength * Math.cos(angle - Math.PI / 6), toY - headLength * Math.sin(angle - Math.PI / 6));
        this.ctx.lineTo(toX - headLength * Math.cos(angle + Math.PI / 6), toY - headLength * Math.sin(angle + Math.PI / 6));
        this.ctx.closePath();
        this.ctx.fill();
    }

    save() {
        const dataUrl = this.canvas.toDataURL('image/jpeg', 0.92);
        this.close(dataUrl);
    }

    close(result) {
        const modal = document.getElementById('modal-photo-editor');
        if (modal) modal.classList.remove('active');
        if (this.resolvePromise) {
            this.resolvePromise(result);
            this.resolvePromise = null;
        }
    }
}

window.photoEditor = new PhotoEditor();
