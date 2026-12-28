/* wowcast Remote — idiomas. El texto original está en español; si el móvil no está en español
 * se muestra en inglés. L('texto') traduce frases; tx() también entiende mensajes con números. */
'use strict';

const LANG_EN = !String(navigator.language || 'es').toLowerCase().startsWith('es');

const EN = {
  // Página
  'wowcast Remote': 'wowcast Remote', 'Conectando…': 'Connecting…', 'Vincula tu TV': 'Link your TV',
  'En la app wowcast de tu Fire TV o Google TV abre': 'In the wowcast app on your Fire TV or Google TV open',
  'Vincular móvil': 'Link phone', 'y escanea el código QR con la cámara de este teléfono.': 'and scan the QR code with this phone\'s camera.',
  'Esperando a la TV…': 'Waiting for the TV…', 'Toca o desliza · mantén pulsado para repetir': 'Tap or swipe · hold to repeat',
  'Atrás': 'Back', 'Inicio': 'Home', 'Play/Pausa': 'Play/Pause', 'Canal −': 'Channel −', 'Último': 'Last', 'Canal +': 'Channel +',
  'Silencio': 'Mute', 'Números': 'Numbers', 'Sorpresa': 'Surprise', 'Di un canal: "pon noticias"': 'Say a channel: "put news"',
  'Películas y series': 'Movies and series', 'La TV está cargando el catálogo…': 'The TV is loading the catalog…', 'Serie': 'Series', 'Película': 'Movie', '▶ Reproduciendo en la TV': '▶ Playing on the TV', 'Abriendo en la TV': 'Opening on the TV',
  'Mando': 'Remote', 'Canales': 'Channels', 'Enviar': 'Send', 'Más': 'More', 'Editar': 'Edit',
  'Modo edición: toca un canal para renombrarlo, cambiarlo de grupo, moverlo o eliminarlo. Los canales del catálogo no se pueden editar.':
    'Edit mode: tap a channel to rename it, change its group, move it or delete it. Catalog channels can\'t be edited.',
  'Cargando lista de la TV…': 'Loading the TV\'s list…', 'Enviar video o stream': 'Send video or stream', 'Pegar': 'Paste',
  'Ver en TV': 'Watch on TV', 'Guardar': 'Save', 'Truco: instala esta página como app (menú ⋮ →': 'Tip: install this page as an app (menu ⋮ →',
  'Instalar app': 'Install app', ') y en YouTube usa': ') and in YouTube use', 'Compartir → wowcast': 'Share → wowcast',
  'Lista IPTV (M3U)': 'IPTV playlist (M3U)', 'Cargar URL': 'Load URL', 'Subir archivo': 'Upload file', 'World IPTV': 'World IPTV',
  'Abre en la TV el explorador de canales gratuitos por país, categoría o idioma.': 'Opens the TV\'s browser of free channels by country, category or language.',
  'Abrir en la TV': 'Open on TV', 'Temporizador de apagado': 'Sleep timer', 'Salud de canales': 'Channel health',
  'La TV revisa qué canales están caídos y los oculta.': 'The TV checks which channels are offline and hides them.',
  'Revisar ahora': 'Check now', 'Copia de seguridad': 'Backup',
  'Guarda en este móvil tus listas, favoritos y el orden de los canales de la TV, o restaura una copia anterior.':
    'Save the TV\'s playlists, favorites and channel order on this phone, or restore an earlier backup.',
  'Guardar copia': 'Save backup', 'Restaurar': 'Restore', '¿Qué quieres ver?': 'What do you want to watch?', 'Toca el': 'Tap the',
  '🎤 micrófono de tu teclado': '🎤 microphone on your keyboard',
  'y di, por ejemplo, "noticias", "canal 12" o "ESPN". También puedes escribirlo.': 'and say, for example, "news", "channel 12" or "ESPN". You can also type it.',
  'Cancelar': 'Cancel', '¿Restaurar esta copia?': 'Restore this backup?',
  'Se reemplazarán las listas, favoritos y el orden de canales que hay ahora en la TV. Esta acción no se puede deshacer.':
    'The TV\'s current playlists, favorites and channel order will be replaced. This can\'t be undone.',
  'Sí, restaurar': 'Yes, restore', 'Pegar enlace': 'Paste link', 'Mantén pulsado el recuadro y toca': 'Long-press the box and tap',
  '. El enlace se detecta solo.': '. The link is detected automatically.', 'Usar enlace': 'Use link', 'Editar canal': 'Edit channel',
  'Nombre': 'Name', 'Grupo': 'Group', '⤒ Al inicio': '⤒ To top', '↑ Subir': '↑ Up', '↓ Bajar': '↓ Down', 'Eliminar': 'Delete', 'Cerrar': 'Close',
  // Campos
  'Ver en cuadrícula': 'Grid view', 'Ver en lista': 'List view', 'Borrar búsqueda': 'Clear search', 'Quitar filtro': 'Remove filter',
  'Buscar canal…': 'Search channel…', 'Nombre (opcional)': 'Name (optional)', 'Di o escribe un canal…': 'Say or type a channel…',
  'Mantén pulsado aquí → Pegar': 'Long-press here → Paste', 'Nombre del canal': 'Channel name',
  // Estado y avisos
  'Conectando (Wi-Fi)…': 'Connecting (Wi-Fi)…', 'Conectado · Wi-Fi': 'Connected · Wi-Fi', 'PIN incorrecto': 'Wrong PIN',
  'Conectando (internet)…': 'Connecting (internet)…', 'Conectado · internet': 'Connected · internet', 'La TV no está conectada': 'The TV is not connected',
  'Conectado por internet: para enviar videos y fotos, el móvil tiene que estar en la misma Wi-Fi que la TV.': 'Connected over the internet: to send videos and photos, your phone must be on the same Wi-Fi as the TV.',
  'Los videos y fotos se envían por Wi-Fi. ¿Abrir el mando por Wi-Fi? El móvil tiene que estar en la misma Wi-Fi que la TV.': 'Videos and photos are sent over Wi-Fi. Open the remote over Wi-Fi? Your phone must be on the same Wi-Fi as the TV.',
  'Conecta la TV a Wi-Fi y vuelve a escanear el código': 'Connect the TV to Wi-Fi and scan the code again',
  'Bloqueado 5 min': 'Blocked 5 min', 'TV no responde': 'TV not responding', 'Sin vincular': 'Not linked', 'Conectado': 'Connected',
  'PIN incorrecto: vuelve a escanear el QR': 'Wrong PIN: scan the QR again', 'No se pudo contactar la TV': 'Couldn\'t reach the TV',
  ' · en el inicio': ' · on home', '⏸ En pausa': '⏸ Paused', 'Sin temporizador': 'No timer', 'Todos': 'All', '⭐ Favoritos': '⭐ Favorites',
  'La TV aún no tiene canales. Agrega desde World IPTV o envía una lista.': 'The TV has no channels yet. Add them from World IPTV or send a playlist.',
  'Ahora:': 'Now:', '▶ Cambiando de canal': '▶ Changing channel', 'Primero vincula tu TV': 'Link your TV first',
  'Temporizador cancelado': 'Timer cancelled', 'Escuchando…': 'Listening…', 'Di o escribe un canal': 'Say or type a channel',
  '📋 Enlace pegado': '📋 Link pasted', 'No encontré un enlace en el texto': 'I didn\'t find a link in the text',
  'Pega un enlace válido': 'Paste a valid link', '💾 Guardado en la TV': '💾 Saved on the TV', '▶ Enviado a la TV': '▶ Sent to the TV',
  'URL de lista no válida': 'Invalid playlist URL', '📥 La TV está descargando la lista': '📥 The TV is downloading the playlist',
  '📤 Lista enviada a la TV': '📤 Playlist sent to the TV', 'Archivo muy grande (máx. 5 MB).': 'File too large (max. 5 MB).',
  '💾 Copia guardada en Descargas': '💾 Backup saved to Downloads', 'Error al descargar la copia': 'Error downloading the backup',
  'El archivo no es una copia de wowcast': 'The file is not a wowcast backup', '✅ Copia restaurada en la TV': '✅ Backup restored on the TV',
  'Archivo de copia no válido': 'Invalid backup file', 'No se pudo enviar la copia': 'Couldn\'t send the backup',
  '📺 Enviado a la TV': '📺 Sent to the TV', 'Listo': 'Done', 'Los canales del catálogo no se pueden editar': 'Catalog channels can\'t be edited',
  '¿Seguro? Toca otra vez': 'Sure? Tap again', 'Lista': 'Playlist', 'Móvil': 'Phone',
  // Aceptar móviles, reproducción, recientes y destacados
  'Acepta este móvil en la TV': 'Accept this phone on the TV', 'La TV no aceptó este móvil': 'The TV didn\'t accept this phone',
  'Primero acepta este móvil en la TV': 'First accept this phone on the TV',
  'En la TV aparece un aviso: pulsa «Permitir» para usar este móvil como mando.': 'A message appears on the TV: press “Allow” to use this phone as a remote.',
  'La TV no aceptó este móvil. Si fue un error, vuelve a pedir permiso.': 'The TV didn\'t accept this phone. If that was a mistake, ask again.',
  'Pedir permiso otra vez': 'Ask again',
  'Enviar a la TV': 'Send to the TV',
  'Reintentar ahora': 'Retry now', 'El PIN cambió: toca «Conectar con PIN»': 'The PIN changed: tap “Connect with PIN”', 'Conectar con PIN': 'Connect with PIN', 'Conectar': 'Connect', 'Reconectando…': 'Reconnecting…', 'Conectando con la TV…': 'Connecting to the TV…',
  'El PIN de la TV cambió (se generó un código nuevo). Escribe el PIN que aparece en la TV, en «Vincular móvil».': 'The TV\'s PIN changed (a new code was generated). Enter the PIN shown on the TV under “Link phone”.',
  'No hay conexión con la TV. Abre wowcast en la TV y revisa que tenga internet. Si en la TV se generó un código nuevo, conéctate con el PIN.': 'No connection with the TV. Open wowcast on the TV and check it has internet. If a new code was generated on the TV, connect with the PIN.',
  'Escribe el PIN de 6 números que aparece en la TV, en «Vincular móvil». El móvil tiene que estar en la misma Wi-Fi que la TV.': 'Enter the 6-digit PIN shown on the TV under “Link phone”. Your phone must be on the same Wi-Fi as the TV.',
  'El PIN tiene 6 números': 'The PIN has 6 digits', 'PIN incorrecto. Revisa el que aparece en la TV.': 'Wrong PIN. Check the one shown on the TV.',
  'No conozco la dirección de la TV en tu Wi-Fi. Escanea el código QR de la TV.': 'I don\'t know the TV\'s address on your Wi-Fi. Scan the TV\'s QR code.', 'Mira la TV: aparecerá la pregunta': 'Look at the TV: the question will appear',
  'Audio': 'Audio', 'Subtítulos': 'Subtitles', 'Desactivados': 'Off', 'Episodios': 'Episodes', 'Siguiente episodio': 'Next episode',
  '⏭ Siguiente episodio': '⏭ Next episode', 'Cargando episodios…': 'Loading episodes…', 'Visto': 'Watched', 'No hay episodios para mostrar.': 'No episodes to show.',
  'Revisando canales…': 'Checking channels…', 'Empezando la revisión…': 'Starting the check…', 'Última revisión:': 'Last check:',
  'La TV ya está revisando los canales': 'The TV is already checking the channels', '🩺 La TV está revisando los canales…': '🩺 The TV is checking the channels…',
  '🔕 Recordatorio quitado': '🔕 Reminder removed', '🔔 La TV te avisará cuando empiece': '🔔 The TV will remind you when it starts',
  'EN VIVO': 'LIVE', 'Patrocinado': 'Sponsored', '🕘 Recientes': '🕘 Recent', '✨ Destacados de hoy': '✨ Today\'s highlights',
  'Cruceta': 'D-pad', 'Touchpad': 'Touchpad', 'Desliza para moverte · toca para OK': 'Swipe to move · tap for OK', 'mantén pulsado para Atrás': 'hold for Back',
  '🌍 Abriendo World IPTV en la TV': '🌍 Opening World IPTV on the TV',
  'Nombre de la lista (opcional)': 'Playlist name (optional)',
  'Listas en la TV · toca una para cambiarle el nombre': 'Playlists on the TV · tap one to rename it',
  'Nuevo nombre de la lista': 'New playlist name',
  'La TV aún no tiene canales. Envía tu lista M3U desde aquí.': 'The TV has no channels yet. Send your M3U playlist from here.',
  'Esta opción no está disponible en esta versión': 'This option isn\'t available in this version',
  'Desde tu móvil': 'From your phone', 'Video de la galería': 'Gallery video', 'Fotos': 'Photos',
  'Se ve en la TV por tu Wi-Fi y se borra al terminar. Nada sale a internet.': 'It plays on the TV over your Wi-Fi and is deleted afterwards. Nothing goes to the internet.',
  'Enviando a la TV…': 'Sending to the TV…', 'Espera a que termine el envío': 'Wait for the current upload to finish',
  'Archivo demasiado grande': 'File too large', 'No se pudo enviar a la TV': 'Couldn\'t send to the TV',
  '▶ Reproduciendo en la TV': '▶ Playing on the TV', '🖼️ Fotos en la TV': '🖼️ Photos on the TV',
  'No hay espacio suficiente en la TV': 'Not enough free space on the TV',
};

function L(s) { return LANG_EN ? (EN[s] != null ? EN[s] : s) : s; }

/** Traduce también mensajes que llevan números o nombres. */
function tx(s) {
  if (!LANG_EN || s == null) return s;
  s = String(s);
  if (EN[s] != null) return EN[s];
  let m;
  if ((m = s.match(/^Canal (.+)$/))) return 'Channel ' + m[1];
  if ((m = s.match(/^⏾ Apagado en (\d+) min$/))) return '⏾ Off in ' + m[1] + ' min';
  if ((m = s.match(/^📺 Buscando “(.*)” en la TV$/))) return '📺 Searching “' + m[1] + '” on the TV';
  if ((m = s.match(/^No se pudo obtener la copia \((\d+)\)$/))) return 'Couldn\'t get the backup (' + m[1] + ')';
  if ((m = s.match(/^Se apagará a las (.+)$/))) return 'Turns off at ' + m[1];
  if ((m = s.match(/^App de TV v(.+)$/))) return 'TV app v' + m[1];
  if ((m = s.match(/^(\d+) canales$/))) return m[1] + ' channels';
  if ((m = s.match(/^Revisando (\d+) de (\d+) canales…$/))) return 'Checking ' + m[1] + ' of ' + m[2] + ' channels…';
  if ((m = s.match(/^Temporada (.+)$/))) return 'Season ' + m[1];
  if ((m = s.match(/^Podrás pedirlo otra vez en (\d+) s$/))) return 'You can ask again in ' + m[1] + ' s';
  if ((m = s.match(/^Episodio (.+)$/))) return 'Episode ' + m[1];
  if ((m = s.match(/^Patrocinado · (.+)$/))) return 'Sponsored · ' + m[1];
  if ((m = s.match(/^… y (\d+) más\. Usa la búsqueda\.$/))) return '… and ' + m[1] + ' more. Use search.';
  return s;
}

/** Traduce los textos fijos de la página (nodos de texto y placeholders). */
function translatePage() {
  if (!LANG_EN) return;
  document.documentElement.lang = 'en';
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  nodes.forEach((n) => {
    const raw = n.nodeValue; const t = raw.trim();
    if (t && EN[t] != null) n.nodeValue = raw.replace(t, EN[t]);
  });
  document.querySelectorAll('[aria-label]').forEach((el) => { const p = el.getAttribute('aria-label'); if (EN[p] != null) el.setAttribute('aria-label', EN[p]); });
  document.querySelectorAll('[placeholder]').forEach((el) => { const p = el.getAttribute('placeholder'); if (EN[p] != null) el.setAttribute('placeholder', EN[p]); });
  document.title = L(document.title);
}
document.addEventListener('DOMContentLoaded', translatePage);
