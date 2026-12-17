# Cyberquest

Un hacker pilota un cyborg da remoto. Tre ondate, tre scelte di potenziamento e un guardiano con tre fasi per ogni missione. Puoi combattere da solo o in squadra con altri tre piloti.

![Arconte scatena una spirale di proiettili sui tetti del Distretto 09](docs/distretto-09.jpg)

## Avvio rapido

Servono un browser con WebGL 2, Node.js 24 o superiore e pnpm 12. La versione usata per lo sviluppo è Node.js 26. Su Linux e macOS puoi eseguire `./play` dalla radice. Lo script installa le dipendenze se mancano e avvia Vite. In alternativa usa i comandi seguenti.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Apri l’indirizzo indicato da Vite, di solito [localhost sulla porta 5173](http://localhost:5173). Scegli **Gioca in solo → Distretto 09 → Avvia missione**. Se il computer fatica, seleziona **Impostazioni → Grafica → Prestazioni** prima di entrare.

## Come sopravvivere

Il primo impulso di **Breccia** è già carico. Aspetta che una raffica rosa si avvicini e premi **E**. I colpi nel raggio diventano verdi e inseguono i nemici. Sfiorare i proiettili ed eliminare ostili ricarica l’impulso. Lo scatto concede un breve intervallo di invulnerabilità.

| Azione                         | Tastiera e mouse                         |
| ------------------------------ | ---------------------------------------- |
| Movimento                      | WASD                                     |
| Mira e fuoco continuo          | Mouse e pulsante sinistro, oppure frecce |
| Fucile, pompa, railgun, plasma | 1–4 o rotella                            |
| Scatto                         | Spazio o Maiusc                          |
| Breccia                        | E o pulsante destro                      |
| Installa un modulo             | Clic o 1–3                               |
| Pausa in solo, menu in squadra | Esc o P                                  |

In combattimento puoi anche usare le due levette di un gamepad standard, i dorsali per le armi e i grilletti sinistro e destro per scatto e Breccia. Su touch usa le due leve a schermo. I menu si gestiscono con puntatore, tocco o tastiera.

Nell’**Hangar** trascina il cyborg per ruotarlo. Per iniziare prova Tecnico, armatura pesante e zampe da aracnide. Rigeneri integrità e puoi scattare spesso. Assalto aumenta il danno, mentre Spettro premia le schivate ravvicinate. I cingoli stabilizzano il tiro e aggiungono protezione. Tutte le configurazioni portano quattro armi e puoi scegliere quella iniziale.

| Settore      | Guardiano | Attacco caratteristico                          |
| ------------ | --------- | ----------------------------------------------- |
| Distretto 09 | Arconte   | Cortine di colpi sulla pista bagnata            |
| Caldera      | Vulcan    | Anelli che accelerano allontanandosi dal centro |
| Selva Zero   | Silvano   | Spore a ricerca tra le radici                   |
| Fossa Nera   | Leviatano | Attrazione verso il nucleo e linee rotanti      |

I 14 moduli sono estratti durante la missione. Al termine riparti dal tuo equipaggiamento di base. Il browser conserva nome, configurazione, preferenze e statistiche locali. Il profilo è specifico dell’indirizzo e della porta usati per giocare.

## Co-op da 2 a 4

Per provare la co-op sulla stessa macchina basta aprire due finestre sullo stesso server. Per giocare in rete locale, prepara la build e avvia il server Node su una macchina raggiungibile dagli altri giocatori.

```sh
pnpm build
pnpm start
```

La porta predefinita è 8080. Puoi impostare `HOST` e `PORT`. Per limitare l’ascolto alla macchina locale usa `HOST=127.0.0.1 pnpm start` su una shell POSIX. In LAN ogni partecipante apre lo stesso indirizzo, per esempio `http://192.168.1.25:8080`, sostituendo l’IP con quello del computer che ospita la partita.

1. Un pilota seleziona **Co-op → Crea stanza**, sceglie il settore e comunica il codice di sei caratteri.
2. Gli altri inseriscono il codice in **Co-op**. L’host avvia la missione.
3. Per rianimare un compagno, rimani accanto a lui per tre secondi. Attivando due Brecce vicine entro un secondo, la seconda guadagna il 50% di raggio.
4. Tra le ondate avete 15 secondi per decidere. Allo scadere il gioco installa la prima opzione per chi non ha scelto. A fine partita **Rivincita** riutilizza la stanza quando tutti sono pronti.

Il menu in co-op lascia proseguire lo scontro. La partita continua se l’host si disconnette. Non è previsto il rientro a missione iniziata. Le stanze vivono in memoria e si perdono al riavvio del server. Per il gioco via Internet servono un server raggiungibile e il supporto WebSocket su `/coop`. Il codice stanza serve per riunire la squadra e non autentica i giocatori.

![Il Leviatano e lo scatto del cyborg nella Fossa Nera](docs/fossa-nera.jpg)

## Verifiche locali

Durante lo sviluppo usa `pnpm test` per i test Node e `pnpm check` per includere anche i controlli statici. Prima di un commit, `pnpm verify` controlla la formattazione, esegue `pnpm check`, produce la build e la verifica nel browser locale. Se manca un browser compatibile, installa Chromium una volta con `pnpm exec playwright install --only-shell chromium`.

```sh
pnpm verify
```

- `pnpm check` esegue TypeScript, Oxlint, i controlli di Ritmo e i test Node. I test coprono anche le partite complete con un pilota automatico e la sincronizzazione di quattro client via WebSocket.
- `pnpm e2e` avvia la build sulla porta 5188. Verifica navigazione, accessibilità di menu e settori con axe, profilo, hangar, combattimento, pausa, co-op e replay tra Node e browser. Puoi indicare un eseguibile Chromium compatibile con `CQ_BROWSER`. Su Linux viene rilevato anche Brave.
- `pnpm format` applica Oxfmt. Per i messaggi Git usa Conventional Commits.
- `pnpm audio:build` rigenera le tracce e gli effetti con FFmpeg. Gli asset pronti sono inclusi. Vedi [sorgenti audio](audio-source/README.md).
- [Decisioni tecniche](docs/architettura.md) descrive determinismo, rete, prestazioni e limiti del prototipo.
