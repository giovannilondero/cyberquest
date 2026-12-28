# Decisioni tecniche del prototipo

## Un’unica simulazione

Il contratto in [game.ts](../src/game.ts) definisce la configurazione iniziale, i comandi e la vista di un tick. [Ritmo](../src/sim/index.ts) esegue a 60 Hz sette sistemi in ordine fisso. Avanza il tempo, applica gli ingressi, aggiorna i piloti, gestisce la missione o l’ondata, muove i nemici, risolve i proiettili e verifica l’esito. I comandi sono ordinati per ID. La simulazione riceve il seme della partita e ne deriva un secondo per [distribuire oggetti ed eventi](../src/sim/salvage.ts). In questo modo il posizionamento degli oggetti lascia invariata la sequenza casuale del combattimento. La casualità delle particelle e delle varianti audio resta locale.

Lo stato di [Battle](../src/sim/battle.ts) è una risorsa transitoria. Questa scelta permette di condividere le stesse regole tra Node e browser e di testarle senza grafica. Gli snapshot Ritmo non includono il contenuto della risorsa. Per introdurre rollback o ripristino a metà partita occorrerà rendere serializzabile anche lo stato del combattimento, compresi timer, potenziamenti, proiettili e selezioni in corso.

Le collisioni sono cerchi sul piano XZ. I proiettili condividono il piano di gioco, mentre l’altezza serve al rendering. Usiamo Ops e ritmo-math per gli angoli e i calcoli della simulazione. La semplicità del modello evita un motore fisico 3D separato. Rivalutare Rapier se entrano in gioco dislivelli percorribili o corpi rigidi dinamici. I dettagli a terra sono scenografici.

## Campagna e simulazione

La missione è indicata da un ID da 1 a 30. Quando manca si usa la modalità Arena. Il server ricava il bioma dalla missione scelta dall’host. Il profilo usa 0 come preferenza locale per l’arena. Le configurazioni dei piloti contengono quattro ID di armi distinti, con un solo comando di fuoco per tutte le armi. Il campo `weapon` seleziona lo slot da modificare da 0 a 3. Il comando istantaneo `swap` indica l’ID dell’arma da installare dalla riserva. Il protocollo preserva lo slot di destinazione quando accorpa più comandi nello stesso tick. Gli eventi di sparo trasportano l’ID dell’arma per gli effetti e il suono.

Ogni pilota ha un [inventario](../src/sim/rack.ts) per la singola partita. L’ordine delle armi da trovare dipende dal seme e dall’ID del pilota. La simulazione verifica raccolta, distanza, linea di vista e disponibilità prima di accettare gli scambi. Ogni slot e ogni arma conservano il proprio tempo di ricarica. Il rimontaggio richiede almeno 20 tick e rispetta entrambi i tempi. Il profilo iniziale resta indipendente dall’inventario della partita.

Il [catalogo delle missioni](../src/campaign.ts) descrive livelli statici. La griglia usa coordinate XZ con passo 8 e origine al centro della prima cella. Simulazione, radar e terreno leggono la stessa definizione. La vista contiene lo stato variabile di cancelli, obiettivi, oggetti, torrette e progressione. Il [direttore della spedizione](../src/sim/expedition.ts) governa gli incontri, i drop e l’accesso al boss. [Fields](../src/sim/fields.ts) gestisce fulmini, braci e ritorno dei non morti. Il danno ambientale rispetta schivate e protezione dopo una scelta o una rianimazione. Non concede immunità ai proiettili. Le [raffiche dei guardiani](../src/sim/signatures.ts) cambiano con l’elemento della missione. Le pattuglie si attivano una volta sola. Le imboscate ambientali hanno un numero massimo per livello.

[Terrain](../src/sim/terrain.ts) risolve il movimento a sotto-passi e verifica la linea di tiro contro muri e cancelli. I nemici seguono campi di distanza memorizzati per destinazione e raggio, invalidati alla rottura di un cancello. Per il pilota i cancelli si possono distruggere, quindi il [percorso suggerito](../src/route.ts) li considera attraversabili. Il radar calcola i percorsi a ogni cambio di cella. Il renderer divide la geometria in blocchi da 32 metri per escludere quelli fuori campo.

Il livello è condiviso fino a un massimo di 10. Il numero di nemici aumenta in co-op e i premi per le eliminazioni sono normalizzati rispetto alla dimensione iniziale della squadra. Il server valida il prezzo di ogni scelta. La prima opzione è sempre gratuita, anche in caso di timeout. Una scelta in attesa lascia finire lo scontro per un massimo di otto secondi. Durante la scelta la simulazione di combattimento si ferma e il timer di rete continua. Le partite in Arena mantengono le regole tra ondate.

Le [evoluzioni](../src/sim/evolution.ts) dipendono dalla coppia di moduli installati e dall’ID dell’arma. La simulazione e l’interfaccia le calcolano dalla stessa tabella. I [chip](../src/chips.ts) si sbloccano contando le missioni distinte completate nel profilo locale. Il protocollo verifica l’ID del chip scelto dal pilota. Il server si affida al client per lo sblocco.

Gli oggetti distruttibili intercettano i colpi e si possono attraversare. Ogni esplosione controlla la linea di vista verso i bersagli. Una coda propaga le esplosioni ai barili vicini, segnando come distrutto ciascun oggetto alla prima visita. La spinta sui nemici passa attraverso le collisioni della simulazione. Rinculo del cyborg e detriti sono animazioni locali.

## Sincronizzazione

Il server Node simula la partita, assegna i posti e determina i comandi accettati a ogni tick. Il ruolo di host riguarda la stanza. Ogni client inizializza la stessa simulazione, applica le uscite e poi i comandi nell’ordine ricevuto. Un frame trasporta gli input di al massimo quattro piloti anche quando ci sono centinaia di proiettili.

Quando una squadra vince, la stanza prepara la missione successiva. Dopo una sconfitta, in Arena o al termine della campagna mantiene il livello. Il passaggio avviene dopo il fotogramma finale. Ogni pilota torna in sala dal proprio rapporto di missione. Il codice resta invariato e tutti i piloti connessi devono essere pronti per ripartire.

Prima del primo tick, ogni client segnala quando ha disegnato l’arena. Il server aspetta fino a 30 secondi e ignora i posti lasciati liberi nel frattempo. Il tempo di caricamento non viene recuperato come tempo di combattimento.

Ogni 30 tick il server aggiunge un checksum a 32 bit della vista. [Il client](../src/net/client.ts) controlla continuità dei tick e checksum, segnalando al giocatore eventuali divergenze. Il controllo riguarda lo stato osservabile e può rilevare un errore interno solo quando questo modifica la vista. Quando cambia il contratto di simulazione aggiornare la versione in [protocol.ts](../src/net/protocol.ts).

In co-op il client attende i comandi confermati. L’assenza di predizione rende percepibile il tempo di andata e ritorno su reti lente. Un ping ogni cinque secondi rileva connessioni interrotte. La stanza elimina il posto disconnesso e prosegue con i superstiti. Per supportare la riconnessione serviranno un’identità di sessione separata dal socket e un replay verificabile o uno snapshot completo.

Il server usa limiti per indirizzo di rete, dimensione e frequenza dei messaggi. Se si introduce un reverse proxy, verificare la configurazione degli indirizzi reali. Con la configurazione attuale tutti i client dello stesso proxy possono condividere il limite di 16 connessioni. Per un servizio pubblico servono anche una configurazione TLS, una politica sulle origini e prove con latenza reale.

## Confini del client

Effect Schema valida il protocollo nelle due direzioni e il profilo locale. Effect gestisce gli errori di lettura e scrittura del profilo. La simulazione rimane sincrona. Il profilo può essere modificato dall’utente e i suoi record non sono adatti a una classifica competitiva.

Three.js carica il renderer su richiesta. Il modello articolato è condiviso fra hangar e combattimento. Le parti dei nemici e i proiettili usano instancing, gli effetti transitori hanno capacità fissa e i dettagli di ciascun terreno sono uniti in geometrie condivise. Il profilo grafico automatico riduce la risoluzione se i fotogrammi rallentano a lungo. Il profilo Prestazioni riduce i dettagli e disattiva ombre dinamiche e bloom.

[Bloodshot](../art-source/README.md) esporta i pezzi rigidi in quattro GLB. Three.js applica materiali, colori e animazioni ai pezzi caricati. La copertina, i settori e le scene del racconto usano le illustrazioni realistiche originali di `public`. Al primo avvio il service worker salva i modelli Bloodshot e la copertina per il gioco offline. Le tavole dei settori e della storia entrano in cache al primo utilizzo. Il browser sceglie AVIF o WebP. Le immagini del gioco nel README sono catture del renderer con comandi di test. Le tracce e gli effetti sono sintetizzati dai sorgenti del progetto e riprodotti con Howler.

## Dove intervenire

| Modifica                          | Punto di ingresso                                                     | Verifica                                                                 |
| --------------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Classi, statistiche, armi, ondate | [Catalogo](../src/sim/catalog.ts)                                     | [Partite complete](../test/autopilot.test.ts)                            |
| Attacchi, danni, Breccia          | [Combattimento](../src/sim/battle.ts)                                 | [Test di simulazione](../test/sim.test.ts)                               |
| Stanze e trasporto                | [Stanza](../src/net/room.ts) e [server WebSocket](../src/net/coop.ts) | [Quattro client](../test/sync.test.ts) e [replay](../e2e/parity.spec.ts) |
| Camera, ambienti e modelli        | [Scena](../src/render/world.ts) e [hangar](../src/render/studio.ts)   | [Test browser](../e2e/game.spec.ts) e controllo visivo                   |
| Geometrie e illustrazioni         | [Modelli e tavole](../art-source/README.md)                           | [Ancoraggi](../test/baku.test.ts) e [tavole](../e2e/art.spec.ts)         |
| Controlli, audio e interfaccia    | [Sessione](../src/session.ts)                                         | [Test browser](../e2e/game.spec.ts) e [mix audio](../test/audio.test.ts) |
