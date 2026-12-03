// Asistente con IA de Instagram (03/12/2026): Ajustes → Automatizaciones y chat de Instagram.
import { registrarEn } from '../../lib/i18n';

registrarEn({
  // Ficha
  'Asistente de Instagram (IA)': 'Instagram assistant (AI)',
  'Asistente de Instagram': 'Instagram assistant',
  'Mensaje por Instagram → respuesta básica y abogado de turno': 'Instagram message → basic reply and on-duty lawyer',
  'Contesta solo a los mensajes directos de Instagram con lo básico (contacto, horario, cómo pedir cita y vuestras preguntas frecuentes) y siempre deja la consulta para que la revise el abogado de turno. Nunca da asesoramiento jurídico.':
    'Replies to Instagram direct messages with the basics only (contact details, opening hours, how to book and your FAQs) and always leaves the enquiry for the on-duty lawyer to review. It never gives legal advice.',
  'respuestas (30 días)': 'replies (30 days)', 'conversaciones (30 días)': 'conversations (30 days)', 'cuenta de Instagram': 'Instagram account',
  'No hay ninguna cuenta de Instagram conectada. Conéctala en Comunicación Externa → Instagram para poder activarlo.':
    'No Instagram account is connected. Connect it in External Communication → Instagram to turn this on.',
  'La IA (Gemini) no está configurada en el servidor: el asistente no puede contestar.': 'The AI (Gemini) is not configured on the server: the assistant cannot reply.',
  'Elige en el flujo quién está de turno para que le llegue el aviso.': 'Choose in the flow who is on duty so they get the notification.',
  'Ver mensajes de Instagram →': 'View Instagram messages →',
  'Al contestar el asistente': 'When the assistant replies',
  // Flujo
  'Un asistente con IA (Gemini) que atiende los mensajes de Instagram: da los datos básicos y siempre deja la consulta para que la revise el abogado de turno. Pulsa cada paso para ajustarlo.':
    'An AI assistant (Gemini) that handles Instagram messages: it gives the basic details and always leaves the enquiry for the on-duty lawyer to review. Click each step to adjust it.',
  'Llega un mensaje por Instagram': 'An Instagram message arrives', 'Sin cuenta conectada': 'No account connected',
  'Un mensaje directo nuevo de un cliente. Si escribe varios seguidos, espera unos segundos y contesta a todos juntos.':
    'A new direct message from a client. If they send several in a row, it waits a few seconds and answers them together.',
  'Esperar antes de contestar': 'Wait before replying', 'Así junta los mensajes seguidos y no parece un robot instantáneo.': 'So it groups consecutive messages and doesn’t feel like an instant robot.',
  'Al momento': 'Immediately', '{n} segundo': '{n} second', '{n} segundos': '{n} seconds',
  'Cuándo contesta': 'When it replies', 'Siempre, a cualquier hora': 'Always, at any time',
  'Fuera de horario: {dias} de {desde} a {hasta} contestáis vosotros': 'Outside office hours: {dias} from {desde} to {hasta} you reply yourselves',
  'Puede contestar siempre, o solo cuando no estáis (noches, fines de semana…). Hora de Madrid.': 'It can reply always, or only when you’re away (nights, weekends…). Madrid time.',
  'Siempre': 'Always', 'Solo fuera de horario': 'Only outside office hours', 'Días de oficina': 'Office days',
  'Martes': 'Tuesday', 'Miércoles': 'Wednesday', 'Jueves': 'Thursday', 'Viernes': 'Friday', 'Sábado': 'Saturday',
  'En ese horario no contesta: lo hacéis vosotros.': 'During those hours it doesn’t reply: you do.',
  'Nadie del despacho la está atendiendo': 'Nobody at the firm is handling it',
  'Se calla {n} hora después de que contestéis': 'Stays quiet for {n} hour after you reply', 'Se calla {n} horas después de que contestéis': 'Stays quiet for {n} hours after you reply',
  'Contesta aunque hayáis contestado': 'Replies even if you have replied',
  'Si alguien del despacho ha contestado hace poco (desde Vantia o desde Instagram), el asistente no se mete. También se puede pausar en cada conversación, desde el chat.':
    'If someone at the firm has replied recently (from Vantia or from Instagram), the assistant stays out. It can also be paused in each conversation, from the chat.',
  'Callarse tras vuestra respuesta': 'Stay quiet after your reply', '{n} hora': '{n} hour', '{n} horas': '{n} hours',
  'Máximo al día por conversación': 'Daily maximum per conversation', '{n} respuesta': '{n} reply', '{n} respuestas': '{n} replies',
  'La IA contesta lo básico': 'The AI answers the basics',
  'Contacto, horario, citas y {n} pregunta frecuente': 'Contact, hours, appointments and {n} FAQ', 'Contacto, horario, citas y {n} preguntas frecuentes': 'Contact, hours, appointments and {n} FAQs',
  'Solo contesta con lo que pongas aquí: datos de contacto, horario, cómo pedir cita y vuestras preguntas frecuentes. Nunca da asesoramiento jurídico, plazos, probabilidades ni precios que no estén aquí. Contesta en el idioma del cliente.':
    'It only answers with what you put here: contact details, opening hours, how to book and your FAQs. It never gives legal advice, deadlines, chances of success or prices that aren’t here. It replies in the client’s language.',
  'Nombre del asistente': 'Assistant name', 'Asistente virtual': 'Virtual assistant', 'Decir que es un asistente automático': 'Say it is an automated assistant',
  'Datos de contacto': 'Contact details', 'Horario de atención': 'Opening hours',
  'Lunes a viernes de 9:00 a 14:00 y de 16:00 a 19:00': 'Monday to Friday 9:00–14:00 and 16:00–19:00',
  'Cómo pedir cita': 'How to book an appointment', 'Llamando al teléfono, o dejando aquí tu nombre y un teléfono': 'By phone, or by leaving your name and a phone number here',
  'Lo que dejes vacío se toma de Mi Despacho (teléfono, correo y web).': 'Anything left empty is taken from My Firm (phone, email and website).',
  'Preguntas frecuentes': 'FAQs', 'Añadir pregunta': 'Add question',
  'Por ejemplo: «¿Cuánto cuesta la primera consulta?», «¿Qué áreas lleváis?», «¿Atendéis por videollamada?».': 'For example: “How much is the first consultation?”, “Which areas do you cover?”, “Do you offer video calls?”.',
  'Quitar pregunta': 'Remove question', 'Respuesta aprobada por el despacho': 'Answer approved by the firm',
  'Otras indicaciones (opcional)': 'Other instructions (optional)', 'Tono, temas que no debe tocar… Nunca puede saltarse lo de no asesorar.': 'Tone, topics to avoid… It can never skip the no-advice rule.',
  'Tutea al cliente. No hables de casos de otros clientes.': 'Be informal with the client. Don’t talk about other clients’ cases.',
  'Probar el asistente': 'Try the assistant', 'Me han despedido, ¿cuánto me corresponde?': 'I’ve been dismissed, how much am I owed?',
  '(No contestaría: no hace falta)': '(It wouldn’t reply: no need)', 'Con lo que tienes sin guardar. No se envía nada a Instagram.': 'Using your unsaved changes. Nothing is sent to Instagram.',
  'No se pudo probar': 'Could not test',
  'Siempre lo deja para el abogado': 'Always leaves it for the lawyer',
  'Para darte una respuesta concreta sobre tu caso, tiene que revisarlo uno de nuestros abogados. Si nos dejas tu nombre y un teléfono, te contactamos lo antes posible.':
    'To give you a specific answer about your case, one of our lawyers needs to review it. If you leave us your name and a phone number, we’ll contact you as soon as possible.',
  'Toda respuesta termina con este texto (traducido si el cliente escribe en otro idioma): la consulta siempre queda incompleta para que la revise el abogado de turno.':
    'Every reply ends with this text (translated if the client writes in another language): the enquiry is always left incomplete so the on-duty lawyer reviews it.',
  'Texto de cierre': 'Closing text',
  'Avisar al abogado de turno': 'Notify the on-duty lawyer', 'Elige quién está de turno': 'Choose who is on duty',
  'Cada conversación nueva se asigna al siguiente de la lista (por turnos) y le llega un aviso para que la revise. La misma conversación sigue siempre con el mismo.':
    'Each new conversation goes to the next person on the list (in rotation), who gets a notification to review it. The same conversation always stays with the same person.',
  'Abogados de turno (en orden)': 'On-duty lawyers (in order)',
  // Chat
  'Respuesta automática del asistente': 'Automatic reply from the assistant',
  'El asistente con IA contesta lo básico en esta conversación. Pulsa para pausarlo aquí.': 'The AI assistant answers the basics in this conversation. Click to pause it here.',
  'El asistente está pausado en esta conversación. Pulsa para reactivarlo.': 'The assistant is paused in this conversation. Click to turn it back on.',
  'Asistente activo': 'Assistant on', 'Asistente pausado': 'Assistant paused', 'De turno:': 'On duty:',
  // Persona e IA sin pisarse (03/12/2026)
  'En cuanto contestáis, la conversación es vuestra': 'Once you reply, the conversation is yours',
  'Se calla {plazo} después de que contestéis': 'Stays quiet for {plazo} after you reply',
  'En cuanto alguien del despacho contesta (desde Vantia o desde Instagram), la conversación pasa a ser suya y el asistente no se mete. Tampoco se adelanta si alguien está escribiendo, y antes de enviar vuelve a comprobarlo. Para devolvérsela al asistente, pulsa «Lo lleváis vosotros» en el chat. También se puede pausar en cada conversación.':
    'As soon as someone at the firm replies (from Vantia or from Instagram), the conversation becomes theirs and the assistant stays out. It also won’t jump in while someone is typing, and it checks again right before sending. To hand it back to the assistant, click “You’re handling it” in the chat. It can also be paused in each conversation.',
  'Hasta reactivarlo (30 días)': 'Until turned back on (30 days)', '{n} día': '{n} day', '{n} días': '{n} days',
  'Habéis contestado vosotros, así que el asistente no se mete en esta conversación. Pulsa para devolvérsela al asistente.':
    'You have replied yourselves, so the assistant stays out of this conversation. Click to hand it back to the assistant.',
  'Lo lleváis vosotros': 'You’re handling it',
  // Servidor
  'Conecta primero la cuenta de Instagram en Comunicación Externa.': 'First connect the Instagram account in External Communication.',
  'Escribe una pregunta de ejemplo.': 'Write a sample question.',
  'La IA (Gemini) no está configurada en el servidor.': 'The AI (Gemini) is not configured on the server.',
  // Disparador de automatizaciones propias
  'El asistente de Instagram contesta': 'The Instagram assistant replies',
  'Después de cada respuesta automática del asistente con IA a un mensaje de Instagram.': 'After each automatic reply from the AI assistant to an Instagram message.',
  'Usuario de Instagram': 'Instagram user', 'Lo que preguntó': 'What they asked', 'Lo que contestó el asistente': 'What the assistant replied', 'Abogado de turno': 'On-duty lawyer',
});
