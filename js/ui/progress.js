class ProgressUI {
    constructor() {
        this.modal = null;
        this.progressBar = null;
        this.pctLabel = null;
        this.statusText = null;
        this.titleElement = null;
        this.logContainer = null;
        this.closeBtn = null;
        this.barOuter = null;
        this.divider = null;
        this.logTitle = null;
        this.createDOM();
    }

    createDOM() {
        this.modal = document.createElement('div');
        this.modal.id = 'progress-modal';
        this.modal.style.cssText = 'position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.85);display:none;align-items:center;justify-content:center;z-index:9999;opacity:0;visibility:hidden;transition:opacity 0.3s,visibility 0.3s;pointer-events:none;';

        const card = document.createElement('div');
        card.style.cssText = 'position:relative;background:#0d0d0d;border-radius:16px;padding:36px 32px 28px;width:90%;max-width:560px;max-height:85vh;overflow-y:auto;box-shadow:0 0 50px rgba(0,168,255,0.18),0 0 100px rgba(155,77,255,0.1),inset 0 0 30px rgba(0,168,255,0.03);';

        const borderGlow = document.createElement('div');
        borderGlow.style.cssText = 'position:absolute;inset:-1px;border-radius:16px;padding:1px;background:linear-gradient(135deg,rgba(0,168,255,0.6),transparent 40%,transparent 60%,rgba(155,77,255,0.5));-webkit-mask:linear-gradient(#fff 0 0) content-box,linear-gradient(#fff 0 0);-webkit-mask-composite:xor;mask-composite:exclude;pointer-events:none;';
        card.appendChild(borderGlow);

        const inner = document.createElement('div');
        inner.style.cssText = 'position:relative;z-index:1;';

        // Title
        const title = document.createElement('h3');
        title.id = 'progress-title';
        title.style.cssText = 'margin:0 0 4px 0;font-size:1.4rem;font-weight:800;text-align:center;background:linear-gradient(135deg,#00A8FF,#9B4DFF);-webkit-background-clip:text;-webkit-text-fill-color:transparent;background-clip:text;letter-spacing:0.5px;';
        title.textContent = 'Sincronizando...';
        inner.appendChild(title);

        // Neon divider
        this.divider = document.createElement('div');
        this.divider.style.cssText = 'width:60px;height:2px;margin:10px auto 18px;background:linear-gradient(90deg,transparent,#00A8FF,transparent);border-radius:2px;';
        inner.appendChild(this.divider);

        // Progress bar container
        this.barOuter = document.createElement('div');
        this.barOuter.style.cssText = 'background:rgba(255,255,255,0.06);border-radius:10px;height:10px;overflow:hidden;margin-bottom:4px;box-shadow:inset 0 0 6px rgba(0,0,0,0.4);';

        this.progressBar = document.createElement('div');
        this.progressBar.id = 'progress-bar';
        this.progressBar.style.cssText = 'width:0%;height:100%;background:linear-gradient(90deg,#00A8FF,#00FFC6);border-radius:10px;transition:width 0.3s ease;box-shadow:0 0 12px rgba(0,168,255,0.4),0 0 24px rgba(0,255,198,0.15);';
        this.barOuter.appendChild(this.progressBar);
        inner.appendChild(this.barOuter);

        // Percentage text
        this.pctLabel = document.createElement('div');
        this.pctLabel.id = 'progress-pct';
        this.pctLabel.style.cssText = 'text-align:right;font-size:0.8rem;color:#666;margin-bottom:14px;font-family:monospace;letter-spacing:1px;';
        this.pctLabel.textContent = '0%';
        inner.appendChild(this.pctLabel);

        // Status text
        this.statusText = document.createElement('p');
        this.statusText.id = 'progress-status';
        this.statusText.style.cssText = 'margin:0 0 16px 0;font-size:0.95rem;color:#bbb;text-align:center;min-height:1.5em;';
        this.statusText.textContent = 'Iniciando...';
        inner.appendChild(this.statusText);

        // Log container
        this.logTitle = document.createElement('div');
        this.logTitle.style.cssText = 'font-size:0.8rem;color:#666;margin-bottom:6px;text-transform:uppercase;letter-spacing:1px;font-weight:600;';
        this.logTitle.textContent = 'Actividad';
        inner.appendChild(this.logTitle);

        const logBox = document.createElement('div');
        logBox.id = 'progress-log';
        logBox.style.cssText = 'background:rgba(0,0,0,0.4);border:1px solid rgba(255,255,255,0.06);border-radius:8px;padding:10px 12px;max-height:200px;overflow-y:auto;font-size:0.85rem;font-family:monospace;line-height:1.7;';

        const placeholder = document.createElement('div');
        placeholder.style.cssText = 'color:#444;text-align:center;padding:10px 0;';
        placeholder.textContent = '—';
        logBox.appendChild(placeholder);
        inner.appendChild(logBox);

        // Close button (hidden by default)
        this.closeBtn = document.createElement('button');
        this.closeBtn.id = 'progress-close-btn';
        this.closeBtn.textContent = 'Cerrar';
        this.closeBtn.style.cssText = 'display:none;margin:18px auto 0;padding:10px 36px;border:none;border-radius:8px;background:linear-gradient(135deg,#00A8FF,#9B4DFF);color:#fff;font-size:0.95rem;font-weight:700;cursor:pointer;letter-spacing:0.5px;box-shadow:0 0 20px rgba(0,168,255,0.3);transition:all 0.25s ease;';
        this.closeBtn.addEventListener('mouseenter', () => {
            this.closeBtn.style.boxShadow = '0 0 30px rgba(0,168,255,0.5)';
            this.closeBtn.style.transform = 'scale(1.03)';
        });
        this.closeBtn.addEventListener('mouseleave', () => {
            this.closeBtn.style.boxShadow = '0 0 20px rgba(0,168,255,0.3)';
            this.closeBtn.style.transform = 'scale(1)';
        });
        this.closeBtn.addEventListener('click', () => this.hide());
        inner.appendChild(this.closeBtn);

        card.appendChild(inner);
        this.modal.appendChild(card);
        document.body.appendChild(this.modal);

        this.titleElement = title;
        this.logContainer = logBox;
    }

    show(title = 'Sincronizando...') {
        this.titleElement.textContent = title;
        this.progressBar.style.width = '0%';
        this.pctLabel.textContent = '0%';
        this.pctLabel.style.display = 'block';
        this.barOuter.style.display = 'block';
        this.divider.style.display = 'block';
        this.statusText.textContent = 'Iniciando...';
        this.statusText.style.color = '#bbb';
        this.closeBtn.style.display = 'none';
        this.logContainer.innerHTML = '<div style="color:#444;text-align:center;padding:10px 0;">—</div>';
        this.modal.style.display = 'flex';
        requestAnimationFrame(() => {
            this.modal.style.opacity = '1';
            this.modal.style.visibility = 'visible';
            this.modal.style.pointerEvents = 'auto';
        });
    }

    update(percent, text) {
        const p = Math.max(0, Math.min(100, percent));
        this.progressBar.style.width = `${p}%`;
        this.pctLabel.textContent = `${Math.round(p)}%`;
        if (text) this.statusText.textContent = text;
    }

    log(message, type) {
        const colors = {
            info: '#888',
            success: '#00FFC6',
            warning: '#FFB800',
            error: '#FF4757',
            sync: '#00A8FF',
            drive: '#9B4DFF'
        };
        const color = colors[type] || '#888';
        const placeholder = this.logContainer.querySelector('div');
        if (placeholder && this.logContainer.children.length === 1 && placeholder.textContent === '—') {
            this.logContainer.innerHTML = '';
        }
        const line = document.createElement('div');
        line.style.cssText = `color:${color};opacity:0;transform:translateX(-8px);transition:all 0.3s ease;padding:1px 0;`;
        line.textContent = message;
        this.logContainer.appendChild(line);
        requestAnimationFrame(() => {
            line.style.opacity = '1';
            line.style.transform = 'translateX(0)';
        });
        this.logContainer.scrollTop = this.logContainer.scrollHeight;
    }

    finish(summary) {
        this.modal.style.display = 'flex';
        this.modal.style.opacity = '1';
        this.modal.style.visibility = 'visible';
        this.modal.style.pointerEvents = 'auto';
        this.progressBar.style.width = '100%';
        this.pctLabel.textContent = '100%';
        this.statusText.textContent = '✅ Completado';
        this.statusText.style.color = '#00FFC6';
        if (summary) {
            this.log(`✅ ${summary}`, 'success');
        }
        this.closeBtn.style.display = 'block';
        setTimeout(() => {
            this.closeBtn.style.opacity = '1';
        }, 100);
    }

    hide() {
        this.modal.style.opacity = '0';
        this.modal.style.visibility = 'hidden';
        this.modal.style.pointerEvents = 'none';
        setTimeout(() => {
            this.modal.style.display = 'none';
        }, 300);
    }
}
