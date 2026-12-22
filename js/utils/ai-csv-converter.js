/**
 * AiCsvConverter — Migración asistida por IA local de CSV de terceros a BackupData ReparApp.
 *
 * Objetivo: un cliente que viene de otra app (clientes + facturación) con cabeceras y formatos
 * distintos puede traer sus CSV y generar una copia 100% compatible con ReparApp Windows/Android.
 *
 * Dos capas:
 *  1) Motor determinista offline: detecta tipo de CSV, mapea cabeceras (multiidioma + muestras),
 *     normaliza importes/fechas/teléfonos/DNI/tipos de factura y reconstruye relaciones.
 *  2) LLM local opcional (Ollama/LM Studio/llama.cpp/OpenAI-compatible): recibe SOLO cabeceras,
 *     5 filas de ejemplo e instrucciones del usuario y devuelve el mapeo de columnas en JSON.
 *     El resultado se valida y se fusiona con el motor determinista; si falla, se sigue offline.
 */
(function () {
    'use strict';

    const CLIENT_FIELDS = [
        { key: 'sourceId', label: 'ID / Código cliente', required: false, sample: 'id', aliases: ['id', 'idcliente', 'clienteid', 'customerid', 'clientid', 'codigocliente', 'codcliente', 'cod', 'numero cliente', 'numcliente', 'externalid', 'customer_id', 'client_id', 'codigo'] },
        { key: 'nombreCompleto', label: 'Nombre completo / Razón social', required: false, aliases: ['nombrecompleto', 'nombre completo', 'nombreyapellidos', 'nombre y apellidos', 'nombre_apellidos', 'fullname', 'full_name', 'razonsocial', 'razón social', 'customer', 'client', 'customername', 'clientname', 'nombre cliente', 'nombrecliente', 'nombre_cliente', 'bill_to_name'] },
        { key: 'nombre', label: 'Nombre', required: true, aliases: ['nombre', 'nombres', 'firstname', 'first_name', 'givenname', 'given_name', 'name', 'vorname', 'prenom', 'nome', 'firstname1'] },
        { key: 'apellidos', label: 'Apellidos', required: false, aliases: ['apellidos', 'apellido', 'lastname', 'last_name', 'surname', 'familyname', 'nachname', 'cognome', 'sobrenome', 'nomdefamille'] },
        { key: 'dni', label: 'DNI / NIF / CIF', required: false, sample: 'dni', aliases: ['dni', 'nif', 'cif', 'nie', 'documento', 'documentoidentidad', 'id_number', 'idnumber', 'tax_id', 'taxid', 'vatnumber', 'vat_number', 'steuernummer', 'cpf', 'cnpj', 'ruc', 'identificacion', 'identificación', 'nif_cliente', 'dni_cliente'] },
        { key: 'telefono', label: 'Teléfono', required: false, sample: 'phone', aliases: ['telefono', 'teléfono', 'tel', 'telf', 'phone', 'mobile', 'movil', 'móvil', 'celular', 'phonenumber', 'phone_number', 'telefon', 'handy', 'telephone', 'portable', 'telefone', 'whatsapp'] },
        { key: 'email', label: 'Email', required: false, sample: 'email', aliases: ['email', 'correo', 'correoelectronico', 'correo_electronico', 'mail', 'e-mail', 'emailaddress', 'email_address', 'courriel', 'kontakt'] },
        { key: 'direccion', label: 'Dirección', required: false, aliases: ['direccion', 'dirección', 'address', 'address1', 'addressline1', 'domicilio', 'calle', 'adresse', 'anschrift', 'endereco', 'street'] },
        { key: 'tipoVia', label: 'Tipo de vía', required: false, aliases: ['tipovia', 'tipo_via', 'tipocalle', 'streettype', 'street_type', 'vial'] },
        { key: 'cp', label: 'Código postal', required: false, sample: 'postal', aliases: ['cp', 'codigopostal', 'codigo_postal', 'codigopostal', 'zip', 'zipcode', 'zip_code', 'postalcode', 'postal_code', 'plz'] },
        { key: 'notas', label: 'Notas', required: false, aliases: ['notas', 'nota', 'notes', 'note', 'observaciones', 'comentarios', 'observation', 'comments', 'descripcion', 'descripción'] }
    ];

    const PROVIDER_FIELDS = [
        { key: 'sourceId', label: 'ID / Código proveedor', required: false, aliases: ['id', 'idproveedor', 'proveedorid', 'supplierid', 'vendorid', 'codproveedor', 'codigoproveedor', 'cod', 'numero', 'ref', 'referencia'] },
        { key: 'nombre', label: 'Nombre / Razón Social', required: true, aliases: ['nombre', 'razonsocial', 'razón social', 'proveedor', 'supplier', 'vendor', 'provider', 'name', 'company', 'companyname', 'empresa', 'nombrecomercial', 'businessname', 'nombreproveedor', 'proveedor_nombre'] },
        { key: 'contacto', label: 'Persona de contacto', required: false, aliases: ['contacto', 'contact', 'personacontacto', 'persona_contacto', 'contactname', 'contact_name', 'representante', 'comercial'] },
        { key: 'cif', label: 'CIF / NIF', required: false, sample: 'dni', aliases: ['cif', 'nif', 'dni', 'nie', 'taxid', 'tax_id', 'vat', 'vatnumber', 'vat_number', 'documento', 'identificacion', 'ruc', 'cnpj', 'cpf'] },
        { key: 'telefono', label: 'Teléfono', required: false, sample: 'phone', aliases: ['telefono', 'tel', 'telf', 'phone', 'mobile', 'movil', 'celular', 'telefon', 'telefone', 'phonenumber'] },
        { key: 'email', label: 'Email', required: false, sample: 'email', aliases: ['email', 'correo', 'mail', 'e-mail', 'correoelectronico', 'emailaddress', 'contactemail'] },
        { key: 'direccion', label: 'Dirección', required: false, aliases: ['direccion', 'address', 'domicilio', 'calle', 'adresse', 'endereco', 'street'] },
        { key: 'web', label: 'Web', required: false, aliases: ['web', 'website', 'paginaweb', 'url', 'sitio'] },
        { key: 'formaPago', label: 'Forma de pago', required: false, aliases: ['formapago', 'forma_pago', 'paymentmethod', 'payment_terms', 'condicionespago', 'pago'] },
        { key: 'plazoPagoDias', label: 'Plazo de pago (días)', required: false, sample: 'number', aliases: ['plazopago', 'plazo_pago', 'plazopagodias', 'plazo_pago_dias', 'paymentdays', 'diaspago', 'vencimiento', 'plazo'] },
        { key: 'notas', label: 'Notas', required: false, aliases: ['notas', 'notes', 'observaciones', 'comentarios', 'descripcion'] },
        { key: 'activo', label: 'Activo', required: false, sample: 'bool', aliases: ['activo', 'active', 'estado', 'status'] }
    ];

    const INVOICE_FIELDS = [
        { key: 'numeroFactura', label: 'Nº Factura', required: true, aliases: ['numerofactura', 'numero_factura', 'numfactura', 'num_factura', 'nfactura', 'n_factura', 'nºfactura', 'no factura', 'factura', 'invoice', 'invoicenumber', 'invoice_number', 'invoice_no', 'number', 'numero', 'nro', 'numerodocumento', 'numero_documento', 'documento', 'referencia', 'ref', 'serie_numero', 'billnumber'] },
        { key: 'fecha', label: 'Fecha', required: false, sample: 'date', aliases: ['fecha', 'fechaemision', 'fecha_emision', 'fechafactura', 'fecha_factura', 'date', 'invoicedate', 'invoice_date', 'femision', 'fechaexpedicion', 'issue_date', 'issuedate', 'created_at', 'createdat'] },
        { key: 'clienteId', label: 'ID cliente', required: false, aliases: ['clienteid', 'cliente_id', 'idcliente', 'id_cliente', 'clientid', 'client_id', 'customerid', 'customer_id', 'codcliente', 'cod_cliente', 'codigocliente'] },
        { key: 'clienteNombre', label: 'Nombre cliente', required: false, aliases: ['clientenombre', 'cliente_nombre', 'nombrecliente', 'nombre_cliente', 'cliente', 'client', 'customer', 'customername', 'customer_name', 'clientname', 'billto', 'nombre'] },
        { key: 'clienteApellidos', label: 'Apellidos cliente', required: false, aliases: ['clienteapellidos', 'apellidoscliente', 'apellidocliente', 'customerlastname', 'clientesurname'] },
        { key: 'clienteDni', label: 'DNI/NIF cliente', required: false, sample: 'dni', aliases: ['clientedni', 'cliente_dni', 'dncliente', 'dncliente', 'nifcliente', 'nif_cliente', 'cifcliente', 'cif_cliente', 'clientenif', 'cliente_nif', 'clientcif', 'clienttaxid', 'customer_tax_id', 'taxidcliente'] },
        { key: 'clienteEmail', label: 'Email cliente', required: false, sample: 'email', aliases: ['clienteemail', 'emailcliente', 'correocliente', 'email_cliente', 'clientemail', 'customeremail', 'customer_email'] },
        { key: 'clienteTelefono', label: 'Teléfono cliente', required: false, sample: 'phone', aliases: ['clientetelefono', 'telefonocliente', 'telefono_cliente', 'movilcliente', 'clientphone', 'customerphone', 'customer_phone'] },
        { key: 'baseImponible', label: 'Base imponible', required: false, sample: 'money', aliases: ['baseimponible', 'base_imponible', 'base', 'subtotal', 'importebase', 'importe_base', 'taxablebase', 'taxable_base', 'netamount', 'net_amount', 'base_imponible_iva'] },
        { key: 'porcentajeIVA', label: 'Tipo IVA %', required: false, sample: 'percent', aliases: ['porcentajeiva', 'porcentaje_iva', 'tipoiva', 'tipo_iva', 'iva%', 'iva_pct', 'ivatype', 'ivarate', 'iva_rate', 'taxrate', 'tax_rate', 'vat_rate', 'vatrate', 'taxpercent'] },
        { key: 'iva', label: 'Cuota IVA', required: false, sample: 'money', aliases: ['iva', 'cuotaiva', 'cuota_iva', 'ivaimporte', 'iva_importe', 'importeiva', 'importe_iva', 'taxamount', 'tax_amount', 'vatamount', 'vat_amount', 'tax', 'vat'] },
        { key: 'ivaIncluido', label: 'IVA incluido (Sí/No)', required: false, sample: 'bool', aliases: ['ivaincluido', 'iva_incluido', 'precioconiva', 'precio_con_iva', 'taxincluded', 'tax_included', 'includesvat', 'includes_vat', 'vat_included'] },
        { key: 'total', label: 'Total factura', required: true, sample: 'money', aliases: ['total', 'importetotal', 'importe_total', 'totalfactura', 'total_factura', 'grandtotal', 'grand_total', 'totalamount', 'total_amount', 'amount', 'importe', 'total_con_iva', 'totalconiva', 'grossamount', 'gross_amount'] },
        { key: 'irpf', label: 'Cuota IRPF', required: false, sample: 'money', aliases: ['irpf', 'cuotairpf', 'cuota_irpf', 'importeirpf', 'retencion', 'retención', 'withholdingamount', 'withholding'] },
        { key: 'porcentajeIRPF', label: 'Tipo IRPF %', required: false, sample: 'percent', aliases: ['porcentajeirpf', 'porcentaje_irpf', 'tipo_irpf', 'irpf%', 'irpf_pct', 'irpfrate', 'retencion_pct', 'retencion%'] },
        { key: 'tipoDocumento', label: 'Tipo documento', required: false, aliases: ['tipodocumento', 'tipo_documento', 'tipofactura', 'tipo_factura', 'documenttype', 'document_type', 'tipodoc', 'tipo', 'doctype'] },
        { key: 'excluidoFiscal', label: 'Excluido fiscal', required: false, sample: 'bool', aliases: ['excluidofiscal', 'excluido_fiscal', 'excluded', 'excludedfromaccounting', 'taxexcluded'] },
        { key: 'anulada', label: 'Anulada', required: false, sample: 'bool', aliases: ['anulada', 'anulado', 'cancelled', 'cancelada', 'void', 'voided'] },
        { key: 'notas', label: 'Notas / Observaciones', required: false, aliases: ['notas', 'nota', 'observaciones', 'observacion', 'comentarios', 'notes', 'memo', 'description'] },
        { key: 'concepto', label: 'Concepto / Artículo (líneas)', required: false, aliases: ['concepto', 'concepto_linea', 'conceptolinea', 'descripcion', 'descripción', 'description', 'producto', 'product', 'articulo', 'artículo', 'item', 'detalle', 'detalles', 'servicio', 'subject'] },
        { key: 'cantidad', label: 'Cantidad (líneas)', required: false, sample: 'number', aliases: ['cantidad', 'qty', 'quantity', 'unidades', 'uds', 'units', 'numero unidades'] },
        { key: 'precioUnitario', label: 'Precio unitario (líneas)', required: false, sample: 'money', aliases: ['preciounitario', 'precio_unitario', 'precio', 'price', 'unitprice', 'unit_price', 'pvp', 'importeunitario', 'precio_venta'] },
        { key: 'totalLinea', label: 'Total línea (líneas)', required: false, sample: 'money', aliases: ['totallinea', 'total_linea', 'importelinea', 'importe_linea', 'line total', 'linetotal', 'line_total', 'subtotallinea', 'total_articulo'] },
        { key: 'monedaSimbolo', label: 'Símbolo moneda', required: false, aliases: ['monedasimbolo', 'moneda_simbolo', 'simbolomoneda', 'currencysymbol'] },
        { key: 'monedaCodigo', label: 'Código moneda', required: false, aliases: ['monedacodigo', 'moneda_codigo', 'monedacode', 'currencycode', 'currency', 'moneda'] }
    ];

    const F = (key, label, aliases, opts = {}) => ({ key, label, required: !!opts.required, sample: opts.sample, aliases });
    const EXTRA_FIELDS = {
        inventory: [
            F('sourceId','ID / Referencia artículo',['id','referencia','ref','codigo','codigoarticulo','codarticulo','sku','referenciaproveedor','codproveedor','numeroarticulo'],{sample:'id'}),
            F('nombre','Nombre / Descripción artículo',['nombre','articulo','artículo','producto','product','descripcion','descripción','concepto','item','pieza','recambio'],{required:true}),
            F('descripcion','Descripción larga',['descripcionlarga','detalle','observaciones','notas']),
            F('precioVenta','Precio venta / PVP',['precioventa','precio_venta','pvp','precio','price','preciotarifa','tarifa'],{sample:'money'}),
            F('precioCompra','Precio compra / Coste',['preciocompra','precio_compra','coste','costo','cost','preciocoste','preciocosto'],{sample:'money'}),
            F('cantidad','Stock / Existencias',['stock','existencias','cantidad','qty','quantity','uds','unidades','stockactual','stock_actual'],{sample:'number'}),
            F('stockMinimo','Stock mínimo',['stockminimo','stock_minimo','minimo','minstock','stockmin','puntopedido']),
            F('barcode','Código de barras',['barcode','codigobarras','codigo_barras','ean','ean13','sku']),
            F('categoria','Categoría',['categoria','categoría','familia','grupo','rubro','category']),
            F('marca','Marca',['marca','brand','fabricante']),
            F('modelo','Modelo / Compatibilidad',['modelo','model','compatibilidad','dispositivo']),
            F('proveedor','Proveedor',['proveedor','proveedorid','proveedor_id','supplier','fabricante']),
            F('esServicio','Es servicio / Mano de obra',['esservicio','es_servicio','servicio','tiposervicio','manodeobra'],{sample:'bool'}),
            F('ubicacion','Ubicación',['ubicacion','ubicación','estanteria','localizacion','almacen','location']),
            F('activo','Activo',['activo','active','estado'],{sample:'bool'}),
            F('notas','Notas',['notas','observaciones','comentarios'])
        ],
        stockMovements: [
            F('itemId','Artículo / Referencia',['itemid','item_id','productid','producto','referencia','sku','codigo','codigoarticulo','articulo','nombre','barcode']),
            F('fecha','Fecha movimiento',['fecha','fechamovimiento','fechamov','date','fecha_creacion'],{sample:'date'}),
            F('tipo','Tipo movimiento',['tipo','tipomovimiento','movimiento','operation','entrada','salida']),
            F('cantidad','Cantidad',['cantidad','qty','quantity','unidades','uds'],{sample:'number',required:true}),
            F('motivo','Motivo / Notas',['motivo','concepto','descripcion','notas','observaciones','referencia']),
            F('proveedor','Proveedor',['proveedor','supplier']),
            F('precioCompra','Coste unitario',['preciocompra','precio_compra','coste','costeunitario','precio','cost'],{sample:'money'}),
            F('desde','Desde almacén',['desde','origen','from']),
            F('hacia','Hacia almacén',['hacia','destino','to'])
        ],
        repairs: [
            F('numeroReparacion','Nº Reparación / Orden',['numeroreparacion','numero_reparacion','nreparacion','nreparacion','norden','ordentrabajo','ordentrabajo','orden','ticket','numero','nº','referencia','id'],{sample:'id'}),
            F('fechaEntrada','Fecha entrada',['fechaentrada','fecha_entrada','fecharecepcion','fecharecepcion','fecha','fechaingreso','fecha_ingreso','date'],{sample:'date'}),
            F('fechaEntrega','Fecha entrega / estimada',['fechaentrega','fecha_entrega','fechasalida','fecha_salida','fechaestimada','fecha_estimada','fecharecogida'],{sample:'date'}),
            F('clienteId','ID/Código cliente',['clienteid','cliente_id','idcliente','codcliente','codigocliente']),
            F('clienteNombre','Cliente / Nombre',['clientenombre','cliente_nombre','cliente','nombrecliente','client','customer','nombre','nombreyapellidos'],{required:false}),
            F('clienteApellidos','Apellidos cliente',['clienteapellidos','cliente_apellidos','apellidoscliente']),
            F('clienteDni','DNI/NIF cliente',['clientedni','cliente_dni','dncliente','nif','dni','documento','cif'],{sample:'dni'}),
            F('clienteTelefono','Teléfono cliente',['clientetelefono','telefono_cliente','telefono','telefono','tel','movil','móvil','phone'],{sample:'phone'}),
            F('clienteEmail','Email cliente',['clienteemail','email_cliente','email','correo','e-mail'],{sample:'email'}),
            F('clienteDireccion','Dirección cliente',['clientedireccion','direccioncliente','direccion','dirección','domicilio']),
            F('dispositivo','Tipo dispositivo',['dispositivo','tipodispositivo','tipo_dispositivo','tipo','tipoequipo','equipo','device','tipoarticulo']),
            F('marca','Marca',['marca','brand','fabricante']),
            F('modelo','Modelo',['modelo','model','referencia']),
            F('imei','IMEI / Nº Serie',['imei','imeiserial','imei_serial','numeroserie','nserie','serie','serial']),
            F('contrasena','Patrón / Contraseña',['contrasena','contraseña','pin','patron','codigopin','password','clave']),
            F('problema','Avería / Problema',['problema','descripcionproblema','descripcion_problema','averia','avería','descripcion','descripción','motivo','defecto','fallo']),
            F('solucion','Solución / Trabajo realizado',['solucion','solución','descripcionsolucion','trabajorealizado','reparacion','reparación','notas']),
            F('estado','Estado',['estado','status','situacion','situación','estadoreparacion']),
            F('tecnico','Técnico',['tecnico','técnico','tecnicoId','tecnico_id','asignado','empleado']),
            F('manoObra','Mano de obra / Precio',['manoobra','mano_obra','precio','presupuesto','costoestimado','importemanoobra'],{sample:'money'}),
            F('precioTotal','Total reparación / Final',['preciototal','precio_total','preciofinal','precio_final','costefinal','coste_final','total','importetotal'],{sample:'money'}),
            F('porcentajeIVA','Tipo IVA %',['porcentajeiva','porcentaje_iva','tipoiva','iva%','iva'],{sample:'percent'}),
            F('porcentajeIRPF','Tipo IRPF %',['porcentajeirpf','tipo_irpf','irpf'],{sample:'percent'}),
            F('garantiaMeses','Garantía (meses)',['garantia','garantía','garantíameses','garantia_meses','mesesgarantia']),
            F('accesorios','Accesorios entregados',['accesorios','accesoriosentregados','accesorios_entregados']),
            F('presupuestoMaximo','Presupuesto máximo',['presupuestomaximo','presupuesto_maximo','presupuestoautorizado','limite'],{sample:'money'}),
            F('notas','Notas / Observaciones',['notas','observaciones','comentarios','detalles']),
            F('sucursal','Sucursal',['sucursal','sucursalid','tienda','local'])
        ],
        expenses: [
            F('proveedor','Proveedor',['proveedor','proveedor_nombre','nombreproveedor','supplier','vendor','comercio','empresa','acreedor'],{required:true}),
            F('numeroFactura','Nº Factura / Ticket',['numerofactura','numero_factura','nfactura','nfac','factura','ticket','numero','documento','referencia']),
            F('fecha','Fecha',['fecha','fechafactura','fecha_factura','fechaemision','date','fecha_gasto'],{sample:'date',required:true}),
            F('concepto','Concepto / Descripción',['concepto','descripcion','descripción','detalle','motivo','notas']),
            F('categoria','Categoría / Tipo gasto',['categoria','categoría','tipogasto','tipo_gasto','grupo','cuenta','tipo']),
            F('baseImponible','Base imponible',['baseimponible','base_imponible','base','subtotal','importebase'],{sample:'money'}),
            F('porcentajeIVA','Tipo IVA %',['porcentajeiva','tipoiva','iva%','iva_rate','tipodeiva'],{sample:'percent'}),
            F('iva','Cuota IVA',['iva','cuotaiva','cuota_iva','importeiva','ivaimporte'],{sample:'money'}),
            F('total','Total',['total','importetotal','importe','totalgasto','total_factura'],{sample:'money'}),
            F('porcentajeDeducible','% Deducible',['porcentajededucible','porcentaje_deducible','deducible','porcentajededuccion','deducibleirpf'],{sample:'percent'}),
            F('notas','Notas',['notas','observaciones','comentarios']),
            F('sucursal','Sucursal',['sucursal','sucursalid','tienda'])
        ],
        incomes: [
            F('origen','Origen / Cliente',['origen','cliente','cliente_nombre','nombrecliente','proveedor','fuente','nombre','tercero','pagador']),
            F('numeroFactura','Nº Recibo / Factura',['numerofactura','numero_factura','nfactura','factura','recibo','numero','documento','referencia']),
            F('fecha','Fecha',['fecha','fecha_ingreso','fecha_emision','date','fecha_cobro'],{sample:'date',required:true}),
            F('concepto','Concepto / Descripción',['concepto','descripcion','descripción','detalle','motivo','notas']),
            F('baseImponible','Base imponible',['baseimponible','base_imponible','base','subtotal','importebase'],{sample:'money'}),
            F('porcentajeIVA','Tipo IVA %',['porcentajeiva','tipoiva','iva%','iva_rate'],{sample:'percent'}),
            F('iva','Cuota IVA',['iva','cuotaiva','cuota_iva','importeiva','ivaimporte'],{sample:'money'}),
            F('porcentajeIRPF','Tipo IRPF %',['porcentajeirpf','tipo_irpf','irpf%','retencion'],{sample:'percent'}),
            F('irpf','Cuota IRPF',['irpf','cuotairpf','importeirpf','retencion','retención'],{sample:'money'}),
            F('total','Total',['total','importetotal','importe','totalingreso'],{sample:'money'}),
            F('notas','Notas',['notas','observaciones','comentarios']),
            F('sucursal','Sucursal',['sucursal','sucursalid','tienda'])
        ],
        appointments: [
            F('clienteNombre','Cliente',['clientenombre','cliente','nombrecliente','nombre','customer'],{required:true}),
            F('clienteTelefono','Teléfono',['telefono','teléfono','movil','móvil','phone','tel'],{sample:'phone'}),
            F('clienteEmail','Email',['email','correo','e-mail'],{sample:'email'}),
            F('fecha','Fecha',['fecha','fecha_cita','fechacita','date','dia','día'],{sample:'date',required:true}),
            F('hora','Hora',['hora','horacita','hora_cita','inicio','hora_inicio','time']),
            F('fechaInicio','Fecha y hora inicio',['fechainicio','fecha_inicio','inicio','start','fecha_hora']),
            F('duracionMinutos','Duración (min)',['duracion','duración','duracionminutos','duracion_minutos','minutos','duration']),
            F('servicio','Servicio / Motivo',['servicio','motivo','concepto','descripcion','descripción','asunto','tipo','reparacion']),
            F('estado','Estado',['estado','status','situacion']),
            F('notas','Notas',['notas','observaciones','comentarios']),
            F('sucursal','Sucursal',['sucursal','sucursalid','tienda'])
        ],
        reminders: [
            F('clienteNombre','Cliente',['clientenombre','cliente','nombrecliente','nombre','customer']),
            F('clienteTelefono','Teléfono',['telefono','teléfono','movil','phone','tel'],{sample:'phone'}),
            F('clienteEmail','Email',['email','correo','e-mail'],{sample:'email'}),
            F('titulo','Título',['titulo','título','title','asunto','nombre']),
            F('mensaje','Mensaje / Descripción',['mensaje','message','descripcion','descripción','detalle','texto','notas']),
            F('tipo','Tipo',['tipo','type','categoria']),
            F('fecha','Fecha / Recordar el',['fecha','fecharecordatorio','fecha_recordatorio','triggerdate','fecha_aviso','fechaavisar','date'],{sample:'date',required:true}),
            F('completado','Completado',['completado','completed','hecho','realizado'],{sample:'bool'}),
            F('sucursal','Sucursal',['sucursal','sucursalid','tienda'])
        ],
        budgets: [
            F('numero','Nº Presupuesto',['numero','numeroPresupuesto','numeropresupuesto','presupuesto','referencia','ref','codigo','nº','id'],{required:true}),
            F('clienteNombre','Cliente',['clientenombre','cliente','nombrecliente','nombre','customer'],{required:true}),
            F('clienteApellidos','Apellidos cliente',['clienteapellidos','apellidoscliente']),
            F('clienteDni','DNI/NIF cliente',['clientedni','dncliente','nif','dni','documento'],{sample:'dni'}),
            F('clienteTelefono','Teléfono cliente',['clientetelefono','telefono','teléfono','tel','movil','phone'],{sample:'phone'}),
            F('clienteEmail','Email cliente',['clienteemail','email','correo','e-mail'],{sample:'email'}),
            F('fecha','Fecha',['fecha','fechapresupuesto','fecha_presupuesto','fechaemision','date'],{sample:'date'}),
            F('fechaValidez','Válido hasta',['fechavalidez','fecha_validez','validez','caduca','vencimiento','fechavencimiento'],{sample:'date'}),
            F('estado','Estado',['estado','status','situacion']),
            F('concepto','Concepto / Partida',['concepto','descripcion','descripción','partida','trabajo','servicio','producto','articulo']),
            F('cantidad','Cantidad',['cantidad','uds','unidades','qty'],{sample:'number'}),
            F('precioUnitario','Precio unitario',['preciounitario','precio_unitario','precio','pvp','precio_venta'],{sample:'money'}),
            F('descuento','Descuento %',['descuento','descuento%','dto','porcentajedescuento'],{sample:'percent'}),
            F('baseImponible','Base imponible',['baseimponible','base_imponible','base','subtotal'],{sample:'money'}),
            F('porcentajeIVA','Tipo IVA %',['porcentajeiva','tipoiva','iva%','iva'],{sample:'percent'}),
            F('iva','Cuota IVA',['iva','cuotaiva','cuota_iva','importeiva'],{sample:'money'}),
            F('total','Total',['total','importetotal','importe'],{sample:'money'}),
            F('notas','Notas / Condiciones',['notas','observaciones','condiciones','comentarios']),
            F('sucursal','Sucursal',['sucursal','sucursalid','tienda'])
        ],
        cashSessions: [
            F('fechaApertura','Fecha apertura',['fechaapertura','fecha_apertura','apertura','fechainicio','inicio','fecha'],{sample:'date',required:true}),
            F('fechaCierre','Fecha cierre',['fechacierre','fecha_cierre','cierre','fechafin','fin'],{sample:'date'}),
            F('saldoInicial','Saldo inicial',['saldoinicial','saldo_inicial','inicial','fondo','fondoinicial','aperturaimporte'],{sample:'money'}),
            F('saldoFinalEsperado','Saldo esperado',['saldofinalesperado','saldo_final_esperado','esperado','teorico','saldoesperado'],{sample:'money'}),
            F('saldoFinalReal','Saldo final real',['saldofinalreal','saldo_final_real','realsaldo','contado','saldofinal','final'],{sample:'money'}),
            F('diferencia','Diferencia',['diferencia','descuadre','diferencia']),
            F('usuario','Usuario / Cajero',['usuario','cajero','empleado','user','tecnico']),
            F('estado','Estado',['estado','status','situacion']),
            F('notas','Notas',['notas','observaciones','comentarios']),
            F('sucursal','Sucursal',['sucursal','sucursalid','tienda'])
        ],
        cashMovements: [
            F('fecha','Fecha',['fecha','fechamovimiento','fecha_movimiento','date'],{sample:'date',required:true}),
            F('tipo','Tipo movimiento',['tipo','tipomovimiento','movimiento','concepto_tipo','operacion'],{required:true}),
            F('cantidad','Importe / Cantidad',['cantidad','importe','monto','total','valor','amount'],{sample:'money',required:true}),
            F('concepto','Concepto / Descripción',['concepto','descripcion','descripción','detalle','motivo','notas']),
            F('sesionId','ID / Nº Sesión caja',['sesionid','sesion_id','sesion','caja','turno','idcaja','numerocaja']),
            F('usuario','Usuario / Cajero',['usuario','cajero','empleado','user','tecnico']),
            F('referencia','Referencia',['referencia','referenciaId','documento','factura','recibo']),
            F('sucursal','Sucursal',['sucursal','sucursalid','tienda'])
        ],
        claims: [
            F('fechaApertura','Fecha apertura',['fechaapertura','fecha_apertura','fecha','fecha_reclamacion','fechaalta'],{sample:'date',required:true}),
            F('reparacionReferencia','Reparación / Nº orden',['reparacion','reparacionid','reparacion_id','numeroreparacion','orden','ticket','referencia','reparacionreferencia']),
            F('clienteNombre','Cliente',['clientenombre','cliente','nombrecliente','nombre','customer']),
            F('clienteTelefono','Teléfono',['telefono','teléfono','movil','phone','tel'],{sample:'phone'}),
            F('clienteEmail','Email',['email','correo','e-mail'],{sample:'email'}),
            F('motivo','Motivo',['motivo','razon','razón','causa','concepto']),
            F('descripcion','Descripción',['descripcion','descripción','detalle','observaciones','notas']),
            F('estado','Estado',['estado','status','situacion']),
            F('tipoOrigen','Tipo origen',['tipoorigen','tipo_origen','origen','tipo']),
            F('tecnico','Técnico',['tecnico','técnico','empleado','asignado']),
            F('sucursal','Sucursal',['sucursal','sucursalid','tienda'])
        ],
        assets: [
            F('nombre','Nombre del bien / Inmovilizado',['nombre','bien','descripcion','descripción','concepto','equipo','inmovilizado','activo'],{required:true}),
            F('categoria','Categoría',['categoria','categoría','tipo','familia','grupo']),
            F('fechaAdquisicion','Fecha adquisición',['fechaalta','fecha_adquisicion','fechacompra','fecha_compra','fecha','fechaadquisicion'],{sample:'date',required:true}),
            F('valorAdquisicion','Valor adquisición',['valoradquisicion','valor_adquisicion','valor','importe','coste','precio','costeadquisicion'],{sample:'money',required:true}),
            F('ivaSoportado','IVA soportado',['ivasoportado','iva_soportado','iva','cuotaiva'],{sample:'money'}),
            F('valorResidual','Valor residual',['valorresidual','valor_residual','residual','valorrecuperable'],{sample:'money'}),
            F('porcentajeAnual','Amortización anual %',['porcentajeanual','porcentaje_anual','amortizacion','amortización','porcentaje','coeficiente'],{sample:'percent'}),
            F('activo','Activo / En uso',['activo','active','estado'],{sample:'bool'}),
            F('notas','Notas',['notas','observaciones','comentarios']),
            F('sucursal','Sucursal',['sucursal','sucursalid','tienda'])
        ]
    };
    const KIND_LABELS = { clients:'Clientes', suppliers:'Proveedores', invoices:'Facturación', inventory:'Inventario / Stock', stockMovements:'Movimientos de stock', repairs:'Reparaciones / Órdenes', expenses:'Gastos', incomes:'Ingresos extra', appointments:'Citas', reminders:'Recordatorios', budgets:'Presupuestos', cashSessions:'Sesiones de caja', cashMovements:'Movimientos de caja', claims:'Reclamaciones / RMA', assets:'Inmovilizado / Amortizaciones' };
    const ALL_KINDS = Object.keys(KIND_LABELS);
    function fieldsForKind(kind) { return kind === 'clients' ? CLIENT_FIELDS : kind === 'suppliers' ? PROVIDER_FIELDS : kind === 'invoices' ? INVOICE_FIELDS : (EXTRA_FIELDS[kind] || INVOICE_FIELDS); }
    function kindLabel(kind) { return KIND_LABELS[kind] || kind; }

    const MIGRATION_SYSTEM_PROMPT = `Eres un experto senior en migración de datos de software de taller/facturación.
Recibes cabeceras y hasta 5 filas de ejemplo de uno o varios CSV de otra aplicación. Debes decidir:
1) si el archivo es uno de: clients (clientes), suppliers (proveedores), invoices (facturación), inventory (inventario/stock), stockMovements (movimientos stock), repairs (reparaciones/órdenes de taller), expenses (gastos), incomes (ingresos extra), appointments (citas), reminders (recordatorios), budgets (presupuestos), cashSessions (sesiones caja), cashMovements (movimientos caja), claims (reclamaciones/RMA), assets (inmovilizado/amortizaciones).
2) el mapeo de columnas hacia los campos canónicos exactos de ReparApp.
Reglas obligatorias:
- Responde SOLO JSON válido, sin markdown ni texto adicional.
- No inventes columnas que no existan en las cabeceras; cada valor del mapping debe ser una cabecera exacta del archivo (preferiblemente tal cual aparece).
- No pierdas información: prioriza campos de nombre completo/razón social, NIF/DNI, teléfono, email, dirección, notas; en facturas: número, fecha, cliente/ID/NIF/email, base, IVA %, cuota IVA, total, IRPF, tipo documento, concepto, cantidad, precio unitario, total línea.
- Si un archivo de facturación trae cliente y datos fiscales, mapéalos también; si no, se resolverán contra el CSV de clientes.
- Para cada archivo devuelve: index (número de archivo 0-based), kind (uno de los tipos anteriores), mapping (objeto campoCanonico -> cabeceraOriginal), confidence (0-1), notes.
- Campos cliente válidos: sourceId, nombreCompleto, nombre, apellidos, dni, telefono, email, direccion, tipoVia, cp, notas.
- Campos factura válidos: numeroFactura, fecha, clienteId, clienteNombre, clienteApellidos, clienteDni, clienteEmail, clienteTelefono, baseImponible, porcentajeIVA, iva, ivaIncluido, total, irpf, porcentajeIRPF, tipoDocumento, excluidoFiscal, anulada, notas, concepto, cantidad, precioUnitario, totalLinea, monedaSimbolo, monedaCodigo.
- Campos proveedor válidos: sourceId, nombre, contacto, cif, telefono, email, direccion, web, formaPago, plazoPagoDias, notas, activo.
- Para inventario, reparaciones, gastos, ingresos, citas, recordatorios, presupuestos, caja, reclamaciones e inmovilizado usa los campos canónicos habituales en español (nombre, descripcion, precioVenta, precioCompra, cantidad, stockMinimo, barcode, categoria, marca, modelo, proveedor, numeroReparacion, fechaEntrada, fechaEntrega, clienteNombre, dispositivo, marca, modelo, imei, problema, estado, manoObra, precioTotal; proveedor, fecha, concepto, baseImponible, porcentajeIVA, iva, total; origen, baseImponible, porcentajeIVA, iva, porcentajeIRPF, irpf, total; clienteNombre, fecha, hora, duracionMinutos, servicio, estado; titulo, mensaje, fecha; numero, clienteNombre, concepto, cantidad, precioUnitario, baseImponible, porcentajeIVA, total; fechaApertura, saldoInicial, saldoFinalReal; fecha, tipo, cantidad, concepto; fechaApertura, descripcion, motivo, estado; nombre, categoria, fechaAdquisicion, valorAdquisicion, valorResidual, porcentajeAnual).
Formato de respuesta:
{"files":[{"index":0,"kind":"clients","mapping":{"nombreCompleto":"Customer Name","dni":"Tax ID","telefono":"Phone","email":"Email"},"confidence":0.95,"notes":""}]}`;

    const norm = (s) => String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const compact = (s) => norm(s).replace(/\s+/g, '');
    const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

    function uid() {
        try { if (window.crypto && window.crypto.randomUUID) return window.crypto.randomUUID(); } catch (_) {}
        return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
            const r = Math.random() * 16 | 0;
            return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
        });
    }

    function stripBom(text) { return String(text == null ? '' : text).replace(/^\uFEFF/, ''); }

    function detectDelimiter(text) {
        const sample = text.split(/\r?\n/).slice(0, 8).join('\n');
        const candidates = [',', ';', '\t', '|'];
        let best = ',', bestScore = -1;
        for (const d of candidates) {
            let count = 0, inQ = false;
            const counts = [0];
            for (let i = 0; i < sample.length; i++) {
                const ch = sample[i];
                if (ch === '"') { if (inQ && sample[i + 1] === '"') i++; else inQ = !inQ; }
                else if (!inQ && ch === d) { counts[counts.length - 1]++; }
                else if (!inQ && (ch === '\n' || ch === '\r')) {
                    if (ch === '\r' && sample[i + 1] === '\n') i++;
                    counts.push(0);
                }
            }
            const lines = counts.filter((_, idx) => sample.split(/\r?\n/)[idx] && sample.split(/\r?\n/)[idx].trim()).length || 1;
            const consistent = counts.length > 1 ? counts.slice(0, -1).filter(c => c === counts[0]).length : 1;
            const score = (counts[0] || 0) * 10 + consistent * 30 - Math.abs((counts[0] || 0) - 1);
            if (score > bestScore) { bestScore = score; best = d; }
        }
        return best;
    }

    function parseCsvText(text) {
        const src = stripBom(text);
        if (!src.trim()) return { headers: [], rows: [], delimiter: ',' };
        const delimiter = detectDelimiter(src);
        const lines = [];
        let row = [], cell = '', inQuotes = false;
        for (let i = 0; i < src.length; i++) {
            const ch = src[i];
            const next = src[i + 1];
            if (ch === '"') {
                if (inQuotes && next === '"') { cell += '"'; i++; }
                else inQuotes = !inQuotes;
            } else if (ch === delimiter && !inQuotes) {
                row.push(cell); cell = '';
            } else if ((ch === '\r' || ch === '\n') && !inQuotes) {
                if (ch === '\r' && next === '\n') i++;
                row.push(cell); cell = '';
                if (row.some(c => String(c).trim() !== '')) lines.push(row);
                row = [];
            } else {
                cell += ch;
            }
        }
        if (cell.length || row.length) {
            row.push(cell);
            if (row.some(c => String(c).trim() !== '')) lines.push(row);
        }
        if (!lines.length) return { headers: [], rows: [], delimiter };
        const rawHeaders = lines[0].map((h, idx) => String(h || '').trim() || `Columna_${idx + 1}`);
        const used = new Map();
        const headers = rawHeaders.map((h, idx) => {
            let name = h;
            if (used.has(name)) { used.set(name, used.get(name) + 1); name = `${h} (${used.get(name)})`; }
            else used.set(name, 1);
            return name;
        });
        const rows = lines.slice(1).map(arr => {
            const o = {};
            headers.forEach((h, idx) => { o[h] = arr[idx] !== undefined ? String(arr[idx]).trim() : ''; });
            return o;
        });
        return { headers, rows, delimiter };
    }

    function detectKind(headers, filename, rows) {
        const hs = headers.map(compact);
        const fname = compact(filename || '');
        const has = (re) => hs.some(h => re.test(h));
        const fileHint = (re) => re.test(fname);
        if (fileHint(/(proveedor|supplier|vendor)/)) return 'suppliers';
        if (fileHint(/(presupuesto|budget|quote)/)) return 'budgets';
        if (fileHint(/(reclamacion|reclamaci|rma|garantia|incidencia)/)) return 'claims';
        if (fileHint(/(inmovilizado|amortizacion|amortizaci|fixedasset|activo fijo|bienes)/)) return 'assets';
        if (fileHint(/(caj)/)) return /(sesion|arqueo|cuadre|turno|apertura|cierre)/.test(fname) || has(/(saldoinicial|apertura|saldofinal|esperado)/) ? 'cashSessions' : 'cashMovements';
        if (fileHint(/(movimient.*stock|movimient.*invent|movstock|stockmove|kardex)/)) return 'stockMovements';
        if (fileHint(/(movimient|movimiento)/) && !fileHint(/(caj)/)) return 'stockMovements';
        if (fileHint(/(caja|arqueo|cuadre|turno)/)) {
            if (has(/(saldoinicial|apertura|fondo|arqueo|saldoinicial)/) || fileHint(/(sesion|arqueo|cuadre|turno)/)) return 'cashSessions';
            return 'cashMovements';
        }
        if (fileHint(/(recordatorio|reminder|aviso|recordatorios)/)) return 'reminders';
        if (fileHint(/(cita|agenda|appointment|reserva)/)) return 'appointments';
        if (fileHint(/(gasto|expense|compra|facturacompra|gastos)/)) return 'expenses';
        if (fileHint(/(ingreso|income|otrosingresos|ingresosextra)/)) return 'incomes';
        if (fileHint(/(inventario|stock|producto|articulo|recambio|pieza|almacen|inventory)/)) return 'inventory';
        if (fileHint(/(reparacion|reparaci|ordentrabajo|ordentaller|taller|asistencia|repair|workorder)/)) return 'repairs';
        if (fileHint(/(client|customer|cliente)/)) return 'clients';
        if (fileHint(/(factur|invoice|venta|sale|ticket)/)) return 'invoices';
        // Por cabeceras
        if (has(/(imei|dispositivo|averia|problema|manoobra|mano_obra|fechaentrada|fecha_entrada|estadoreparacion|solucion|tecnico)/)) return 'repairs';
        if (has(/(saldofinal|saldofinalreal|saldofinalesperado|fechacierre|fechaapertura)/)) return 'cashSessions';
        if (has(/(fechavalidez|presupuesto|partida)/)) return 'budgets';
        if (has(/(stockminimo|preciocompra|precioventa|codigobarras|existencia|existencias|pvp)/) || (has(/precio|price/) && has(/stock|cantidad|existencia|ref|referencia|sku/) && !has(/(numerofactura|invoice|baseimponible|porcentajeiva)/))) return 'inventory';
        if (has(/(recibido|entregado|devuelto)/) && has(/(referencia|articulo|sku|item|producto)/)) return 'stockMovements';
        if (has(/(irpf|retencion|ingresoextra)/) && has(/(origen|baseimponible|fecha)/) && !has(/(numerofactura|clientenombre|cliente)/)) return 'incomes';
        if (has(/(porcentajededucible|deducible|gasto)/) || (has(/proveedor|supplier/) && has(/base|iva|total/) && !has(/(clientenombre|numeroFactura|numerofactura|preciounitario)/))) return 'expenses';
        if (has(/(numeropresupuesto|presupuesto|fechavalidez)/)) return 'budgets';
        if (has(/(titulo|mensaje|recordatorio)/)) return 'reminders';
        if (has(/(duracion|duracionminutos|motivo|servicio)/) && has(/(fecha|hora|inicio)/)) return 'appointments';
        if (has(/(motivo|descripcion|reclamacion)/) && has(/(estado|fechaapertura|tipoorigen)/) && has(/(reparacion|cliente)/)) return 'claims';
        if (has(/(valoradquisicion|valorresidual|porcentajeanual|fechaalta|inmovilizado)/)) return 'assets';
        if (has(/(volumen|documento|documenttype)/)) return 'invoices';
        const hasInvoiceHeader = has(/(numerofactura|numfactura|nfactura|invoice|totalfactura|baseimponible|cuotaiva|porcentajeiva)/);
        const hasSupplierHeader = has(/(proveedor|supplier|vendor|formapago|plazopago|contacto)/);
        if (hasInvoiceHeader) return 'invoices';
        if (hasSupplierHeader) return 'suppliers';
        if (has(/(dni|nif|cif|cliente|client|customer|telefono|phone|email|correo|apellidos|lastname|surname)/)) return 'clients';
        if (has(/(preciounitario|unitprice|cantidad|quantity|totallinea|line_total)/)) return 'invoices';
        return 'unknown';
    }

    function sampleScore(key, rows) {
        if (!rows || !rows.length) return 0;
        const vals = rows.slice(0, 80).map(r => String(r || '').trim()).filter(Boolean);
        if (!vals.length) return 0;
        const ratio = (re) => vals.filter(v => re.test(v)).length / vals.length;
        if (key === 'email') return ratio(/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/) > 0.5 ? 50 : 0;
        if (key === 'phone') return ratio(/^\+?[\d\s().-]{7,18}$/) * 30;
        if (key === 'dni') return ratio(/^[A-Za-z0-9][A-Za-z0-9.\-]{5,17}$/) * 15;
        if (key === 'date') return ratio(/^\d{1,4}[\/.-]\d{1,2}[\/.-]\d{1,4}/) * 35;
        if (key === 'money') return ratio(/^\(?-?[\d.,\s]+\)?\s*[€$£]?$/) * 18;
        if (key === 'number') return ratio(/^-?\d+([.,]\d+)?$/) * 15;
        if (key === 'percent') return ratio(/^\d+([.,]\d+)?\s*%?$/) * 10;
        if (key === 'bool') return ratio(/^(si|sí|s|yes|y|true|1|no|n|false|0)$/i) * 25;
        if (key === 'postal') return ratio(/^\d{4,6}$/) * 20;
        return 0;
    }

    function autoMapFields(headers, rows, fieldDefs) {
        const pairs = [];
        const rowsByHeader = {};
        for (const h of headers) rowsByHeader[h] = (rows || []).slice(0, 80).map(r => r[h]);
        fieldDefs.forEach(field => {
            headers.forEach(header => {
                const hn = compact(header);
                let score = 0;
                for (const alias of (field.aliases || []).concat([field.label || '', field.key])) {
                    const an = compact(alias);
                    if (!an) continue;
                    if (hn === an) score = Math.max(score, 200 + an.length);
                    else if (hn.includes(an) || an.includes(hn)) {
                        const minLen = Math.min(hn.length, an.length);
                        if (minLen >= 3) score = Math.max(score, 60 + minLen * 2 - Math.abs(hn.length - an.length));
                    }
                }
                if (/(nombrecompleto|nombreyapellidos|nombre_y_apellidos|fullname|full_name|razonsocial|razon_social|customername|clientname|nombrecliente)/.test(hn)) {
                    if (field.key === 'nombreCompleto') score = Math.max(score, 280 + hn.length);
                    if (field.key === 'apellidos') score = 0;
                }
                const isPctField = field.sample === 'percent' || /(porcentaje|tipoiva|tipo_iva|iva%|irpf%|rate|descuento)/i.test(field.key);
                const isPctHeader = /%|porcentaje|tipo\s*$|rate/i.test(String(header || ''));
                if (score > 0 && isPctField && isPctHeader) score += 180;
                if (score > 0 && !isPctField && isPctHeader) score -= 120;
                if (score > 0 && isPctField && !isPctHeader && /^(iva|irpf|descuento|retencion|porcentaje)$/i.test(hn)) score -= 80;
                if (score > 0 && field.sample) score += sampleScore(field.sample, rowsByHeader[header]);
                if (score > 0) pairs.push({ field: field.key, header, score });
            });
        });
        pairs.sort((a, b) => b.score - a.score);
        const mapping = {}, usedHeaders = new Set();
        for (const p of pairs) {
            if (mapping[p.field] || usedHeaders.has(p.header)) continue;
            if (p.score < 35) continue;
            mapping[p.field] = p.header;
            usedHeaders.add(p.header);
        }
        return mapping;
    }

    function parseNumber(raw) {
        if (raw === null || raw === undefined) return 0;
        let s = String(raw).trim();
        if (!s) return 0;
        let negative = false;
        if (/^\(.*\)$/.test(s)) { negative = true; s = s.slice(1, -1); }
        if (/-/.test(s) && /^[^0-9]*-/.test(s)) negative = true;
        s = s.replace(/[^\d.,\-]/g, '');
        if (s.startsWith('-')) { negative = true; s = s.slice(1); }
        s = s.replace(/-/g, '');
        const lastComma = s.lastIndexOf(','), lastDot = s.lastIndexOf('.');
        if (lastComma > -1 && lastDot > -1) {
            if (lastComma > lastDot) s = s.replace(/\./g, '').replace(',', '.');
            else s = s.replace(/,/g, '');
        } else if (lastComma > -1) {
            if (/^\d{1,3}(,\d{3})+$/.test(s)) s = s.replace(/,/g, '');
            else s = s.replace(',', '.');
        }
        const n = parseFloat(s);
        return Number.isFinite(n) ? (negative ? -Math.abs(n) : n) : 0;
    }

    function parseDateMs(raw, fallback = Date.now()) {
        if (raw === null || raw === undefined || raw === '') return fallback;
        if (typeof raw === 'number' && Number.isFinite(raw)) {
            if (raw > 20000 && raw < 80000) return new Date(Date.UTC(1899, 11, 30) + raw * 86400000).getTime();
            if (raw > 100000000000) return raw;
            if (raw > 1000000000) return raw * 1000;
            return fallback;
        }
        const s = String(raw).trim();
        if (!s) return fallback;
        if (/^\d{5}(\.\d+)?$/.test(s)) {
            const n = parseFloat(s);
            if (n > 20000 && n < 80000) return new Date(Date.UTC(1899, 11, 30) + n * 86400000).getTime();
        }
        if (/^\d{10}$/.test(s)) return Number(s) * 1000;
        if (/^\d{13}$/.test(s)) return Number(s);
        const tm = s.match(/(?:^|[\sT])(\d{1,2}):(\d{2})(?::(\d{2}))?/);
        const hh = tm ? Number(tm[1]) : 12, mi = tm ? Number(tm[2]) : 0, ss = tm && tm[3] ? Number(tm[3]) : 0;
        let m = s.match(/^(\d{4})[\/.-](\d{1,2})[\/.-](\d{1,2})/);
        if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), hh, mi, ss).getTime();
        m = s.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})/);
        if (m) {
            let d = Number(m[1]), mo = Number(m[2]), y = Number(m[3]);
            if (y < 100) y += y < 70 ? 2000 : 1900;
            if (d <= 31 && mo <= 12) return new Date(y, mo - 1, d, hh, mi, ss).getTime();
        }
        const t = Date.parse(s);
        return isNaN(t) ? fallback : t;
    }

    function parseBool(raw) {
        const s = norm(raw);
        if (!s) return false;
        return ['si', 'sí', 's', 'yes', 'y', 'true', '1', 'x', 'verdadero', 'incluido', 'anulada', 'anulado', 'cancelled', 'void'].includes(s);
    }

    function normalizeDni(v) { return String(v || '').trim().toUpperCase().replace(/\s+/g, '').replace(/[^A-Z0-9]/g, ''); }
    function normalizePhone(v) { return String(v || '').replace(/[^\d+]/g, '').replace(/^(\+?\d+).*$/, '$1'); }
    function normalizeEmail(v) { return String(v || '').trim().toLowerCase(); }
    function normalizeName(v) { return norm(v).replace(/\s+/g, ' '); }

    function normalizeTipoDocumento(raw, total) {
        const s = String(raw || '').trim().toUpperCase();
        if (/^(F1|F2|F3|R1|R2|R3|R4|R5)$/.test(s)) return s;
        if (/(RECTIF|ABONO|CREDIT|REFUND|DEVOL|ANUL|R\d)/.test(s) || Number(total) < 0) return 'FR';
        if (/(TICKET|SIMPLIF|SIMPLIFICADA|^T$)/.test(s)) return 'T';
        if (/(FACTURA|INVOICE|^FAC$)/.test(s)) return 'FAC';
        return s && s.length <= 6 ? s : 'FAC';
    }

    function getRowValue(row, mapping, key) {
        const header = mapping && mapping[key];
        if (!header) return '';
        const v = row ? row[header] : '';
        return v === null || v === undefined ? '' : String(v).trim();
    }

    function splitName(full) {
        const clean = String(full || '').trim().replace(/\s+/g, ' ');
        if (!clean) return { nombre: '', apellidos: '' };
        const parts = clean.split(' ');
        if (parts.length === 1) return { nombre: parts[0], apellidos: '' };
        return { nombre: parts[0], apellidos: parts.slice(1).join(' ') };
    }

    class AiCsvConverter {
        constructor() {
            this.CLIENT_FIELDS = CLIENT_FIELDS;
            this.INVOICE_FIELDS = INVOICE_FIELDS;
            this.PROVIDER_FIELDS = PROVIDER_FIELDS;
            this.MIGRATION_SYSTEM_PROMPT = MIGRATION_SYSTEM_PROMPT;
            this.KIND_LABELS = KIND_LABELS;
            this.ALL_KINDS = ALL_KINDS;
            this.EXTRA_FIELDS = EXTRA_FIELDS;
        }

        fieldsForKind(kind) { return fieldsForKind(kind); }
        kindLabel(kind) { return kindLabel(kind); }

        parseCsvText(text) { return parseCsvText(text); }

        detectKind(headers, filename, rows) { return detectKind(headers, filename, rows); }

        autoMap(kind, headers, rows) {
            return autoMapFields(headers, rows || [], fieldsForKind(kind));
        }

        async analyzeFiles(fileList, opts = {}) {
            const files = Array.from(fileList || []);
            const datasets = [];
            for (let i = 0; i < files.length; i++) {
                const f = files[i];
                const text = await f.text();
                const parsed = parseCsvText(text);
                let kind = opts.forceKind || detectKind(parsed.headers, f.name, parsed.rows);
                if (kind === 'unknown') {
                    const hasName = parsed.headers.some(h => /(nombre|name|cliente|client)/.test(compact(h)));
                    kind = hasName ? 'clients' : 'invoices';
                }
                datasets.push({
                    index: i,
                    fileName: f.name || `archivo_${i + 1}.csv`,
                    kind,
                    headers: parsed.headers,
                    rows: parsed.rows,
                    mapping: autoMapFields(parsed.headers, parsed.rows, fieldsForKind(kind)),
                    source: 'heuristic'
                });
            }
            let aiError = null, usedAI = false;
            if (opts.useAI) {
                try {
                    const res = await this.reanalyzeWithAI(datasets, opts.instructions || '');
                    usedAI = !!res.usedAI;
                    aiError = res.error || null;
                } catch (e) { aiError = e.message || String(e); }
            }
            return { datasets, usedAI, aiError };
        }

        _aiConfig() {
            try {
                if (window.AiAssistant && typeof window.AiAssistant.getConfig === 'function') return window.AiAssistant.getConfig();
            } catch (_) {}
            return Promise.resolve({ enabled: false, model: '', baseUrl: '', apiKey: '' });
        }

        async reanalyzeWithAI(datasets, instructions = '') {
            const cfg = await this._aiConfig();
            if (!cfg || !cfg.enabled || !cfg.model) return { usedAI: false, error: 'IA local no configurada (Ajustes → IA)' };
            if (!window.api || !window.api.ai || !window.api.ai.chat) return { usedAI: false, error: 'API de IA no disponible' };
            const filesPayload = datasets.map((d, idx) => ({
                index: idx,
                fileName: d.fileName,
                headers: d.headers,
                sampleRows: d.rows.slice(0, 5).map(r => {
                    const o = {};
                    d.headers.slice(0, 40).forEach(h => { o[h] = String(r[h] ?? '').slice(0, 80); });
                    return o;
                })
            }));
            const userMsg = `Instrucciones del usuario: ${instructions || 'Ninguna. Detecta automáticamente el tipo de cada CSV y sus columnas.'}\n\nArchivos CSV:\n${JSON.stringify(filesPayload, null, 2)}`;
            const res = await window.api.ai.chat({
                baseUrl: cfg.baseUrl, apiKey: cfg.apiKey, model: cfg.model,
                messages: [
                    { role: 'system', content: MIGRATION_SYSTEM_PROMPT },
                    { role: 'user', content: userMsg }
                ],
                maxTokens: 1600, temperature: 0
            });
            if (!res || !res.success || !res.text) throw new Error((res && res.error) || 'Sin respuesta del modelo IA');
            let raw = String(res.text).trim().replace(/^```(?:json)?\s*/i, '').replace(/```$/i, '').trim();
            const first = raw.indexOf('{'), last = raw.lastIndexOf('}');
            if (first >= 0 && last > first) raw = raw.slice(first, last + 1);
            let parsed;
            try { parsed = JSON.parse(raw); } catch (e) { throw new Error('La IA no devolvió JSON válido: ' + e.message); }
            const list = Array.isArray(parsed.files) ? parsed.files : (Array.isArray(parsed) ? parsed : []);
            let applied = 0;
            for (const item of list) {
                const idx = Number(item.index);
                const ds = datasets[idx >= 0 ? idx : list.indexOf(item)];
                if (!ds) continue;
                if (ALL_KINDS.includes(item.kind)) {
                    if (ds.kind !== item.kind) {
                        ds.kind = item.kind;
                        ds.mapping = autoMapFields(ds.headers, ds.rows, fieldsForKind(ds.kind));
                    }
                }
                const allowedDefs = fieldsForKind(ds.kind);
                const allowed = new Set(allowedDefs.map(f => f.key));
                const headerByNorm = {};
                ds.headers.forEach(h => { headerByNorm[compact(h)] = h; });
                const merged = { ...(ds.mapping || {}) };
                const incoming = item.mapping && typeof item.mapping === 'object' ? item.mapping : {};
                for (const [field, header] of Object.entries(incoming)) {
                    if (!allowed.has(field)) continue;
                    const original = ds.headers.includes(header) ? header : headerByNorm[compact(header)];
                    if (original) { merged[field] = original; applied++; }
                }
                ds.mapping = merged;
                ds.source = 'ai';
                if (item.notes) ds.aiNotes = String(item.notes);
            }
            if (!applied) throw new Error('La IA respondió sin un mapeo válido');
            return { usedAI: true };
        }

        getClientName(row, mapping) {
            const full = getRowValue(row, mapping, 'nombreCompleto');
            if (full) return full;
            const n = getRowValue(row, mapping, 'nombre');
            const a = getRowValue(row, mapping, 'apellidos');
            return `${n} ${a}`.trim();
        }

        async buildBackup(datasets, options = {}) {
            const activeBranch = options.branch || await this._activeBranch();
            const sucursalId = activeBranch.id || 'default';
            const backupTs = Date.now();
            const warnings = [];
            const clientRecords = new Map(); // clientId -> canonical client
            const sourceIdMap = new Map();
            const dniMap = new Map();
            const emailMap = new Map();
            const phoneMap = new Map();
            const nameMap = new Map();
            let existingClients = [];
            try { if (options.existingClients) existingClients = options.existingClients; else if (window.db && db.getAllClientes) existingClients = await db.getAllClientes(); } catch (_) {}

            // Sembrar mapas con clientes existentes para no duplicar si ya existen en la app
            for (const ec of existingClients) {
                if (!ec || !ec.id) continue;
                const dn = normalizeDni(ec.dni); if (dn && !dniMap.has(dn)) dniMap.set(dn, String(ec.id));
                const em = normalizeEmail(ec.email); if (em && !emailMap.has(em)) emailMap.set(em, String(ec.id));
                const ph = normalizePhone(ec.telefono); if (ph && !phoneMap.has(ph)) phoneMap.set(ph, String(ec.id));
                const nm = normalizeName(`${ec.nombre || ''} ${ec.apellidos || ec.apellido || ''}`); if (nm && !nameMap.has(nm)) nameMap.set(nm, String(ec.id));
            }
            const indexClient = (rec) => {
                clientRecords.set(rec.id, rec);
                if (rec.dni) dniMap.set(normalizeDni(rec.dni), rec.id);
                if (rec.email) emailMap.set(normalizeEmail(rec.email), rec.id);
                if (rec.telefono) phoneMap.set(normalizePhone(rec.telefono), rec.id);
                const fullName = normalizeName(`${rec.nombre || ''} ${rec.apellidos || ''}`);
                if (fullName) nameMap.set(fullName, rec.id);
            };
            const findClientByInfo = (info) => {
                const dni = normalizeDni(info.dni);
                if (dni && dniMap.has(dni)) return dniMap.get(dni);
                const email = normalizeEmail(info.email);
                if (email && emailMap.has(email)) return emailMap.get(email);
                const phone = normalizePhone(info.telefono);
                if (phone && phoneMap.has(phone)) return phoneMap.get(phone);
                const full = normalizeName(info.nombreCompleto || `${info.nombre || ''} ${info.apellidos || ''}`);
                if (full && nameMap.has(full)) return nameMap.get(full);
                return null;
            };
            const makeClientRecord = (info, sourceTag) => {
                const full = String(info.nombreCompleto || '').trim();
                let nombre = String(info.nombre || '').trim();
                let apellidos = String(info.apellidos || '').trim();
                if (full && !nombre) {
                    const parts = splitName(full);
                    nombre = parts.nombre; apellidos = apellidos || parts.apellidos;
                } else if (full && !apellidos && normalizeName(full) !== normalizeName(`${nombre} ${apellidos}`)) {
                    nombre = full; apellidos = '';
                }
                if (!nombre && !apellidos) return null;
                return {
                    id: uid(),
                    nombre: nombre || apellidos,
                    apellido: apellidos,
                    apellidos: apellidos,
                    dni: info.dni ? normalizeDni(info.dni) : '',
                    direccion: String(info.direccion || '').trim(),
                    tipoVia: String(info.tipoVia || '').trim(),
                    tipo_via: String(info.tipoVia || '').trim(),
                    cp: String(info.cp || '').trim(),
                    telefono: info.telefono ? normalizePhone(info.telefono) : '',
                    email: normalizeEmail(info.email),
                    notas: String(info.notas || '').trim(),
                    fechaRegistro: backupTs,
                    fecha_creacion: backupTs,
                    sucursalId,
                    sucursal_id: sucursalId,
                    synced: false,
                    syncedAt: 0,
                    ultima_modificacion: backupTs,
                    deleted: 0,
                    origen_migracion: sourceTag || 'CSV'
                };
            };

            // 1) Clientes de CSV de clientes
            for (const ds of datasets.filter(d => d.kind === 'clients')) {
                for (let i = 0; i < ds.rows.length; i++) {
                    const row = ds.rows[i];
                    const m = ds.mapping || {};
                    const sourceId = getRowValue(row, m, 'sourceId') || `row-${i}`;
                    const info = {
                        nombreCompleto: getRowValue(row, m, 'nombreCompleto'),
                        nombre: getRowValue(row, m, 'nombre'),
                        apellidos: getRowValue(row, m, 'apellidos'),
                        dni: getRowValue(row, m, 'dni'),
                        telefono: getRowValue(row, m, 'telefono'),
                        email: getRowValue(row, m, 'email'),
                        direccion: getRowValue(row, m, 'direccion'),
                        tipoVia: getRowValue(row, m, 'tipoVia'),
                        cp: getRowValue(row, m, 'cp'),
                        notas: getRowValue(row, m, 'notas') || `Importado desde ${ds.fileName}`
                    };
                    if (!this.getClientName(row, m) && !info.email && !info.dni && !info.telefono) continue;
                    let existingId = findClientByInfo(info);
                    if (existingId) {
                        // fusionar datos vacíos del cliente existente
                        const cur = clientRecords.get(existingId) || existingClients.find(c => String(c.id) === String(existingId));
                        const merged = { ...cur, ...info };
                        const rec = this._canonicalClientFromExisting(cur, merged, sucursalId, backupTs);
                        clientRecords.set(existingId, rec);
                        sourceIdMap.set(`${ds.index}:${sourceId}`, rec.id);
                        sourceIdMap.set(sourceId, rec.id);
                        continue;
                    }
                    const rec = makeClientRecord(info, ds.fileName);
                    if (!rec) continue;
                    indexClient(rec);
                    sourceIdMap.set(`${ds.index}:${sourceId}`, rec.id);
                    sourceIdMap.set(sourceId, rec.id);
                }
            }

            const resolveClientForMigration = (info, sourceTag) => {
                const normDni = normalizeDni(info.dni || '');
                const normEmail = normalizeEmail(info.email || '');
                const normTel = normalizePhone(info.telefono || '');
                const normFull = normalizeName(info.nombreCompleto || '');
                const candidates = [...clientRecords.values(), ...existingClients];
                const found = candidates.find(c => {
                    if (info.clienteId && String(c.id) === String(info.clienteId)) return true;
                    const cd = normalizeDni(c.dni || ''), ce = normalizeEmail(c.email || ''), ct = normalizePhone(c.telefono || '');
                    const cn = normalizeName(c.nombreCompleto || `${c.nombre || ''} ${c.apellidos || c.apellido || ''}`.trim());
                    return (normDni && cd && normDni === cd) || (normEmail && ce && normEmail === ce) || (normTel && ct && normTel === ct) || (normFull && cn && normFull === cn);
                });
                if (found) { if (!clientRecords.has(found.id)) indexClient(found); return found.id; }
                if (!info.nombreCompleto && !info.nombre && !info.apellidos && !info.dni && !info.email && !info.telefono) return null;
                const rec = makeClientRecord(info, sourceTag);
                if (rec) { indexClient(rec); return rec.id; }
                return null;
            };
            const fallbackGeneralClient = () => {
                let general = clientRecords.get('public_client') || [...clientRecords.values()].find(c => normalizeName(c.nombre).includes('general'));
                if (!general) {
                    general = { id:'public_client', nombre:'Cliente', apellido:'TPV', apellidos:'TPV', dni:'TPV', direccion:'', tipoVia:'', tipo_via:'', cp:'', telefono:'', email:'', notas:'Cliente genérico migración CSV', fechaRegistro:backupTs, fecha_creacion:backupTs, sucursalId, sucursal_id:sucursalId, synced:false, syncedAt:0, ultima_modificacion:backupTs, deleted:0 };
                    indexClient(general);
                }
                return general.id;
            };

            // 2) Facturas (agrupadas por número de factura)
            const facturas = [];
            const facturaItems = [];
            let factSeq = 0;
            for (const ds of datasets.filter(d => d.kind === 'invoices')) {
                const groups = new Map();
                ds.rows.forEach((row, rowIdx) => {
                    const m = ds.mapping || {};
                    const numRaw = getRowValue(row, m, 'numeroFactura');
                    const key = numRaw ? `${compact(numRaw)}` : `__row_${rowIdx}`;
                    if (!groups.has(key)) groups.set(key, { numeroRaw: numRaw, rows: [row] });
                    else groups.get(key).rows.push(row);
                });
                for (const [key, group] of groups) {
                    const rows = group.rows;
                    const m = ds.mapping || {};
                    const first = rows[0];
                    const pick = (field) => {
                        for (const r of rows) { const v = getRowValue(r, m, field); if (v !== '') return v; }
                        return '';
                    };
                    const numeroRaw = pick('numeroFactura') || group.numeroRaw;
                    const fechaRaw = pick('fecha');
                    const fecha = parseDateMs(fechaRaw, backupTs);
                    const pctIvaRaw = pick('porcentajeIVA');
                    const pctIva = pctIvaRaw !== '' ? parseNumber(pctIvaRaw) : null;
                    const baseRaw = pick('baseImponible');
                    const ivaRaw = pick('iva');
                    const totalRaw = pick('total');
                    const pctIrpfRaw = pick('porcentajeIRPF');
                    const pctIrpf = pctIrpfRaw !== '' ? parseNumber(pctIrpfRaw) : null;
                    const irpfRaw = pick('irpf');
                    const ivaIncluidoRaw = pick('ivaIncluido');
                    let base = baseRaw !== '' ? parseNumber(baseRaw) : null;
                    let iva = ivaRaw !== '' ? parseNumber(ivaRaw) : null;
                    let total = totalRaw !== '' ? parseNumber(totalRaw) : null;
                    let irpf = irpfRaw !== '' ? parseNumber(irpfRaw) : null;
                    let pct = pctIva !== null ? pctIva : 21;
                    if (ivaIncluidoRaw && parseBool(ivaIncluidoRaw) && base === null && iva === null && total !== null) {
                        base = round2(total / (1 + pct / 100));
                        iva = round2(total - base);
                    }
                    if (irpf === null) irpf = (pctIrpf && base !== null) ? round2(base * pctIrpf / 100) : 0;
                    if (total !== null && base !== null && iva === null) {
                        if (pctIva === null && base !== 0) pct = round2(((total + irpf - base) / base) * 100);
                        iva = round2(total + irpf - base);
                    }
                    if (total !== null && iva !== null && base === null) {
                        base = round2(total + irpf - iva);
                        if (pctIva === null && base !== 0) pct = round2(iva / base * 100);
                    }
                    if (total === null && base !== null) {
                        if (iva === null) iva = round2(base * pct / 100);
                        total = round2(base + iva - irpf);
                    }
                    if (total !== null && base === null && iva === null) {
                        base = round2(total / (1 + pct / 100));
                        iva = round2(total - base);
                    }
                    if (total === null && base === null && iva !== null) {
                        const p = pct || 21;
                        base = p ? round2(iva / (p / 100)) : 0;
                        total = round2(base + iva - irpf);
                    }
                    if (base === null) base = 0;
                    if (iva === null) iva = 0;
                    if (total === null) total = round2(base + iva - irpf);
                    pct = pct === null || !Number.isFinite(pct) ? (base ? round2(iva / base * 100) : 0) : pct;

                    // Líneas
                    const lines = [];
                    for (const r of rows) {
                        const concepto = getRowValue(r, m, 'concepto');
                        const cantRaw = getRowValue(r, m, 'cantidad');
                        const precioRaw = getRowValue(r, m, 'precioUnitario');
                        const totalLineaRaw = getRowValue(r, m, 'totalLinea');
                        const tienePrecio = precioRaw !== '' && parseNumber(precioRaw) !== 0;
                        const tieneTotalLinea = totalLineaRaw !== '' && parseNumber(totalLineaRaw) !== 0;
                        if (!concepto && !tienePrecio && !tieneTotalLinea) continue;
                        const cantidad = cantRaw !== '' ? parseNumber(cantRaw) : 1;
                        const precioUnitario = precioRaw !== '' ? parseNumber(precioRaw) : (totalLineaRaw !== '' && cantidad ? parseNumber(totalLineaRaw) / cantidad : 0);
                        const totalLinea = totalLineaRaw !== '' ? parseNumber(totalLineaRaw) : round2(cantidad * precioUnitario);
                        lines.push({
                            concepto: concepto || 'Concepto migrado',
                            cantidad: cantidad || 1,
                            precioUnitario: round2(precioUnitario),
                            total: round2(totalLinea)
                        });
                    }
                    const lineSum = round2(lines.reduce((acc, l) => acc + Number(l.total || 0), 0));
                    if ((!lines.length || Math.abs(lineSum) < 0.005) && base > 0) {
                        const fallbackConcept = pick('concepto') || pick('notas') || pick('descripcion') || `Factura ${numeroRaw || ''}`.trim();
                        lines.length = 0;
                        lines.push({
                            concepto: fallbackConcept || 'Factura importada',
                            cantidad: 1,
                            precioUnitario: round2(base),
                            total: round2(base)
                        });
                    }

                    // Cliente de la factura
                    const cInfo = {
                        clienteId: pick('clienteId'),
                        nombreCompleto: pick('clienteNombre'),
                        apellidos: pick('clienteApellidos'),
                        dni: pick('clienteDni'),
                        email: pick('clienteEmail'),
                        telefono: pick('clienteTelefono')
                    };
                    let clientId = null;
                    if (cInfo.clienteId) {
                        clientId = sourceIdMap.get(`${ds.index}:${cInfo.clienteId}`) || sourceIdMap.get(cInfo.clienteId) || null;
                        if (!clientId) {
                            const maybe = clientRecords.get(cInfo.clienteId);
                            if (maybe) clientId = maybe.id;
                        }
                    }
                    if (!clientId) {
                        const lookup = {
                            nombreCompleto: cInfo.nombreCompleto,
                            apellidos: cInfo.apellidos,
                            dni: cInfo.dni,
                            email: cInfo.email,
                            telefono: cInfo.telefono
                        };
                        clientId = findClientByInfo(lookup);
                    }
                    if (clientId && !clientRecords.has(clientId)) {
                        const exSeed = existingClients.find(c => String(c.id) === String(clientId));
                        if (exSeed) indexClient(this._canonicalClientFromExisting(exSeed, { nombreCompleto: cInfo.nombreCompleto || `${exSeed.nombre || ''} ${exSeed.apellidos || exSeed.apellido || ''}`.trim(), dni: cInfo.dni || exSeed.dni, email: cInfo.email || exSeed.email, telefono: cInfo.telefono || exSeed.telefono }, sucursalId, backupTs));
                    }
                    if (!clientId && (cInfo.clienteId || cInfo.nombreCompleto || cInfo.dni || cInfo.email || cInfo.telefono)) {
                        // buscar en clientes existentes de la app
                        const existing = existingClients.find(c => {
                            const cdni = normalizeDni(c.dni), cemail = normalizeEmail(c.email), ctel = normalizePhone(c.telefono);
                            const cname = normalizeName(`${c.nombre || ''} ${c.apellidos || c.apellido || ''}`);
                            return (cInfo.clienteId && String(c.id) === String(cInfo.clienteId)) ||
                                (cInfo.dni && cdni && normalizeDni(cInfo.dni) === cdni) ||
                                (cInfo.email && cemail && normalizeEmail(cInfo.email) === cemail) ||
                                (cInfo.telefono && ctel && normalizePhone(cInfo.telefono) === ctel) ||
                                (cInfo.nombreCompleto && cname && normalizeName(cInfo.nombreCompleto) === cname);
                        });
                        if (existing) {
                            const rec = this._canonicalClientFromExisting(existing, {
                                nombreCompleto: cInfo.nombreCompleto || `${existing.nombre || ''} ${existing.apellidos || existing.apellido || ''}`.trim(),
                                dni: cInfo.dni || existing.dni,
                                email: cInfo.email || existing.email,
                                telefono: cInfo.telefono || existing.telefono
                            }, sucursalId, backupTs);
                            clientRecords.set(rec.id, rec);
                            indexClient(rec);
                            clientId = rec.id;
                        } else {
                            const rec = makeClientRecord({
                                nombreCompleto: cInfo.nombreCompleto || `Cliente factura ${numeroRaw || ''}`.trim(),
                                apellidos: cInfo.apellidos,
                                dni: cInfo.dni,
                                email: cInfo.email,
                                telefono: cInfo.telefono,
                                notas: `Creado desde CSV de facturación (${ds.fileName})`
                            }, ds.fileName);
                            if (rec) { indexClient(rec); clientId = rec.id; }
                        }
                    }
                    if (!clientId) {
                        if (clientRecords.size === 1) clientId = [...clientRecords.keys()][0];
                        else {
                            let general = clientRecords.get('public_client') || [...clientRecords.values()].find(c => normalizeName(c.nombre).includes('general'));
                            if (!general) {
                                general = {
                                    id: 'public_client', nombre: 'Cliente', apellido: 'TPV', apellidos: 'TPV', dni: 'TPV',
                                    direccion: '', tipoVia: '', tipo_via: '', cp: '', telefono: '', email: '', notas: 'Cliente genérico migración CSV',
                                    fechaRegistro: backupTs, fecha_creacion: backupTs, sucursalId, sucursal_id: sucursalId,
                                    synced: false, syncedAt: 0, ultima_modificacion: backupTs, deleted: 0
                                };
                                indexClient(general);
                            }
                            clientId = general.id;
                        }
                    }

                    const numeroBase = numeroRaw || `MIG-${new Date(fecha).getFullYear()}-${String(++factSeq).padStart(4, '0')}`;
                    let numero = numeroBase;
                    let suffix = 2;
                    const usedNums = new Set(facturas.map(f => f.numero));
                    while (usedNums.has(numero)) numero = `${numeroBase}-${suffix++}`;
                    const tipoDoc = normalizeTipoDocumento(pick('tipoDocumento'), total);
                    const facturaId = uid();
                    const lineas = lines.map(l => ({
                        descripcion: l.concepto,
                        concepto: l.concepto,
                        cantidad: l.cantidad,
                        precio: l.precioUnitario,
                        precio_unitario: l.precioUnitario,
                        total: l.total,
                        stockItemId: null,
                        stock_item_id: null
                    }));
                    const desglose = JSON.stringify([{ tipo: String(Number.isFinite(pct) ? Number(pct.toFixed(2)) : 0), base: Number(base).toFixed(2), cuota: Number(iva).toFixed(2) }]);
                    facturas.push({
                        id: facturaId,
                        cliente_id: clientId,
                        clienteId: clientId,
                        reparacion_id: null,
                        reparacionId: null,
                        numero,
                        numeroFactura: numero,
                        fecha,
                        fecha_creacion: fecha,
                        anio: new Date(fecha).getFullYear(),
                        trimestre: ['1T', '2T', '3T', '4T'][Math.floor(new Date(fecha).getMonth() / 3)] || '1T',
                        lineas,
                        base,
                        base_imponible: base,
                        baseImponible: base,
                        subtotal: base,
                        iva,
                        irpf,
                        porcentaje_iva: pct,
                        porcentajeIVA: pct,
                        impuestos: pct,
                        porcentaje_irpf: pctIrpf || 0,
                        porcentajeIRPF: pctIrpf || 0,
                        retencion: pctIrpf || 0,
                        total,
                        notas: pick('notas') || `Migrado desde ${ds.fileName}`,
                        notes: pick('notas') || '',
                        pagada: false,
                        cobrado_efectivo: false,
                        sucursal_id: sucursalId,
                        sucursalId,
                        monedaSimbolo: pick('monedaSimbolo') || '€',
                        moneda_simbolo: pick('monedaSimbolo') || '€',
                        monedaCodigo: pick('monedaCodigo') || 'EUR',
                        moneda_codigo: pick('monedaCodigo') || 'EUR',
                        costeTotalRepuestos: 0,
                        coste_total_repuestos: 0,
                        margenNeto: 0,
                        margen_neto: 0,
                        tipo: tipoDoc === 'T' ? 'ticket' : 'factura',
                        tipoDocumento: tipoDoc,
                        tipo_documento: tipoDoc,
                        anulada: parseBool(pick('anulada')),
                        facturaOriginalId: null,
                        factura_original_id: null,
                        rectificada: false,
                        hashVerifactu: null,
                        hashEventoId: null,
                        desgloseIva: desglose,
                        desglose_iva: desglose,
                        excluidoFiscal: parseBool(pick('excluidoFiscal')),
                        excluido_fiscal: parseBool(pick('excluidoFiscal')),
                        vendedorId: null,
                        vendedor_id: null,
                        archivo_url: '',
                        filePath: '',
                        synced: false,
                        syncedAt: 0,
                        ultima_modificacion: backupTs,
                        deleted: 0
                    });
                    lines.forEach((l, idx) => {
                        facturaItems.push({
                            id: `${facturaId}-item-${idx}`,
                            facturaId,
                            stockItemId: null,
                            concepto: l.concepto,
                            cantidad: l.cantidad,
                            precioUnitario: l.precioUnitario,
                            total: l.total,
                            synced: false,
                            syncedAt: 0
                        });
                    });
                }
            }

            // 3) Proveedores
            const proveedores = [];
            const provSeen = new Set();
            for (const ds of datasets.filter(d => d.kind === 'suppliers')) {
                for (const row of ds.rows) {
                    const m = ds.mapping || {};
                    const nombre = getRowValue(row, m, 'nombre');
                    if (!nombre) continue;
                    const cif = normalizeDni(getRowValue(row, m, 'cif'));
                    const email = normalizeEmail(getRowValue(row, m, 'email'));
                    const key = cif || email || normalizeName(nombre);
                    if (provSeen.has(key)) continue;
                    provSeen.add(key);
                    const plazoRaw = getRowValue(row, m, 'plazoPagoDias');
                    const plazo = plazoRaw !== '' ? Math.round(parseNumber(plazoRaw)) : null;
                    const activoRaw = getRowValue(row, m, 'activo');
                    const activo = activoRaw === '' ? true : parseBool(activoRaw);
                    const formaPago = getRowValue(row, m, 'formaPago');
                    proveedores.push({
                        id: uid(),
                        nombre,
                        contacto: getRowValue(row, m, 'contacto'),
                        telefono: normalizePhone(getRowValue(row, m, 'telefono')),
                        email,
                        direccion: getRowValue(row, m, 'direccion'),
                        notas: getRowValue(row, m, 'notas') || `Importado desde ${ds.fileName}`,
                        cif,
                        web: getRowValue(row, m, 'web'),
                        plazoPagoDias: plazo,
                        plazo_pago_dias: plazo,
                        formaPago,
                        forma_pago: formaPago,
                        activo,
                        sucursalId,
                        sucursal_id: sucursalId,
                        synced: false, syncedAt: 0,
                        ultima_modificacion: backupTs,
                        deleted: 0
                    });
                }
            }

            // 4) Inventario / Stock
            const stockItems = [];
            const stockKeyMap = new Map();
            const stockSeen = new Set();
            for (const ds of datasets.filter(d => d.kind === 'inventory')) {
                for (const row of ds.rows) {
                    const m = ds.mapping || {};
                    const nombre = getRowValue(row, m, 'nombre');
                    if (!nombre) continue;
                    const barcode = getRowValue(row, m, 'barcode') || getRowValue(row, m, 'sourceId');
                    const precioVenta = parseNumber(getRowValue(row, m, 'precioVenta'), 0);
                    const precioCompra = parseNumber(getRowValue(row, m, 'precioCompra'), 0);
                    const cantidad = parseNumber(getRowValue(row, m, 'cantidad'), 0);
                    const stockMin = parseNumber(getRowValue(row, m, 'stockMinimo'), 0);
                    const provRaw = getRowValue(row, m, 'proveedor');
                    const prov = proveedores.find(p => normalizeName(p.nombre) === normalizeName(provRaw) || normalizeDni(p.cif) === normalizeDni(provRaw));
                    const provId = prov ? prov.id : provRaw;
                    const esServicioRaw = getRowValue(row, m, 'esServicio');
                    const esServicio = parseBool(esServicioRaw);
                    const key = (barcode || getRowValue(row, m, 'sourceId') || normalizeName(nombre)).toString();
                    if (stockSeen.has(key)) continue;
                    stockSeen.add(key);
                    const id = uid();
                    const activoRaw = getRowValue(row, m, 'activo');
                    const activo = activoRaw === '' ? true : parseBool(activoRaw);
                    stockItems.push({
                        id, nombre, name: nombre,
                        descripcion: getRowValue(row, m, 'descripcion') || getRowValue(row, m, 'notas') || '',
                        description: getRowValue(row, m, 'descripcion') || '',
                        precio: precioVenta, price: precioVenta, precioVenta, precio_venta: precioVenta,
                        precioCompra, precio_compra: precioCompra, cost: precioCompra,
                        stock: cantidad, cantidad, stockMinimo: stockMin, stock_minimo: stockMin, minStock: stockMin,
                        barcode: barcode || '', sku: barcode || '', codigoBarras: barcode || '', codigo_barras: barcode || '',
                        categoria: getRowValue(row, m, 'categoria'), category: getRowValue(row, m, 'categoria'),
                        subcategoria: '', marca: getRowValue(row, m, 'marca') || null, modelo: getRowValue(row, m, 'modelo') || null,
                        dispositivo: getRowValue(row, m, 'modelo') || '', compatibilidad: getRowValue(row, m, 'modelo') || '',
                        proveedorId: provId || '', proveedor_id: provId || '', provider: provId || '',
                        esServicio, es_servicio: esServicio, type: esServicio ? 'service' : 'product',
                        tipo: esServicio ? 'SERVICIO' : 'PRODUCTO', 
                        ubicacion: getRowValue(row, m, 'ubicacion') || '', activo,
                        fotoUri: '', foto_uri: '',
                        sucursalId, sucursal_id: sucursalId,
                        synced: false, syncedAt: 0, ultima_modificacion: backupTs, deleted: 0,
                        origen_migracion: ds.fileName
                    });
                    stockKeyMap.set(normalizeName(nombre), id);
                    if (barcode) stockKeyMap.set(String(barcode).toLowerCase(), id);
                    if (getRowValue(row, m, 'sourceId')) stockKeyMap.set(String(getRowValue(row, m, 'sourceId')).toLowerCase(), id);
                }
            }

            // 4b) Movimientos de stock
            const stockMovements = [];
            for (const ds of datasets.filter(d => d.kind === 'stockMovements')) {
                for (const row of ds.rows) {
                    const m = ds.mapping || {};
                    const ref = getRowValue(row, m, 'itemId');
                    const nombre = getRowValue(row, m, 'itemId');
                    const itemId = stockKeyMap.get(String(ref).toLowerCase()) || stockKeyMap.get(normalizeName(ref)) || null;
                    if (!ref && !itemId) continue;
                    const rawTipo = norm(getRowValue(row, m, 'tipo') || 'ajuste');
                    let tipo = 'AJUSTE';
                    if (/(entrada|alta|in|compra|reposicion|devolucion)/.test(rawTipo)) tipo = 'ENTRADA';
                    else if (/(salida|baja|out|venta|consumo|reparacion|uso)/.test(rawTipo)) tipo = 'SALIDA';
                    stockMovements.push({
                        id: uid(), itemId, item_id: itemId, productId: itemId,
                        referencia: ref || nombre || '', 
                        cantidad: parseNumber(getRowValue(row, m, 'cantidad'), 0),
                        tipo, tipoMovimiento: tipo,
                        fecha: parseDateMs(getRowValue(row, m, 'fecha'), backupTs),
                        motivo: getRowValue(row, m, 'motivo') || getRowValue(row, m, 'notas') || 'Movimiento migrado',
                        notas: getRowValue(row, m, 'motivo') || '',
                        precioCompra: parseNumber(getRowValue(row, m, 'precioCompra'), 0),
                        desde: getRowValue(row, m, 'desde') || '', hacia: getRowValue(row, m, 'hacia') || '',
                        sucursalId, sucursal_id: sucursalId,
                        synced: false, syncedAt: 0, ultima_modificacion: backupTs, deleted: 0
                    });
                }
            }

            // 5) Reparaciones / Órdenes de taller
            const reparaciones = [];
            const reparacionItems = [];
            const repairByNum = new Map();
            const statusMap = (raw) => {
                const s = norm(raw);
                if (/(entregad|finaliz|terminad|completad|cerrad)/.test(s)) return 'ENTREGADO';
                if (/(listo|reparad|reparado|espera.*entrega)/.test(s)) return 'REPARADO';
                if (/(presupuesto|pendiente.*aprob|esperando.*aprob)/.test(s)) return 'PRESUPUESTO';
                if (/(espera.*pieza|pendiente.*pieza|pedido.*pieza)/.test(s)) return 'ESPERANDO_PIEZAS';
                if (/(reparacion|reparaci|en curso|taller|proceso)/.test(s)) return 'EN_REPARACION';
                if (/(cancelad|anulad|rechazad)/.test(s)) return 'CANCELADO';
                if (/(diagnos|revision|revisi)/.test(s)) return 'DIAGNOSTICO';
                if (/(recibid|nuevo|entrada|abierto)/.test(s)) return 'RECIBIDO';
                return raw ? String(raw).toUpperCase().replace(/\s+/g, '_') : 'RECIBIDO';
            };
            for (const ds of datasets.filter(d => d.kind === 'repairs')) {
                for (let idx = 0; idx < ds.rows.length; idx++) {
                    const row = ds.rows[idx]; const m = ds.mapping || {};
                    const clienteInfo = {
                        clienteId: getRowValue(row, m, 'clienteId'),
                        nombreCompleto: getRowValue(row, m, 'clienteNombre'),
                        apellidos: getRowValue(row, m, 'clienteApellidos'),
                        dni: getRowValue(row, m, 'clienteDni'),
                        telefono: getRowValue(row, m, 'clienteTelefono'),
                        email: getRowValue(row, m, 'clienteEmail'),
                        direccion: getRowValue(row, m, 'clienteDireccion')
                    };
                    let clienteId = resolveClientForMigration(clienteInfo, ds.fileName);
                    if (!clienteId) clienteId = fallbackGeneralClient();
                    const fechaEntrada = parseDateMs(getRowValue(row, m, 'fechaEntrada'), backupTs);
                    const fechaEntregaRaw = getRowValue(row, m, 'fechaEntrega');
                    const fechaEntrega = fechaEntregaRaw ? parseDateMs(fechaEntregaRaw, null) : null;
                    const numero = getRowValue(row, m, 'numeroReparacion') || `MIG-REP-${String(reparaciones.length + 1).padStart(4, '0')}`;
                    const manoObra = parseNumber(getRowValue(row, m, 'manoObra'), 0);
                    const precioTotalRaw = getRowValue(row, m, 'precioTotal');
                    const precioTotal = precioTotalRaw !== '' ? parseNumber(precioTotalRaw, manoObra) : manoObra;
                    const pctIva = getRowValue(row, m, 'porcentajeIVA') !== '' ? parseNumber(getRowValue(row, m, 'porcentajeIVA'), 21) : 21;
                    const pctIrpf = getRowValue(row, m, 'porcentajeIRPF') !== '' ? parseNumber(getRowValue(row, m, 'porcentajeIRPF'), 0) : 0;
                    const problema = getRowValue(row, m, 'problema') || getRowValue(row, m, 'notas') || 'Avería importada';
                    const solucion = getRowValue(row, m, 'solucion') || '';
                    const estadoRaw = getRowValue(row, m, 'estado');
                    const id = uid();
                    const rec = {
                        id,
                        numeroReparacion: numero, numero_reparacion: numero,
                        clienteId: clienteId, cliente_id: clienteId,
                        dispositivo: getRowValue(row, m, 'dispositivo') || getRowValue(row, m, 'marca') || '',
                        tipoDispositivo: getRowValue(row, m, 'dispositivo') || '',
                        tipo_dispositivo: getRowValue(row, m, 'dispositivo') || '',
                        marca: getRowValue(row, m, 'marca') || '',
                        modelo: getRowValue(row, m, 'modelo') || '',
                        imei: getRowValue(row, m, 'imei') || '', imeiSerial: getRowValue(row, m, 'imei') || '', imei_serial: getRowValue(row, m, 'imei') || '',
                        pin: getRowValue(row, m, 'contrasena') || '', contrasena: getRowValue(row, m, 'contrasena') || '',
                        patron: getRowValue(row, m, 'contrasena') || '',
                        problema, descripcionProblema: problema, descripcion: problema,
                        solucion, descripcionSolucion: solucion,
                        estado: statusMap(estadoRaw), estado_original: estadoRaw || '',
                        tecnicoId: getRowValue(row, m, 'tecnico') || null, tecnico_id: getRowValue(row, m, 'tecnico') || null,
                        manoObra, mano_obra: manoObra, precio: manoObra,
                        precioTotal, precio_total: precioTotal, precioFinal: precioTotal, precio_final: precioTotal,
                        presupuesto: precioTotal, presupuestoMaximoAutorizado: getRowValue(row, m, 'presupuestoMaximo') !== '' ? parseNumber(getRowValue(row, m, 'presupuestoMaximo')) : null,
                        porcentajeIVA: pctIva, porcentaje_iva: pctIva, porcentajeIRPF: pctIrpf, porcentaje_irpf: pctIrpf,
                        garantiaMeses: getRowValue(row, m, 'garantiaMeses') !== '' ? Math.round(parseNumber(getRowValue(row, m, 'garantiaMeses'), 0)) : null,
                        garantia_meses: getRowValue(row, m, 'garantiaMeses') !== '' ? Math.round(parseNumber(getRowValue(row, m, 'garantiaMeses'), 0)) : null,
                        accesoriosEntregados: getRowValue(row, m, 'accesorios') || '', accesorios_entregados: getRowValue(row, m, 'accesorios') || '',
                        fecha_creacion: fechaEntrada, fechaEntrada, fecha_entrada: fechaEntrada,
                        fechaEntrega: fechaEntrega || undefined, fecha_entrega: fechaEntrega || undefined,
                        notas: getRowValue(row, m, 'notas') || `Importado desde ${ds.fileName}`,
                        sucursalId, sucursal_id: sucursalId,
                        synced: false, syncedAt: 0, ultima_modificacion: backupTs, deleted: 0,
                        origen_migracion: ds.fileName
                    };
                    reparaciones.push(rec);
                    repairByNum.set(String(numero).toLowerCase(), id);
                    reparacionItems.push({
                        id: `${id}-item-0`, reparacionId: id, reparacion_id: id,
                        descripcion: problema || 'Trabajo migrado', cantidad: 1, precio: manoObra, precioUnitario: manoObra, total: manoObra
                    });
                }
            }

            // 6) Gastos
            const gastos = [];
            for (const ds of datasets.filter(d => d.kind === 'expenses')) {
                for (const row of ds.rows) {
                    const m = ds.mapping || {};
                    const prov = getRowValue(row, m, 'proveedor');
                    const concepto = getRowValue(row, m, 'concepto');
                    if (!prov && !concepto) continue;
                    const fechaMs = parseDateMs(getRowValue(row, m, 'fecha'), backupTs);
                    let base = getRowValue(row, m, 'baseImponible') !== '' ? parseNumber(getRowValue(row, m, 'baseImponible')) : null;
                    let iva = getRowValue(row, m, 'iva') !== '' ? parseNumber(getRowValue(row, m, 'iva')) : null;
                    let total = getRowValue(row, m, 'total') !== '' ? parseNumber(getRowValue(row, m, 'total')) : null;
                    const pct = getRowValue(row, m, 'porcentajeIVA') !== '' ? parseNumber(getRowValue(row, m, 'porcentajeIVA'), 21) : 21;
                    if (base === null && total !== null) { base = round2(total / (1 + pct / 100)); iva = round2(total - base); }
                    if (base === null) base = 0;
                    if (iva === null) iva = round2(base * pct / 100);
                    if (total === null) total = round2(base + iva);
                    const pctDed = getRowValue(row, m, 'porcentajeDeducible') !== '' ? parseNumber(getRowValue(row, m, 'porcentajeDeducible'), 100) : 100;
                    gastos.push({
                        id: uid(), proveedor: prov || '', numeroFactura: getRowValue(row, m, 'numeroFactura') || '', numero_factura: getRowValue(row, m, 'numeroFactura') || '',
                        nfactura: getRowValue(row, m, 'numeroFactura') || '',
                        fecha: new Date(fechaMs).toISOString().slice(0, 10), fecha_creacion: fechaMs,
                        anio: new Date(fechaMs).getFullYear(), trimestre: ['1T','2T','3T','4T'][Math.floor(new Date(fechaMs).getMonth() / 3)] || '1T',
                        concepto: concepto || `Gasto proveedor ${prov}`, categoria: getRowValue(row, m, 'categoria') || 'otros', category: getRowValue(row, m, 'categoria') || 'otros',
                        base, base_imponible: base, baseImponible: base,
                        iva_rate: base ? round2(iva / base * 100) : pct, iva_cuota: iva, iva,
                        total, porcentajeDeducible: pctDed, porcentaje_deducible: pctDed, deducible_irpf: pctDed > 0 ? 1 : 0,
                        excluidoFiscal: false, excluido_fiscal: false, fotoUri: '', foto_uri: '',
                        notas: getRowValue(row, m, 'notas') || '', sucursalId, sucursal_id: sucursalId,
                        synced: false, syncedAt: 0, ultima_modificacion: backupTs, deleted: 0, origen_migracion: ds.fileName
                    });
                }
            }

            // 7) Ingresos extra
            const ingresos = [];
            for (const ds of datasets.filter(d => d.kind === 'incomes')) {
                for (const row of ds.rows) {
                    const m = ds.mapping || {};
                    const origen = getRowValue(row, m, 'origen');
                    const concepto = getRowValue(row, m, 'concepto');
                    if (!origen && !concepto) continue;
                    const fechaMs = parseDateMs(getRowValue(row, m, 'fecha'), backupTs);
                    let base = getRowValue(row, m, 'baseImponible') !== '' ? parseNumber(getRowValue(row, m, 'baseImponible')) : null;
                    let iva = getRowValue(row, m, 'iva') !== '' ? parseNumber(getRowValue(row, m, 'iva')) : null;
                    let total = getRowValue(row, m, 'total') !== '' ? parseNumber(getRowValue(row, m, 'total')) : null;
                    const pct = getRowValue(row, m, 'porcentajeIVA') !== '' ? parseNumber(getRowValue(row, m, 'porcentajeIVA'), 21) : 21;
                    if (base === null && total !== null) { base = round2(total / (1 + pct / 100)); iva = round2(total - base); }
                    if (base === null) base = 0;
                    if (iva === null) iva = round2(base * pct / 100);
                    if (total === null) total = round2(base + iva);
                    const pctIrpf = getRowValue(row, m, 'porcentajeIRPF') !== '' ? parseNumber(getRowValue(row, m, 'porcentajeIRPF'), 0) : 0;
                    let irpf = getRowValue(row, m, 'irpf') !== '' ? parseNumber(getRowValue(row, m, 'irpf')) : (pctIrpf && base ? round2(base * pctIrpf / 100) : 0);
                    ingresos.push({
                        id: uid(), origen, cliente: origen,
                        nfactura: getRowValue(row, m, 'numeroFactura') || '', numeroFactura: getRowValue(row, m, 'numeroFactura') || '',
                        fecha: new Date(fechaMs).toISOString().slice(0, 10), fecha_creacion: fechaMs,
                        anio: new Date(fechaMs).getFullYear(), trimestre: ['1T','2T','3T','4T'][Math.floor(new Date(fechaMs).getMonth() / 3)] || '1T',
                        concepto: concepto || 'Ingreso migrado',
                        base, base_imponible: base, baseImponible: base,
                        iva_rate: base ? round2(iva / base * 100) : pct, iva_cuota: iva, iva,
                        irpf_rate: base ? round2(irpf / base * 100) : pctIrpf, irpf_cuota: irpf, irpf,
                        porcentajeIRPF: pctIrpf, porcentaje_irpf: pctIrpf, total,
                        documentoUri: '', documento_uri: '', excluidoFiscal: false, excluido_fiscal: false,
                        notas: getRowValue(row, m, 'notas') || '',
                        sucursalId, sucursal_id: sucursalId,
                        synced: false, syncedAt: 0, ultima_modificacion: backupTs, deleted: 0, origen_migracion: ds.fileName
                    });
                }
            }

            // 8) Citas
            const citas = [];
            for (const ds of datasets.filter(d => d.kind === 'appointments')) {
                for (const row of ds.rows) {
                    const m = ds.mapping || {};
                    const clienteNombre = getRowValue(row, m, 'clienteNombre');
                    if (!clienteNombre) continue;
                    const fechaBaseRaw = getRowValue(row, m, 'fechaInicio') || getRowValue(row, m, 'fecha');
                    let inicio = parseDateMs(fechaBaseRaw, backupTs);
                    const horaRaw = getRowValue(row, m, 'hora');
                    if (horaRaw && /^\d{1,2}:\d{2}/.test(horaRaw) && !getRowValue(row, m, 'fechaInicio')) {
                        const d = new Date(inicio); const [hh, mm] = horaRaw.split(':').map(Number);
                        d.setHours(hh || 0, mm || 0, 0, 0); inicio = d.getTime();
                    }
                    const dur = getRowValue(row, m, 'duracionMinutos') !== '' ? Math.round(parseNumber(getRowValue(row, m, 'duracionMinutos'), 60)) : 60;
                    const estRaw = norm(getRowValue(row, m, 'estado'));
                    const estado = /(confirmad)/.test(estRaw) ? 'confirmada' : /(completad|realizad|atendid)/.test(estRaw) ? 'completada' : /(cancelad|anulad)/.test(estRaw) ? 'cancelada' : 'pendiente';
                    const cInfo = { nombreCompleto: clienteNombre, telefono: getRowValue(row, m, 'clienteTelefono'), email: getRowValue(row, m, 'clienteEmail') };
                    let clienteId = resolveClientForMigration(cInfo, ds.fileName);
                    citas.push({
                        id: uid(), clienteId: clienteId || null, cliente_id: clienteId || null,
                        clienteNombre, cliente_nombre: clienteNombre,
                        telefono: getRowValue(row, m, 'clienteTelefono') || '',
                        fecha: new Date(inicio).toISOString().slice(0, 10), hora: new Date(inicio).toTimeString().slice(0, 5),
                        fechaInicio: inicio, fecha_inicio: inicio, fechaFin: inicio + dur * 60000, fecha_fin: inicio + dur * 60000,
                        duracionMinutos: dur, duracion_minutos: dur, estado,
                        servicio: getRowValue(row, m, 'servicio') || 'Cita migrada', motivo: getRowValue(row, m, 'servicio') || 'Cita migrada',
                        notas: getRowValue(row, m, 'notas') || '',
                        sucursalId, sucursal_id: sucursalId, fecha_creacion: backupTs,
                        synced: false, syncedAt: 0, ultima_modificacion: backupTs, deleted: 0, origen_migracion: ds.fileName
                    });
                }
            }

            // 9) Recordatorios
            const recordatorios = [];
            for (const ds of datasets.filter(d => d.kind === 'reminders')) {
                for (const row of ds.rows) {
                    const m = ds.mapping || {};
                    const titulo = getRowValue(row, m, 'titulo') || getRowValue(row, m, 'mensaje') || getRowValue(row, m, 'clienteNombre');
                    if (!titulo) continue;
                    const trigger = parseDateMs(getRowValue(row, m, 'fecha'), backupTs);
                    const cInfo = { nombreCompleto: getRowValue(row, m, 'clienteNombre'), telefono: getRowValue(row, m, 'clienteTelefono'), email: getRowValue(row, m, 'clienteEmail') };
                    const clienteId = resolveClientForMigration(cInfo, ds.fileName);
                    const completado = parseBool(getRowValue(row, m, 'completado'));
                    recordatorios.push({
                        id: uid(), clienteId: clienteId || '', cliente_id: clienteId || '', reparacionId: null, reparacion_id: null,
                        type: getRowValue(row, m, 'tipo') || 'CUSTOM', titulo, title: titulo,
                        descripcion: getRowValue(row, m, 'mensaje') || '', message: getRowValue(row, m, 'mensaje') || '',
                        fecha: trigger, triggerDate: trigger, trigger_date: trigger,
                        completed: completado, completado: completado ? 1 : 0, dismissed: false,
                        sucursalId, sucursal_id: sucursalId,
                        synced: false, syncedAt: 0, ultima_modificacion: backupTs, deleted: 0, origen_migracion: ds.fileName
                    });
                }
            }

            // 10) Presupuestos
            const presupuestos = [];
            for (const ds of datasets.filter(d => d.kind === 'budgets')) {
                for (let idx = 0; idx < ds.rows.length; idx++) {
                    const row = ds.rows[idx]; const m = ds.mapping || {};
                    const numero = getRowValue(row, m, 'numero') || `MIG-PRE-${idx + 1}`;
                    const clienteNombre = getRowValue(row, m, 'clienteNombre');
                    if (!clienteNombre && !numero) continue;
                    const cInfo = { nombreCompleto: clienteNombre, apellidos: getRowValue(row, m, 'clienteApellidos'), dni: getRowValue(row, m, 'clienteDni'), telefono: getRowValue(row, m, 'clienteTelefono'), email: getRowValue(row, m, 'clienteEmail') };
                    const clienteId = resolveClientForMigration(cInfo, ds.fileName) || fallbackGeneralClient();
                    const fechaMs = parseDateMs(getRowValue(row, m, 'fecha'), backupTs);
                    const valRaw = getRowValue(row, m, 'fechaValidez');
                    const validaHasta = valRaw ? parseDateMs(valRaw, null) : null;
                    const concepto = getRowValue(row, m, 'concepto') || 'Trabajo presupuestado';
                    const cantidad = getRowValue(row, m, 'cantidad') !== '' ? parseNumber(getRowValue(row, m, 'cantidad'), 1) : 1;
                    const precio = getRowValue(row, m, 'precioUnitario') !== '' ? parseNumber(getRowValue(row, m, 'precioUnitario')) : 0;
                    let base = getRowValue(row, m, 'baseImponible') !== '' ? parseNumber(getRowValue(row, m, 'baseImponible')) : null;
                    let iva = getRowValue(row, m, 'iva') !== '' ? parseNumber(getRowValue(row, m, 'iva')) : null;
                    let total = getRowValue(row, m, 'total') !== '' ? parseNumber(getRowValue(row, m, 'total')) : null;
                    const pct = getRowValue(row, m, 'porcentajeIVA') !== '' ? parseNumber(getRowValue(row, m, 'porcentajeIVA'), 21) : 21;
                    if (base === null && precio) base = round2(cantidad * precio);
                    if (base === null) base = 0;
                    if (iva === null) iva = round2(base * pct / 100);
                    if (total === null) total = round2(base + iva);
                    const linea = { descripcion: concepto, concepto, cantidad, precio, precioUnitario: precio, total: round2(cantidad * precio) };
                    presupuestos.push({
                        id: uid(), numero, numeroPresupuesto: numero,
                        clienteId, cliente_id: clienteId, clienteNombre: clienteNombre || '',
                        fecha: fechaMs, fecha_creacion: fechaMs, fechaValidez: validaHasta, fecha_validez: validaHasta,
                        estado: getRowValue(row, m, 'estado') || 'pendiente',
                        items: [linea], lineas: [linea],
                        subtotal: base, base, baseImponible: base, base_imponible: base,
                        porcentajeIVA: pct, iva, total,
                        notas: getRowValue(row, m, 'notas') || '',
                        sucursalId, sucursal_id: sucursalId,
                        synced: false, syncedAt: 0, ultima_modificacion: backupTs, deleted: 0, origen_migracion: ds.fileName
                    });
                }
            }

            // 11) Caja (sesiones y movimientos)
            const cajaSessions = [];
            const cajaMovimientos = [];
            for (const ds of datasets.filter(d => d.kind === 'cashSessions')) {
                for (const row of ds.rows) {
                    const m = ds.mapping || {};
                    const fechaApertura = parseDateMs(getRowValue(row, m, 'fechaApertura'), backupTs);
                    const cierreRaw = getRowValue(row, m, 'fechaCierre');
                    const fechaCierre = cierreRaw ? parseDateMs(cierreRaw, null) : null;
                    cajaSessions.push({
                        id: uid(), fechaApertura, fecha_apertura: fechaApertura, fechaCierre, fecha_cierre: fechaCierre,
                        saldoInicial: parseNumber(getRowValue(row, m, 'saldoInicial'), 0), saldo_inicial: parseNumber(getRowValue(row, m, 'saldoInicial'), 0),
                        saldoFinalEsperado: parseNumber(getRowValue(row, m, 'saldoFinalEsperado'), 0), saldo_final_esperado: parseNumber(getRowValue(row, m, 'saldoFinalEsperado'), 0),
                        saldoFinalReal: getRowValue(row, m, 'saldoFinalReal') !== '' ? parseNumber(getRowValue(row, m, 'saldoFinalReal')) : null,
                        saldo_final_real: getRowValue(row, m, 'saldoFinalReal') !== '' ? parseNumber(getRowValue(row, m, 'saldoFinalReal')) : null,
                        diferencia: getRowValue(row, m, 'diferencia') !== '' ? parseNumber(getRowValue(row, m, 'diferencia')) : (getRowValue(row, m, 'saldoFinalReal') !== '' ? round2(parseNumber(getRowValue(row, m, 'saldoFinalReal')) - parseNumber(getRowValue(row, m, 'saldoFinalEsperado'), 0)) : 0),
                        usuarioId: getRowValue(row, m, 'usuario') || null, usuario_id: getRowValue(row, m, 'usuario') || null,
                        estado: (getRowValue(row, m, 'estado') || (fechaCierre ? 'CERRADA' : 'ABIERTA')).toUpperCase(),
                        notas: getRowValue(row, m, 'notas') || '', notaCierre: getRowValue(row, m, 'notas') || '',
                        sucursalId, sucursal_id: sucursalId,
                        synced: false, syncedAt: 0, ultima_modificacion: backupTs, deleted: 0, origen_migracion: ds.fileName
                    });
                }
            }
            for (const ds of datasets.filter(d => d.kind === 'cashMovements')) {
                for (const row of ds.rows) {
                    const m = ds.mapping || {};
                    const tipoRaw = norm(getRowValue(row, m, 'tipo') || 'ajuste');
                    let tipo = 'AJUSTE';
                    if (/(ingreso|entrada|venta|cobro|in|positiv|aporte|apertura)/.test(tipoRaw)) tipo = /(apertura)/.test(tipoRaw) ? 'APERTURA' : 'INGRESO';
                    else if (/(gasto|salida|pago|compra|retirada|out|devoluc)/.test(tipoRaw)) tipo = /(retirada|arqueo)/.test(tipoRaw) ? 'RETIRADA' : 'GASTO';
                    else if (/(cierre)/.test(tipoRaw)) tipo = 'CIERRE';
                    const sesionRaw = getRowValue(row, m, 'sesionId');
                    const sesion = cajaSessions.find(s => String(s.id) === String(sesionRaw)) || null;
                    cajaMovimientos.push({
                        id: uid(), sesionId: sesion ? sesion.id : (sesionRaw || ''), sesion_id: sesion ? sesion.id : (sesionRaw || ''),
                        fecha: parseDateMs(getRowValue(row, m, 'fecha'), backupTs), tipo,
                        cantidad: parseNumber(getRowValue(row, m, 'cantidad'), 0),
                        concepto: getRowValue(row, m, 'concepto') || 'Movimiento de caja migrado',
                        referenciaId: getRowValue(row, m, 'referencia') || null, referencia_id: getRowValue(row, m, 'referencia') || null,
                        usuarioId: getRowValue(row, m, 'usuario') || null, usuario_id: getRowValue(row, m, 'usuario') || null,
                        sucursalId, sucursal_id: sucursalId,
                        synced: false, syncedAt: 0, ultima_modificacion: backupTs, deleted: 0, origen_migracion: ds.fileName
                    });
                }
            }

            // 12) Reclamaciones / RMA
            const reclamaciones = [];
            for (const ds of datasets.filter(d => d.kind === 'claims')) {
                for (const row of ds.rows) {
                    const m = ds.mapping || {};
                    const descripcion = getRowValue(row, m, 'descripcion');
                    const motivo = getRowValue(row, m, 'motivo');
                    if (!descripcion && !motivo && !getRowValue(row, m, 'clienteNombre')) continue;
                    const refRep = getRowValue(row, m, 'reparacionReferencia');
                    const reparacionOriginalId = refRep ? (repairByNum.get(String(refRep).toLowerCase()) || refRep) : null;
                    const estRaw = String(getRowValue(row, m, 'estado') || 'ABIERTA').toUpperCase();
                    reclamaciones.push({
                        id: uid(), reparacionOriginalId, reparacion_original_id: reparacionOriginalId,
                        tipoOrigen: getRowValue(row, m, 'tipoOrigen') || 'REPARACION', tipo_origen: getRowValue(row, m, 'tipoOrigen') || 'REPARACION',
                        estado: /(CERRAD|RESUELT|FINALIZAD)/.test(estRaw) ? 'CERRADA' : /(RECHAZAD|ANULAD)/.test(estRaw) ? 'RECHAZADA' : /(EN_PROCESO|TRAMIT|ABIERTA)/.test(estRaw) ? estRaw.replace(/\s+/g,'_') : 'ABIERTA',
                        motivo: motivo || null, descripcion: descripcion || null,
                        fechaApertura: parseDateMs(getRowValue(row, m, 'fechaApertura'), backupTs), fecha_apertura: parseDateMs(getRowValue(row, m, 'fechaApertura'), backupTs),
                        tecnicoId: getRowValue(row, m, 'tecnico') || null, tecnico_id: getRowValue(row, m, 'tecnico') || null,
                        clienteNombre: getRowValue(row, m, 'clienteNombre') || '', clienteTelefono: getRowValue(row, m, 'clienteTelefono') || '', clienteEmail: getRowValue(row, m, 'clienteEmail') || '',
                        sucursalId, sucursal_id: sucursalId,
                        synced: false, syncedAt: 0, ultima_modificacion: backupTs, deleted: 0, origen_migracion: ds.fileName
                    });
                }
            }

            // 13) Inmovilizado / Amortizaciones
            const fixedAssets = [];
            for (const ds of datasets.filter(d => d.kind === 'assets')) {
                for (const row of ds.rows) {
                    const m = ds.mapping || {};
                    const nombre = getRowValue(row, m, 'nombre');
                    if (!nombre) continue;
                    const fechaAdq = parseDateMs(getRowValue(row, m, 'fechaAdquisicion'), backupTs);
                    const valor = parseNumber(getRowValue(row, m, 'valorAdquisicion'), 0);
                    const valorRes = getRowValue(row, m, 'valorResidual') !== '' ? parseNumber(getRowValue(row, m, 'valorResidual'), 0) : 0;
                    const pctAnual = getRowValue(row, m, 'porcentajeAnual') !== '' ? parseNumber(getRowValue(row, m, 'porcentajeAnual'), 25) : 25;
                    const activoRaw = getRowValue(row, m, 'activo');
                    fixedAssets.push({
                        id: uid(), nombre, categoria: (getRowValue(row, m, 'categoria') || 'INFORMATICA').toUpperCase(),
                        fechaAdquisicion: fechaAdq, fecha_adquisicion: fechaAdq,
                        valorAdquisicion: valor, valor_adquisicion: valor,
                        ivaSoportado: parseNumber(getRowValue(row, m, 'ivaSoportado'), 0), iva_soportado: parseNumber(getRowValue(row, m, 'ivaSoportado'), 0),
                        valorResidual: valorRes, valor_residual: valorRes,
                        porcentajeAnual: pctAnual, porcentaje_anual: pctAnual,
                        activo: activoRaw === '' ? true : parseBool(activoRaw),
                        notas: getRowValue(row, m, 'notas') || '',
                        sucursalId, sucursal_id: sucursalId,
                        synced: false, syncedAt: 0, ultima_modificacion: backupTs, deleted: 0, origen_migracion: ds.fileName
                    });
                }
            }

            const clientes = [...clientRecords.values()];
            if (!clientes.length && !facturas.length) warnings.push('No se encontraron clientes ni facturas con datos válidos en los CSV.');
            if (!datasets.some(d => d.kind === 'invoices')) warnings.push('No se detectó ningún CSV de facturación; solo se migrarán clientes.');
            if (!datasets.some(d => d.kind === 'clients')) warnings.push('No se detectó CSV de clientes; los clientes de las facturas se crearán a partir de los datos de facturación.');

            const sucursal = await this._activeBranchObject(sucursalId, activeBranch.nombre);
            const clientesFinal = clientes.map(c => this._cleanClientForExport(c));
            const data = {
                sucursales: [sucursal],
                clientes: clientesFinal,
                reparaciones,
                reparacionItems,
                facturas,
                facturaItems,
                eventosFacturacion: [],
                gastos,
                ingresos,
                stockItems,
                stockMovements,
                stockReservations: [],
                proveedores,
                recordatorios,
                usuarios: [],
                citas,
                presupuestos,
                cajaSessions,
                cajaMovimientos,
                modelo130Payments: [],
                ivaCarryForwards: [],
                preferences: {},
                fotosEmbedded: {},
                logosEmbedded: {},
                reclamaciones,
                fixedAssets,
                fiscalClosings: [],
                originSucursalId: sucursalId,
                originSucursalNombre: sucursal.nombre || sucursalId,
                backupTimestamp: backupTs
            };
            const summary = {
                clientes: clientesFinal.length,
                facturas: facturas.length,
                proveedores: proveedores.length,
                reparaciones: reparaciones.length,
                stockItems: stockItems.length,
                stockMovements: stockMovements.length,
                gastos: gastos.length,
                ingresos: ingresos.length,
                citas: citas.length,
                recordatorios: recordatorios.length,
                presupuestos: presupuestos.length,
                cajaSessions: cajaSessions.length,
                cajaMovimientos: cajaMovimientos.length,
                reclamaciones: reclamaciones.length,
                fixedAssets: fixedAssets.length,
                lineas: facturaItems.length,
                sugerencias: datasets.map(d => ({ archivo: d.fileName, tipo: d.kind, filas: d.rows.length, columnas: d.headers.length, origen: d.source }))
            };
            return { data, summary, warnings };
        }

        _canonicalClientFromExisting(cur, info, sucursalId, backupTs) {
            const full = info.nombreCompleto || `${info.nombre || cur?.nombre || ''} ${info.apellidos || cur?.apellidos || cur?.apellido || ''}`.trim();
            const parts = splitName(full);
            const nombre = info.nombre || parts.nombre || cur?.nombre || '';
            const apellidos = info.apellidos || parts.apellidos || cur?.apellidos || cur?.apellido || '';
            return {
                id: cur && cur.id ? String(cur.id) : uid(),
                nombre,
                apellido: apellidos,
                apellidos,
                dni: normalizeDni(info.dni || cur?.dni || ''),
                direccion: String(info.direccion || cur?.direccion || '').trim(),
                tipoVia: String(info.tipoVia || cur?.tipoVia || cur?.tipo_via || '').trim(),
                tipo_via: String(info.tipoVia || cur?.tipoVia || cur?.tipo_via || '').trim(),
                cp: String(info.cp || cur?.cp || '').trim(),
                telefono: info.telefono ? normalizePhone(info.telefono) : (cur?.telefono || ''),
                email: info.email ? normalizeEmail(info.email) : (cur?.email || ''),
                notas: info.notas || cur?.notas || '',
                fechaRegistro: Number(cur?.fecha_creacion || cur?.fechaRegistro) || backupTs,
                fecha_creacion: Number(cur?.fecha_creacion || cur?.fechaRegistro) || backupTs,
                sucursalId,
                sucursal_id: sucursalId,
                synced: false,
                syncedAt: 0,
                ultima_modificacion: backupTs,
                deleted: 0
            };
        }

        _cleanClientForExport(c) {
            return {
                id: c.id,
                nombre: c.nombre || '',
                apellido: c.apellido || c.apellidos || '',
                apellidos: c.apellidos || c.apellido || '',
                dni: c.dni || '',
                direccion: c.direccion || '',
                tipoVia: c.tipoVia || c.tipo_via || '',
                tipo_via: c.tipoVia || c.tipo_via || '',
                cp: c.cp || '',
                telefono: c.telefono || '',
                email: c.email || '',
                notas: c.notas || '',
                fechaRegistro: Number(c.fechaRegistro || c.fecha_creacion) || Date.now(),
                fecha_creacion: Number(c.fecha_creacion || c.fechaRegistro) || Date.now(),
                sucursalId: c.sucursalId || c.sucursal_id || '',
                sucursal_id: c.sucursal_id || c.sucursalId || '',
                synced: false,
                syncedAt: 0,
                ultima_modificacion: Number(c.ultima_modificacion) || Date.now(),
                deleted: 0
            };
        }

        async _activeBranch() {
            try {
                let id = '';
                if (window.sucursalesUI && window.sucursalesUI.selectedSucursalId) id = window.sucursalesUI.selectedSucursalId;
                if (!id && window.db && db.getConfig) id = await db.getConfig('selected_sucursal_id') || '';
                if (!id && window.db && db.getConfig) id = await db.getConfig('sucursal_id') || '';
                if (!id || id === 'all' || id === 'default') {
                    if (window.db && db.getAllSucursales) {
                        const sucs = await db.getAllSucursales();
                        const s = (sucs || []).find(x => x.esCentral) || (sucs || [])[0];
                        if (s) return { id: s.id, nombre: s.nombre || s.id };
                    }
                    return { id: 'default', nombre: 'Sucursal Central' };
                }
                if (window.db && db.getAllSucursales) {
                    const sucs = await db.getAllSucursales();
                    const s = (sucs || []).find(x => String(x.id) === String(id));
                    return { id: String(id), nombre: (s && s.nombre) || String(id) };
                }
                return { id: String(id), nombre: String(id) };
            } catch (_) { return { id: 'default', nombre: 'Sucursal Central' }; }
        }

        async _activeBranchObject(id, nombre) {
            let s = null;
            try { if (window.db && db.getSucursal) s = await db.getSucursal(id); } catch (_) {}
            if (!s) {
                try {
                    if (window.db && db.getAllSucursales) {
                        const sucs = await db.getAllSucursales();
                        s = (sucs || []).find(x => String(x.id) === String(id)) || null;
                    }
                } catch (_) {}
            }
            s = s || {};
            return {
                id: String(id || s.id || 'default'),
                nombre: nombre || s.nombre || 'Sucursal Central',
                direccion: s.direccion || '',
                tipoVia: s.tipoVia || s.tipo_via || '',
                tipo_via: s.tipoVia || s.tipo_via || '',
                cp: s.cp || '',
                telefono: s.telefono || '',
                esCentral: !!s.esCentral,
                verifactuEnabled: !!(s.verifactuEnabled ?? s.verifactu_enabled),
                verifactu_enabled: !!(s.verifactuEnabled ?? s.verifactu_enabled),
                titular: s.titular || '',
                cif: s.cif || '',
                iae: s.iae || '',
                email: s.email || '',
                appLogoUri: s.appLogoUri || s.app_logo_uri || '',
                app_logo_uri: s.appLogoUri || s.app_logo_uri || '',
                invoiceLogoUri: s.invoiceLogoUri || s.invoice_logo_uri || '',
                invoice_logo_uri: s.invoiceLogoUri || s.invoice_logo_uri || '',
                synced: false, syncedAt: 0
            };
        }

        async buildAndDownload(datasets, options = {}) {
            const built = await this.buildBackup(datasets, options);
            const data = built.data;
            let json;
            if (window.BackupCrypto && typeof window.BackupCrypto.buildPortablePlainWrapper === 'function') {
                json = window.BackupCrypto.buildPortablePlainWrapper(data);
            } else {
                json = JSON.stringify({ data });
            }
            const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
            const fileName = `migracion_ia_${built.data.originSucursalId || options.branch?.id || 'sucursal'}_${stamp}.json`;
            if (window.backupManager && typeof window.backupManager.downloadFile === 'function') {
                window.backupManager.downloadFile(json, fileName, 'application/json');
            } else {
                const blob = new Blob([json], { type: 'application/json' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url; a.download = fileName;
                document.body.appendChild(a); a.click(); document.body.removeChild(a);
                setTimeout(() => URL.revokeObjectURL(url), 1000);
            }
            return { ...built, json, fileName };
        }
    }

    const api = new AiCsvConverter();
    if (typeof window !== 'undefined') window.AiCsvConverter = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
