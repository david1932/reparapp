
window.statusMapper = {
    cloudToLocalStatus(status) {
        if (!status) return 'recibido';
        const s = status.toUpperCase().trim();
        switch (s) {
            case 'RECIBIDO': case 'PENDIENTE': return 'recibido';
            case 'PRESUPUESTO': return 'presupuesto';
            case 'EN_DIAGNOSTICO': case 'DIAGNOSTICO': return 'diagnostico';
            case 'EN_PROCESO': return 'en_proceso';
            case 'REPARANDO': case 'EN_REPARACION': return 'en_reparacion';
            case 'LISTO': case 'REPARADO': return 'listo';
            case 'ENTREGADO': return 'entregado';
            case 'GARANTIA': return 'garantia';
            case 'CANCELADO': return 'cancelado';
            default: return s.toLowerCase();
        }
    },

    localToCloudStatus(status) {
        if (!status) return 'RECIBIDO';
        const s = status.toLowerCase().trim();
        switch (s) {
            case 'recibido': case 'pendiente': return 'RECIBIDO';
            case 'diagnostico': return 'EN_DIAGNOSTICO';
            case 'presupuesto': return 'PRESUPUESTO';
            case 'en_proceso': case 'en proceso': return 'EN_PROCESO';
            case 'en_reparacion': case 'en reparacion': case 'reparando': case 'esperando_pieza': return 'REPARANDO';
            case 'listo': case 'reparado': case 'completada': return 'LISTO';
            case 'entregado': case 'entregada': return 'ENTREGADO';
            case 'garantia': case 'garantía': return 'GARANTIA';
            case 'cancelado': return 'CANCELADO';
            default: return s.toUpperCase().replace(/[-\s]/g, '_');
        }
    },

    isClosedStatus(status) {
        if (!status) return false;
        const s = String(status).toLowerCase().trim();
        return ['entregado', 'entregada', 'cancelado', 'cancelada'].includes(s);
    }
};
