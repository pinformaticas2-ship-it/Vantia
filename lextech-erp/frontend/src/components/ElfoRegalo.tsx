import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { t } from "../lib/i18n";

// ── El elfo de los regalos (Navidad, 14/12/2026) ───────────────────────────
// Sustituye al elfo colgado de la guirnalda, que acababa siendo repetitivo.
// A menudo (cada 5 min mientras la app está abierta, hasta 200 veces al día;
// por navegador) entra corriendo por la esquina de abajo con
// un paquete. Si lo abres: confeti y una frase graciosa de abogados (una
// de 150, al azar) o, una de cada cuatro veces, lluvia de confeti. Si no le haces caso, se queda dando
// golpecitos con el pie y soltando indirectas. Con la «x» se va ofendido y
// tarda media hora en volver. Solo ocupa su propio sitio: no tapa botones.
// Para probarlo: ?elfo=1 en la URL (sale aunque ya haya venido hoy).

const FRASES = [
  "Hoy no vence ningún plazo… o eso creemos. 🎁",
  "Regalo del día: un cliente que paga la provisión de fondos a la primera.",
  "Te traigo un auto favorable. Es de juguete, pero algo es algo.",
  "Contenido del paquete: cinco minutos sin que nadie te pregunte «¿cómo va lo mío?».",
  "Papá Noel ha pedido un aplazamiento. Alega acumulación de trabajo en diciembre.",
  "Este regalo no necesita firma digital, ni certificado, ni Autofirma. Milagro navideño.",
  "Hoy LexNET funciona a la primera. Vale, es un sueño, pero disfrútalo.",
  "Dentro venía un «estimamos íntegramente la demanda». Enmárcalo.",
  "«In dubio, pro turrón». Coge otro trozo.",
  "Este año te has portado mejor que un testigo bien preparado.",
  "Los Reyes Magos ya han presentado escrito de personación. Llegan el día 6.",
  "Regalo: un cliente que entiende a la primera lo que son las costas.",
  "El Grinch ha pedido justicia gratuita. Denegada, por antipático.",
  "Te traigo una medida cautelar: prohibido estresarse hasta el día 7.",
  "Te concedo una prórroga de paciencia. Úsala con el cliente de siempre.",
  "Ni recurso ni apelación: este abrazo es firme y ejecutable. 🤗",
  "Hoy tienes vía libre para el quinto café. Jurisprudencia consolidada.",
  "Ojo con la cena de Navidad: todo lo que digas podrá ser utilizado en tu contra.",
  "Si te portas mal, te mando a mediación con el Grinch.",
  "Papá Noel quiere demandar a los renos por despido improcedente. Llevo yo el caso.",
  "Te has ganado una vista: con tu cuñado, en Nochebuena y sin procurador.",
  "Recurro tu cara de lunes. Pido expresa condena en costas.",
  "El procurador te manda saludos. Notificados y con acuse de recibo.",
  "Firmado digitalmente con cariño. Y con el certificado en vigor, por una vez.",
  "Prueba documental de que eres lo mejor del despacho. Adjunto número 1.",
  "Te invito a una vista oral… en el bar de enfrente. Sin toga.",
  "Si el turrón fuera delito, todo el despacho tendría antecedentes.",
  "Dentro hay un expediente sin papeles pendientes. Es de colección.",
  "Te regalo un juzgado que contesta al teléfono. Edición limitada.",
  "Hoy el sistema no se cae. Se lo pedí por escrito a Papá Noel.",
  "Te traigo un otrosí: otrosí digo que te mereces un descanso.",
  "Paquete entregado en plazo. Algo que no se ve todos los días.",
  "Contiene una minuta pagada al contado. Sí, existen.",
  "Esta Navidad, que tus únicos recursos sean los de la cesta.",
  "Te dejo un poder especial para irte un poco antes hoy. Úsalo con cabeza.",
  "El Ministerio Fiscal no se opone a que te comas otro polvorón.",
  "Sentencia del elfo: condenado a pasar unas felices fiestas. Sin costas.",
  "Lo que hay en este paquete es firme: no admite devolución.",
  "Diligencia de constancia: hoy has hecho un gran trabajo.",
  "Te traigo la única notificación que no da trabajo: ¡felices fiestas!",
  "Te traigo un plazo de gracia. No es procesal, es de turrón.",
  "Papá Noel ha firmado la hoja de encargo. Honorarios: galletas y leche.",
  "El reno Rudolph ha pedido el cambio de nombre en el Registro Civil. Quiere llamarse Rodolfo.",
  "Hoy los juzgados están en paz. Bueno, los de los villancicos no.",
  "Te regalo un fax. Es broma, ya nadie sabe usarlo.",
  "Dentro hay una impresora que no se atasca. Es un prototipo.",
  "Aviso: este paquete ha pasado el filtro de conflicto de intereses.",
  "Te declaro en rebeldía… contra el estrés.",
  "El elfo de guardia informa: sin novedad en el frente de los plazos.",
  "Este regalo goza de presunción de inocencia. Ábrelo sin miedo.",
  "Hoy no hay recurso que valga: toca descansar un rato.",
  "La Navidad es como un concurso de acreedores: todos quieren su parte del turrón.",
  "Te concedo el beneficio de la duda. Y un polvorón.",
  "Que la fuerza ejecutiva te acompañe.",
  "Prueba pericial: este regalo es 100 % auténtico.",
  "El testigo de cargo dice que te has portado muy bien este año.",
  "Paquete con efectos suspensivos: suspende tus preocupaciones un rato.",
  "La Navidad no es un plazo perentorio. Disfrútala sin prisas.",
  "He presentado una queja al Consejo: falta turrón en el despacho.",
  "Te traigo un acuerdo extrajudicial con el lunes. Firma aquí.",
  "Notificación personal: eres una persona estupenda.",
  "Al despacho de enfrente le ha tocado carbón. A ti, esto.",
  "La agenda de hoy tiene un hueco libre. Lo he defendido yo solo.",
  "Te regalo la cláusula «rebus sic stantibus»: si cambian las cosas, más turrón.",
  "El Supremo ha unificado doctrina: los mazapanes no engordan en diciembre.",
  "Este regalo está exento de IVA. Y de remordimientos.",
  "Tu nivel de paciencia este año merece un recurso de casación… y ganarlo.",
  "He visto tu bandeja de entrada. Te traigo un abrazo, lo necesitas. 🤗",
  "Ho, ho, ho… norario. Perdón, honorario.",
  "Este paquete tiene la carga de la prueba. Y pesa bastante.",
  "Los villancicos no admiten prueba en contrario: es Navidad.",
  "Te traigo un desistimiento… de las prisas.",
  "Diligencia de ordenación: que el café de hoy sea doble.",
  "Me he personado en tu pantalla. Sin procurador, que es Navidad.",
  "El jurado ha deliberado: eres imprescindible.",
  "Te regalo un clip. No es gran cosa, pero sujeta muchos escritos.",
  "Este año el amigo invisible ha sido muy visible. Y muy pesado.",
  "Sello de entrada: hoy a las 9:00. Sello de salida: cuando tú digas.",
  "Te traigo un expediente de buenas noticias. De momento está vacío, pero es tuyo.",
  "Dato jurídico: el turrón duro se considera prueba de cargo.",
  "Te regalo un bolígrafo que escribe a la primera. Ciencia ficción.",
  "La Navidad tiene efecto retroactivo: todo el año fue bonito.",
  "Te traigo cita previa para relajarte. Sin colas.",
  "Hoy, igualdad de armas: tú y el turrón, cara a cara.",
  "El elfo no tiene antecedentes. Bueno, uno: por exceso de alegría.",
  "Este regalo cumple con la LOPD: no he leído tus correos. Casi ninguno.",
  "Que tus clientes paguen a tiempo y tus plazos se alarguen solos.",
  "Mi único alegato: ¡felices fiestas! Nada más que añadir.",
  "Te traigo un compromiso de confidencialidad: lo que comas hoy, aquí se queda.",
  "Visto para sentencia: te mereces un rato libre.",
  "Te traigo un auto de sobreseimiento… de tus preocupaciones.",
  "Este paquete viene con apostilla de La Haya. Es internacionalmente bonito.",
  "Hoy he visto a un juez sonreír. Era Navidad, claro.",
  "El turrón de chocolate ha sido declarado bien de interés cultural.",
  "Te regalo un escrito que se presenta solo. Aún está en fase de pruebas.",
  "Mi abogado dice que no declare. Pero te diré que eres genial.",
  "El belén del despacho ha pedido licencia de obras. Le falta el buey.",
  "Recuerda: la cesta de Navidad no es inembargable.",
  "Te traigo un requerimiento: sonríe en el plazo de diez segundos.",
  "Dentro hay una toga planchada. La de verdad sigue arrugada.",
  "Papá Noel trabaja una noche al año. Y aun así no le cuadran las horas.",
  "El elfo ha solicitado la nacionalidad española. Por el turrón, sobre todo.",
  "Este regalo tiene fecha cierta: hoy, ahora, ya.",
  "Te concedo la exención de la tasa de mal humor.",
  "Que el año que viene solo te lleguen notificaciones de buenas noticias.",
  "La renta de este paquete: cero euros y una sonrisa.",
  "Te regalo una silla que no cruje en las vistas. Imposible, lo sé.",
  "Hoy hay buena fe procesal en el ambiente. Aprovecha.",
  "El escrito de hoy queda perfecto. Lo dice el elfo, que no es perito, pero sabe.",
  "Te traigo un poder general para pedir otro café.",
  "La Navidad no prescribe. Se renueva cada año.",
  "Te dejo un anexo: más ánimo. Sin límite de páginas.",
  "Este año el despacho ha ganado muchos casos. Y tú, mi cariño.",
  "Este paquete cumple con la ley de transparencia: se ve que te quiero.",
  "El Boletín Oficial del Elfo publica hoy: día de descanso para ti.",
  "He embargado la última galleta de la cocina. Es tuya.",
  "El juez de guardia de la Navidad dicta: un rato de risa obligatoria.",
  "Te traigo una diligencia final: abre el regalo y sé feliz.",
  "Lo que hay aquí no consta en ningún registro. Ni falta que hace.",
  "El elfo se ha colegiado. Número de colegiado: 1225.",
  "Este regalo es ejecutivo: no admite oposición.",
  "Te traigo un acto de conciliación con tu agenda. Con avenencia.",
  "El plazo para disfrutar de las fiestas es de veinte días hábiles. Bueno, inhábiles.",
  "Hoy el café sale bien a la primera. Lo he dejado preparado.",
  "Te declaro persona non grata… para el estrés.",
  "El elfo pide la palabra: ¡gracias por todo este año!",
  "Este regalo no necesita traductor jurado: se entiende solo.",
  "He presentado alegaciones contra el frío. Desestimadas, como siempre.",
  "Te traigo un pacto de no competencia… con los polvorones. Ganas tú.",
  "En este despacho hasta el elfo cumple los plazos.",
  "Te regalo una sala de vistas con calefacción. Sí, de las que funcionan.",
  "La Navidad tiene competencia exclusiva sobre tu buen humor.",
  "Este paquete se ha tramitado por la vía de urgencia. Para ti.",
  "El elfo ha leído la letra pequeña: dice «disfruta».",
  "Te traigo un recurso de reposición… de energía.",
  "Hoy tus correos llegan sin adjuntos olvidados. Milagro de Navidad.",
  "Te regalo un calendario con todos los días festivos. Es muy corto, lo siento.",
  "El elfo ha pasado la ITV del despacho: todo en orden.",
  "Que tus vistas sean cortas y tus cafés largos.",
  "Te traigo una providencia: ¡a celebrar!",
  "El escrito más bonito del año: «felices fiestas, sin más que añadir».",
  "Este regalo está protegido por el secreto profesional. Ábrelo en privado. 🤫",
  "El elfo ha aprobado las oposiciones a duende. Con plaza fija.",
  "Te traigo la llave del armario de los turrones. Úsala con prudencia.",
  "Te doy de alta en la Seguridad Social de los buenos momentos.",
  "Este año has llevado más casos que renos tiene Papá Noel.",
  "Mi informe pericial concluye: necesitas vacaciones.",
  "Te traigo un exhorto del Polo Norte: que lo pases genial.",
  "El elfo se acoge a su derecho a no declarar… lo mucho que te aprecia.",
  "Cierre de la sesión: se levanta la vista y empieza la fiesta. 🎉",
];

const ESPERANDO = [
  "Es para ti, no muerde. 🎁",
  "¿Lo abres o lo deposito en el juzgado de guardia?",
  "Pesa más que un sumario, ¿eh?",
  "Llevo aquí más tiempo que un concurso de acreedores.",
  "Te lo dejo en plazo, pero el plazo corre…",
  "Vale, espero. Horas extra sin cotizar, como siempre.",
  "Tranquilo, no tengo prisa. Solo tengo que repartir regalos por todo el planeta.",
  "Sigo aquí. Por si no me habías visto. Que soy verde y llevo gorro.",
  "Me estás ignorando con más arte que un juzgado a un escrito.",
  "No pasa nada, esperaré. Estoy acostumbrado: también espero a que paguen las minutas.",
  "¿Necesitas que te lo notifique por LexNET para hacerme caso?",
  "Esto ya parece una vista: yo hablo y nadie me escucha.",
  "Si lo llego a saber, me traigo una silla.",
  "Tómate tu tiempo. Total, solo llevo aquí desde la última reforma procesal.",
  "Mira que hay gente que mataría por un regalo. Bueno, mataría no, que esto es un despacho.",
  "Estoy empezando a sentirme como un recurso sin admitir a trámite.",
  "Cinco minutos más y presento escrito de queja.",
  "¿Es por el gorro? Puedo quitármelo. No, no puedo, viene en el contrato.",
  "Te veo muy concentrado. Seguro que es algo importantísimo. Seguro.",
  "He visto plazos de prescripción más cortos que esta espera.",
  "Por mí no te preocupes, me quedo aquí de pie. Como un procurador en el pasillo.",
  "Una pista: se abre haciendo clic. Revolucionario, lo sé.",
  "Si abres el regalo, prometo no volver… en cinco minutos.",
  "Me han tratado mejor en la ventanilla del registro.",
  "Que sepas que el despacho de enfrente sí abre mis regalos.",
  "Voy a pedir que conste en acta que me has dejado esperando.",
  "A este paso, el regalo va a necesitar su propio número de expediente.",
  "¿Hago una pausa para que termines el correo? Ah, que ya la estoy haciendo.",
  "No es por presionar, pero el turrón de dentro caduca en 2031.",
  "Si quieres te lo traduzco: «ábre-lo». Dos sílabas.",
  "Este silencio es más incómodo que pedir la provisión de fondos.",
  "Sigo esperando. Igual que tú esperas la sentencia, vamos.",
  "Ya me sé tu pantalla de memoria. Bonitos expedientes.",
  "Tengo más paciencia que un juez en una vista de tráfico. Pero poca más.",
  "Si fuera un cliente, ya me habrías cobrado la espera.",
  "He pedido una prórroga para seguir aquí. Me la han concedido, qué ilusión.",
  "No te cortes, haz como si no estuviera. Ah, que ya lo haces.",
  "Me estoy quedando más frío que una contestación a la demanda.",
  "Venga, que no es una citación. Es un regalo. Hay diferencia.",
  "El paquete y yo hemos empezado a hablar. Dice que te echa de menos.",
];

// Al llegar y al irse solo (sin que nadie le haga caso)
const LLEGADAS = [
  "¡Un regalo para ti! Ábrelo, anda…",
  "Traigo un paquete. No, no es otra notificación.",
  "Entrega en mano. Firme aquí… es broma, ábrelo.",
  "He venido corriendo desde el Polo Norte. Por lo menos ábrelo.",
  "Regalo urgente. Más urgente que lo del cliente de las 9, te lo aseguro.",
  "Otra vez yo. Sí, con otro regalo. De nada.",
  "Paquete para el letrado más ocupado del despacho. O sea, para ti.",
  "Te traigo algo. Y no, no hay que adjuntarlo a ningún expediente.",
];
const CANSADO = [
  "Vale, lo dejo aquí al lado. ¡Luego vuelvo! 🎁",
  "Me voy, que me cobran el aparcamiento del trineo. Luego vuelvo.",
  "Archivo provisional del regalo. Se reabre en cuanto vuelva.",
  "Nada, que hoy no es mi día. Vuelvo luego con más ganas que tú.",
  "Me retiro a deliberar. Vuelvo con el regalo y más paciencia.",
  "Suspendo la entrega por incomparecencia. Volveré.",
];

const DESPEDIDAS_ENFADADO = [
  "Tú te lo pierdes. Se lo doy a Contabilidad.",
  "Desistimiento aceptado. Luego vuelvo con costas.",
  "Me voy, pero que conste en acta.",
  "Muy bien. Me llevo el regalo y la dignidad.",
  "Recurriré esta «x» ante instancias superiores. Papá Noel, concretamente.",
  "Me voy. Pero que sepas que hablo mucho con los renos.",
  "Apuntado en la lista de los traviesos. Con letra bonita.",
  "Encantado, como siempre. Bueno, como siempre no.",
  "Ya volveré cuando estés de mejor humor. O sea, en enero.",
  "Me voy con la cabeza alta. Y con el gorro, que es lo importante.",
  "Me has echado más rápido que un juez a un abogado sin toga.",
  "Entendido. Me reservo el derecho a volver en media hora.",
];

// Para ser borde con el elfo: lo que le puedes soltar y lo que te contesta
const BORDERIAS = [
  "Otra vez tú…",
  "Déjame, que estoy trabajando.",
  "No quiero tu regalo.",
  "¿No tienes otro despacho al que ir?",
  "Vete con Contabilidad.",
  "Elfo, no me hagas perder el tiempo.",
  "Esto no lo cubre mi minuta.",
  "Tengo un plazo que vence. Fuera.",
];
const REPLICAS = [
  "Protesto, señoría: trato vejatorio al elfo.",
  "Tomo nota. Se lo cuento a Papá Noel con acuse de recibo.",
  "Que conste en acta que yo venía en son de paz.",
  "Recurriré esa contestación en reposición.",
  "Vale, pero el regalo lo dejo depositado en el juzgado.",
  "Pues me voy… a la sala de juntas, que allí hay turrón.",
  "Me han tratado peor en un juicio rápido.",
  "Admito la impugnación. Pero vuelvo, ¿eh?",
  "Huy, qué humor. ¿Te ha tocado guardia?",
  "Me retiro, pero me reservo acciones.",
  "Qué simpatía. Se nota que es diciembre.",
  "Lo apunto en tu expediente personal. Apartado «modales».",
  "Con ese tono, ni el Grinch te firma la hoja de encargo.",
  "Me lo tomo como un «gracias» mal redactado.",
  "Tranquilo, los elfos tenemos la piel dura. Y verde.",
  "Pues el turrón no te lo quito, que soy elfo, no embargador.",
  "Anotado. Te bajo un puesto en la lista de Papá Noel.",
  "Lo que tú digas. Yo vuelvo igual, que tengo contrato hasta el día 6.",
  "Eso en mi pueblo es motivo de recusación.",
  "Te contesto por escrito y en plazo. O no.",
  "Mira, hasta los clientes difíciles me saludan.",
  "Qué borde. Me encanta. Vuelvo mañana.",
  "No me ofendo, que en este despacho he oído cosas peores.",
  "Esa respuesta no supera ni el trámite de admisión.",
  "Tus palabras han sido registradas. Y van a hacer gracia en la cena de empresa.",
];
const QUEJAS_CHISTE = ["Vaya chiste más malo.", "¿Esto es lo mejor que tienes?", "No me he reído nada."];
const REPLICAS_CHISTE = [
  "Los chistes buenos van aparte, según minuta.",
  "Es humor jurídico: se entiende en segunda instancia.",
  "Reclamaciones, por escrito y en plazo.",
  "Pues a Contabilidad le encantó.",
  "Sin ánimo de ofender: el público de hoy está difícil.",
  "Tengo otros 149. Alguno te hará gracia, estadísticamente.",
  "El humor jurídico no se ríe, se interpreta.",
  "Lo he sacado de una sentencia. Por eso no tiene gracia.",
  "Mi agente dice que el chiste está bien. Mi agente es un reno.",
  "Admito la crítica. No la comparto, pero la admito.",
  "Pues el juez se rió. Por cortesía, pero se rió.",
  "Tu falta de risa queda impugnada.",
  "Para chistes mejores, contrata a un payaso. Cobra menos que un perito.",
];
const alAzar = <T,>(a: T[]): T => a[Math.floor(Math.random() * a.length)];
// Como la de las frases del regalo: cada lista tiene su baraja guardada y no
// repite ninguna frase hasta que han salido todas (23/12/2026: las indirectas
// salían siempre en el mismo orden y empezando por la misma).
function deLaBaraja(nombre: string, lista: string[]): string {
  const clave = `vantia-elfo-baraja-${nombre}`;
  let mazo: number[] = [];
  let ultima = -1;
  try {
    const v = JSON.parse(localStorage.getItem(clave) || "null");
    if (v && Array.isArray(v.m)) mazo = v.m.filter((i: unknown) => Number.isInteger(i) && (i as number) >= 0 && (i as number) < lista.length);
    if (v && Number.isInteger(v.u)) ultima = v.u;
  } catch { /* nada */ }
  if (!mazo.length) {
    mazo = lista.map((_, i) => i);
    for (let i = mazo.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [mazo[i], mazo[j]] = [mazo[j], mazo[i]]; }
    if (mazo[0] === ultima && mazo.length > 1) [mazo[0], mazo[1]] = [mazo[1], mazo[0]];
  }
  const i = mazo.shift()!;
  try { localStorage.setItem(clave, JSON.stringify({ m: mazo, u: i })); } catch { /* nada */ }
  return lista[i];
}
function dosAlAzar(a: string[]): string[] {
  const i = Math.floor(Math.random() * a.length);
  let j = Math.floor(Math.random() * (a.length - 1)); if (j >= i) j++;
  return [a[i], a[j]];
}

const VISITAS_DIA = 200;
const ENTRE_VISITAS = 5 * 60 * 1000;    // cada 5 min
const PAUSA_SI_ECHAS = 30 * 60 * 1000;   // si se le echa con la «x», media hora
const SE_CANSA = 3 * 60 * 1000;          // si nadie le hace caso, se va solo a los 3 min

function leerVisitas(clave: string): { n: number; ultima: number } {
  try {
    const v = JSON.parse(localStorage.getItem(clave) || "null");
    if (v && typeof v.n === "number" && typeof v.ultima === "number") return v;
  } catch { /* nada */ }
  return { n: 0, ultima: 0 };
}
function guardarVisitas(clave: string, v: { n: number; ultima: number }) {
  try { localStorage.setItem(clave, JSON.stringify(v)); } catch { /* nada */ }
}

const hoyClave = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Madrid" }).format(new Date());

function barajar(): number[] {
  const m = FRASES.map((_, i) => i);
  for (let i = m.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [m[i], m[j]] = [m[j], m[i]]; }
  return m;
}
function fraseAlAzar(): string {
  // Como una baraja: no se repite ninguna hasta que han salido todas; luego se
  // vuelve a barajar (evitando que la primera nueva sea la última que salió).
  const CLAVE = "vantia-elfo-mazo";
  let mazo: number[] = [];
  try {
    const v = JSON.parse(localStorage.getItem(CLAVE) || "[]");
    if (Array.isArray(v)) mazo = v.filter((i) => Number.isInteger(i) && i >= 0 && i < FRASES.length);
  } catch { /* nada */ }
  let ultima = -1;
  try { ultima = Number(localStorage.getItem("vantia-elfo-ultima") ?? -1); } catch { /* nada */ }
  if (!mazo.length) {
    mazo = barajar();
    if (mazo[0] === ultima && mazo.length > 1) [mazo[0], mazo[1]] = [mazo[1], mazo[0]];
  }
  const i = mazo.shift()!;
  try { localStorage.setItem(CLAVE, JSON.stringify(mazo)); localStorage.setItem("vantia-elfo-ultima", String(i)); } catch { /* nada */ }
  return FRASES[i];
}

const ESTILOS = `
  @keyframes er-entrar { from { transform: translateX(calc(100vw + 120px)); } to { transform: translateX(0); } }
  @keyframes er-salir  { from { transform: translateX(0) scaleX(-1); } to { transform: translateX(calc(100vw + 120px)) scaleX(-1); } }
  @keyframes er-bote   { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-4px); } }
  @keyframes er-pierna { 0%, 100% { transform: rotate(28deg); } 50% { transform: rotate(-28deg); } }
  @keyframes er-pie    { 0%, 60%, 100% { transform: rotate(0); } 30% { transform: rotate(-22deg); } }
  @keyframes er-tapa   { to { transform: translate(-14px, -34px) rotate(-55deg); opacity: 0; } }
  @keyframes er-saltito { 0%, 100% { transform: translateY(0); } 40% { transform: translateY(-10px); } }
  @keyframes er-chispa {
    0%   { transform: rotate(var(--a)) translateY(0) scale(1); opacity: 1; }
    100% { transform: rotate(var(--a)) translateY(var(--r)) scale(.4); opacity: 0; }
  }
  @keyframes er-burbuja { from { transform: translateY(6px) scale(.92); opacity: 0; } to { transform: none; opacity: 1; } }
  .er-entrar  { animation: er-entrar 2.1s cubic-bezier(.2,.7,.3,1) both; }
  .er-salir   { animation: er-salir 1.5s ease-in both; }
  .er-bote    { animation: er-bote .26s ease-in-out infinite; }
  .er-pierna  { animation: er-pierna .26s linear infinite; transform-origin: 0 37px; transform-box: view-box; }
  .er-pie     { animation: er-pie 1.1s ease-in-out infinite; transform-origin: 4px 44px; transform-box: view-box; }
  .er-tapa    { animation: er-tapa .7s ease-out forwards; transform-origin: 16px 19px; transform-box: view-box; }
  .er-saltito { animation: er-saltito .6s ease-in-out 3; }
  .er-chispa  { animation: er-chispa 1.3s ease-out forwards; }
  .er-burbuja { animation: er-burbuja .25s ease-out both; }
  @keyframes er-lluvia { from { transform: translate3d(0, -40px, 0) rotate(0deg); } to { transform: translate3d(var(--dx), 105vh, 0) rotate(var(--giro)); } }
  .er-lluvia  { animation: er-lluvia linear forwards; }
  @media (prefers-reduced-motion: reduce) {
    .er-entrar, .er-salir, .er-bote, .er-pierna, .er-pie, .er-saltito, .er-chispa { animation-duration: .01s; animation-iteration-count: 1; }
  }
`;

type Fase = "fuera" | "entrando" | "esperando" | "abierto" | "saliendo" | "enfadado";

function Elfo({ corriendo, golpecito, abierto }: { corriendo: boolean; golpecito: boolean; abierto: boolean }) {
  return (
    <svg width="78" height="86" viewBox="-30 -14 62 68" aria-hidden="true" style={{ overflow: "visible" }}>
      <g className={corriendo ? "er-bote" : undefined}>
        {/* Piernas (la de atrás y la de delante) */}
        <g className={corriendo ? "er-pierna" : undefined} style={corriendo ? { animationDelay: "-.13s" } : undefined}>
          <rect x="-6.5" y="37" width="4.5" height="8" fill="#fff" />
          <path d="M-6.5 39 h4.5 M-6.5 42 h4.5" stroke="#dc2626" strokeWidth="1.4" />
          <path d="M-2 45 L-7 45 Q-11 45 -11.5 41.5 Q-9 43.5 -6.5 43.5 L-2 43.5 Z" fill="#15803d" />
        </g>
        <g className={corriendo ? "er-pierna" : golpecito ? "er-pie" : undefined}>
          <rect x="2" y="37" width="4.5" height="8" fill="#fff" />
          <path d="M2 39 h4.5 M2 42 h4.5" stroke="#dc2626" strokeWidth="1.4" />
          <path d="M2 45 L7 45 Q11 45 11.5 41.5 Q9 43.5 6.5 43.5 L2 43.5 Z" fill="#15803d" />
        </g>
        {/* Cuerpo */}
        <path d="M-8 21 L8 21 L10.5 37 L-10.5 37 Z" fill="#16a34a" />
        <path d="M-8.5 21 L-5.7 24.5 L-2.8 21 L0 24.5 L2.8 21 L5.7 24.5 L8.5 21 Z" fill="#dc2626" />
        <rect x="-10" y="30" width="20" height="3" fill="#1c1917" />
        <rect x="-2" y="29.5" width="4" height="4" rx=".6" fill="none" stroke="#fbbf24" strokeWidth="1" />
        {/* Cabeza: gorro, orejas, cara con media sonrisa pícara */}
        <path d="M-9 7 Q-6 -4 2 -10 Q6 -12 9 -7 Q4 -6 5 -1 L9 7 Z" fill="#16a34a" />
        <circle cx="9.5" cy="-8" r="2.4" fill="#fbbf24" />
        <rect x="-10.5" y="4.5" width="21" height="4.5" rx="2.2" fill="#dc2626" />
        <path d="M-6.5 11 L-12.5 8 L-6.5 15.5 Z" fill="#f5c09a" />
        <path d="M6.5 11 L12.5 8 L6.5 15.5 Z" fill="#f5c09a" />
        <circle cx="0" cy="14" r="7" fill="#fcd9b6" />
        <path d="M-3.6 12.4 Q-2.6 11.6 -1.6 12.4" stroke="#1c1917" strokeWidth=".9" fill="none" strokeLinecap="round" />
        <circle cx="2.6" cy="12.8" r=".95" fill="#1c1917" />
        <path d="M1.4 10.8 L3.8 10.2" stroke="#78350f" strokeWidth=".7" strokeLinecap="round" />
        <circle cx="-4.2" cy="16" r="1.4" fill="#fb7185" opacity=".6" />
        <circle cx="4.2" cy="16" r="1.4" fill="#fb7185" opacity=".6" />
        <path d={abierto ? "M-2.6 16.6 Q0 20.5 2.6 16.6 Z" : "M-2.4 17.4 Q0.4 18.8 2.6 16.6"} stroke="#9a3412" strokeWidth=".9" fill={abierto ? "#9a3412" : "none"} strokeLinecap="round" />
        {/* Brazos sujetando el paquete */}
        <path d="M-7 23 L4 27" stroke="#16a34a" strokeWidth="3.2" strokeLinecap="round" />
        <path d="M7 23 L12 26" stroke="#16a34a" strokeWidth="3.2" strokeLinecap="round" />
        {/* Paquete */}
        <g transform="translate(6 18)">
          <rect x="0" y="4" width="20" height="16" rx="1.6" fill="#dc2626" />
          <path d="M10 4 V20" stroke="#fbbf24" strokeWidth="2" />
          {!abierto ? (
            <g>
              <rect x="-1" y="1" width="22" height="4.5" rx="1.2" fill="#b91c1c" />
              <path d="M10 1 Q5 -5 4.5 0 Z M10 1 Q15 -5 15.5 0 Z" fill="#fbbf24" />
            </g>
          ) : (
            <g className="er-tapa">
              <rect x="-1" y="1" width="22" height="4.5" rx="1.2" fill="#b91c1c" />
              <path d="M10 1 Q5 -5 4.5 0 Z M10 1 Q15 -5 15.5 0 Z" fill="#fbbf24" />
            </g>
          )}
        </g>
      </g>
    </svg>
  );
}

function LluviaConfeti() {
  const piezas = useMemo(() => Array.from({ length: 90 }, (_, i) => ({
    left: Math.random() * 100, dur: 2.4 + Math.random() * 2.2, delay: Math.random() * 1.2,
    dx: (Math.random() - 0.5) * 160, giro: (Math.random() - 0.5) * 900,
    w: 6 + Math.random() * 5, redondo: i % 3 === 0,
    c: ["#ef4444", "#fbbf24", "#22c55e", "#3b82f6", "#a855f7", "#ec4899"][i % 6],
  })), []);
  return createPortal(
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-[59] overflow-hidden">
      {piezas.map((p, i) => (
        <span key={i} className="er-lluvia absolute top-0 block"
          style={{ left: `${p.left}%`, width: p.w, height: p.redondo ? p.w : p.w * 1.6, borderRadius: p.redondo ? 9999 : 2, background: p.c,
            animationDuration: `${p.dur}s`, animationDelay: `${p.delay}s`, ["--dx" as string]: `${p.dx}px`, ["--giro" as string]: `${p.giro}deg` }} />
      ))}
    </div>,
    document.body,
  );
}

function Confeti() {
  const piezas = useMemo(() => Array.from({ length: 26 }, (_, i) => ({
    a: (360 / 26) * i + (i % 3) * 7,
    r: -(55 + (i % 5) * 14),
    c: ["#ef4444", "#fbbf24", "#22c55e", "#3b82f6", "#a855f7", "#ec4899"][i % 6],
    d: (i % 4) * 0.05,
  })), []);
  return (
    <div className="pointer-events-none absolute left-[52px] top-[40px]" aria-hidden="true">
      {piezas.map((p, i) => (
        <span key={i} className="er-chispa absolute block h-2 w-1.5 rounded-sm"
          style={{ background: p.c, animationDelay: `${p.d}s`, ["--a" as string]: `${p.a}deg`, ["--r" as string]: `${p.r}px` }} />
      ))}
    </div>
  );
}

export default function ElfoRegalo() {
  const forzar = useMemo(() => {
    try { return new URLSearchParams(window.location.search).get("elfo") === "1"; } catch { return false; }
  }, []);
  const clave = `vantia-elfo-regalo-${hoyClave()}`;
  const [fase, setFase] = useState<Fase>("fuera");
  const [bocadillo, setBocadillo] = useState<string | null>(null);
  const [frase, setFrase] = useState<string | null>(null);
  const [lluvia, setLluvia] = useState(false);
  const [bordes, setBordes] = useState<string[]>([]);
  const [queja, setQueja] = useState("");
  const indiceEspera = useRef(0);
  const temporizadores = useRef<number[]>([]);
  const despues = useCallback((ms: number, fn: () => void) => { temporizadores.current.push(window.setTimeout(fn, ms)); }, []);
  const limpiar = useCallback(() => { temporizadores.current.forEach((x) => clearTimeout(x)); temporizadores.current = []; }, []);
  // Fase actual para los temporizadores (no deben volver a traerlo si ya está en pantalla)
  const faseRef = useRef<Fase>("fuera");
  useEffect(() => { faseRef.current = fase; }, [fase]);
  useEffect(() => () => temporizadores.current.forEach((x) => clearTimeout(x)), []);

  // Viene varias veces al día (hasta VISITAS_DIA, separadas al menos
  // ENTRE_VISITAS) mientras la app está abierta. La visita se apunta al
  // llegar, así con varias pestañas abiertas no aparece en todas a la vez.
  const venir = useCallback(() => {
    limpiar();
    setFrase(null); setLluvia(false); setBocadillo(null); indiceEspera.current = 0;
    setBordes(dosAlAzar(BORDERIAS)); setQueja(alAzar(QUEJAS_CHISTE));
    faseRef.current = "entrando";
    setFase("entrando");
    despues(2150, () => { setFase("esperando"); setBocadillo(t(deLaBaraja("llegada", LLEGADAS))); });
  }, [despues, limpiar]);
  useEffect(() => {
    if (forzar) { despues(800, venir); return; }
    const mirar = () => {
      if (faseRef.current !== "fuera") return; // ya está aquí: no reiniciarlo
      const r = leerVisitas(clave);
      if (r.n >= VISITAS_DIA || Date.now() - r.ultima < ENTRE_VISITAS) return;
      guardarVisitas(clave, { n: r.n + 1, ultima: Date.now() });
      venir();
    };
    const primera = window.setTimeout(mirar, 9000);
    const cada = window.setInterval(() => { if (document.visibilityState === "visible") mirar(); }, 60000);
    return () => { clearTimeout(primera); clearInterval(cada); };
  }, [clave, forzar, despues, venir]);

  // Si no se le hace caso, suelta indirectas cada poco
  useEffect(() => {
    if (fase !== "esperando") return;
    const id = window.setInterval(() => {
      setBocadillo(t(deLaBaraja("espera", ESPERANDO)));
    }, 14000);
    // Si en un rato nadie le hace caso, se marcha solo (sin enfadarse)
    const cansado = window.setTimeout(() => {
      setBocadillo(t(deLaBaraja("cansado", CANSADO)));
      despues(1800, () => { setBocadillo(null); setFase("saliendo"); despues(1600, () => setFase("fuera")); });
    }, SE_CANSA);
    return () => { clearInterval(id); clearTimeout(cansado); };
  }, [fase, despues]);
  // Con el regalo abierto, si no se pulsa «gracias», se despide solo al minuto
  useEffect(() => {
    if (fase !== "abierto") return;
    const id = window.setTimeout(() => {
      setFrase(null); setBocadillo(t("¡Hasta luego! 😘"));
      despues(1200, () => { setBocadillo(null); setFase("saliendo"); despues(1600, () => setFase("fuera")); });
    }, 60000);
    return () => clearTimeout(id);
  }, [fase, despues]);


  const abrir = () => {
    if (fase !== "esperando") return;
    setBocadillo(null);
    // Una de cada cuatro veces, en vez de frase, lluvia de confeti por toda la pantalla
    if (Math.random() < 0.25) { setLluvia(true); setFrase(t("¡Sorpresa! Hoy toca lluvia de confeti. 🎉")); }
    else setFrase(t(fraseAlAzar()));
    setFase("abierto");
  };
  const irse = (enfadado: boolean) => {
    if (enfadado) {
      // Si se le echa, tarda más en volver (unas dos horas)
      const r = leerVisitas(clave);
      guardarVisitas(clave, { n: r.n, ultima: Date.now() + (PAUSA_SI_ECHAS - ENTRE_VISITAS) });
      setBocadillo(t(deLaBaraja("enfadado", DESPEDIDAS_ENFADADO)));
      setFase("enfadado");
      despues(2200, () => { setBocadillo(null); setFase("saliendo"); despues(1600, () => setFase("fuera")); });
      return;
    }
    setFrase(null);
    setBocadillo(t("¡Hasta luego! 😘"));
    despues(1200, () => { setBocadillo(null); setFase("saliendo"); despues(1600, () => setFase("fuera")); });
  };

  // Ser borde: el elfo contesta, se ofende y se va (y tarda en volver, como con la «x»)
  const serBorde = (trasElChiste: boolean) => {
    if (fase !== "esperando" && fase !== "abierto") return;
    if (!trasElChiste) {
      const r = leerVisitas(clave);
      guardarVisitas(clave, { n: r.n, ultima: Date.now() + (PAUSA_SI_ECHAS - ENTRE_VISITAS) });
    }
    setFrase(null); setLluvia(false);
    setBocadillo(t(trasElChiste ? deLaBaraja("replica-chiste", REPLICAS_CHISTE) : deLaBaraja("replica", REPLICAS)));
    setFase("enfadado");
    despues(3200, () => { setBocadillo(null); setFase("saliendo"); despues(1600, () => setFase("fuera")); });
  };

  if (fase === "fuera") return null;
  const corriendo = fase === "entrando" || fase === "saliendo";

  return createPortal(
    <div className="fixed bottom-3 right-24 z-[60] select-none" style={{ pointerEvents: "none" }}>
      <style>{ESTILOS}</style>
      <div className={fase === "entrando" ? "er-entrar" : fase === "saliendo" ? "er-salir" : undefined} style={{ position: "relative" }}>
        {/* Bocadillo con lo que dice */}
        {bocadillo && !frase && (
          <div key={bocadillo} className="er-burbuja absolute bottom-[84px] right-0 w-56 rounded-2xl rounded-br-sm bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-lg ring-1 ring-slate-200"
            style={{ pointerEvents: "auto" }}>
            {bocadillo}
            {fase === "esperando" && (
              <button type="button" onClick={() => irse(true)} title={t("Ahora no")} aria-label={t("Ahora no")}
                className="absolute -right-2 -top-2 flex h-5 w-5 items-center justify-center rounded-full bg-slate-200 text-[11px] leading-none text-slate-600 hover:bg-slate-300">×</button>
            )}
            {fase === "esperando" && (
              <div className="mt-2 flex flex-wrap gap-1">
                {bordes.map((b) => (
                  <button key={b} type="button" onClick={() => serBorde(false)}
                    className="rounded-lg bg-slate-100 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-200">{t(b)}</button>
                ))}
              </div>
            )}
          </div>
        )}
        {/* La sorpresa al abrirlo */}
        {frase && (
          <div className="er-burbuja absolute bottom-[90px] right-0 w-72 rounded-2xl bg-gradient-to-br from-red-600 to-rose-500 p-4 text-white shadow-2xl"
            style={{ pointerEvents: "auto" }}>
            <p className="text-[11px] font-bold uppercase tracking-wider text-amber-200">{t("Tu regalo de hoy")} 🎁</p>
            <p className="mt-1.5 text-sm font-semibold leading-snug">{frase}</p>
            <button type="button" onClick={() => irse(false)}
              className="mt-3 rounded-xl bg-white/20 px-3 py-1.5 text-xs font-bold text-white hover:bg-white/30">{t("Jajaja, gracias, elfo")}</button>
            {queja && (
              <button type="button" onClick={() => serBorde(true)}
                className="ml-2 mt-3 rounded-xl px-2 py-1.5 text-xs font-semibold text-white/80 underline-offset-2 hover:underline">{t(queja)}</button>
            )}
          </div>
        )}
        {fase === "abierto" && <Confeti />}
        {lluvia && fase === "abierto" && <LluviaConfeti />}
        <button type="button" onClick={abrir} disabled={fase !== "esperando"}
          title={fase === "esperando" ? t("Abrir el regalo") : undefined} aria-label={t("Abrir el regalo")}
          className={`block ${fase === "esperando" ? "cursor-pointer" : "cursor-default"} ${fase === "abierto" ? "er-saltito" : ""}`}
          style={{ pointerEvents: fase === "esperando" ? "auto" : "none", background: "none", border: 0, padding: 0 }}>
          <Elfo corriendo={corriendo} golpecito={fase === "esperando" || fase === "enfadado"} abierto={fase === "abierto"} />
        </button>
      </div>
    </div>,
    document.body,
  );
}
