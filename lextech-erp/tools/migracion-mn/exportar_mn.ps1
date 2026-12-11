# Exportador MN Program -> paquete de migración de Vantia (formato vantia-migracion v1)
# Lee la copia restaurada de MN en el SQL Server local (solo lectura) y la carpeta de
# documentos; escribe manifest.json + archivos en un .zip. No toca Vantia.
# Uso (ejemplo):
#   .\exportar_mn.ps1 -Cliente 1234 -ExpNum 28 -ExpAnio 2024 -ProcuradorMN 1 `
#     -Docs 'C:\ruta\a\la\carpeta\del\cliente' -DominiosDespacho 'midespacho.es' -Salida 'C:\temp\paquete.zip'
# Después: Vantia > POST /api/migracion/importar?simular=1 (y sin simular), solo administradores.
param(
  [string]$Base = 'mn_advAboUsu2',
  [string]$Com = 'mn_advAboCom',
  [int]$UsuarioMN = 2,
  [Parameter(Mandatory = $true)][int]$Cliente,
  [Parameter(Mandatory = $true)][int]$ExpNum,
  [Parameter(Mandatory = $true)][int]$ExpAnio,
  [Parameter(Mandatory = $true)][string]$Docs,
  [Parameter(Mandatory = $true)][int]$ProcuradorMN,
  [Parameter(Mandatory = $true)][string]$Salida,
  [string[]]$DominiosDespacho = @()
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.IO.Compression.FileSystem

$cn = New-Object System.Data.SqlClient.SqlConnection "Server=localhost;Database=master;Integrated Security=True;TrustServerCertificate=True"
$cn.Open()
function Q([string]$sql) {
  $cmd = $cn.CreateCommand(); $cmd.CommandTimeout = 600; $cmd.CommandText = $sql
  $da = New-Object System.Data.SqlClient.SqlDataAdapter $cmd; $t = New-Object System.Data.DataTable; [void]$da.Fill($t); ,$t
}
$tz = [TimeZoneInfo]::FindSystemTimeZoneById('Romance Standard Time')
function V($v) { if ($v -is [DBNull] -or $null -eq $v) { return $null }; return $v }
function S($v) { $v = V $v; if ($null -eq $v) { return $null }; $s = "$v".Trim(); if ($s -eq '') { return $null }; return $s }
function N($v) { $v = V $v; if ($null -eq $v) { return [decimal]0 }; return [decimal]$v }
function E($v) { return (N $v).ToString('0.##', [Globalization.CultureInfo]::GetCultureInfo('es-ES')) }
function D($v) { $v = V $v; if ($null -eq $v) { return $null }; return ([datetime]$v).ToString('yyyy-MM-dd') }
function TS($v) {  # fecha y hora de MN (hora de Madrid) -> ISO con su desfase
  $v = V $v; if ($null -eq $v) { return $null }
  $d = [datetime]$v; $off = $tz.GetUtcOffset($d)
  $sig = if ($off -lt [TimeSpan]::Zero) { '-' } else { '+' }
  return $d.ToString('yyyy-MM-ddTHH:mm:ss') + $sig + $off.ToString('hh\:mm')
}
$rtb = New-Object System.Windows.Forms.RichTextBox
function RtfTexto($v) {
  $s = S $v; if ($null -eq $s) { return $null }
  if ($s.StartsWith('{\rtf')) { try { $rtb.Rtf = $s; $s = $rtb.Text } catch { } }
  $s = $s.Trim(); if ($s -eq '') { return $null }; return $s
}
# Fila completa (solo columnas con valor) para el rastro de origen
function Fila($row, [string[]]$sin = @()) {
  $h = [ordered]@{}
  foreach ($col in $row.Table.Columns) {
    if ($sin -contains $col.ColumnName) { continue }
    $v = V $row[$col.ColumnName]; if ($null -eq $v) { continue }
    if ($v -is [datetime]) { $v = $v.ToString('yyyy-MM-ddTHH:mm:ss') }
    elseif ($v -is [byte[]]) { continue }
    $s = "$v"; if ($s.Trim() -eq '') { continue }
    $h[$col.ColumnName] = if ($v -is [bool] -or $v -is [int] -or $v -is [int16] -or $v -is [decimal] -or $v -is [double]) { $v } else { $s }
  }
  return $h
}
function Titulo([string]$s) {  # «MARÍA GARCÍA LÓPEZ» -> «María García López»
  if (-not $s) { return $s }
  $ti = (Get-Culture).TextInfo
  return (($s.Trim() -split '\s+') | ForEach-Object { if ($_ -match '^(de|del|la|las|los|y)$') { $_.ToLower() } else { $ti.ToTitleCase($_.ToLower()) } }) -join ' '
}
function PartirNombre([string]$full) {
  $p = @((Titulo $full) -split ' ')
  if ($p.Count -ge 3) { return @(($p[0..($p.Count - 3)] -join ' '), ($p[($p.Count - 2)..($p.Count - 1)] -join ' ')) }
  if ($p.Count -eq 2) { return @($p[0], $p[1]) }
  return @($p[0], $null)
}
$origenProg = [ordered]@{ programa = 'MN Program'; base = $Base.Replace('mn_', ''); exportado_el = (Get-Date).ToString('yyyy-MM-ddTHH:mm:ss') }
$avisos = New-Object System.Collections.ArrayList

# Autores de MN (subusuarios)
$autores = @{}
foreach ($r in (Q "USE $Base; SELECT icodsubusu, nombre FROM dbo.subusu").Rows) { $autores[[int]$r.icodsubusu] = Titulo (S $r.nombre) }
function Autor($cod) { $cod = V $cod; if ($null -eq $cod -or [int]$cod -eq 0) { return $null }; if ($autores.ContainsKey([int]$cod)) { return $autores[[int]$cod] }; return "usuario MN $cod" }

# ── Expediente ─────────────────────────────────────────────────────────
$e = (Q "USE $Base; SELECT * FROM dbo.expedien WHERE inumexp=$ExpNum AND iyear=$ExpAnio").Rows[0]
if (-not $e) { throw "No existe el expediente $ExpNum/$ExpAnio en $Base" }
$refExp = "exp:$ExpAnio/$ExpNum"

# Clientes del expediente: titular + los de exclipro
$codsCli = New-Object System.Collections.ArrayList
[void]$codsCli.Add([int]$e.codcliente)
foreach ($r in (Q "USE $Base; SELECT icodcli FROM dbo.exclipro WHERE inumexp=$ExpNum AND iyear=$ExpAnio ORDER BY linea").Rows) { if (-not $codsCli.Contains([int]$r.icodcli)) { [void]$codsCli.Add([int]$r.icodcli) } }

$clientes = New-Object System.Collections.ArrayList
foreach ($cod in $codsCli) {
  $c = (Q "USE $Base; SELECT * FROM dbo.clientes WHERE icodcli=$cod").Rows[0]
  $x = (Q "USE $Base; SELECT * FROM dbo.clientesext WHERE icodcli=$cod").Rows[0]
  $nom = PartirNombre (S $c.snombrecli)
  $sexo = if ($x) { S $x.mascotasexo } else { $null }
  $lopd = if ($x -and (V $x.estadoLOPD) -eq 1) { 'Firmado' } else { 'Pendiente' }
  $datos = [ordered]@{
    first_name = $nom[0]; last_name = $nom[1]; nif_cif = (S $c.snifcli); document_type = 'DNI'
    email = (S $c.email); phone_mobile = (S $c.smovilcli); phone_1 = (S $c.stelefonocli); phone_2 = (S $c.telefono2)
    address_street = (S $c.sdomiciliocli); address_cp = (S $c.scodpostalcli); address_town = (S $c.spoblacioncli)
    address_province = (S $c.sprovinciacli); address_country = $(if (S $c.sNombrePais) { S $c.sNombrePais } else { 'España' })
    birth_date = (D $c.fechanacimiento); nationality = (S $c.Nacionalidad)
    legal_nature = $(if ((S $c.NaturJuridica) -match 'F[ií]sica') { 'Física' } elseif (S $c.NaturJuridica) { 'Jurídica' } else { $null })
    gender = $(if ($sexo -eq 'Mujer') { 'F' } elseif ($sexo -eq 'Hombre') { 'M' } else { $null })
    date_alta = (D $c.fechaalta); lopd = $lopd; iban = (S $c.IBAN)
  }
  # Lo que no tiene campo en Vantia -> nota de la ficha
  $lineas = New-Object System.Collections.ArrayList
  [void]$lineas.Add("Ficha migrada desde MN Program (base $($Base.Replace('mn_','')), cliente nº $cod, código $(S $c.codigo)).")
  if (V $c.fechaalta) { [void]$lineas.Add("Alta en MN: $(([datetime]$c.fechaalta).ToString('dd/MM/yyyy'))$(if ($x -and (V $x.creadoEl)) { ' a las ' + ([datetime]$x.creadoEl).ToString('HH:mm') })") }
  if (S $c.cuencont) { [void]$lineas.Add("Cuenta contable en MN: $(S $c.cuencont)") }
  if ($x) { [void]$lineas.Add("LOPD en MN: estado $(V $x.estadoLOPD)") }
  foreach ($p in (Q "USE $Base; SELECT v.idcampo, v.valor, e.* FROM dbo.cliValoresPerfil v LEFT JOIN dbo.etiquetasPerfil e ON e.id = v.idcampo WHERE v.icodcli=$cod").Rows) {
    [void]$lineas.Add("Perfil MN (campo $($p.idcampo)): $(S $p.valor)")
  }
  if ((V $c.fsaldofinal) -ne $null -and (N $c.fsaldofinal) -ne 0) { [void]$lineas.Add("Saldo final de la cuenta del cliente en MN: $((N $c.fsaldofinal)) €") }
  $notas = New-Object System.Collections.ArrayList
  [void]$notas.Add([ordered]@{ texto = ($lineas -join "`n"); fecha = $null; origen = [ordered]@{ tabla = 'clientes'; clave = "icodcli=$cod" } })
  foreach ($s in (Q "USE $Base; SELECT * FROM dbo.segcli WHERE icodcli=$cod AND sactuacion NOT LIKE 'Correo %' ORDER BY dfechaact, linea").Rows) {
    $t = (S $s.sactuacion); $n = RtfTexto $s.notas
    [void]$notas.Add([ordered]@{ texto = "Seguimiento en MN ($(([datetime]$s.dfechaact).ToString('dd/MM/yyyy'))): $t$(if ($n) { "`n$n" })"; fecha = (TS $s.dfechaact); origen = [ordered]@{ tabla = 'segcli'; clave = "icodcli=$cod;dfechaact=$(D $s.dfechaact);linea=$($s.linea)"; datos = (Fila $s) } })
  }
  $orig = [ordered]@{ tabla = 'clientes'; clave = "icodcli=$cod"; datos = [ordered]@{ clientes = (Fila $c); clientesext = $(if ($x) { Fila $x } else { $null }) } }
  [void]$clientes.Add([ordered]@{ ref = "cli:$cod"; datos = $datos; notas = $notas; origen = $orig })
}

# ── Procurador y abogada ───────────────────────────────────────────────
$profesionales = New-Object System.Collections.ArrayList
$pr = (Q "USE $Base; SELECT * FROM dbo.procurad WHERE icodpro=$ProcuradorMN").Rows[0]
$nomP = PartirNombre (S $pr.snombrepro)
[void]$profesionales.Add([ordered]@{ ref = "pro:$ProcuradorMN"; datos = [ordered]@{
  tipo = 'PROCURADOR'; first_name = $nomP[0]; last_name = $nomP[1]; num_colegiado = (S $pr.numcolegiado); email = (S $pr.email)
  phone_1 = (S $pr.stelefonopro); mobile = (S $pr.smovilpro); address_street = (S $pr.sdomiciliopro); address_cp = (S $pr.scodpostalpro)
  address_town = (S $pr.spoblacionpro); address_province = (S $pr.sprovinciapro); nif_cif = (S $pr.snifpro)
  extra = [ordered]@{ mn_codigo = $ProcuradorMN } }; origen = [ordered]@{ tabla = 'procurad'; clave = "icodpro=$ProcuradorMN"; datos = (Fila $pr) } })

$abo = (Q "USE $Base; SELECT a.* FROM dbo.exabopro x JOIN dbo.abogados a ON a.icodabo = x.icodabo WHERE x.inumexp=$ExpNum AND x.iyear=$ExpAnio ORDER BY x.linea").Rows
$juz = (Q "USE $Base; SELECT * FROM dbo.juzgado WHERE codjuzga=$(V $e.codjuzga)").Rows[0]
$pro = (Q "USE $Base; SELECT * FROM dbo.procedi WHERE codproce=$(V $e.codproce)").Rows[0]
$ej = (Q "USE $Base; SELECT * FROM dbo.expjuzga WHERE numexp=$ExpNum AND iyear=$ExpAnio").Rows
$epro = (Q "USE $Base; SELECT x.*, p.snombrepro FROM dbo.expropro x LEFT JOIN dbo.procurad p ON p.icodpro = x.icodpro WHERE x.inumexp=$ExpNum AND x.iyear=$ExpAnio ORDER BY x.linea").Rows
$comi = (Q "USE $Base; SELECT c.*, cl.snombrecli FROM dbo.comision c LEFT JOIN dbo.clientes cl ON cl.icodcli = c.icodcli WHERE c.inumexp=$ExpNum AND c.iyear=$ExpAnio").Rows
$comt = (Q "USE $Base; SELECT c.*, cl.snombrecli FROM dbo.comisionista c LEFT JOIN dbo.clientes cl ON cl.icodcli = c.icodcli WHERE c.inumexp=$ExpNum AND c.iyear=$ExpAnio").Rows

$obs = New-Object System.Collections.ArrayList
[void]$obs.Add("── Datos de MN Program ──")
[void]$obs.Add("Expediente MN nº $ExpNum/$ExpAnio (base $($Base.Replace('mn_',''))), alta en MN el $(([datetime]$e.dfechaalta).ToString('dd/MM/yyyy'))$(if (V $e.created_on) { ' a las ' + ([datetime]$e.created_on).ToString('HH:mm') }).")
foreach ($j in $ej) { [void]$obs.Add("Juzgado (MN): posición $(S $j.posicion) · fase $(S $j.faseproc) · autos $(S $j.numasunto) · NIG $(S $j.NIG)$(if ($j.principal) { ' · principal' })") }
if ($juz) { [void]$obs.Add("Juzgado: $(S $juz.juzgado) · $(S $juz.direccion), $(S $juz.codpostal) $(S $juz.poblacionjuz) ($(S $juz.provincia)) · tel. $(S $juz.telefono)$(if (S $juz.telefono2) { ' / ' + (S $juz.telefono2) }) · fax $(S $juz.fax) · $(S $juz.email) · LexNET $(S $juz.idLexnet)") }
if ($pro) { [void]$obs.Add("Procedimiento: $(S $pro.procedimiento) · LexNET $(S $pro.idLexnet) «$(S $pro.descripcionLexnet)»") }
foreach ($p in $epro) {
  if ($null -eq (V $p.snombrepro)) { [void]$obs.Add("Procurador asignado en MN (línea $($p.linea)): código $($p.icodpro) — esa ficha ya no existe en MN.") }
  else { [void]$obs.Add("Procurador asignado en MN (línea $($p.linea)): $(Titulo (S $p.snombrepro)) (código $($p.icodpro))") }
}
foreach ($a in $abo) { [void]$obs.Add("Abogada/o en MN: $(Titulo (S $a.snombreabo))$(if (S $a.email) { ' · ' + (S $a.email) })") }
foreach ($m in $comi) { [void]$obs.Add("Comisión (MN): $(Titulo (S $m.snombrecli)) · $(S $m.tipocomision) · base $((E $m.baseimponible)) € · IVA $((E $m.totaliva)) € ($((E $m.poriva)) %) · IRPF $((E $m.totalirpf)) € ($((E $m.porirpf)) %) · fecha $(D $m.fecha)") }
foreach ($m in $comt) { [void]$obs.Add("Comisionista (MN): $(Titulo (S $m.snombrecli)) · $(S $m.tipocomision) · importe $((E $m.importe)) €") }
if (S $e.faseproc) { [void]$obs.Add("Fase procesal (MN): $(S $e.faseproc)") }
if ((V $e.tiempo) -ne $null -and [int]$e.tiempo -ne 0) { [void]$obs.Add("Tiempo acumulado en MN: $($e.tiempo) (unidad interna de MN)") }
$notasExp = RtfTexto $e.notas; if ($notasExp) { [void]$obs.Add("Notas del expediente en MN:`n$notasExp") }
[void]$obs.Add("Cuentas contables MN: honorarios $(S $e.ctaventas) · IVA $(S $e.ctaiva) · suplidos $(S $e.ctasuplidos) · provisiones $(S $e.ctaprovgast) · cobro $(S $e.ctaCobroExp)")

$vinculados = New-Object System.Collections.ArrayList
foreach ($cod in $codsCli) { if ($cod -ne [int]$e.codcliente) { [void]$vinculados.Add([ordered]@{ cliente_ref = "cli:$cod"; rol = 'Interviniente'; origen = [ordered]@{ tabla = 'exclipro'; clave = "inumexp=$ExpNum;iyear=$ExpAnio;icodcli=$cod"; datos = (Fila (Q "USE $Base; SELECT * FROM dbo.exclipro WHERE inumexp=$ExpNum AND iyear=$ExpAnio AND icodcli=$cod").Rows[0]) } }) } }

$estadoMN = (S $e.estado)
$expediente = [ordered]@{
  ref = $refExp; cliente_ref = "cli:$([int]$e.codcliente)"; procurador_ref = "pro:$ProcuradorMN"; vinculados = $vinculados
  datos = [ordered]@{
    ref_propia = "MN $ExpNum/$ExpAnio"; descripcion = (S $e.descripcion); tipo = 'judicial'
    juzgado = $(if ($juz) { (S $juz.juzgado) -replace '\s+', ' ' } else { $null }); tipo_proc = $(if ($pro) { S $pro.procedimiento } else { $null })
    num_autos = (S $e.snumasunto); nig = (S $e.NIG)
    estado = $(switch -regex ($estadoMN) { '^Abierto' { 'abierto' } '^Cerrado' { 'cerrado' } '^Archivado' { 'archivado' } '^Suspendido' { 'suspendido' } default { 'abierto' } })
    etapa = (Titulo (S $e.etapaexpedien)); fecha_inicio = (D $e.dfechaalta); fecha_cierre = (D $e.dfechacierre)
    abogado_propio = $(if ($abo.Count) { Titulo (S $abo[0].snombreabo) } else { $null })
    observaciones = ($obs -join "`n")
  }
  origen = [ordered]@{ tabla = 'expedien'; clave = "inumexp=$ExpNum;iyear=$ExpAnio"; datos = [ordered]@{ expedien = (Fila $e); expjuzga = @($ej | ForEach-Object { Fila $_ }); juzgado = $(if ($juz) { Fila $juz }); procedi = $(if ($pro) { Fila $pro }); comision = @($comi | ForEach-Object { Fila $_ }); comisionista = @($comt | ForEach-Object { Fila $_ }); expropro = @($epro | ForEach-Object { Fila $_ }) } }
}
# Fase/etapa en mayúsculas de MN -> «Demanda presentada»
if ($expediente.datos.etapa) { $expediente.datos.etapa = $expediente.datos.etapa.Substring(0,1).ToUpper() + $expediente.datos.etapa.Substring(1).ToLower() }

# ── Archivos ───────────────────────────────────────────────────────────
$archivos = New-Object System.Collections.ArrayList
$porRuta = @{}      # ruta relativa (minúsculas) -> ref de archivo
$entradasZip = @{}  # ruta en el zip -> ruta en disco
$n = 0
function RutaLocal([string]$imagen) {  # «Nombre Cliente\Exp202428\X.pdf» -> relativa a $Docs
  $p = $imagen -replace '/', '\'
  $i = $p.IndexOf('\'); if ($i -ge 0) { $p = $p.Substring($i + 1) }
  return $p
}
function AddArchivo([string]$rel, [string]$dueno, $fechaMN, [string]$tipoAdj, $origen) {
  $key = $rel.ToLower()
  if ($porRuta.ContainsKey("$dueno|$key")) { return $porRuta["$dueno|$key"] }
  $abs = Join-Path $Docs $rel
  if (-not (Test-Path -LiteralPath $abs)) { [void]$avisos.Add("No está en la carpeta: $rel"); return $null }
  $script:n++
  $fi = Get-Item -LiteralPath $abs
  $zipPath = "archivos/{0:D3}{1}" -f $script:n, $fi.Extension.ToLower()
  $entradasZip[$zipPath] = $abs
  # fecha: la de MN; la hora, la del archivo si es el mismo día
  $f = $fi.LastWriteTime
  if ($fechaMN) { $dm = [datetime]$fechaMN; if ($dm.Date -ne $f.Date) { $f = $dm.Date.AddHours(12) } }
  $ref = "arc:$($script:n)"
  $o = [ordered]@{ ref = $ref; ruta = $zipPath; nombre = $fi.Name; fecha = (TS $f); tipo_adjunto = $tipoAdj; origen = $origen }
  if ($dueno -like 'exp:*') { $o.expediente_ref = $dueno } else { $o.cliente_ref = $dueno }
  [void]$archivos.Add($o)
  $porRuta["$dueno|$key"] = $ref
  return $ref
}
$carpetas = @{}; foreach ($r in (Q "USE $Base; SELECT idcarpeta, nombre FROM dbo.carpetasDoc WHERE inumexp=$ExpNum AND iyear=$ExpAnio").Rows) { $carpetas["$($r.idcarpeta)"] = S $r.nombre }
foreach ($r in (Q "USE $Base; SELECT * FROM dbo.Expadjun WHERE INumExp=$ExpNum AND IYear=$ExpAnio ORDER BY Fecha, Linea").Rows) {
  $rel = RutaLocal (S $r.Imagen)
  $tipo = if ((S $r.idcarpeta) -and $carpetas.ContainsKey("$(S $r.idcarpeta)") -and $carpetas["$(S $r.idcarpeta)"] -ne 'Todos') { $carpetas["$(S $r.idcarpeta)"] } else { 'Sin clasificar' }
  [void](AddArchivo $rel $refExp $r.Fecha $tipo ([ordered]@{ tabla = 'Expadjun'; clave = "INumExp=$ExpNum;IYear=$ExpAnio;Fecha=$(D $r.Fecha);Linea=$($r.Linea)"; datos = (Fila $r) }))
}
$docDeActu = @{}  # "fecha|linea" -> nombres de documento
foreach ($r in (Q "USE $Base; SELECT * FROM dbo.expimage WHERE inumexp=$ExpNum AND iyear=$ExpAnio ORDER BY dfechaactuacion, lineaactu, linea").Rows) {
  $rel = RutaLocal (S $r.imagen)
  $ref = AddArchivo $rel $refExp $r.dfechaactuacion 'Sin clasificar' ([ordered]@{ tabla = 'expimage'; clave = "inumexp=$ExpNum;iyear=$ExpAnio;dfechaactuacion=$(D $r.dfechaactuacion);lineaactu=$($r.lineaactu);linea=$($r.linea)"; datos = (Fila $r) })
  $k = "$(D $r.dfechaactuacion)|$($r.lineaactu)"
  if (-not $docDeActu.ContainsKey($k)) { $docDeActu[$k] = New-Object System.Collections.ArrayList }
  [void]$docDeActu[$k].Add([IO.Path]::GetFileName($rel))
}
$refCli = "cli:$([int]$e.codcliente)"
foreach ($r in (Q "USE $Base; SELECT * FROM dbo.cliadjun WHERE icodcli IN ($($codsCli -join ',')) ORDER BY fecha, linea").Rows) {
  $rel = RutaLocal (S $r.imagen)
  [void](AddArchivo $rel "cli:$($r.icodcli)" $r.fecha 'Sin clasificar' ([ordered]@{ tabla = 'cliadjun'; clave = "icodcli=$($r.icodcli);fecha=$(D $r.fecha);linea=$($r.linea)"; datos = (Fila $r) }))
}
# Lo que hay en la carpeta y MN no tiene registrado -> a la ficha del cliente titular (se avisa)
foreach ($fi in (Get-ChildItem -LiteralPath $Docs -Recurse -File)) {
  $rel = $fi.FullName.Substring($Docs.Length).TrimStart('\')
  $ya = $porRuta.Keys | Where-Object { $_.EndsWith('|' + $rel.ToLower()) }
  if (-not $ya) {
    [void](AddArchivo $rel $refCli $null 'Sin clasificar' ([ordered]@{ tabla = 'carpeta'; clave = $rel; datos = [ordered]@{ nota = 'Archivo de la carpeta de documentos sin registro en MN' } }))
    [void]$avisos.Add("Sin registro en MN, va a la ficha del cliente: $rel")
  }
}

# ── Correos (base común) ───────────────────────────────────────────────
$correos = New-Object System.Collections.ArrayList
$segConCorreo = @{}
function NombreArchivoExiste([string]$nombre, [datetime]$fechaCorreo) {
  # Adjunto del correo -> archivo del paquete con el mismo nombre (si hay varios, el de fecha más cercana)
  $cands = $archivos | Where-Object { $_.nombre -ieq $nombre }
  if (-not $cands) { return $null }
  return ($cands | Sort-Object { [math]::Abs(([datetimeoffset]::Parse($_.fecha).DateTime - $fechaCorreo).TotalDays) } | Select-Object -First 1).ref
}
function AddCorreo($m, [string]$expRef, [string]$cliRef, $seg, $asoc) {
  $adj = New-Object System.Collections.ArrayList
  $ocultos = 0
  foreach ($a in (Q "USE $Com; SELECT * FROM dbo.adjuntos WHERE Id=$($m.id) ORDER BY Linea").Rows) {
    if ($a.oculto) { $ocultos++; continue }
    $nombre = [IO.Path]::GetFileName((S $a.Descripcion))
    $ref = NombreArchivoExiste $nombre ([datetime]$m.fecha)
    if ($ref) { [void]$adj.Add([ordered]@{ nombre = $nombre; archivo_ref = $ref }) }
    else { [void]$adj.Add([ordered]@{ nombre = $nombre; archivo_ref = $null; nota = 'El archivo no venía en la copia de MN.' }) }
  }
  $de = S $m.remitente
  $dir = $null
  if ($seg) { $dir = if ((S $seg.tipo) -eq 'Correo enviado') { 'enviado' } elseif ((S $seg.tipo) -eq 'Correo recibido') { 'recibido' } }
  if (-not $dir) { $dir = 'recibido'; foreach ($dom in $DominiosDespacho) { if ($de -match [regex]::Escape("@$dom")) { $dir = 'enviado' } } }
  $html = [bool](V $m.html)
  $cuerpo = S $m.texto
  $o = [ordered]@{
    direccion = $dir; de = $de; para = (S $m.destinatario); cc = (S $m.cc); cco = (S $m.cco); asunto = (S $m.asunto); fecha = (TS $m.fecha)
    cuerpo_html = $(if ($html) { $cuerpo } else { $null }); cuerpo_texto = $(if (-not $html) { $cuerpo } else { $null }); message_id = (S $m.mensajeid)
    adjuntos = $adj
    origen = [ordered]@{ tabla = 'mail'; clave = "advAboCom.mail.id=$($m.id)"; datos = [ordered]@{ mail = (Fila $m @('texto')); imagenes_incrustadas_omitidas = $ocultos; mailasociacion = $(if ($asoc) { Fila $asoc }); segexp = $(if ($seg) { Fila $seg @('notas') }) } }
  }
  if ($expRef) { $o.expediente_ref = $expRef } else { $o.cliente_ref = $cliRef }
  [void]$correos.Add($o)
}
foreach ($a in (Q "USE $Com; SELECT a.* FROM dbo.mailasociacion a WHERE a.usuario=$UsuarioMN AND a.origen=1 AND a.dcto=$ExpNum AND a.ano=$ExpAnio").Rows) {
  $m = (Q "USE $Com; SELECT * FROM dbo.mail WHERE id=$($a.idmail)").Rows[0]
  $seg = $null
  if ((V $a.fechaseg) -ne $null) { $seg = (Q "USE $Base; SELECT * FROM dbo.segexp WHERE inumexp=$ExpNum AND iyear=$ExpAnio AND dfechaact='$(([datetime]$a.fechaseg).ToString('yyyyMMdd'))' AND linea=$($a.lineaseg)").Rows[0] }
  if ($seg) { $segConCorreo["$(D $seg.dfechaact)|$($seg.linea)"] = $true }
  AddCorreo $m $refExp $null $seg $a
}
foreach ($cod in $codsCli) {
  foreach ($a in (Q "USE $Com; SELECT a.* FROM dbo.mailasociacion a WHERE a.usuario=$UsuarioMN AND a.origen=5 AND a.dcto=$cod").Rows) {
    $m = (Q "USE $Com; SELECT * FROM dbo.mail WHERE id=$($a.idmail)").Rows[0]
    AddCorreo $m $null "cli:$cod" $null $a
  }
}

# ── Seguimiento del expediente -> actuaciones / tareas ─────────────────
$actuaciones = New-Object System.Collections.ArrayList
foreach ($s in (Q "USE $Base; SELECT * FROM dbo.segexp WHERE inumexp=$ExpNum AND iyear=$ExpAnio ORDER BY dfechaact, linea").Rows) {
  $k = "$(D $s.dfechaact)|$($s.linea)"
  $tipoMN = S $s.tipo
  if ($tipoMN -like 'Correo*' -and $segConCorreo.ContainsKey($k)) { continue }  # está como correo adjunto
  $hecha = [bool](V $s.realizada) -or [bool](V $s.acturealizada)
  $titulo = S $s.sactuacion
  $tipo = 'actuacion'
  if (-not $hecha) { $tipo = if ($titulo -match '^LLAMAR') { 'llamada' } elseif ($titulo -match 'PLAZO') { 'plazo_procesal' } else { 'otro' } }
  elseif ($tipoMN -eq 'Vencimiento') { $tipo = 'plazo_procesal' }
  if ($tipoMN -eq 'WhatsApp' -and $titulo -notmatch '^WhatsApp') { $titulo = "WhatsApp: $titulo" }
  $desc = New-Object System.Collections.ArrayList
  foreach ($campo in 'notas', 'notas2', 'notas3', 'notas4', 'notas5', 'notas6') { $t = RtfTexto $s.$campo; if ($t) { [void]$desc.Add($t) } }
  if ($docDeActu.ContainsKey($k)) { [void]$desc.Add("Documentos: " + ($docDeActu[$k] -join ', ')) }
  $notas = New-Object System.Collections.ArrayList
  [void]$notas.Add("MN: $tipoMN$(if (Autor $s.subusu) { ' · ' + (Autor $s.subusu) })$(if ((V $s.dfechaven) -ne $null) { ' · vence ' + (D $s.dfechaven) })")
  [void]$actuaciones.Add([ordered]@{
    expediente_ref = $refExp; titulo = $titulo; descripcion = $(if ($desc.Count) { $desc -join "`n`n" } else { $null })
    fecha = (D $s.dfechaact); estado = $(if ($hecha) { 'completada' } else { 'pendiente' }); tipo = $tipo
    importe = $(if ((V $s.importe) -ne $null -and (N $s.importe) -ne 0) { (N $s.importe) } else { $null })
    notas = ($notas -join "`n"); creado = $(if (V $s.created_on) { TS $s.created_on } else { TS $s.dfechaact })
    origen = [ordered]@{ tabla = 'segexp'; clave = "inumexp=$ExpNum;iyear=$ExpAnio;dfechaact=$(D $s.dfechaact);linea=$($s.linea)"; datos = (Fila $s) }
  })
}

# ── Cuenta del cliente -> factura + apuntes ────────────────────────────
$facturas = New-Object System.Collections.ArrayList
$apuntes = New-Object System.Collections.ArrayList
$cobros = @{}
foreach ($r in (Q "USE $Base; SELECT * FROM dbo.cuencli WHERE icodcli=$([int]$e.codcliente) AND stipo='COBRO'").Rows) { $cobros["$(V $r.inumfactura)"] = $r }
foreach ($f in (Q "USE $Base; SELECT * FROM dbo.facturas WHERE (origen='cli' AND inumexp=$([int]$e.codcliente)) OR (inumexprelacionado=$ExpNum AND iyearrelacionado=$ExpAnio) OR (inumexp=$ExpNum AND iyear=$ExpAnio)").Rows) {
  $lin = (Q "USE $Base; SELECT * FROM dbo.linefact WHERE yearfact=$($f.yearfact) AND inumfactura=$($f.inumfactura) AND serie='$(S $f.serie)' ORDER BY linea").Rows
  $num = "$($f.inumfactura)/$($f.yearfact)"
  $cobro = $cobros["$($f.inumfactura)"]
  $cobrada = ((V $f.fracobrada) -eq 1) -or ($cobro -ne $null)
  $concepto = ($lin | ForEach-Object { S $_.descripcion }) -join ' · '
  $notasF = "Factura emitida en MN Program: $(S $f.serie)/$num el $(([datetime]$f.fecha).ToString('dd/MM/yyyy')). " +
    $(if ($cobrada) { "Cobrada el $(([datetime]$f.fechacobro).ToString('dd/MM/yyyy')) ($((N $f.importecobrado)) €, $(S $f.formapago)). " } else { '' }) +
    "Asiento contable $(S $f.asiefact)/$(S $f.yearcontafac)."
  [void]$facturas.Add([ordered]@{
    ref = "fac:$(S $f.serie)/$num"; cliente_ref = "cli:$([int]$e.codcliente)"; expediente_ref = $refExp
    serie = (S $f.serie); num = $num; fecha = (D $f.fecha); vencimiento = $null; contacto = (Titulo (S $f.nombrecli))
    concepto = $concepto; base = (N $f.totalhonoeuro); cantidad = 1; iva_pct = (N $f.poriva); irpf_pct = (N $f.irpf)
    total = (N $f.TotalEuro); estado = $(if ($cobrada) { 'cobrada' } else { 'pendiente' })
    forma_pago = $(if ((S $f.formapago) -match 'Transf') { 'transferencia' } elseif ((S $f.formapago) -match 'Efect') { 'efectivo' } else { 'transferencia' })
    tipo_cliente = 'particular'; area = 'procesal'; notas = $notasF
    origen = [ordered]@{ tabla = 'facturas'; clave = "serie=$(S $f.serie);yearfact=$($f.yearfact);inumfactura=$($f.inumfactura)"; datos = [ordered]@{ facturas = (Fila $f); linefact = @($lin | ForEach-Object { Fila $_ }); cobro = $(if ($cobro) { Fila $cobro }) } }
  })
}
foreach ($r in (Q "USE $Base; SELECT * FROM dbo.cuencli WHERE icodcli=$([int]$e.codcliente) ORDER BY dfecha, linea").Rows) {
  $tipo = S $r.stipo
  if ($tipo -eq 'COBRO' -and (V $r.inumfactura) -ne $null) { continue }  # va en la factura (cobrada)
  $ent = [decimal](V $r.fentradaseuro); $sal = [decimal](V $r.fsalidaseuro)
  $cat = switch ($tipo) { 'HONORARIO' { 'honorario' } 'PROVISION' { 'provision' } 'SUPLIDO' { 'gasto' } 'GASTO' { 'gasto' } default { 'otro' } }
  $fac = if ((V $r.inumfactura) -ne $null) { ($facturas | Where-Object { $_.num -eq "$($r.inumfactura)/$($r.yearfact)" } | Select-Object -First 1).ref } else { $null }
  [void]$apuntes.Add([ordered]@{
    expediente_ref = $refExp; concepto = (S $r.sdescripcion); categoria = $cat
    tipo = $(if ($ent -gt 0) { 'abono' } else { 'cargo' }); importe = $(if ($ent -gt 0) { $ent } else { $sal }); fecha = (D $r.dfecha)
    notas = "MN: $tipo$(if ($fac) { ' · facturado en ' + $fac.Substring(4) })"; factura_ref = $fac
    origen = [ordered]@{ tabla = 'cuencli'; clave = "icodcli=$($r.icodcli);linea=$($r.linea)"; datos = (Fila $r) }
  })
}

$nom = $clientes[0].datos
$manifest = [ordered]@{
  formato = 'vantia-migracion'; version = 1; origen = $origenProg
  descripcion = "$($nom.first_name) $($nom.last_name) — expediente MN $ExpNum/$ExpAnio ($(S $e.descripcion))"
  clientes = $clientes; profesionales = $profesionales; expedientes = @($expediente); archivos = $archivos
  actuaciones = $actuaciones; apuntes = $apuntes; facturas = $facturas; correos = $correos
  avisos_exportacion = $avisos
}
$json = $manifest | ConvertTo-Json -Depth 30
if (Test-Path $Salida) { Remove-Item $Salida -Force }
# Zip a mano: nombres de entrada con «/» (los lee igual cualquier sistema)
$fs = [IO.File]::Open($Salida, 'Create')
$zip = New-Object IO.Compression.ZipArchive($fs, [IO.Compression.ZipArchiveMode]::Create)
$en = $zip.CreateEntry('manifest.json'); $w = New-Object IO.StreamWriter($en.Open(), (New-Object Text.UTF8Encoding($false))); $w.Write($json); $w.Close()
foreach ($k in $entradasZip.Keys) { [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $entradasZip[$k], $k) }
$zip.Dispose(); $fs.Close()
[IO.File]::WriteAllText(($Salida -replace '\.zip$cn.Close()
"clientes=$($clientes.Count) profesionales=$($profesionales.Count) archivos=$($archivos.Count) actuaciones=$($actuaciones.Count) apuntes=$($apuntes.Count) facturas=$($facturas.Count) correos=$($correos.Count)"
"avisos:"; $avisos
"zip: $Salida ($([math]::Round((Get-Item $Salida).Length/1MB,1)) MB)"
, '') + '_manifest.json', $json, (New-Object Text.UTF8Encoding($false)))
$cn.Close()
"clientes=$($clientes.Count) profesionales=$($profesionales.Count) archivos=$($archivos.Count) actuaciones=$($actuaciones.Count) apuntes=$($apuntes.Count) facturas=$($facturas.Count) correos=$($correos.Count)"
"avisos:"; $avisos
"zip: $Salida ($([math]::Round((Get-Item $Salida).Length/1MB,1)) MB)"
