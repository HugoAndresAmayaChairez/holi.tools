import { AGENTS, DROP_TURN, LIVE } from "../../flags";
import type { Policy } from "../types";

/** Keep this in step with what the tools really do. */
export const privacy: Policy = {
  title: "I tuoi file restano con te",
  lead: LIVE
    ? "Gli strumenti lavorano nel tuo browser. Conserviamo solo quello che decidi di mettere online: codici modificabili e pagine."
    : "Gli strumenti lavorano nel tuo browser. Le tue foto, i documenti, le chat e i codici non vengono caricati su Holi.",
  parts: [
    ["Cosa succede ai tuoi file", "Quando apri un file, il browser lo legge in memoria e il lavoro lo fa il tuo dispositivo. Il risultato va direttamente nei tuoi download. Togliere lo sfondo, cercare volti ed estrarre il testo di un foglio funzionano allo stesso modo: lo strumento si scarica nel tuo browser e il file resta sul tuo dispositivo. Non riceviamo mai il file, il suo nome o il suo contenuto." + (LIVE ? " L’eccezione è il logo di un codice modificabile o la foto di una pagina: quell’immagine, già ridotta, si conserva sul nostro server." : "")],
    ["Cosa resta in questo browser", "I codici che salvi, l’ultimo codice e l’ultimo elenco su cui hai lavorato, le tue registrazioni di schermo, webcam e voce finché non le elimini, gli ultimi dodici testi trascritti, i curriculum che scrivi, con la loro foto, finché non li elimini, i tuoi ultimi elenchi di badge ed etichette con il loro modello, le tue impostazioni e, solo se lo chiedi, le tue firme per i PDF. Un file scelto nella pagina iniziale aspetta qui che lo strumento lo apra e poi si cancella. Quando un file compresso è grande, quello che estrai aspetta nello spazio privato di questo browser e si cancella la prossima volta che usi ZIP dopo aver chiuso questa scheda. Le password dei tuoi file compressi non vengono mai salvate. Se scrivi la password di un Wi-Fi in un codice, anche quella resta lì. Su un computer condiviso, elimina codici, registrazioni e documenti o cancella i dati del sito prima di andare via."],
    ["Cosa può vedere il server", "Cloudflare consegna le pagine. Come per ogni sito, può vedere il tuo indirizzo IP, l’ora, la pagina richiesta e dati tecnici del tuo browser. Può anche vedere quali parti di uno strumento scarica il browser, per esempio il lettore di testo italiano o inglese di Scansiona e Confronta, quello che toglie lo sfondo di persone o oggetti in Immagine, o quello che trasforma la voce in testo in Trascrivi. Questo dà un’idea di cosa usi, ma non include mai le tue foto, i tuoi documenti o il risultato."],
    ["Fotocamera, microfono e schermo", "Si accendono solo quando lo chiedi: la fotocamera per leggere un codice, scansionare un foglio o riprenderti, e il microfono per registrare la tua voce. Leggendo i codici non si salva niente, e i fogli scansionati restano in memoria finché non chiudi la scheda. Le tue registrazioni si fanno e si modificano sul tuo dispositivo e non arrivano mai a noi. Il pulsante Scatta foto apre la fotocamera del telefono e consegna la foto solo a questa pagina."],
    ...(LIVE
      ? [
          ["Codici modificabili e pagine", "Quando salvi un codice modificabile o pubblichi una pagina, il nostro server presso Cloudflare conserva dove porta o cosa dice la pagina, il suo stile, il nome e la cartella, il tuo fuso orario e le sue regole. Chiunque abbia il codice o il link può vedere dove porta e la pagina. I codici fissi restano nel tuo browser."],
          ["La tua chiave", "Modifichi i tuoi codici con una chiave segreta creata nel tuo browser, senza account e senza e-mail. Si salva in questo browser e il nostro server ne ha solo l’impronta, quindi non possiamo recuperarla. Se la cambi o la unisci a un’altra, conserviamo l’impronta di quella vecchia perché non valga più."],
          ["Quando qualcuno apre un codice modificabile", "Aggiungiamo uno a un totale per giorno, paese e tipo di dispositivo. Non conserviamo l’indirizzo IP né niente che identifichi la visita. Per evitare frodi, chiediamo al servizio di sicurezza di Cloudflare se il dominio del tuo link è pericoloso. Se qualcuno segnala un codice, conserviamo quello che scrive."],
          ["Eliminarli", "Se elimini un codice modificabile o una pagina, cancelliamo il contenuto e i totali. Conserviamo solo l’indirizzo corto, per non darlo mai a qualcun altro, e le segnalazioni ricevute. Cloudflare può avere un backup per 30 giorni al massimo."],
        ]
      : []),
    ...(AGENTS
      ? [["Se colleghi un assistente", "Solo se lo autorizzi, un assistente come Claude o ChatGPT può vedere i tuoi codici modificabili, le tue pagine e i totali delle visite, e crearli o modificarli. Quello che legge arriva all’azienda che lo produce, con le sue regole sulla privacy. Il nostro server passa le richieste e non conserva la conversazione. L’assistente riceve un’autorizzazione sigillata, non la tua chiave. Per toglierla, scollega Holi nell’assistente o cambia la chiave in I miei codici."]]
      : []),
    ["Stanze di Holi Drop", "Chat, file, note e schermi condivisi vanno da un dispositivo all’altro, cifrati. Un server di Cloudflare mette in contatto i dispositivi: vede il codice della stanza, i loro indirizzi IP e l’ora, ma non la password, i nomi o il contenuto. " +
      (DROP_TURN
        ? "Se non c’è una via diretta, o se scegli di nascondere il tuo IP, un server di Cloudflare ritrasmette i dati cifrati senza poterli leggere. Se non lo nascondi, anche le persone nella stanza possono conoscere il tuo indirizzo IP, quindi invita solo chi conosci."
        : "Anche le persone nella stanza possono conoscere il tuo indirizzo IP, quindi invita solo chi conosci.") +
      " Se esci o chiudi la pagina, quello che hai condiviso non è più disponibile."],
    ["Link ad altri siti", "La mappa, le donazioni e le segnalazioni si aprono solo se le tocchi. Il link della mappa contiene le coordinate trovate nel tuo file, quindi OpenStreetMap le riceve se lo apri. Aprendo un link letto da un codice, quel sito vede la tua visita."],
    ["Account, pubblicità e tracciamento", "Non ci sono account, pubblicità, statistiche o cookie di tracciamento."],
  ],
  ask: "Una domanda, o qualcosa non torna? ",
  report: "Diccelo qui",
  note: "Le segnalazioni su GitHub sono pubbliche, quindi non metterci dati privati.",
  licenses: "Licenze open source",
};
