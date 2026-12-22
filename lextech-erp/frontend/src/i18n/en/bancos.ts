// Movimientos bancarios (09/12/2026): Tesorería → Cuentas bancarias.
import { registrarEn } from '../../lib/i18n';

registrarEn({
  "Saldos y movimientos de las cuentas del despacho: importa el extracto del banco y asigna cada movimiento a su expediente o factura.":
    "Balances and transactions of the firm's accounts: import the bank statement and assign each transaction to its case or invoice.",
  "Movimientos bancarios": "Bank transactions", "Todas las cuentas": "All accounts", "saldo a {f}": "balance at {f}",
  "{n} por revisar": "{n} to review", "Por revisar": "To review", "Revisados": "Reviewed", "Ignorados": "Ignored", "Ignorar": "Ignore",
  "Importaciones": "Imports", "Importar extracto": "Import statement", "Importar extracto bancario": "Import bank statement",
  "Todavía no hay cuentas ni movimientos": "No accounts or transactions yet",
  "Descarga los movimientos desde la banca online en formato Norma 43 (también llamado Cuaderno 43 o AEB43) o en Excel, e impórtalos aquí. Con Norma 43 la cuenta se crea sola.":
    "Download your transactions from online banking in Norma 43 format (also called Cuaderno 43 or AEB43) or Excel, and import them here. With Norma 43 the account is created automatically.",
  "Buscar concepto, importe, notas…": "Search description, amount, notes…", "{n} movimientos": "{n} transactions",
  "Asignado a": "Assigned to", "Asignar a": "Assign to", "(sin concepto)": "(no description)",
  "No queda nada por revisar con estos filtros.": "Nothing left to review with these filters.",
  "No hay movimientos con estos filtros.": "No transactions match these filters.",
  "No se pudieron cargar los movimientos.": "Could not load transactions.",
  "Gestionar movimiento": "Manage transaction", "valor": "value date", "Puede ser…": "Could be…",
  "Buscar expediente, cliente o factura…": "Search case, client or invoice…", "Buscar expediente o factura": "Search case or invoice",
  "Nada coincide.": "No matches.", "Expediente de la factura": "Invoice's case", "Quitar expediente": "Remove case", "Quitar factura": "Remove invoice",
  "Marcar la factura como cobrada": "Mark the invoice as paid", "Ojo: la factura es de {a} y el movimiento de {b}.": "Note: the invoice is {a} and the transaction is {b}.",
  "Anotarlo en el libro de apuntes del expediente": "Record it in the case ledger",
  "Ya está anotado en el libro de apuntes del expediente.": "Already recorded in the case ledger.",
  "Ej: Honorarios, Suministros…": "E.g. Fees, Utilities…", "Última gestión: {p}, {f}": "Last handled: {p}, {f}",
  "Volver a por revisar": "Back to review", "Borrar movimiento": "Delete transaction",
  "¿Borrar este movimiento?": "Delete this transaction?",
  "Solo desaparece de Dominica, no del banco. Si vuelves a importar el extracto, volverá a aparecer.":
    "It is only removed from Dominica, not from the bank. If you import the statement again, it will reappear.",
  "Movimiento guardado": "Transaction saved", "Movimiento guardado: {x}": "Transaction saved: {x}",
  "factura marcada como cobrada": "invoice marked as paid", "anotado en el expediente": "recorded in the case",
  "No se pudo guardar el movimiento.": "Could not save the transaction.", "No se pudo borrar el movimiento.": "Could not delete the transaction.",
  "mismo importe": "same amount", "nº en el concepto": "no. in description",
  "Elegir archivo del banco": "Choose the bank file",
  "Norma 43 / Cuaderno 43 / AEB43 (.n43, .txt, .aeb), Excel (.xlsx, .xls) o CSV": "Norma 43 / Cuaderno 43 / AEB43 (.n43, .txt, .aeb), Excel (.xlsx, .xls) or CSV",
  "Es un extracto Norma 43: la cuenta se reconoce sola (y se crea si no existe), con su saldo. Lo que ya estuviera importado no se repite.":
    "This is a Norma 43 statement: the account is recognised automatically (and created if needed) with its balance. Anything already imported is not duplicated.",
  "Crea antes la cuenta con el botón «Cuenta».": "First create the account with the “Account” button.",
  "Columnas del archivo": "File columns", "Importe (con signo)": "Amount (signed)", "Cargo / salida": "Debit / out", "Abono / entrada": "Credit / in", "Fecha valor": "Value date",
  "Usa «Importe» si el banco da una sola columna con signo, o «Cargo» y «Abono» si las separa.":
    "Use “Amount” if the bank gives one signed column, or “Debit” and “Credit” if it splits them.",
  "Indica al menos la columna de fecha y la de importe (o cargo/abono).": "Set at least the date column and the amount (or debit/credit) column.",
  "{n} movimientos listos": "{n} transactions ready", "{n} filas sin fecha o importe se saltan": "{n} rows without date or amount are skipped",
  "Importar {n} movimientos": "Import {n} transactions", "No se pudo importar el extracto.": "Could not import the statement.",
  "No se pudo leer el archivo: {e}": "Could not read the file: {e}",
  "{n} movimientos nuevos": "{n} new transactions", "{n} ya estaban y no se repiten": "{n} were already there and are not duplicated",
  "cuenta nueva creada": "new account created", "{n} nuevos": "{n} new", "Ver movimientos": "View transactions",
  "Con el IBAN, los extractos Norma 43 de esta cuenta se reconocen solos.": "With the IBAN, this account's Norma 43 statements are recognised automatically.",
  "No se pudo crear la cuenta.": "Could not create the account.",
  "Importaciones de extractos": "Statement imports", "Todavía no se ha importado ningún extracto.": "No statements imported yet.",
  "Extracto": "Statement", "{n} siguen": "{n} remain", "¿Deshacer esta importación?": "Undo this import?",
  "Se quitan sus movimientos que sigan sin gestionar. Los que ya estén asignados o revisados se quedan.":
    "Its unhandled transactions are removed. Those already assigned or reviewed are kept.",
  "No se pudo deshacer la importación.": "Could not undo the import.", "{n} movimientos quitados": "{n} transactions removed",
  "{n} se conservan por estar gestionados": "{n} kept because they were handled",
});
