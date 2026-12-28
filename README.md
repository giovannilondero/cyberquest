# Cyberquest

Pilota un cyborg da remoto, sfonda i cancelli e viola i sistemi nemici. Cyberquest è uno sparatutto 3D con visuale dall’alto per uno o più hacker, fino a quattro. Puoi esplorare 30 missioni in sei atti o affrontare quattro arene a ondate.

![Scontro con Arconte a Portovecchio dopo aver violato il terminale e distrutto il reattore](docs/portovecchio.jpg)

## Avvio rapido

Servono un browser con WebGL 2, Node.js 24 o superiore e pnpm 12. La versione usata per lo sviluppo è Node.js 26. Su Linux e macOS puoi eseguire `./play` dalla radice. Lo script installa le dipendenze se mancano e avvia Vite. In alternativa usa i comandi seguenti.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Visita l’indirizzo indicato da Vite, di solito [localhost sulla porta 5173](http://localhost:5173). Apri **Gioca in solo → Campagna**, scegli l’arma iniziale e premi **Avvia missione**. Se il computer fatica, seleziona **Impostazioni → Grafica → Prestazioni** prima di entrare.

In **Automatica** il gioco prova a ridurre la risoluzione se rallenta per più fotogrammi. Annulla la riduzione se non migliora la fluidità e recupera la risoluzione iniziale quando torna a girare bene. Per mantenere fissa la risoluzione durante il combattimento puoi scegliere **Alta** o **Prestazioni** prima di entrare.

Regola **Impostazioni → Zoom di gioco** dal 90% al 130%, anche in pausa. Il valore iniziale è 110%. Durante gli scontri con i guardiani la visuale si allarga automaticamente per mostrare le raffiche.

## Grafica e Officina 3D

Il gioco abbina i modelli 3D di [Bloodshot](art-source/README.md) alle illustrazioni realistiche originali della copertina, dei quattro settori e delle sedici scene di **Tre colpi**. Tutti gli asset sono già inclusi.

Nell’[Officina 3D](http://localhost:5173/models.html) puoi ruotare insieme le due versioni del cyborg, provare le otto armi, osservare i quattro guardiani in carica e studiare gli otto nemici comuni. Scegli **Orda** per vederne 64 insieme. **Dall’alto** imposta l’inclinazione della telecamera di gioco. Per confrontare le sagome usa **Pausa**, poi trascina o usa la rotella per ingrandire.

Il menu **Confronto** permette di [affiancare Baku e Bloodshot](http://localhost:5173/models.html?compare=baku) mantenendo posa e inquadratura. Puoi giocare anche con [Baku](http://localhost:5173/?models=baku) o con [gli originali](http://localhost:5173/?models=original), oppure provare Bloodshot solo sul [cyborg](http://localhost:5173/?models=cyborg), sulle [armi](http://localhost:5173/?models=weapons), sui [nemici comuni](http://localhost:5173/?models=enemies) o sui [boss](http://localhost:5173/?models=bosses). I giocatori nella stessa stanza possono usare varianti diverse.

Il comando `pnpm models:bench` confronta gli originali con Bloodshot sul computer locale. Consulta [misure e metodo](docs/modelli.md) e [ricette Baku](model-source/CONTRACT.md).

## Tre colpi

Dodici anni fa il Diluvio ha sommerso Portovecchio. Il Custode ha sigillato i rifugi e cancellato gli abitanti dai registri. Una notte senti sul tubo due colpi rapidi, una pausa e un terzo colpo. Tu e tua sorella Ada usavate quel segnale da bambini. Per cercarla hai preso il controllo di CQ-07, un cyborg di soccorso finito nelle pattuglie del Custode.

Segui le missioni dalla 01 alla 30 per leggere i sei atti in ordine. Alla prima partenza di ogni missione vedrai un’introduzione illustrata. Dopo l’esplosione del guardiano arriverà l’epilogo. La vittoria è già salvata. Dalla scheda della missione puoi rivedere l’introduzione e, dopo aver vinto, l’epilogo.

Usa **Avanti** o **→** per passare alla battuta successiva, **←** per tornare indietro, **Spazio** per la pausa e **Esc** per saltare la scena. In co-op la squadra parte insieme. Durante l’introduzione puoi avanzare o saltare, senza fermare il conto alla rovescia degli altri. In **Impostazioni** puoi disattivare le **Scene della campagna**. L’Arena resta sempre senza scene.

### Canale 3 · Voci dai rifugi

Ogni atto nasconde una trasmissione illustrata. Per recuperarla spara alle crepe dorate di un deposito segreto in una delle cinque missioni dell’atto. Sul radar la **V** dorata appare entro 24 metri. Dopo tre scatti perfetti puoi rilevarla da qualunque distanza. Una volta scoperta, rimane sul tuo radar fino all’apertura del deposito.

Ogni pilota della squadra salva subito la trasmissione sul proprio dispositivo, anche in caso di sconfitta. Puoi rivederla dai risultati della partita in cui l’hai trovata o dalla schermata **Campagna → Canale 3**. Le sei trasmissioni sono facoltative.

## La prima spedizione

Scegli una missione a piacere. L’anteprima mostra il percorso, le risorse e la regola dell’elemento attivo. Nell’armeria scegli **una delle otto armi**. Parti con quell’arma in mano e tre slot liberi, due sulle spalle e uno sul dorso. Tutte le armi montate sparano insieme nella direzione del mirino. La barra sotto ciascuno slot indica la ricarica. L’arma in mano infligge più danni e spara più in fretta rispetto alla stessa arma montata su un supporto.

A **Portovecchio** puoi provare la Breccia sulla prima raffica. Poi esci dal cerchio del fulmine e tieni a distanza gli inseguitori. Se attivi subito un obiettivo o sfondi un cancello, preparati ai rinforzi.

Segui la traccia sul radar o cerca le risorse nelle diramazioni. Puoi completare gli obiettivi in qualunque ordine. I proiettili si fermano contro le pareti e i cancelli chiusi. Puoi aprirti un varco sparando contro un cancello o usando la saldatrice da vicino.

| Segnale       | Azione                                                                                 |
| ------------- | -------------------------------------------------------------------------------------- |
| H · Terminale | Rimani nel cerchio per tre secondi per infiltrare il sistema.                          |
| D · Difesa    | Presidia il generatore per dieci secondi. Nel Vuoto il progresso cala se ti allontani. |
| X · Reattore  | Spara al nucleo finché cede.                                                           |
| Guardiano     | Dopo l’ultimo obiettivo raggiungi il segnale magenta e abbatti il guardiano.           |

Le eliminazioni, le brecce nei cancelli e gli obiettivi danno esperienza alla squadra. Le monete cadono a terra e si avvicinano al pilota in vista entro 6,5 metri. Ciascun pilota riceve i crediti raccolti da qualunque compagno. A ogni passaggio di livello puoi installare un modulo gratuito o spendere 20 o 45 crediti per un altro. Quando la barra XP è piena, il gioco attende una pausa nello scontro per un massimo di otto secondi. Poi annuncia il nuovo livello e mostra le carte. Spazio resta riservato allo scatto. Per scegliere usa il clic, i tasti da 1 a 3 oppure Tab e Invio. Dopo la scelta hai un secondo di protezione.

Puoi portare un solo strumento alla volta. Avvicinati per raccoglierlo e premi **F** per usarlo. Se non hai bisogno di riparazioni puoi scambiare il medikit o la saldatrice con uno strumento sotto i piedi.

| Strumento  | Effetto                                                                                                                                |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Medikit    | Recupera il 60% dell’integrità massima e cura il veleno.                                                                               |
| Saldatrice | Apre un cancello vicino. Altrimenti rianima un compagno o ripara di 45 punti il mezzo nella squadra con meno integrità in proporzione. |
| Torretta   | Spara per 24 secondi contro i nemici visibili.                                                                                         |
| Estintore  | Spegne le braci, annulla i fulmini in arrivo e i proiettili ostili, cura il veleno e blocca per 3 s i nemici comuni entro 10 m.        |

## Inventario in partita

In campagna e in Arena cerca le armi sull’alone viola. In solo la prima cade al quarto nemico abbattuto. In co-op conta il totale delle eliminazioni della squadra e la soglia aumenta con il numero di piloti. In campagna puoi anche recuperarle da casse e depositi. Il bottino è personale, anche in co-op. Per raccogliere un’arma avvicinati a meno di 2,25 metri. Se hai selezionato uno slot libero con **2–4**, l’arma si monta lì. Altrimenti va nel primo slot libero. Quando i quattro slot sono pieni, le altre armi finiscono in riserva.

Premi **I** o tocca il pulsante con la scatola. Seleziona uno slot con **1–4** o con le frecce orizzontali. Scegli **Impugna** per scambiare l’arma montata con quella in mano. Per installare un’arma dalla riserva, selezionala con le frecce verticali o toccandola, confronta le evoluzioni e premi **Monta**. L’arma rimossa torna in riserva. I moduli già installati si applicano anche alle nuove armi. L’inventario mette in pausa la partita in solo. In co-op il combattimento continua.

A ogni nuova missione o rivincita riparti con la sola arma scelta in armeria. Le armi recuperate e gli scambi valgono per la partita in corso.

## Mappa tattica

Durante l'esplorazione premi **M**, tocca il radar o premi **↑ sulla croce direzionale**. La mappa mette in pausa la partita in solo. In co-op la squadra continua a giocare e i segnali si aggiornano in tempo reale.

Seleziona un simbolo sulla mappa o una voce dell’elenco per fissare la tua destinazione. Usa le frecce e Invio, oppure la croce direzionale e A sul gamepad. I metri indicano la lunghezza del percorso per i corridoi. La mappa conta i cancelli ancora chiusi lungo la strada. Durante le pause nello scontro vedrai anche delle frecce a terra.

La destinazione vale solo per te. Al completamento della tappa il radar riprende la guida automatica. Puoi riattivarla anche scegliendo **Percorso automatico**. La guida dà la precedenza all’evento in corso, poi all’obiettivo più vicino e infine al guardiano.

## Fuori dal percorso

Ogni spedizione nasconde un deposito dorato e offre una sfida facoltativa. Il seme della partita determina dove trovarli e quale evento affrontare. Sul radar, **?** indica la sfida. Per avviarla fermati per un secondo nel cerchio. In co-op basta un pilota.

| Evento                   | Obiettivo                                                | Vantaggio per la squadra                                               |
| ------------------------ | -------------------------------------------------------- | ---------------------------------------------------------------------- |
| Ripristina il ripetitore | Presidia il cerchio per 6 s complessivi entro 18 s.      | Breccia subito carica, poi recuperi il 2% al secondo.                  |
| Assorbi la tempesta      | Accumula 8 s nel cerchio entro 18 s, evitando i fulmini. | Scatto subito pronto e tempo di ricarica ridotto del 15%.              |
| Intercetta la scorta     | Ottieni 5 KO entro 16 m dal carico in 25 s.              | Una torretta aggiuntiva ti copre per i primi 24 s contro il guardiano. |

I vantaggi durano fino alla fine della missione. Ciascun pilota riceve anche 30 CR. La squadra ottiene uno strumento e 50 XP fino al livello massimo. Puoi proseguire anche se fallisci. Per abbandonare un evento in corso e ingaggiare il guardiano, tutti i piloti in vita devono trovarsi a meno di 13 m da lui. Quando l’evento si conclude basta un pilota.

Cerca il **deposito segreto** nelle nicchie fuori dal percorso. Spara alle crepe dorate per ottenere 45 CR a testa, una torretta e 35 XP prima dello scontro finale. Le casse contengono crediti o un medikit. I barili rossi esplodono anche in catena e danneggiano solo i nemici. Muri e cancelli chiusi fermano le esplosioni.

## Come sopravvivere

Il primo impulso di **Breccia** è già carico. Quando una raffica rosa si avvicina, il numero sopra il pulsante indica quanti colpi puoi convertire subito. Premi **E** per attivarla. I colpi nel raggio diventano verdi e inseguono i nemici. Sfiorare i proiettili ed eliminare ostili ricarica l’impulso. Lo scatto concede un breve intervallo di invulnerabilità.

**Tre colpi.** Scatta incontro a una raffica rosa. Durante i primi 0,18 secondi dello scatto, il primo proiettile che ti avrebbe colpito torna verso i nemici. La scia diventa dorata e si accende un segmento sopra Scatto. Ogni tre parate parte una Breccia gratuita che può concatenarsi con quella di un compagno. Conservi la carica manuale e puoi prenderti tutto il tempo che vuoi fra le parate nella stessa partita.

Le cinque linee del mortaio indicano le direzioni di lancio delle tre raffiche. La linea singola del cecchino resta fissa dopo la mira. Le frecce a terra annunciano una carica. Se vedi due anelli concentrici, esci dall’anello esterno prima che quello interno lo raggiunga.

Contro **Forgia** ed **Eclisse** le linee a terra anticipano la prima salva per 0,7 s. La mira può seguirti nei primi 0,5 s. Negli ultimi 0,2 s la direzione è fissa. Cerca il varco fra i raggi e preparati a muoverti di nuovo per la raffica successiva.

Il mirino segna in bianco i colpi a segno e in arancione le eliminazioni. Le due tacche sulla barra del guardiano separano le tre fasi. Quando la barra diventa azzurra, il conto alla rovescia indica quanto dura lo scudo. Approfittane per eliminare i rinforzi.

| Azione                         | Tastiera e mouse                         |
| ------------------------------ | ---------------------------------------- |
| Movimento                      | WASD                                     |
| Mira e fuoco continuo          | Mouse e pulsante sinistro, oppure frecce |
| Seleziona slot                 | 1–4 o rotella                            |
| Scatto                         | Spazio o Maiusc                          |
| Breccia                        | E o pulsante destro                      |
| Usa strumento                  | F                                        |
| Installa un modulo             | Clic o 1–3                               |
| Mappa tattica in campagna      | M oppure clic sul radar                  |
| Pausa in solo, menu in squadra | Esc o P                                  |

In combattimento puoi anche usare le due levette di un gamepad standard, i dorsali per scegliere lo slot e i grilletti sinistro e destro per scatto e Breccia. Premi Select per aprire l’inventario, scegli con la croce direzionale e conferma con A. Usa Y o triangolo per lo strumento. Su touch usa le due leve a schermo. I menu si gestiscono con puntatore, tocco o tastiera.

Nell’**Hangar** trascina il cyborg per ruotarlo. Per iniziare prova Tecnico, armatura pesante e zampe da aracnide. Rigeneri integrità e puoi scattare spesso. Assalto aumenta il danno, mentre Spettro premia le schivate ravvicinate. I cingoli stabilizzano il tiro e aggiungono protezione. L’Aracnide cammina su sei zampe, a gruppi alternati di tre.

La minigun accelera con il fuoco continuo, il criocannone congela i nemici comuni, il Tesla scarica archi su altri tre bersagli e il lanciamissili insegue il nemico visibile più vicino. Completano l’arsenale fucile, pompa, railgun perforante e plasma ad area.

## Evoluzioni e chip

In campagna a ogni livello scegli fra moduli comuni, rari ed epici. La prima opzione è sempre gratuita. In Arena sono tutte gratuite. Le carte mostrano il saldo dopo l’acquisto o quanti crediti mancano. Indicano quale altro modulo abbinare e mostrano in verde le trasformazioni pronte. Se l’arma è in riserva, montala per usare la sua evoluzione. Basta ottenere entrambi i moduli in qualsiasi ordine per evolvere l’arma equipaggiata fino alla fine della partita.

| Arma          | Moduli                         | Evoluzione                                                      |
| ------------- | ------------------------------ | --------------------------------------------------------------- |
| Fucile        | Fase fantasma + Traccianti     | Ago fantasma attraversa il primo bersaglio.                     |
| Pompa         | Servomotori + Canna gemella    | Ariete aggiunge un colpo centrale perforante.                   |
| Railgun       | Rasoio + Calibro pesante       | Fulcro scarica un arco elettrico a ogni impatto.                |
| Plasma        | Breccia ampia + Frammentazione | Supernova libera otto schegge radiali.                          |
| Minigun       | Propulsori + Overclock         | Vulcano spara munizioni esplosive a pieno regime.               |
| Criocannone   | Fase fantasma + Condensatore   | Permafrost congela anche i nemici comuni vicini.                |
| Tesla         | Rasoio + Breccia ampia         | Tempesta raggiunge sei bersagli aggiuntivi entro 9 m per salto. |
| Lanciamissili | Servomotori + Traccianti       | Idra affianca due micromissili al colpo principale.             |

In **Hangar → Chip pilota** puoi installare un chip permanente, attivo solo in campagna. Le vittorie su missioni diverse sbloccano Riserva (1), Corazza (3), Scatto (6), Impulso (10), Magnete (15), Medico (20), Sovraccarico (25) e Fenice (30). Le vittorie già registrate contano. In co-op il server convalida il tipo di chip e si affida al profilo locale per gli sblocchi.

## Settori e guardiani

La campagna combina quattro ambientazioni con 15 elementi. Ogni elemento cambia le regole della missione e la raffica emessa dal guardiano al cambio di fase. Per una partita classica scegli **Arena**. Qui affronti tre ondate, intervallate da potenziamenti gratuiti, e un guardiano.

| Settore      | Guardiano | Attacco caratteristico                          |
| ------------ | --------- | ----------------------------------------------- |
| Distretto 09 | Arconte   | Cortine di colpi sulla pista bagnata            |
| Caldera      | Vulcan    | Anelli che accelerano allontanandosi dal centro |
| Selva Zero   | Silvano   | Spore a ricerca tra le radici                   |
| Fossa Nera   | Leviatano | Attrazione verso il nucleo e linee rotanti      |

I finali dei sei atti hanno due guardiani speciali con modelli 3D procedurali e attacchi dedicati. **Eclisse** (5, 15, 30) alterna spirali e doppie girandole. **Forgia** (10, 20, 25) incrocia le raffiche dei cannoni e spara a ventaglio. Alla fine della carica il guardiano blocca la mira. Spostati di lato per uscire dalla traiettoria.

![Arconte scatena una spirale di proiettili nell’arena del Distretto 09](docs/distretto-09.jpg)

Il gioco sorteggia i potenziamenti da un catalogo di 14 moduli. Livello, moduli, strumento e crediti valgono per la singola missione. Il browser conserva nome, configurazione, preferenze, missioni completate e statistiche locali. Il profilo è specifico dell’indirizzo e della porta usati per giocare.

## Co-op da 2 a 4

Per provare la co-op sulla stessa macchina basta aprire due finestre sullo stesso server. Per giocare in rete locale, prepara la build e avvia il server Node su una macchina raggiungibile dagli altri giocatori.

```sh
pnpm build
pnpm start
```

La porta predefinita è 8080. Puoi impostare `HOST` e `PORT`. Per limitare l’ascolto alla macchina locale usa `HOST=127.0.0.1 pnpm start` su una shell POSIX. In LAN ogni partecipante apre lo stesso indirizzo, per esempio `http://192.168.1.25:8080`, sostituendo l’IP con quello del computer che ospita la partita.

1. Un pilota seleziona **Co-op → Crea stanza**, sceglie la missione o l’arena e comunica il codice di sei caratteri.
2. Gli altri inseriscono il codice in **Co-op**. In stanza tutti possono leggere il briefing, vedere la mappa e scegliere **Modifica equipaggiamento**. Puoi cambiare classe, armatura, locomozione, chip e arma iniziale. **Conferma** salva nel profilo e aggiorna la squadra. **Annulla** o **Esc** scarta i cambiamenti.
3. Per partire servono almeno due piloti. L’host può avviare la partita quando tutti sono pronti. Se vedi **In armeria** o **Risultati** accanto a un nome, aspetta che quel pilota torni in stanza.
4. Per rianimare un compagno, rimani accanto a lui per tre secondi. Attivando due Brecce vicine entro un secondo, la seconda guadagna il 50% di raggio.
5. Dopo l’annuncio avete 15 secondi per scegliere il modulo al passaggio di livello o tra le ondate. Allo scadere il gioco installa la prima opzione gratuita per chi non ha scelto. Dopo una vittoria scegliete **Prossima missione** per continuare insieme con lo stesso codice. Prima di ripartire potete cambiare equipaggiamento. Dopo una sconfitta, nell’ultima missione o in Arena, **Rivincita** ripropone lo stesso livello.

Il menu in co-op lascia proseguire lo scontro. La partita continua se l’host si disconnette. Non è previsto il rientro a missione iniziata. Le stanze vivono in memoria e si perdono al riavvio del server. Per il gioco via Internet servono un server raggiungibile e il supporto WebSocket su `/coop`. Il codice stanza serve per riunire la squadra e non autentica i giocatori.

![Il Leviatano e lo scatto del cyborg nella Fossa Nera](docs/fossa-nera.jpg)

## Pubblicazione su Cloudflare

[Cyberquest](https://cyberquest.giovannilondero.dev) viene pubblicato da [GitHub Actions](https://github.com/giovannilondero/cyberquest/actions/workflows/ci.yml) a ogni push su `main`. Il workflow esegue i controlli statici, i test, la build, la prova di compilazione del Worker e i test Playwright. Le pull request eseguono gli stessi controlli senza pubblicare. Dopo il deploy verifica che la pagina carichi il bundle appena prodotto e che quattro piloti riescano a giocare in sincronia.

Il workflow legge i secret Actions `CLOUDFLARE_API_TOKEN` e `CLOUDFLARE_ACCOUNT_ID` e la variabile `DEPLOY_DOMAIN` (qui `cyberquest.giovannilondero.dev`). Senza dominio salta il deploy. Per riprovare, avvia **CI → Run workflow** su `main`. Se il controllo dopo la pubblicazione fallisce, la nuova versione potrebbe essere già online. Per ripristinare il gioco, annulla il commit problematico con `git revert` e pubblica il nuovo commit su `main`.

Wrangler usa il nome del Worker esistente in `wrangler.jsonc`. Cloudflare distribuisce i file di `dist` e inoltra `/coop` al Worker. Il Durable Object `Rooms`, con preferenza per l’Europa occidentale, tiene in memoria fino a 64 stanze e 128 connessioni. Un aggiornamento può interrompere le partite in corso. I profili restano nel browser e sono separati per dominio.

Per una prova locale, avvia `pnpm cf:dev` e in un secondo terminale esegui `node test/cloudflare-smoke.ts http://127.0.0.1:1337 --check-build`. Per una pubblicazione manuale da una macchina autenticata con Wrangler usa i comandi seguenti.

```sh
pnpm cf:deploy
node test/cloudflare-smoke.ts https://cyberquest.giovannilondero.dev --check-build
```

## Verifiche locali

Durante lo sviluppo usa `pnpm test` per i test Node e `pnpm check` per includere anche i controlli statici. Prima di un commit, `pnpm verify` controlla la formattazione, esegue `pnpm check`, produce la build e la verifica nel browser locale. Se manca un browser compatibile, installa Chromium una volta con `pnpm exec playwright install --only-shell chromium`.

```sh
pnpm verify
```

- `pnpm check` esegue TypeScript, Oxlint, i controlli di Ritmo e i test Node. I test completano le 30 missioni in solo e le prime tre con quattro piloti nella stessa stanza. Un test separato controlla la sincronizzazione di quattro client via WebSocket.
- `node test/expedition-bot.ts` gioca la campagna completa dalla riga di comando, con un pilota automatico che usa gli stessi comandi di un giocatore. Per limitare la prova usa per esempio `node test/expedition-bot.ts 1 7 30 --seed=7`.
- `pnpm e2e` avvia la build sulla porta 5188. Verifica navigazione, accessibilità di menu e settori con axe, profilo, hangar, combattimento, pausa, co-op e replay tra Node e browser. Puoi indicare un eseguibile Chromium compatibile con `CQ_BROWSER`. Su Linux viene rilevato anche Brave.
- `pnpm format` applica Oxfmt. Per i messaggi Git usa Conventional Commits.
- `pnpm audio:build` rigenera le tracce e gli effetti con FFmpeg. Gli asset pronti sono inclusi. Vedi [sorgenti audio](audio-source/README.md).
- `pnpm art:build` rigenera i modelli dopo il primo `pnpm art:setup`. La [guida alla grafica](art-source/README.md) spiega anche come esportare separatamente le tavole stilizzate di Bloodshot.
- [Combattimento](docs/combattimento.md) raccoglie i criteri di design e le prove sul primo incontro, sugli avvisi e sulle carte.
- [Decisioni tecniche](docs/architettura.md) descrive determinismo, rete, prestazioni e limiti del prototipo.
- [Prestazioni](docs/prestazioni.md): `pnpm bench` misura caricamento, ingresso in missione e partita sulla build di produzione, `pnpm bench:compare` confronta due risultati.

### Partite registrate

`test/tapes` contiene undici partite registrate, 64.912 tick in tutto: le quattro arene, alcune missioni, una squadra di quattro piloti, un’uscita a metà partita, una sconfitta e una sequenza di comandi casuali. Ogni nastro conserva i comandi e il checksum dello stato visibile a ogni tick. `pnpm test` le rigioca tutte e, se la simulazione cambia, indica il nastro, il primo tick diverso e i comandi di quel tick. `index.txt` elenca i nastri con dimensione, esito e impronta del contenuto, quindi un file mancante, troncato o alterato fa fallire i test.

Se il test fallisce dopo una modifica che non doveva toccare la simulazione, correggi la modifica. Se il cambiamento è voluto, registra di nuovo i nastri, aggiorna `index.txt` e spiega nel commit qual è il primo tick cambiato e perché. I nastri vengono dagli strumenti oracolo usati per la riscrittura del gioco, che non fanno parte di questo repository. Per ora la nuova registrazione è manuale.
