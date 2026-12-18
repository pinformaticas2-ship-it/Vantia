// Pagos y cobros en efectivo con recibo firmado (03/12/2026). Los recibos en
// PDF siguen en español.
import { registrarEn } from '../../lib/i18n';

registrarEn({
  // Lista
  "Pagos y cobros en efectivo": "Cash payments and receipts", "Nuevo recibo en efectivo": "New cash receipt",
  "Sin pagos ni cobros en efectivo. Cada uno lleva su recibo firmado por la persona que recibe o entrega el dinero.":
    "No cash payments or receipts yet. Each one has a receipt signed by the person who receives or hands over the money.",
  "Pagado en efectivo": "Paid in cash", "Cobrado en efectivo": "Received in cash", "Nº": "No.", "Persona": "Person",
  "firmado en Wacom": "signed on Wacom", "Ver recibo firmado": "View signed receipt", "Anular recibo": "Cancel receipt",
  "¿Anular el recibo {n}?": "Cancel receipt {n}?",
  "El recibo queda anulado (no se borra, para no dejar huecos en la numeración) y se quita su apunte del libro si no se ha facturado.":
    "The receipt is marked as cancelled (not deleted, so numbering has no gaps) and its ledger entry is removed if it has not been invoiced.",
  "Recibo anulado": "Receipt cancelled", "No se pudo anular el recibo.": "Could not cancel the receipt.", "No se pudo abrir el recibo.": "Could not open the receipt.",
  // Formulario
  "Pago o cobro en efectivo": "Cash payment or receipt", "Pago@@efectivo": "Payment", "Cobro@@efectivo": "Receipt",
  "El despacho entrega el dinero": "The firm hands over the money", "El despacho recibe el dinero": "The firm receives the money",
  "A quién se paga *": "Paid to *", "A quién se cobra *": "Received from *",
  "Buscar procurador, colaborador, cliente…": "Search court agent, collaborator, client…", "sin DNI/NIE en la ficha": "no ID number on file",
  "del expediente": "on this case", "Nadie coincide con la búsqueda.": "No one matches the search.",
  "Otra persona (escribir sus datos)": "Someone else (type their details)", "Otra persona": "Someone else", "Nombre y apellidos": "Full name",
  "Los colaboradores, procuradores, trabajadores y proveedores se dan de alta en Directorio → Base de datos.": "Collaborators, court agents, staff and suppliers are added in Directory → Database.",
  "DNI / NIE *": "ID number (DNI/NIE) *", "La letra no cuadra con el número; revísalo.": "The check letter does not match the number; please check it.",
  "Ojo: en España no se puede pagar en efectivo 1.000 € o más cuando una de las partes actúa como empresario o profesional (Ley 7/2012, art. 7).":
    "Note: in Spain, cash payments of €1,000 or more are not allowed when either party acts as a business or professional (Law 7/2012, art. 7).",
  "Ej: derechos de procurador, honorarios de colaboración…": "E.g. court agent fees, collaboration fees…",
  "Ej: provisión de fondos, pago a cuenta…": "E.g. retainer, payment on account…",
  "Ej: Madrid": "E.g. Madrid", "la del momento de firmar": "the moment of signing",
  "Anotarlo en el libro de apuntes": "Record it in the case ledger", "como gasto del expediente": "as a case expense", "como provisión de fondos": "as a retainer",
  "Recibo@@efectivo": "Receipt", "Editar texto y variables": "Edit text and variables", "Ver el recibo": "View receipt", "Texto del recibo": "Receipt text",
  "Volver al texto de serie": "Restore default text", "Guardar para todo el despacho": "Save for the whole firm",
  "Lo que cambies aquí vale para este recibo. «Guardar para todo el despacho» lo deja como texto de todos los recibos de {tipo}.":
    "Changes here apply to this receipt. “Save for the whole firm” makes it the text for all {tipo} receipts.",
  "pago@@efectivo": "payment", "cobro@@efectivo": "receipt",
  "Texto de serie restaurado": "Default text restored", "Texto guardado para todos los recibos de {tipo} del despacho": "Text saved for all the firm's {tipo} receipts",
  "No se pudo guardar el texto del recibo.": "Could not save the receipt text.",
  "(se numera al firmar)": "(numbered on signing)", "Firma de {n}": "Signature of {n}", "la persona": "the person",
  "Antes de firmar falta: {f}.": "Before signing, missing: {f}.", "el DNI/NIE": "the ID number", "el importe": "the amount", "el concepto": "the description",
  "Para cambiar algún dato, borra la firma: lo firmado no puede cambiar.": "To change any detail, clear the signature: signed content cannot change.",
  "Guardar recibo firmado": "Save signed receipt", "Falta la firma.": "Signature missing.",
  "Recibo {n} firmado y guardado": "Receipt {n} signed and saved", "Recibo {n} firmado": "Receipt {n} signed",
  "No se pudo guardar el recibo.": "Could not save the receipt.", "No se pudieron cargar las personas.": "Could not load people.",
  "El PDF firmado está en los adjuntos del expediente.": "The signed PDF is in the case attachments.",
  "El PDF firmado está guardado en este apartado.": "The signed PDF is saved in this section.",
  "Se ha anotado en el libro de apuntes.": "It has been recorded in the ledger.", "Ver / imprimir recibo": "View / print receipt",
  "RECIBO DE PAGO EN EFECTIVO": "CASH PAYMENT RECEIPT", "RECIBO DE COBRO EN EFECTIVO": "CASH RECEIPT",
  // Panel de firma
  "{n} conectada: firme en la tableta": "{n} connected: sign on the pad", "Conectando con la tableta…": "Connecting to the signature pad…",
  "Firme en el recuadro con el dedo, lápiz o ratón": "Sign in the box with your finger, pen or mouse", "Conectar Wacom STU": "Connect Wacom STU",
  "Desconectar la tableta": "Disconnect the pad", "Borrar firma": "Clear signature", "Recuadro de firma": "Signature box", "Firma aquí": "Sign here",
  "Para firmar con la tableta Wacom STU usa Chrome o Edge en el ordenador.": "To sign on the Wacom STU pad, use Chrome or Edge on a computer.",
  "Se ha desconectado la tableta de firma.": "The signature pad has been disconnected.", "No se pudo conectar la tableta.": "Could not connect the pad.",
  "No se pudo abrir la tableta de firma. Cierra cualquier otro programa de Wacom que la esté usando y vuelve a intentarlo. ({e})":
    "Could not open the signature pad. Close any other Wacom software using it and try again. ({e})",
  // Wacom en el editor de PDF y en las firmas del expediente (16/12/2026)
  "Firma en la tableta Wacom, con el ratón o con el dedo. Después pulsa en el PDF donde quieras ponerla.":
    "Sign on the Wacom pad, with the mouse or with your finger. Then click on the PDF where you want to place it.",
  "Firmar aquí": "Sign here now", "Firmar aquí ahora (Wacom o pantalla)": "Sign here now (Wacom or screen)",
  "Firmar aquí ahora, en este equipo (con la Wacom o en la pantalla)": "Sign here now, on this computer (with the Wacom or on screen)",
  // Botones en la pantalla de la tableta (16/12/2026)
  "Firme y pulse Aceptar": "Sign and press Accept", "{n}: firme y pulse Aceptar": "{n}: sign and press Accept",
  "Los botones también están en la pantalla de la tableta.": "The buttons are also on the pad's screen.",
  "¿Se ve en negativo? Invertir": "Looks inverted? Invert",
  "Marca la casilla de abajo para confirmar que has leído el documento.": "Tick the box below to confirm you have read the document.",
  // Editor de PDF: varios firmantes y firmas ajustables (18/12/2026)
  "Firmante {n}": "Signer {n}", "Añadir firmante": "Add signer", "Firmar": "Sign",
  "Pulsa en el PDF para colocar esta firma": "Click on the PDF to place this signature",
  "Arrastra para cambiar el tamaño": "Drag to resize", "Más pequeña": "Smaller", "Más grande": "Larger", "Quitar esta firma": "Remove this signature",
  "Nombre de quien firma (opcional)": "Signer's name (optional)", "Nombre de quien firma": "Signer's name", "DNI/NIE (opcional)": "ID number (optional)",
  "Poner debajo de la firma el nombre, el DNI/NIE y la fecha": "Add the name, ID number and date below the signature",
  "Poner debajo de la firma el nombre, el DNI/NIE, la fecha y hora y los datos de la firma": "Add the name, ID number, date and time and the signing details below the signature",
  // Enviar a firmar a varias personas (18/12/2026)
  "Manda un documento a firmar a una o varias personas, cada una con su enlace. El firmado vuelve solo a los adjuntos.":
    "Send a document to one or more people to sign, each with their own link. The signed copy goes back to the attachments.",
  "Esperando su turno": "Waiting for their turn", "{a} de {b} firmados": "{a} of {b} signed", "en orden": "in order",
  "Anular el envío": "Cancel the request", "su correo sale cuando le toque": "their email goes out when it's their turn",
  "¿Anular el envío a todos los firmantes?": "Cancel the request for all signers?",
  "Los enlaces de todos dejarán de funcionar y las firmas ya hechas de este envío se descartan.": "Everyone's links will stop working and signatures already made for this request are discarded.",
  "Quiénes firman": "Who signs", "Añadir otro firmante": "Add another signer", "Quitar firmante": "Remove signer",
  "En orden": "In order", "A la vez": "At the same time",
  "Cada uno recibe el enlace cuando firme el anterior.": "Each person gets the link once the previous one has signed.",
  "Todos pueden firmar desde ya, en cualquier orden.": "Everyone can sign right away, in any order.",
  "Enviárselo por correo a quien tenga correo, desde la cuenta del despacho": "Email it to those with an email address, from the firm's account",
  "Preparar enlaces": "Prepare links", "correo enviado": "email sent",
  "Listo. Estos son los enlaces personales de cada firmante:": "Done. These are each signer's personal links:",
  "Firmarán en orden: a cada uno le llega cuando firme el anterior. ": "They will sign in order: each one receives it once the previous one has signed. ",
  "Caducan en 30 días. Cuando firmen todos, el PDF con todas las firmas aparecerá en Adjuntos y te llegará un aviso.":
    "They expire in 30 days. When everyone has signed, the PDF with all the signatures will appear in Attachments and you'll be notified.",
  "Firman, en este orden:": "Signing, in this order:", "Firman este documento:": "Signing this document:", "tú": "you",
  "firmado": "signed", "pendiente": "pending",
  "Ya han firmado todos: el despacho tiene el documento completo.": "Everyone has signed: the firm has the complete document.",
  "Han firmado {a} de {b}. Cuando firmen todos, el despacho tendrá el documento completo.": "{a} of {b} have signed. When everyone has signed, the firm will have the complete document.",
  "Todavía no te toca firmar: antes tiene que firmar {n}. Puedes leer el documento; vuelve a este enlace cuando te avisen.":
    "It's not your turn to sign yet: {n} has to sign first. You can read the document; come back to this link when you're notified.",
  // Aceptar la declaración desde la tableta (18/12/2026)
  "He leído el documento y lo firmo": "I have read the document and I sign it",
  "Firma en la tableta y luego pulsa Aceptar.": "Sign on the pad and then press Accept.",
});
