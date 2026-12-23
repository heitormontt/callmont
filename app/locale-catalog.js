'use strict';

// Source (pt-BR) | pt-PT | en-US | es-ES | fr-FR | de-DE. = explicitly shares the source wording.
const translationRows = `
@ de usuário|Nome de utilizador (@)|Username (@)|Nombre de usuario (@)|Nom d’utilisateur (@)|Benutzername (@)
@seu_usuario|@o_seu_nome|@your_username|@tu_usuario|@votre_identifiant|@dein_benutzername
@usuário|@utilizador|@username|@usuario|@identifiant|@benutzername
3–24 caracteres. Letras sem acento, números ou _.|3–24 caracteres. Letras sem acentos, números ou _.|3–24 characters. Letters without accents, numbers, or _.|3–24 caracteres. Letras sin tilde, números o _.|3 à 24 caractères. Lettres sans accent, chiffres ou _.|3–24 Zeichen. Buchstaben ohne Akzent, Zahlen oder _.
Abrir conversa|=|Open chat|Abrir chat|Ouvrir la conversation|Chat öffnen
Abrir no Gmail|=|Open in Gmail|Abrir en Gmail|Ouvrir dans Gmail|In Gmail öffnen
Aceitar|=|Accept|Aceptar|Accepter|Annehmen
Adicionar amigo|=|Add friend|Añadir amigo|Ajouter un ami|Freund hinzufügen
Adicionar foto|=|Add photo|Añadir foto|Ajouter une photo|Foto hinzufügen
Adicionar imagem|=|Add image|Añadir imagen|Ajouter une image|Bild hinzufügen
Adicione seu primeiro amigo|Adicione o seu primeiro amigo|Add your first friend|Añade a tu primer amigo|Ajoutez votre premier ami|Füge deinen ersten Freund hinzu
Ajuda|=|Help|Ayuda|Aide|Hilfe
Ajusta o ganho do microfone enviado na chamada.|Ajusta o ganho do microfone durante a chamada.|Adjusts the microphone gain sent to the call.|Ajusta la ganancia del micrófono durante la llamada.|Règle le gain du micro envoyé pendant l’appel.|Regelt die Mikrofonverstärkung im Anruf.
Alterar|=|Change|Cambiar|Modifier|Ändern
Alterar atalho do microfone|=|Change microphone shortcut|Cambiar atajo del micrófono|Modifier le raccourci du micro|Mikrofon-Tastenkürzel ändern
Alterar atalho do áudio recebido|=|Change incoming audio shortcut|Cambiar atajo del audio entrante|Modifier le raccourci du son entrant|Tastenkürzel für eingehenden Ton ändern
Alternar tela cheia|Alternar ecrã inteiro|Toggle full screen|Alternar pantalla completa|Basculer en plein écran|Vollbild umschalten
Amigos|=|Friends|Amigos|Amis|Freunde
Ampliar|=|Enlarge|Ampliar|Agrandir|Vergrößern
Atalhos|=|Shortcuts|Atajos|Raccourcis|Tastenkürzel
Buscar|Pesquisar|Search|Buscar|Rechercher|Suchen
Buscar pelo @|Pesquisar pelo @|Search by @username|Buscar por @usuario|Rechercher par @identifiant|Nach @Benutzername suchen
Busque pelo @ para enviar uma solicitação.|Pesquise pelo @ para enviar um pedido.|Search by @username to send a friend request.|Busca por @usuario para enviar una solicitud.|Recherchez par @identifiant pour envoyer une demande.|Suche nach einem @Benutzernamen, um eine Anfrage zu senden.
Cancelar|=|Cancel|Cancelar|Annuler|Abbrechen
Cancelar chamada|=|Cancel call|Cancelar llamada|Annuler l’appel|Anruf abbrechen
Carregando amizades e solicitações…|A carregar amigos e pedidos…|Loading friends and requests…|Cargando amigos y solicitudes…|Chargement des amis et des demandes…|Freunde und Anfragen werden geladen…
Carregando conversas…|A carregar conversas…|Loading chats…|Cargando chats…|Chargement des conversations…|Chats werden geladen…
Carregando sua conta…|A carregar a sua conta…|Loading your account…|Cargando tu cuenta…|Chargement de votre compte…|Dein Konto wird geladen…
Carregar mensagens anteriores|=|Load earlier messages|Cargar mensajes anteriores|Charger les messages précédents|Ältere Nachrichten laden
Chamada de voz recebida|=|Incoming voice call|Llamada de voz entrante|Appel vocal entrant|Eingehender Sprachanruf
Chamada recebida|=|Incoming call|Llamada entrante|Appel entrant|Eingehender Anruf
Chamada recebida no Callmont|=|Incoming call on Callmont|Llamada entrante en Callmont|Appel entrant sur Callmont|Eingehender Anruf in Callmont
Compartilhar tela|Partilhar ecrã|Share screen|Compartir pantalla|Partager l’écran|Bildschirm teilen
Compartilhar áudio|Partilhar áudio|Share audio|Compartir audio|Partager le son|Ton teilen
Conectando…|A ligar…|Connecting…|Conectando…|Connexion…|Verbindung wird aufgebaut…
Configurações|Definições|Settings|Ajustes|Paramètres|Einstellungen
Configurações de perfil|Definições do perfil|Profile settings|Ajustes del perfil|Paramètres du profil|Profileinstellungen
Configurações de áudio|Definições de áudio|Audio settings|Ajustes de audio|Paramètres audio|Audioeinstellungen
Continuar como|=|Continue as|Continuar como|Continuer en tant que|Weiter als
Controles da chamada|Controlos da chamada|Call controls|Controles de llamada|Commandes de l’appel|Anrufsteuerung
Controles de áudio|Controlos de áudio|Audio controls|Controles de audio|Commandes audio|Audiosteuerung
Conversas|=|Chats|Chats|Conversations|Chats
Criar conta|=|Create account|Crear cuenta|Créer un compte|Konto erstellen
Criar grupo|=|Create group|Crear grupo|Créer un groupe|Gruppe erstellen
E-mail|=|Email|Correo electrónico|Adresse e-mail|E-Mail
Encontrou um problema no Callmont? Conte o que aconteceu por e-mail.|Encontrou um problema no Callmont? Diga-nos o que aconteceu por e-mail.|Found a problem in Callmont? Tell us what happened by email.|¿Has encontrado un problema en Callmont? Cuéntanos qué pasó por correo.|Vous avez rencontré un problème dans Callmont ? Décrivez-le par e-mail.|Ein Problem in Callmont gefunden? Beschreibe es uns per E-Mail.
Entrar|=|Sign in|Iniciar sesión|Se connecter|Anmelden
Enviadas|=|Sent|Enviadas|Envoyées|Gesendet
Enviar|=|Send|Enviar|Envoyer|Senden
Escolha uma fonte para ver as opções de áudio.|=|Choose a source to see its audio options.|Elige una fuente para ver sus opciones de audio.|Choisissez une source pour afficher ses options de son.|Wähle eine Quelle, um ihre Audiooptionen anzuzeigen.
Fechar|=|Close|Cerrar|Fermer|Schließen
Fechar grupo|=|Close group|Cerrar grupo|Fermer le groupe|Gruppe schließen
Fechar perfil|=|Close profile|Cerrar perfil|Fermer le profil|Profil schließen
Fontes de transmissão|=|Sharing sources|Fuentes de transmisión|Sources de partage|Freigabequellen
Funcionam com o Callmont em foco. Combine Ctrl com Shift ou Alt e uma letra ou número.|Funcionam quando o Callmont está em primeiro plano. Combine Ctrl com Shift ou Alt e uma letra ou um número.|Shortcuts work while Callmont is focused. Combine Ctrl with Shift or Alt and a letter or number.|Funcionan cuando Callmont está en primer plano. Combina Ctrl con Mayús o Alt y una letra o un número.|Les raccourcis fonctionnent quand Callmont est au premier plan. Combinez Ctrl avec Maj ou Alt et une lettre ou un chiffre.|Tastenkürzel funktionieren, wenn Callmont fokussiert ist. Kombiniere Strg mit Umschalt oder Alt und einem Buchstaben oder einer Ziffer.
Histórico da conversa|=|Chat history|Historial del chat|Historique de la conversation|Chatverlauf
Idioma|=|Language|Idioma|Langue|Sprache
Idioma do aplicativo|Idioma da aplicação|App language|Idioma de la aplicación|Langue de l’application|App-Sprache
Iniciar transmissão|=|Start sharing|Iniciar transmisión|Démarrer le partage|Freigabe starten
Já tem uma conta?|=|Already have an account?|¿Ya tienes una cuenta?|Vous avez déjà un compte ?|Du hast schon ein Konto?
Ligar|=|Call|Llamar|Appeler|Anrufen
Lista de amigos|=|Friends list|Lista de amigos|Liste d’amis|Freundesliste
Lista de conversas|=|Chat list|Lista de chats|Liste des conversations|Chatliste
Membros|=|Members|Miembros|Membres|Mitglieder
Mensagem|=|Message|Mensaje|Message|Nachricht
Mensagens pendentes|=|Pending messages|Mensajes pendientes|Messages en attente|Ausstehende Nachrichten
Microfone de entrada|=|Input microphone|Micrófono de entrada|Microphone d’entrée|Eingabemikrofon
Mostrar senha|Mostrar palavra-passe|Show password|Mostrar contraseña|Afficher le mot de passe|Passwort anzeigen
Mutar ou reativar o microfone|Silenciar ou reativar o microfone|Mute or unmute the microphone|Silenciar o reactivar el micrófono|Couper ou réactiver le micro|Mikrofon stumm- oder einschalten
Nenhuma conversa ainda. Abra o perfil de um amigo para enviar a primeira mensagem.|Ainda não tem conversas. Abra o perfil de um amigo para enviar a primeira mensagem.|No chats yet. Open a friend’s profile to send your first message.|Aún no hay chats. Abre el perfil de un amigo para enviar el primer mensaje.|Aucune conversation pour le moment. Ouvrez le profil d’un ami pour envoyer votre premier message.|Noch keine Chats. Öffne das Profil eines Freundes, um deine erste Nachricht zu senden.
Nenhuma conversa selecionada|=|No chat selected|Ningún chat seleccionado|Aucune conversation sélectionnée|Kein Chat ausgewählt
Nenhuma mensagem nesta conversa.|=|No messages in this chat.|No hay mensajes en este chat.|Aucun message dans cette conversation.|Keine Nachrichten in diesem Chat.
Nenhuma solicitação enviada.|Nenhum pedido enviado.|No sent requests.|No hay solicitudes enviadas.|Aucune demande envoyée.|Keine gesendeten Anfragen.
Nenhuma solicitação recebida.|Nenhum pedido recebido.|No incoming requests.|No hay solicitudes recibidas.|Aucune demande reçue.|Keine eingegangenen Anfragen.
Nenhuma tela compartilhada|Nenhum ecrã partilhado|No screen shared|Ninguna pantalla compartida|Aucun écran partagé|Kein Bildschirm geteilt
Nome de exibição|Nome a apresentar|Display name|Nombre visible|Nom affiché|Anzeigename
Nome de usuário|Nome de utilizador|Username|Nombre de usuario|Nom d’utilisateur|Benutzername
Nome do grupo|=|Group name|Nombre del grupo|Nom du groupe|Gruppenname
Novo grupo|=|New group|Nuevo grupo|Nouveau groupe|Neue Gruppe
Nível do microfone|=|Microphone level|Nivel del micrófono|Niveau du micro|Mikrofonpegel
Opções do microfone|=|Microphone options|Opciones del micrófono|Options du micro|Mikrofonoptionen
Padrão do Windows|Predefinição do Windows|Windows default|Predeterminado de Windows|Par défaut dans Windows|Windows-Standard
Participantes|=|Participants|Participantes|Participants|Teilnehmende
Perfil|=|Profile|Perfil|Profil|Profil
Permissões do Windows|=|Windows permissions|Permisos de Windows|Autorisations Windows|Windows-Berechtigungen
Pessoas na chamada|=|People in the call|Personas en la llamada|Personnes dans l’appel|Personen im Anruf
Primeira vez no Callmont?|=|New to Callmont?|¿Es tu primera vez en Callmont?|Vous découvrez Callmont ?|Neu bei Callmont?
Taxa de quadros|Taxa de fotogramas|Frame rate|Tasa de fotogramas|Fréquence d’images|Bildrate
Páginas|=|Pages|Páginas|Pages|Seiten
Recebidas|=|Received|Recibidas|Reçues|Empfangen
Reconectar sessão|Restabelecer sessão|Reconnect session|Reconectar sesión|Reconnecter la session|Sitzung erneut verbinden
Recusar|=|Decline|Rechazar|Refuser|Ablehnen
Remover|=|Remove|Eliminar|Retirer|Entfernen
Remover imagem|=|Remove image|Eliminar imagen|Retirer l’image|Bild entfernen
Resolução máxima|=|Maximum resolution|Resolución máxima|Résolution maximale|Maximale Auflösung
Restaurar atalhos padrão|Restaurar os atalhos predefinidos|Restore default shortcuts|Restaurar atajos predeterminados|Rétablir les raccourcis par défaut|Standard-Tastenkürzel wiederherstellen
Sair|=|Leave|Salir|Quitter|Verlassen
Sair da chamada|=|Leave call|Salir de la llamada|Quitter l’appel|Anruf verlassen
Sair da conta|Terminar sessão|Sign out|Cerrar sesión|Se déconnecter|Abmelden
Sair do grupo|=|Leave group|Salir del grupo|Quitter le groupe|Gruppe verlassen
Salvar alterações|Guardar alterações|Save changes|Guardar cambios|Enregistrer les modifications|Änderungen speichern
Saída de áudio|=|Audio output|Salida de audio|Sortie audio|Audioausgabe
Selecione um amigo para ver o perfil.|Selecione um amigo para ver o seu perfil.|Select a friend to view their profile.|Selecciona a un amigo para ver su perfil.|Sélectionnez un ami pour voir son profil.|Wähle einen Freund aus, um sein Profil anzusehen.
Selecione uma conversa para ver as mensagens.|=|Select a chat to view its messages.|Selecciona un chat para ver sus mensajes.|Sélectionnez une conversation pour voir ses messages.|Wähle einen Chat aus, um seine Nachrichten zu sehen.
Senha|Palavra-passe|Password|Contraseña|Mot de passe|Passwort
Sensibilidade do microfone|=|Microphone sensitivity|Sensibilidad del micrófono|Sensibilité du micro|Mikrofonempfindlichkeit
Seu perfil|O seu perfil|Your profile|Tu perfil|Votre profil|Dein Profil
Seus amigos|Os seus amigos|Your friends|Tus amigos|Vos amis|Deine Freunde
Seus amigos, a uma chamada de distância.|Os seus amigos, à distância de uma chamada.|Your friends, just one call away.|Tus amigos, a una llamada de distancia.|Vos amis, à un appel de vous.|Deine Freunde sind nur einen Anruf entfernt.
Seções de configurações|Secções das definições|Settings sections|Secciones de ajustes|Sections des paramètres|Einstellungsbereiche
Silenciar microfone|=|Mute microphone|Silenciar micrófono|Couper le micro|Mikrofon stummschalten
Silenciar ou reativar o áudio recebido|=|Mute or unmute incoming audio|Silenciar o reactivar el audio entrante|Couper ou réactiver le son entrant|Eingehenden Ton stumm- oder einschalten
Silenciar tudo na chamada|=|Mute all call audio|Silenciar todo el audio de la llamada|Couper tout le son de l’appel|Gesamten Anrufton stummschalten
Silenciar voz|=|Mute voice|Silenciar voz|Couper la voix|Stimme stummschalten
Silenciar áudio recebido|Silenciar o áudio recebido|Mute incoming audio|Silenciar audio entrante|Couper le son entrant|Eingehenden Ton stummschalten
Solicitações|Pedidos|Requests|Solicitudes|Demandes|Anfragen
Solicitações de amizade|Pedidos de amizade|Friend requests|Solicitudes de amistad|Demandes d’amitié|Freundschaftsanfragen
Sons de chamada|=|Call sounds|Sonidos de llamada|Sons d’appel|Anruftöne
Supressão de ruído|=|Noise suppression|Supresión de ruido|Suppression du bruit|Rauschunterdrückung
Tela em exibição|Ecrã em exibição|Screen being shown|Pantalla en curso|Écran affiché|Angezeigter Bildschirm
Tentar novamente|=|Try again|Reintentar|Réessayer|Erneut versuchen
Testar microfone|=|Test microphone|Probar micrófono|Tester le micro|Mikrofon testen
Total de amigos|=|Total friends|Total de amigos|Nombre d’amis|Anzahl der Freunde
Transmissão|=|Screen share|Transmisión|Partage d’écran|Bildschirmfreigabe
Transmissão e participantes|=|Screen share and participants|Transmisión y participantes|Partage et participants|Bildschirmfreigabe und Teilnehmende
Trocar foto|Alterar fotografia|Change photo|Cambiar foto|Changer la photo|Foto ändern
Use de 3 a 24 letras sem acento, números ou _.|Use 3 a 24 letras sem acentos, números ou _.|Use 3 to 24 letters without accents, numbers, or _.|Usa entre 3 y 24 letras sin tilde, números o _.|Utilisez 3 à 24 lettres sans accent, chiffres ou _.|Verwende 3 bis 24 Buchstaben ohne Akzent, Zahlen oder _.
Use pelo menos 8 caracteres.|Utilize pelo menos 8 caracteres.|Use at least 8 characters.|Usa al menos 8 caracteres.|Utilisez au moins 8 caractères.|Verwende mindestens 8 Zeichen.
Use “Compartilhar tela” para iniciar uma transmissão.|Use «Partilhar ecrã» para iniciar uma transmissão.|Use “Share screen” to start sharing.|Usa «Compartir pantalla» para iniciar una transmisión.|Utilisez « Partager l’écran » pour démarrer le partage.|Wähle „Bildschirm teilen“, um die Freigabe zu starten.
Ver transmissão|=|View screen share|Ver transmisión|Voir le partage|Bildschirmfreigabe ansehen
Voltar|=|Back|Volver|Retour|Zurück
Voltar para conversas|Voltar às conversas|Back to chats|Volver a los chats|Revenir aux conversations|Zurück zu den Chats
Voltar à chamada|=|Return to call|Volver a la llamada|Revenir à l’appel|Zurück zum Anruf
Volume da transmissão|=|Screen share volume|Volumen de la transmisión|Volume du partage|Lautstärke der Bildschirmfreigabe
Silenciar áudio da transmissão|Silenciar o áudio da transmissão|Mute screen share audio|Silenciar el audio de la transmisión|Couper le son du partage|Ton der Bildschirmfreigabe stummschalten
Reativar áudio da transmissão|Reativar o áudio da transmissão|Unmute screen share audio|Reactivar el audio de la transmisión|Réactiver le son du partage|Ton der Bildschirmfreigabe einschalten
Volume da voz|=|Voice volume|Volumen de la voz|Volume de la voix|Sprachlautstärke
nome@exemplo.com|=|name@example.com|nombre@ejemplo.com|nom@exemple.com|name@beispiel.de
Áudio|=|Audio|Audio|Audio|Audio
Amizade adicionada.|=|Friend added.|Amigo añadido.|Ami ajouté.|Freund hinzugefügt.
Criador do grupo|=|Group creator|Creador del grupo|Créateur du groupe|Gruppengründer
Criando conta…|A criar conta…|Creating account…|Creando cuenta…|Création du compte…|Konto wird erstellt…
Entrando…|A iniciar sessão…|Signing in…|Iniciando sesión…|Connexion…|Anmeldung läuft…
Enviar solicitação|Enviar pedido|Send request|Enviar solicitud|Envoyer une demande|Anfrage senden
Escolha uma foto JPG, PNG ou WebP de até 8 MB.|Escolha uma fotografia JPG, PNG ou WebP até 8 MB.|Choose a JPG, PNG, or WebP photo up to 8 MB.|Elige una foto JPG, PNG o WebP de hasta 8 MB.|Choisissez une photo JPG, PNG ou WebP de 8 Mo maximum.|Wähle ein JPG-, PNG- oder WebP-Foto mit höchstens 8 MB.
Já são amigos|=|Already friends|Ya sois amigos|Déjà amis|Bereits befreundet
Não foi possível abrir a foto. Escolha outro arquivo.|Não foi possível abrir a fotografia. Escolha outro ficheiro.|Couldn’t open the photo. Choose another file.|No se pudo abrir la foto. Elige otro archivo.|Impossible d’ouvrir la photo. Choisissez un autre fichier.|Das Foto konnte nicht geöffnet werden. Wähle eine andere Datei.
Não foi possível abrir o Gmail. Copie o endereço para usar seu e-mail.|Não foi possível abrir o Gmail. Copie o endereço para usar o seu e-mail.|Couldn’t open Gmail. Copy the address to use your email app.|No se pudo abrir Gmail. Copia la dirección para usar tu correo.|Impossible d’ouvrir Gmail. Copiez l’adresse pour utiliser votre messagerie.|Gmail konnte nicht geöffnet werden. Kopiere die Adresse für dein E-Mail-Programm.
Ocultar senha|Ocultar palavra-passe|Hide password|Ocultar contraseña|Masquer le mot de passe|Passwort ausblenden
Solicitação cancelada.|Pedido cancelado.|Request canceled.|Solicitud cancelada.|Demande annulée.|Anfrage abgebrochen.
Solicitação enviada|Pedido enviado|Request sent|Solicitud enviada|Demande envoyée|Anfrage gesendet
Solicitação recebida|Pedido recebido|Request received|Solicitud recibida|Demande reçue|Anfrage erhalten
Solicitação recusada.|Pedido recusado.|Request declined.|Solicitud rechazada.|Demande refusée.|Anfrage abgelehnt.
Sua sessão expirou. Entre novamente.|A sua sessão expirou. Inicie sessão novamente.|Your session has expired. Sign in again.|Tu sesión ha caducado. Vuelve a iniciar sesión.|Votre session a expiré. Reconnectez-vous.|Deine Sitzung ist abgelaufen. Melde dich erneut an.
Usar outra conta|=|Use another account|Usar otra cuenta|Utiliser un autre compte|Anderes Konto verwenden
Atalhos atualizados.|=|Shortcuts updated.|Atajos actualizados.|Raccourcis mis à jour.|Tastenkürzel aktualisiert.
Escolha uma combinação disponível com Ctrl e Shift ou Alt, mais uma letra ou número.|Escolha uma combinação disponível com Ctrl e Shift ou Alt, mais uma letra ou um número.|Choose an available combination of Ctrl with Shift or Alt, plus a letter or number.|Elige una combinación disponible con Ctrl y Mayús o Alt, más una letra o un número.|Choisissez une combinaison disponible avec Ctrl et Maj ou Alt, plus une lettre ou un chiffre.|Wähle eine freie Kombination aus Strg mit Umschalt oder Alt und einem Buchstaben oder einer Ziffer.
Essa combinação já está em uso por outro atalho do Callmont.|Essa combinação já é utilizada por outro atalho do Callmont.|Another Callmont shortcut already uses this combination.|Otro atajo de Callmont ya usa esta combinación.|Un autre raccourci Callmont utilise déjà cette combinaison.|Ein anderes Callmont-Tastenkürzel verwendet diese Kombination bereits.
Não foi possível salvar os atalhos. Tente novamente.|Não foi possível guardar os atalhos. Tente novamente.|Couldn’t save the shortcuts. Try again.|No se pudieron guardar los atajos. Inténtalo de nuevo.|Impossible d’enregistrer les raccourcis. Réessayez.|Die Tastenkürzel konnten nicht gespeichert werden. Versuche es erneut.
O serviço de contas precisa ser atualizado para aceitar a troca de @.|É necessário atualizar o serviço de contas para permitir a mudança de @.|The accounts service needs an update before you can change your username.|El servicio de cuentas necesita una actualización para permitir el cambio de @.|Le service de comptes doit être mis à jour pour permettre la modification du nom d’utilisateur.|Der Kontodienst muss aktualisiert werden, bevor du deinen Benutzernamen ändern kannst.
Perfil atualizado.|=|Profile updated.|Perfil actualizado.|Profil mis à jour.|Profil aktualisiert.
Pressione a nova combinação ou Esc para cancelar.|Prima a nova combinação ou Esc para cancelar.|Press the new combination, or Esc to cancel.|Pulsa la nueva combinación o Esc para cancelar.|Appuyez sur la nouvelle combinaison ou sur Échap pour annuler.|Drücke die neue Kombination oder Esc zum Abbrechen.
Salvando…|A guardar…|Saving…|Guardando…|Enregistrement…|Wird gespeichert…
Use de 3 a 24 letras sem acento, números ou _ no @.|Utilize 3 a 24 letras sem acentos, números ou _ no @.|Use 3 to 24 letters without accents, numbers, or _ in your username.|Usa entre 3 y 24 letras sin tilde, números o _ en tu @.|Utilisez 3 à 24 lettres sans accent, chiffres ou _ dans votre identifiant.|Verwende im Benutzernamen 3 bis 24 Buchstaben ohne Akzent, Zahlen oder _.
Aceitar chamada|=|Accept call|Aceptar llamada|Accepter l’appel|Anruf annehmen
Adicione amigos para incluí-los no grupo.|Adicione amigos para os incluir no grupo.|Add friends to include them in the group.|Añade amigos para incluirlos en el grupo.|Ajoutez des amis pour les ajouter au groupe.|Füge Freunde hinzu, um sie der Gruppe hinzuzufügen.
Admin|=|Admin|Admin|Admin|Admin
Admin do grupo para @{handle}|=|Group admin for @{handle}|Admin del grupo para @{handle}|Admin du groupe pour @{handle}|Gruppenadmin für @{handle}
Agora não|=|Not now|Ahora no|Pas maintenant|Jetzt nicht
Aguardando atendimento|A aguardar resposta|Waiting for an answer|Esperando respuesta|En attente d’une réponse|Warte auf Antwort
Aguardando vídeo|A aguardar vídeo|Waiting for video|Esperando el vídeo|En attente de la vidéo|Warte auf Video
Ajustar áudio de {name}|Ajustar o áudio de {name}|Adjust audio for {name}|Ajustar el audio de {name}|Régler le son de {name}|Ton für {name} einstellen
Alterar imagem do grupo|=|Change group image|Cambiar imagen del grupo|Changer l’image du groupe|Gruppenbild ändern
Ao vivo · {details}|Em direto · {details}|Live · {details}|En directo · {details}|En direct · {details}|Live · {details}
Atualize o serviço de contas para usar conversas.|Atualize o serviço de contas para utilizar as conversas.|Update the accounts service to use chats.|Actualiza el servicio de cuentas para usar los chats.|Mettez à jour le service de comptes pour utiliser les conversations.|Aktualisiere den Kontodienst, um Chats zu nutzen.
Carregando conversa…|A carregar conversa…|Loading chat…|Cargando chat…|Chargement de la conversation…|Chat wird geladen…
Chamada em andamento|Chamada em curso|Call in progress|Llamada en curso|Appel en cours|Laufender Anruf
Chamada em grupo|=|Group call|Llamada grupal|Appel de groupe|Gruppenanruf
Chamada em {name}|=|Call in {name}|Llamada en {name}|Appel dans {name}|Anruf in {name}
Conversa|=|Chat|Chat|Conversation|Chat
Entrar na chamada|=|Join call|Unirse a la llamada|Rejoindre l’appel|Anruf beitreten
Enviando…|A enviar…|Sending…|Enviando…|Envoi…|Wird gesendet…
Envio pendente|=|Pending send|Envío pendiente|Envoi en attente|Ausstehender Versand
Está ligando para você.|Está a ligar-lhe.|Calling you.|Te está llamando.|Vous appelle.|Ruft dich an.
Grupo|=|Group|Grupo|Groupe|Gruppe
Iniciando chamada no grupo…|A iniciar chamada no grupo…|Starting a group call…|Iniciando llamada en el grupo…|Démarrage d’un appel de groupe…|Gruppenanruf wird gestartet…
Iniciar chamada|=|Start call|Iniciar llamada|Démarrer l’appel|Anruf starten
Iniciou uma chamada em {name}|=|Started a call in {name}|Ha iniciado una llamada en {name}|A démarré un appel dans {name}|Hat einen Anruf in {name} gestartet
Ligando para {name}…|A ligar a {name}…|Calling {name}…|Llamando a {name}…|Appel de {name}…|{name} wird angerufen…
Ligando…|A ligar…|Calling…|Llamando…|Appel…|Wird angerufen…
Membros do grupo|=|Group members|Miembros del grupo|Membres du groupe|Gruppenmitglieder
Na chamada · {names}|=|In the call · {names}|En la llamada · {names}|Dans l’appel · {names}|Im Anruf · {names}
Participante|=|Participant|Participante|Participant|Teilnehmende Person
Participar|=|Join|Unirse|Rejoindre|Beitreten
Saia da chamada atual primeiro.|=|Leave your current call first.|Sal primero de la llamada actual.|Quittez d’abord l’appel en cours.|Verlasse zuerst deinen aktuellen Anruf.
Salvar grupo|Guardar grupo|Save group|Guardar grupo|Enregistrer le groupe|Gruppe speichern
Salvar imagem|Guardar imagem|Save image|Guardar imagen|Enregistrer l’image|Bild speichern
Ver chat|Ver conversa|View chat|Ver chat|Voir la conversation|Chat ansehen
{name} está ligando|{name} está a ligar|{name} is calling|{name} está llamando|{name} vous appelle|{name} ruft an
{name} iniciou a chamada|=|{name} started the call|{name} inició la llamada|{name} a démarré l’appel|{name} hat den Anruf gestartet
{count} mensagem não lida|=|{count} unread message|{count} mensaje sin leer|{count} message non lu|{count} ungelesene Nachricht
{count} mensagens não lidas|=|{count} unread messages|{count} mensajes sin leer|{count} messages non lus|{count} ungelesene Nachrichten
{count} participante|=|{count} participant|{count} participante|{count} participant|{count} Person
{count} participantes|=|{count} participants|{count} participantes|{count} participants|{count} Personen
@{handle} · Admin|=|@{handle} · Admin|@{handle} · Admin|@{handle} · Admin|@{handle} · Admin
@{handle} · Admin principal|=|@{handle} · Owner|@{handle} · Propietario|@{handle} · Propriétaire|@{handle} · Inhaber
A chamada foi encerrada.|=|The call ended.|La llamada ha terminado.|L’appel est terminé.|Der Anruf wurde beendet.
A conexão com a chamada foi encerrada.|A ligação à chamada foi encerrada.|You were disconnected from the call.|Se ha perdido la conexión con la llamada.|Vous avez été déconnecté de l’appel.|Die Anrufverbindung wurde getrennt.
A fonte de vídeo foi encerrada.|=|The video source closed.|La fuente de vídeo se ha cerrado.|La source vidéo a été fermée.|Die Videoquelle wurde geschlossen.
A saída de áudio escolhida não está disponível.|=|The selected audio output is unavailable.|La salida de audio seleccionada no está disponible.|La sortie audio sélectionnée est indisponible.|Die gewählte Audioausgabe ist nicht verfügbar.
A saída desconectou. Escolha outro dispositivo de saída.|A saída foi desligada. Escolha outro dispositivo de saída.|The audio output disconnected. Choose another output device.|Se ha desconectado la salida. Elige otro dispositivo de salida.|La sortie a été déconnectée. Choisissez un autre périphérique de sortie.|Die Audioausgabe wurde getrennt. Wähle ein anderes Ausgabegerät.
A supressão de ruído não foi aplicada.|=|Noise suppression couldn’t be applied.|No se pudo aplicar la supresión de ruido.|Impossible d’appliquer la suppression du bruit.|Die Rauschunterdrückung konnte nicht aktiviert werden.
A transmissão foi cancelada.|=|Screen sharing was canceled.|Se ha cancelado la transmisión.|Le partage a été annulé.|Die Bildschirmfreigabe wurde abgebrochen.
Ativar microfone|=|Unmute microphone|Reactivar micrófono|Réactiver le micro|Mikrofon einschalten
Carregando dispositivos de áudio…|A carregar dispositivos de áudio…|Loading audio devices…|Cargando dispositivos de audio…|Chargement des périphériques audio…|Audiogeräte werden geladen…
Compartilhar áudio do aplicativo|Partilhar áudio da aplicação|Share app audio|Compartir audio de la aplicación|Partager le son de l’application|App-Ton teilen
Compartilhar áudio do sistema|Partilhar áudio do sistema|Share system audio|Compartir audio del sistema|Partager le son du système|Systemton teilen
Criador do grupo. {description}|=|Group creator. {description}|Creador del grupo. {description}|Créateur du groupe. {description}|Gruppengründer. {description}
Dispositivo {number}|=|Device {number}|Dispositivo {number}|Périphérique {number}|Gerät {number}
Voz conectada|=|Voice connected|Voz conectada|Vocal connecté|Sprachverbindung aktiv
Fale para ouvir sua voz na saída selecionada.|Fale para ouvir a sua voz na saída selecionada.|Speak to hear your voice through the selected output.|Habla para oír tu voz por la salida seleccionada.|Parlez pour entendre votre voix sur la sortie sélectionnée.|Sprich, um deine Stimme über den ausgewählten Ausgang zu hören.
O retorno de voz está pausado durante o compartilhamento do áudio do sistema.|O retorno de voz está em pausa durante a partilha do áudio do sistema.|Microphone playback is paused while sharing system audio.|La reproducción de tu voz está en pausa mientras compartes el audio del sistema.|Le retour micro est en pause pendant le partage du son système.|Die Mikrofonwiedergabe pausiert beim Teilen des Systemtons.
Não foi possível reproduzir sua voz. Confira a saída de áudio.|Não foi possível reproduzir a sua voz. Verifique a saída de áudio.|Couldn’t play your voice. Check the audio output.|No se pudo reproducir tu voz. Revisa la salida de audio.|Impossible de lire votre voix. Vérifiez la sortie audio.|Deine Stimme konnte nicht wiedergegeben werden. Prüfe den Audioausgang.
Inclui o som do aplicativo selecionado, inclusive de outras janelas dele.|Inclui o som da aplicação selecionada e das suas outras janelas.|Includes audio from the selected app and its other windows.|Incluye el sonido de la aplicación seleccionada y sus otras ventanas.|Inclut le son de l’application sélectionnée et de ses autres fenêtres.|Enthält den Ton der ausgewählten App und ihrer anderen Fenster.
Inclui o som que estiver tocando no Windows.|Inclui o som que estiver a ser reproduzido no Windows.|Includes audio playing in Windows.|Incluye el sonido que se reproduce en Windows.|Inclut le son diffusé par Windows.|Enthält den von Windows wiedergegebenen Ton.
Já existe uma chamada em andamento.|Já existe uma chamada em curso.|A call is already in progress.|Ya hay una llamada en curso.|Un appel est déjà en cours.|Ein Anruf läuft bereits.
Microfone ativo|=|Microphone on|Micrófono activo|Micro actif|Mikrofon eingeschaltet
Microfone e saída salvos desconectados. Usando o padrão do Windows.|O microfone e a saída guardados foram desligados. A utilizar a predefinição do Windows.|Saved microphone and output disconnected. Using Windows defaults.|El micrófono y la salida guardados se han desconectado. Se usan los valores predeterminados de Windows.|Le micro et la sortie enregistrés sont déconnectés. Utilisation des périphériques par défaut de Windows.|Das gespeicherte Mikrofon und Ausgabegerät sind getrennt. Die Windows-Standards werden verwendet.
Microfone salvo desconectado. Usando o padrão do Windows.|O microfone guardado foi desligado. A utilizar a predefinição do Windows.|Saved microphone disconnected. Using the Windows default.|El micrófono guardado se ha desconectado. Se usa el predeterminado de Windows.|Le micro enregistré est déconnecté. Utilisation du micro par défaut de Windows.|Das gespeicherte Mikrofon ist getrennt. Das Windows-Standardmikrofon wird verwendet.
Microfone silenciado|=|Microphone muted|Micrófono silenciado|Micro coupé|Mikrofon stummgeschaltet
Nenhum microfone disponível.|=|No microphone available.|No hay ningún micrófono disponible.|Aucun micro disponible.|Kein Mikrofon verfügbar.
Nenhum microfone disponível. Você ainda pode ouvir a sala.|Não há microfone disponível. Ainda pode ouvir a chamada.|No microphone available. You can still listen to the call.|No hay micrófono disponible. Puedes seguir escuchando la llamada.|Aucun micro disponible. Vous pouvez toujours écouter l’appel.|Kein Mikrofon verfügbar. Du kannst dem Anruf trotzdem zuhören.
Nenhuma tela ou janela de aplicativo está disponível.|Não há ecrãs nem janelas de aplicações disponíveis.|No screens or app windows are available.|No hay pantallas ni ventanas de aplicación disponibles.|Aucun écran ni fenêtre d’application disponible.|Keine Bildschirme oder Anwendungsfenster verfügbar.
Não foi possível abrir as configurações do Windows.|Não foi possível abrir as definições do Windows.|Couldn’t open Windows settings.|No se pudieron abrir los ajustes de Windows.|Impossible d’ouvrir les paramètres Windows.|Die Windows-Einstellungen konnten nicht geöffnet werden.
Não foi possível abrir em tela cheia.|Não foi possível abrir em ecrã inteiro.|Couldn’t enter full screen.|No se pudo activar la pantalla completa.|Impossible de passer en plein écran.|Der Vollbildmodus konnte nicht aktiviert werden.
Não foi possível ajustar o áudio da chamada.|=|Couldn’t adjust the call audio.|No se pudo ajustar el audio de la llamada.|Impossible de régler le son de l’appel.|Der Anrufton konnte nicht angepasst werden.
Não foi possível alterar a supressão de ruído do microfone.|=|Couldn’t change microphone noise suppression.|No se pudo cambiar la supresión de ruido del micrófono.|Impossible de modifier la suppression du bruit du micro.|Die Rauschunterdrückung des Mikrofons konnte nicht geändert werden.
Não foi possível aplicar a sensibilidade do microfone.|=|Couldn’t apply microphone sensitivity.|No se pudo aplicar la sensibilidad del micrófono.|Impossible d’appliquer la sensibilité du micro.|Die Mikrofonempfindlichkeit konnte nicht eingestellt werden.
Não foi possível ativar o microfone. Confira o dispositivo e as permissões do Windows.|Não foi possível ativar o microfone. Verifique o dispositivo e as permissões do Windows.|Couldn’t turn on the microphone. Check the device and Windows permissions.|No se pudo activar el micrófono. Comprueba el dispositivo y los permisos de Windows.|Impossible d’activer le micro. Vérifiez le périphérique et les autorisations Windows.|Das Mikrofon konnte nicht aktiviert werden. Prüfe das Gerät und die Windows-Berechtigungen.
Não foi possível carregar o áudio da chamada. Tente novamente.|=|Couldn’t load call audio. Try again.|No se pudo cargar el audio de la llamada. Inténtalo de nuevo.|Impossible de charger le son de l’appel. Réessayez.|Der Anrufton konnte nicht geladen werden. Versuche es erneut.
Não foi possível iniciar a transmissão.|=|Couldn’t start screen sharing.|No se pudo iniciar la transmisión.|Impossible de démarrer le partage.|Die Bildschirmfreigabe konnte nicht gestartet werden.
Não foi possível ler os dispositivos de áudio.|=|Couldn’t read audio devices.|No se pudieron consultar los dispositivos de audio.|Impossible de lire les périphériques audio.|Die Audiogeräte konnten nicht ermittelt werden.
Não foi possível listar as telas do Windows.|Não foi possível listar os ecrãs do Windows.|Couldn’t list Windows screens.|No se pudieron enumerar las pantallas de Windows.|Impossible de lister les écrans Windows.|Die Windows-Bildschirme konnten nicht aufgelistet werden.
Não foi possível testar o microfone. Confira o dispositivo selecionado.|Não foi possível testar o microfone. Verifique o dispositivo selecionado.|Couldn’t test the microphone. Check the selected device.|No se pudo probar el micrófono. Comprueba el dispositivo seleccionado.|Impossible de tester le micro. Vérifiez le périphérique sélectionné.|Das Mikrofon konnte nicht getestet werden. Prüfe das ausgewählte Gerät.
O Windows abriu a captura, mas não entregou imagem. Confira se o monitor está ativo ou escolha outra fonte.|O Windows iniciou a captura sem imagem. Verifique se o monitor está ativo ou escolha outra fonte.|Windows started capture without an image. Check that the monitor is active or choose another source.|Windows inició la captura sin imagen. Comprueba que el monitor esté activo o elige otra fuente.|Windows a lancé la capture sans image. Vérifiez que l’écran est actif ou choisissez une autre source.|Windows hat die Aufnahme ohne Bild gestartet. Prüfe, ob der Monitor aktiv ist, oder wähle eine andere Quelle.
O Windows não disponibilizou o áudio desta fonte. Escolha outra fonte ou desmarque a opção de áudio.|=|Windows didn’t provide audio for this source. Choose another source or turn off audio sharing.|Windows no proporcionó audio para esta fuente. Elige otra o desactiva el audio.|Windows n’a fourni aucun son pour cette source. Choisissez une autre source ou désactivez le partage du son.|Windows hat für diese Quelle keinen Ton bereitgestellt. Wähle eine andere Quelle oder deaktiviere die Tonfreigabe.
O Windows não retornou vídeo da fonte selecionada.|O Windows não devolveu vídeo da fonte selecionada.|Windows didn’t provide video for the selected source.|Windows no proporcionó vídeo para la fuente seleccionada.|Windows n’a fourni aucune vidéo pour la source sélectionnée.|Windows hat für die gewählte Quelle kein Video bereitgestellt.
O codificador HEVC não entregou vídeo.|O codificador HEVC não produziu vídeo.|The HEVC encoder didn’t produce video.|El codificador HEVC no generó vídeo.|L’encodeur HEVC n’a produit aucune vidéo.|Der HEVC-Encoder hat kein Video erzeugt.
O microfone desconectou. Escolha um dispositivo de entrada.|O microfone foi desligado. Escolha um dispositivo de entrada.|The microphone disconnected. Choose an input device.|Se ha desconectado el micrófono. Elige un dispositivo de entrada.|Le micro a été déconnecté. Choisissez un périphérique d’entrée.|Das Mikrofon wurde getrennt. Wähle ein Eingabegerät.
O microfone escolhido não está disponível.|=|The selected microphone is unavailable.|El micrófono seleccionado no está disponible.|Le micro sélectionné est indisponible.|Das gewählte Mikrofon ist nicht verfügbar.
O microfone mudou ou foi desligado. Inicie o teste novamente.|=|The microphone changed or was turned off. Start the test again.|El micrófono ha cambiado o se ha apagado. Inicia la prueba de nuevo.|Le micro a changé ou a été coupé. Relancez le test.|Das Mikrofon wurde gewechselt oder ausgeschaltet. Starte den Test erneut.
O áudio isolado não está disponível para esta janela. Você pode transmitir a imagem.|O áudio isolado não está disponível para esta janela. Pode partilhar a imagem.|Isolated audio is unavailable for this window. You can still share the video.|El audio aislado no está disponible para esta ventana. Puedes seguir compartiendo la imagen.|Le son isolé est indisponible pour cette fenêtre. Vous pouvez toujours partager l’image.|Eine separate Tonspur ist für dieses Fenster nicht verfügbar. Du kannst das Bild trotzdem teilen.
Parar|=|Stop|Detener|Arrêter|Stoppen
Parar teste|Parar o teste|Stop test|Detener prueba|Arrêter le test|Test stoppen
Parar transmissão|=|Stop sharing|Detener transmisión|Arrêter le partage|Freigabe stoppen
Permita o acesso ao microfone nas configurações do Windows.|Permita o acesso ao microfone nas definições do Windows.|Allow microphone access in Windows settings.|Permite el acceso al micrófono en los ajustes de Windows.|Autorisez l’accès au micro dans les paramètres Windows.|Erlaube den Mikrofonzugriff in den Windows-Einstellungen.
Preparando o microfone…|A preparar o microfone…|Preparing the microphone…|Preparando el micrófono…|Préparation du micro…|Mikrofon wird vorbereitet…
Procurando telas e janelas…|A procurar ecrãs e janelas…|Finding screens and windows…|Buscando pantallas y ventanas…|Recherche d’écrans et de fenêtres…|Bildschirme und Fenster werden gesucht…
Reativar voz|=|Unmute voice|Reactivar voz|Réactiver la voix|Stimme einschalten
Reativar áudio recebido|Reativar o áudio recebido|Unmute incoming audio|Reactivar audio entrante|Réactiver le son entrant|Eingehenden Ton einschalten
Reconectando…|A restabelecer a ligação…|Reconnecting…|Reconectando…|Reconnexion…|Verbindung wird wiederhergestellt…
Recurso indisponível neste ambiente.|Funcionalidade indisponível neste ambiente.|This feature is unavailable in this environment.|Esta función no está disponible en este entorno.|Cette fonctionnalité est indisponible dans cet environnement.|Diese Funktion ist in dieser Umgebung nicht verfügbar.
Restaurar o áudio da chamada|=|Restore call audio|Restaurar el audio de la llamada|Rétablir le son de l’appel|Anrufton wiederherstellen
Saída salva desconectada. Usando o padrão do Windows.|A saída guardada foi desligada. A utilizar a predefinição do Windows.|Saved output disconnected. Using the Windows default.|La salida guardada se ha desconectado. Se usa la predeterminada de Windows.|La sortie enregistrée est déconnectée. Utilisation de la sortie par défaut de Windows.|Die gespeicherte Ausgabe ist getrennt. Die Windows-Standardausgabe wird verwendet.
Silenciar o microfone e o áudio da chamada|=|Mute the microphone and call audio|Silenciar el micrófono y el audio de la llamada|Couper le micro et le son de l’appel|Mikrofon und Anrufton stummschalten
Você|Tu|You|Tú|Vous|Du
Áudio recebido reativado.|=|Incoming audio unmuted.|Audio entrante reactivado.|Son entrant réactivé.|Eingehender Ton eingeschaltet.
Áudio recebido silenciado.|=|Incoming audio muted.|Audio entrante silenciado.|Son entrant coupé.|Eingehender Ton stummgeschaltet.
{rate} fps na tela|{rate} fps no ecrã|{rate} fps on screen|{rate} fps en pantalla|{rate} i/s à l’écran|{rate} fps auf dem Bildschirm
{rate} fps|=|{rate} fps|{rate} fps|{rate} i/s|{rate} fps
{rate} Mb/s|=|{rate} Mbps|{rate} Mb/s|{rate} Mbit/s|{rate} Mbit/s
Preencha este campo.|=|Fill out this field.|Rellena este campo.|Renseignez ce champ.|Fülle dieses Feld aus.
Use pelo menos {count} caracteres.|Utilize pelo menos {count} caracteres.|Use at least {count} characters.|Usa al menos {count} caracteres.|Utilisez au moins {count} caractères.|Verwende mindestens {count} Zeichen.
Use até {count} caracteres.|Utilize até {count} caracteres.|Use up to {count} characters.|Usa hasta {count} caracteres.|Utilisez jusqu’à {count} caractères.|Verwende bis zu {count} Zeichen.
Confira o formato deste campo.|Verifique o formato deste campo.|Check the format of this field.|Comprueba el formato de este campo.|Vérifiez le format de ce champ.|Prüfe das Format dieses Felds.
Muitas tentativas. Aguarde alguns minutos.|Demasiadas tentativas. Aguarde alguns minutos.|Too many attempts. Wait a few minutes.|Demasiados intentos. Espera unos minutos.|Trop de tentatives. Patientez quelques minutes.|Zu viele Versuche. Warte einige Minuten.
O serviço de contas está sendo configurado.|O serviço de contas está a ser configurado.|The accounts service is being set up.|El servicio de cuentas se está configurando.|Le service de comptes est en cours de configuration.|Der Kontodienst wird eingerichtet.
Apenas o administrador pode editar o grupo.|=|Only the administrator can edit the group.|Solo el administrador puede editar el grupo.|Seul l’administrateur peut modifier le groupe.|Nur der Administrator kann die Gruppe bearbeiten.
Já existe uma chamada em andamento. Saia dela primeiro.|Já existe uma chamada em curso. Saia dessa chamada primeiro.|A call is already in progress. Leave it first.|Ya hay una llamada en curso. Sal de ella primero.|Un appel est déjà en cours. Quittez-le d’abord.|Ein Anruf läuft bereits. Verlasse ihn zuerst.
Esta chamada já terminou ou você está em outra chamada.|Esta chamada já terminou ou está noutra chamada.|This call has ended or you’re in another call.|Esta llamada ha terminado o estás en otra llamada.|Cet appel est terminé ou vous êtes dans un autre appel.|Dieser Anruf ist beendet oder du bist in einem anderen Anruf.
A chamada expirou ou você já está em outra chamada.|A chamada expirou ou já está noutra chamada.|The call expired or you’re already in another call.|La llamada ha caducado o ya estás en otra llamada.|L’appel a expiré ou vous êtes déjà dans un autre appel.|Der Anruf ist abgelaufen oder du bist bereits in einem anderen Anruf.
A conta mudou durante esta ação. Tente novamente.|A conta mudou durante esta operação. Tente novamente.|The account changed during this action. Try again.|La cuenta cambió durante esta acción. Inténtalo de nuevo.|Le compte a changé pendant cette action. Réessayez.|Das Konto wurde während dieser Aktion gewechselt. Versuche es erneut.
A conversa foi fechada antes de conectar.|A conversa foi fechada antes de estabelecer ligação.|The chat was closed before connecting.|El chat se cerró antes de conectar.|La conversation a été fermée avant la connexion.|Der Chat wurde vor dem Verbindungsaufbau geschlossen.
A fonte escolhida foi fechada. Selecione outra tela ou janela.|A fonte escolhida foi fechada. Selecione outro ecrã ou janela.|The selected source closed. Choose another screen or window.|La fuente seleccionada se cerró. Elige otra pantalla o ventana.|La source sélectionnée a été fermée. Choisissez un autre écran ou une autre fenêtre.|Die gewählte Quelle wurde geschlossen. Wähle einen anderen Bildschirm oder ein anderes Fenster.
A foto é grande demais.|A fotografia é demasiado grande.|The photo is too large.|La foto es demasiado grande.|La photo est trop volumineuse.|Das Foto ist zu groß.
A chamada ainda está tocando.|A chamada ainda está a tocar.|The call is still ringing.|La llamada aún está sonando.|L’appel sonne encore.|Der Anruf klingelt noch.
A conexão com a chamada expirou.|A ligação à chamada expirou.|The call connection expired.|La conexión con la llamada ha caducado.|La connexion à l’appel a expiré.|Die Anrufverbindung ist abgelaufen.
Adicione essa pessoa como amiga primeiro.|Adicione primeiro essa pessoa como amiga.|Add this person as a friend first.|Añade primero a esta persona como amiga.|Ajoutez d’abord cette personne à vos amis.|Füge diese Person zuerst als Freund hinzu.
Adicione pelo menos um amigo ao grupo.|=|Add at least one friend to the group.|Añade al menos a un amigo al grupo.|Ajoutez au moins un ami au groupe.|Füge der Gruppe mindestens einen Freund hinzu.
Aguarde a saída da chamada anterior.|=|Wait for the previous call to end.|Espera a que termine la llamada anterior.|Attendez la fin de l’appel précédent.|Warte, bis der vorherige Anruf beendet ist.
Ação de chamada inválida.|Ação de chamada inválida.|Invalid call action.|Acción de llamada no válida.|Action d’appel invalide.|Ungültige Anrufaktion.
Ação de conta inválida.|=|Invalid account action.|Acción de cuenta no válida.|Action de compte invalide.|Ungültige Kontoaktion.
Ação inválida.|=|Invalid action.|Acción no válida.|Action invalide.|Ungültige Aktion.
Chamada cancelada|=|Call canceled|Llamada cancelada|Appel annulé|Anruf abgebrochen
Chamada encerrada|Chamada terminada|Call ended|Llamada finalizada|Appel terminé|Anruf beendet
Chamada individual|=|Direct call|Llamada individual|Appel individuel|Einzelanruf
Chamada perdida|=|Missed call|Llamada perdida|Appel manqué|Verpasster Anruf
Chamada recusada|=|Call declined|Llamada rechazada|Appel refusé|Anruf abgelehnt
Conversa indisponível.|=|Chat unavailable.|Chat no disponible.|Conversation indisponible.|Chat nicht verfügbar.
Dados inválidos.|=|Invalid data.|Datos no válidos.|Données invalides.|Ungültige Daten.
E-mail ou senha incorretos.|E-mail ou palavra-passe incorretos.|Incorrect email or password.|Correo o contraseña incorrectos.|Adresse e-mail ou mot de passe incorrect.|E-Mail-Adresse oder Passwort ist falsch.
Endereço indisponível.|=|Address unavailable.|Dirección no disponible.|Adresse indisponible.|Adresse nicht verfügbar.
Escreva uma mensagem de até 4.000 caracteres.|Escreva uma mensagem com até 4 000 caracteres.|Write a message of up to 4,000 characters.|Escribe un mensaje de hasta 4000 caracteres.|Écrivez un message de 4 000 caractères maximum.|Schreibe eine Nachricht mit höchstens 4.000 Zeichen.
Essa identificação já pertence a outra mensagem.|Esse identificador já pertence a outra mensagem.|This ID already belongs to another message.|Este identificador ya pertenece a otro mensaje.|Cet identifiant appartient déjà à un autre message.|Diese ID gehört bereits zu einer anderen Nachricht.
Essa solicitação não está mais disponível.|Esse pedido já não está disponível.|This request is no longer available.|Esta solicitud ya no está disponible.|Cette demande n’est plus disponible.|Diese Anfrage ist nicht mehr verfügbar.
Esse @ já está em uso.|Esse @ já está a ser utilizado.|That username is already taken.|Ese @ ya está en uso.|Ce nom d’utilisateur est déjà pris.|Dieser Benutzername ist bereits vergeben.
Esse é o seu próprio @.|Este é o seu próprio @.|That’s your own username.|Ese es tu propio @.|C’est votre propre nom d’utilisateur.|Das ist dein eigener Benutzername.
Esta ação não está disponível.|=|This action is unavailable.|Esta acción no está disponible.|Cette action est indisponible.|Diese Aktion ist nicht verfügbar.
Esta chamada já terminou.|=|This call has already ended.|Esta llamada ya ha terminado.|Cet appel est déjà terminé.|Dieser Anruf ist bereits beendet.
Esta conversa é individual.|=|This is a one-to-one chat.|Este chat es individual.|Cette conversation est individuelle.|Dieser Chat ist ein Einzelchat.
Formato de dados inválido.|=|Invalid data format.|Formato de datos no válido.|Format de données invalide.|Ungültiges Datenformat.
Há muitos acessos agora. Tente novamente em instantes.|Há demasiados acessos de momento. Tente novamente dentro de instantes.|There are too many requests right now. Try again shortly.|Hay demasiadas solicitudes en este momento. Inténtalo de nuevo en unos instantes.|Il y a trop de demandes en ce moment. Réessayez dans quelques instants.|Es gibt gerade zu viele Anfragen. Versuche es in Kürze erneut.
Há muitas sessões abertas para esta conta.|Há demasiadas sessões abertas para esta conta.|Too many sessions are open for this account.|Hay demasiadas sesiones abiertas para esta cuenta.|Trop de sessions sont ouvertes pour ce compte.|Für dieses Konto sind zu viele Sitzungen geöffnet.
Informe sua senha.|Introduza a sua palavra-passe.|Enter your password.|Introduce tu contraseña.|Saisissez votre mot de passe.|Gib dein Passwort ein.
Informe um e-mail válido.|Introduza um endereço de e-mail válido.|Enter a valid email address.|Introduce un correo electrónico válido.|Saisissez une adresse e-mail valide.|Gib eine gültige E-Mail-Adresse ein.
Informe um endereço válido para o serviço de contas.|Introduza um endereço válido para o serviço de contas.|Enter a valid address for the accounts service.|Introduce una dirección válida para el servicio de cuentas.|Saisissez une adresse valide pour le service de comptes.|Gib eine gültige Adresse für den Kontodienst ein.
Já existe uma amizade ou solicitação entre vocês.|Já existe uma amizade ou um pedido entre ambos.|You’re already friends or a request is pending.|Ya sois amigos o hay una solicitud pendiente.|Vous êtes déjà amis ou une demande est en attente.|Ihr seid bereits befreundet oder eine Anfrage ist offen.
Já existe uma chamada nesta conversa.|=|There is already a call in this chat.|Ya hay una llamada en este chat.|Un appel est déjà en cours dans cette conversation.|In diesem Chat läuft bereits ein Anruf.
Já existe uma chamada sendo aberta.|Já está a ser aberta uma chamada.|A call is already opening.|Ya se está abriendo una llamada.|Un appel est déjà en cours d’ouverture.|Ein Anruf wird bereits geöffnet.
Já existe uma conta com esse e-mail.|Já existe uma conta com esse endereço de e-mail.|An account already uses that email.|Ya existe una cuenta con ese correo.|Un compte utilise déjà cette adresse e-mail.|Diese E-Mail-Adresse wird bereits für ein Konto verwendet.
Ações da mensagem|=|Message actions|Acciones del mensaje|Actions du message|Nachrichtenaktionen
Editar mensagem|=|Edit message|Editar mensaje|Modifier le message|Nachricht bearbeiten
Excluir mensagem|Eliminar mensagem|Delete message|Eliminar mensaje|Supprimer le message|Nachricht löschen
Mensagem excluída|Mensagem eliminada|Deleted message|Mensaje eliminado|Message supprimé|Nachricht gelöscht
Editada|=|Edited|Editado|Modifié|Bearbeitet
O conteúdo da mensagem e seus anexos serão excluídos para todos na conversa.|O conteúdo da mensagem e os seus anexos serão eliminados para todos na conversa.|The message content and its attachments will be deleted for everyone in the conversation.|El contenido del mensaje y sus archivos adjuntos se eliminarán para todos en la conversación.|Le contenu du message et ses pièces jointes seront supprimés pour tous dans la conversation.|Der Nachrichteninhalt und seine Anhänge werden für alle in der Unterhaltung gelöscht.
Você só pode alterar suas próprias mensagens.|Só pode alterar as suas próprias mensagens.|You can only change your own messages.|Solo puedes modificar tus propios mensajes.|Vous pouvez modifier uniquement vos propres messages.|Du kannst nur deine eigenen Nachrichten ändern.
A mensagem mudou. Abra as ações da mensagem novamente.|A mensagem mudou. Abra novamente as ações da mensagem.|The message changed. Open its actions again.|El mensaje cambió. Vuelve a abrir sus acciones.|Le message a changé. Ouvrez à nouveau ses actions.|Die Nachricht wurde geändert. Öffne ihre Aktionen erneut.
Mensagem indisponível.|=|Message unavailable.|Mensaje no disponible.|Message indisponible.|Nachricht nicht verfügbar.
Muitas tentativas. Aguarde um minuto.|Demasiadas tentativas. Aguarde um minuto.|Too many attempts. Wait one minute.|Demasiados intentos. Espera un minuto.|Trop de tentatives. Patientez une minute.|Zu viele Versuche. Warte eine Minute.
Nenhuma conta com esse @ foi encontrada.|Não foi encontrada nenhuma conta com esse @.|No account was found with that username.|No se ha encontrado ninguna cuenta con ese @.|Aucun compte ne correspond à ce nom d’utilisateur.|Zu diesem Benutzernamen wurde kein Konto gefunden.
Não foi possível concluir a ação. Tente novamente.|Não foi possível concluir a operação. Tente novamente.|Couldn’t complete the action. Try again.|No se pudo completar la acción. Inténtalo de nuevo.|Impossible de terminer l’action. Réessayez.|Die Aktion konnte nicht abgeschlossen werden. Versuche es erneut.
Não foi possível conectar ao serviço de contas. Verifique sua conexão e tente novamente.|Não foi possível estabelecer ligação ao serviço de contas. Verifique a ligação e tente novamente.|Couldn’t connect to the accounts service. Check your connection and try again.|No se pudo conectar con el servicio de cuentas. Comprueba tu conexión e inténtalo de nuevo.|Impossible de joindre le service de comptes. Vérifiez votre connexion et réessayez.|Der Kontodienst ist nicht erreichbar. Prüfe deine Verbindung und versuche es erneut.
O Windows não conseguiu proteger sua sessão.|O Windows não conseguiu proteger a sua sessão.|Windows couldn’t protect your session.|Windows no pudo proteger tu sesión.|Windows n’a pas pu protéger votre session.|Windows konnte deine Sitzung nicht schützen.
O endereço não respondeu como um serviço Callmont.|O endereço não respondeu como serviço Callmont.|The address didn’t respond as a Callmont service.|La dirección no respondió como servicio de Callmont.|L’adresse ne répond pas en tant que service Callmont.|Die Adresse hat nicht als Callmont-Dienst geantwortet.
O serviço de contas está indisponível.|=|The accounts service is unavailable.|El servicio de cuentas no está disponible.|Le service de comptes est indisponible.|Der Kontodienst ist nicht verfügbar.
O serviço de contas não retornou uma sessão válida.|O serviço de contas não devolveu uma sessão válida.|The accounts service didn’t return a valid session.|El servicio de cuentas no devolvió una sesión válida.|Le service de comptes n’a pas renvoyé de session valide.|Der Kontodienst hat keine gültige Sitzung zurückgegeben.
O serviço de voz ainda não foi configurado.|=|The voice service isn’t set up yet.|El servicio de voz aún no está configurado.|Le service vocal n’est pas encore configuré.|Der Sprachdienst ist noch nicht eingerichtet.
O serviço retornou uma chamada inválida.|O serviço devolveu uma chamada inválida.|The service returned an invalid call.|El servicio devolvió una llamada no válida.|Le service a renvoyé un appel invalide.|Der Dienst hat einen ungültigen Anruf zurückgegeben.
Origem não autorizada.|=|Unauthorized origin.|Origen no autorizado.|Origine non autorisée.|Nicht autorisierte Herkunft.
Perfil indisponível.|=|Profile unavailable.|Perfil no disponible.|Profil indisponible.|Profil nicht verfügbar.
Página de mensagens inválida.|=|Invalid message page.|Página de mensajes no válida.|Page de messages invalide.|Ungültige Nachrichtenseite.
Selecione administradores entre os membros do grupo.|=|Choose admins from the group members.|Elige administradores entre los miembros del grupo.|Choisissez les administrateurs parmi les membres du groupe.|Wähle Administratoren aus den Gruppenmitgliedern.
Selecione até 23 participantes para o grupo.|=|Select up to 23 participants for the group.|Selecciona hasta 23 participantes para el grupo.|Sélectionnez jusqu’à 23 participants pour le groupe.|Wähle bis zu 23 Personen für die Gruppe aus.
Selecione um amigo.|=|Select a friend.|Selecciona a un amigo.|Sélectionnez un ami.|Wähle einen Freund aus.
Selecione uma foto de perfil válida.|Selecione uma fotografia de perfil válida.|Select a valid profile photo.|Selecciona una foto de perfil válida.|Sélectionnez une photo de profil valide.|Wähle ein gültiges Profilfoto aus.
Selecione uma imagem de grupo válida.|=|Select a valid group image.|Selecciona una imagen de grupo válida.|Sélectionnez une image de groupe valide.|Wähle ein gültiges Gruppenbild aus.
Sua função no grupo não permite esta alteração.|A sua função no grupo não permite esta alteração.|Your group role doesn’t allow this change.|Tu rol en el grupo no permite este cambio.|Votre rôle dans le groupe ne permet pas cette modification.|Deine Gruppenrolle erlaubt diese Änderung nicht.
Tente novamente em instantes.|Tente novamente dentro de instantes.|Try again shortly.|Inténtalo de nuevo en unos instantes.|Réessayez dans quelques instants.|Versuche es in Kürze erneut.
Use de 1 a 64 caracteres no nome do grupo.|Use entre 1 e 64 caracteres no nome do grupo.|Use 1 to 64 characters for the group name.|Usa entre 1 y 64 caracteres en el nombre del grupo.|Utilisez 1 à 64 caractères pour le nom du groupe.|Verwende 1 bis 64 Zeichen für den Gruppennamen.
Use de 2 a 48 caracteres no nome de exibição.|Use entre 2 e 48 caracteres no nome a apresentar.|Use 2 to 48 characters for the display name.|Usa entre 2 y 48 caracteres en el nombre visible.|Utilisez 2 à 48 caractères pour le nom affiché.|Verwende 2 bis 48 Zeichen für den Anzeigenamen.
Use de 8 a 128 caracteres na senha.|Use entre 8 e 128 caracteres na palavra-passe.|Use 8 to 128 characters for the password.|Usa entre 8 y 128 caracteres en la contraseña.|Utilisez 8 à 128 caractères pour le mot de passe.|Verwende 8 bis 128 Zeichen für das Passwort.
Use o endereço HTTPS do serviço de contas. HTTP só está disponível neste computador.|Utilize o endereço HTTPS do serviço de contas. O HTTP só está disponível neste computador.|Use the HTTPS address for the accounts service. HTTP is only available on this computer.|Usa la dirección HTTPS del servicio de cuentas. HTTP solo está disponible en este ordenador.|Utilisez l’adresse HTTPS du service de comptes. HTTP est disponible uniquement sur cet ordinateur.|Verwende die HTTPS-Adresse des Kontodienstes. HTTP ist nur auf diesem Computer verfügbar.
Você não pode adicionar seu próprio perfil.|Não pode adicionar o seu próprio perfil.|You can’t add your own profile.|No puedes añadir tu propio perfil.|Vous ne pouvez pas ajouter votre propre profil.|Du kannst dein eigenes Profil nicht hinzufügen.
Você só pode adicionar amigos ao grupo.|Só pode adicionar amigos ao grupo.|You can only add friends to the group.|Solo puedes añadir amigos al grupo.|Vous pouvez uniquement ajouter des amis au groupe.|Du kannst nur Freunde zur Gruppe hinzufügen.
Problema no Callmont|=|Problem with Callmont|Problema con Callmont|Problème dans Callmont|Problem mit Callmont
Editar transmissão|=|Edit screen share|Editar transmisión|Modifier le partage|Bildschirmfreigabe bearbeiten
Aplicar alterações|=|Apply changes|Aplicar cambios|Appliquer les modifications|Änderungen anwenden
Aplicando alterações…|A aplicar alterações…|Applying changes…|Aplicando cambios…|Application des modifications…|Änderungen werden angewendet…
Iniciando transmissão…|A iniciar transmissão…|Starting screen share…|Iniciando transmisión…|Lancement du partage…|Bildschirmfreigabe wird gestartet…
Não foi possível atualizar a transmissão. A fonte anterior continua ativa.|Não foi possível atualizar a transmissão. A fonte anterior continua ativa.|Couldn’t update the screen share. The previous source is still live.|No se pudo actualizar la transmisión. La fuente anterior sigue activa.|Impossible de modifier le partage. La source précédente reste active.|Die Freigabe konnte nicht aktualisiert werden. Die bisherige Quelle bleibt aktiv.
Copiar endereço de e-mail|=|Copy email address|Copiar dirección de correo|Copier l’adresse e-mail|E-Mail-Adresse kopieren
Endereço de e-mail copiado.|=|Email address copied.|Dirección de correo copiada.|Adresse e-mail copiée.|E-Mail-Adresse kopiert.
Não foi possível copiar. Selecione o endereço acima.|Não foi possível copiar. Selecione o endereço acima.|Couldn’t copy. Select the address above.|No se pudo copiar. Selecciona la dirección de arriba.|Impossible de copier. Sélectionnez l’adresse ci-dessus.|Kopieren fehlgeschlagen. Wähle die Adresse oben aus.
Anexar arquivo|Anexar ficheiro|Attach file|Adjuntar archivo|Joindre un fichier|Datei anhängen
Remover anexo|=|Remove attachment|Quitar adjunto|Retirer la pièce jointe|Anhang entfernen
Inserir emoji|=|Insert emoji|Insertar emoji|Insérer un emoji|Emoji einfügen
Emojis|=|Emojis|Emojis|Emojis|Emojis
Baixar {name}|Descarregar {name}|Download {name}|Descargar {name}|Télécharger {name}|{name} herunterladen
Ampliar {name}|=|Enlarge {name}|Ampliar {name}|Agrandir {name}|{name} vergrößern
Visualizador de imagem|=|Image viewer|Visor de imágenes|Visionneuse d’images|Bildbetrachter
Ações da imagem|=|Image actions|Acciones de la imagen|Actions de l’image|Bildaktionen
Reduzir zoom|=|Zoom out|Alejar|Zoom arrière|Verkleinern
Aumentar zoom|=|Zoom in|Acercar|Zoom avant|Vergrößern
Baixar imagem|Descarregar imagem|Download image|Descargar imagen|Télécharger l’image|Bild herunterladen
Encaminhar imagem|=|Forward image|Reenviar imagen|Transférer l’image|Bild weiterleiten
Encaminhar para|=|Forward to|Reenviar a|Transférer à|Weiterleiten an
Selecione uma conversa|=|Select a chat|Selecciona una conversación|Sélectionnez une discussion|Chat auswählen
Nenhuma outra conversa disponível|=|No other chats available|No hay otras conversaciones disponibles|Aucune autre discussion disponible|Keine weiteren Chats verfügbar
Imagem ampliada|=|Enlarged image|Imagen ampliada|Image agrandie|Vergrößertes Bild
Carregando imagem…|A carregar imagem…|Loading image…|Cargando imagen…|Chargement de l’image…|Bild wird geladen…
Não foi possível abrir a imagem.|=|Couldn’t open the image.|No se pudo abrir la imagen.|Impossible d’ouvrir l’image.|Das Bild konnte nicht geöffnet werden.
Não foi possível encaminhar a imagem.|=|Couldn’t forward the image.|No se pudo reenviar la imagen.|Impossible de transférer l’image.|Das Bild konnte nicht weitergeleitet werden.
Imagem encaminhada.|=|Image forwarded.|Imagen reenviada.|Image transférée.|Bild weitergeleitet.
Baixando…|A descarregar…|Downloading…|Descargando…|Téléchargement…|Wird heruntergeladen…
O arquivo deve ter até 10 MB.|O ficheiro deve ter até 10 MB.|The file must be 10 MB or smaller.|El archivo debe pesar como máximo 10 MB.|Le fichier doit faire 10 Mo maximum.|Die Datei darf höchstens 10 MB groß sein.
Não foi possível ler o arquivo.|Não foi possível ler o ficheiro.|Couldn’t read the file.|No se pudo leer el archivo.|Impossible de lire le fichier.|Die Datei konnte nicht gelesen werden.
Não foi possível baixar o arquivo.|Não foi possível descarregar o ficheiro.|Couldn’t download the file.|No se pudo descargar el archivo.|Impossible de télécharger le fichier.|Die Datei konnte nicht heruntergeladen werden.
Não foi possível salvar o arquivo.|Não foi possível guardar o ficheiro.|Couldn’t save the file.|No se pudo guardar el archivo.|Impossible d’enregistrer le fichier.|Die Datei konnte nicht gespeichert werden.
Anexo indisponível.|=|Attachment unavailable.|Adjunto no disponible.|Pièce jointe indisponible.|Anhang nicht verfügbar.
Anexo inválido.|=|Invalid attachment.|Adjunto no válido.|Pièce jointe non valide.|Ungültiger Anhang.
`;
