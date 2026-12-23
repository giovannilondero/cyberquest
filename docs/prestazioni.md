# Prestazioni

`pnpm bench` misura il gioco come lo riceve un giocatore: produce la build di produzione del checkout corrente, la serve con il server reale e la apre in Brave con la GPU della macchina. Il risultato è un file JSON in `.local/bench/`. `pnpm bench:compare` confronta due risultati in una tabella Markdown. Il riferimento per i commit successivi è [`bench/baseline.json`](../bench/baseline.json). I dettagli tecnici sono nel [README della suite](../bench/README.md).

```sh
pnpm bench                                   # suite completa, circa 6 minuti
pnpm bench --quick                           # prova rapida, circa un minuto
pnpm bench --only=play --against=main        # misura alternata di main e del checkout
pnpm bench:compare bench/baseline.json .local/bench/<sha>.json --headline
```

Ogni metrica è migliore quando scende. Il JSON riporta mediana, minimo e massimo sulle ripetizioni, insieme al commit, alla GPU, al browser, alla CPU e al carico della macchina.

## Tre scenari

**Caricamento.** Un contesto nuovo, con la cache vuota, apre il gioco su una rete simulata a 9 Mbit/s in download, 1,5 Mbit/s in upload e 60 ms di latenza, con la CPU rallentata 4 volte. La prova registra il primo contenuto disegnato, il momento in cui il menu risponde, i byte e le richieste fino a quel momento e fino alla rete inattiva. Poi avvia la missione 1 e misura il tempo fino al primo fotogramma. Infine ricarica la pagina con la cache piena. Le dimensioni della build sono divise per tipo di file, grezze e compresse con gzip e brotli.

**Ingresso in missione.** Il profilo ha tutte le missioni completate e le scene disattivate. Il gioco apre la schermata della missione, attende che il caricamento in background sia finito e misura dal clic su **Avvia missione** al secondo fotogramma con l’interfaccia visibile. Registra anche il task più lungo, il tempo di blocco totale e il numero di task oltre 50 ms. Le prove coprono la missione 1, una missione per ciascun altro bioma e l’Arena Caldera a velocità normale, poi la missione 1 con la CPU rallentata 6 volte nei profili Qualità e Prestazioni.

**Partita.** Una pagina di laboratorio, separata dal gioco e mai pubblicata, avvia la sessione reale nel percorso co-op. Il pilota automatico dei test gioca con seed 7 e manda i comandi come farebbe la rete. Ogni fotogramma mostra esattamente un tick, quindi ogni ripetizione disegna la stessa partita, fotogramma per fotogramma. Il gioco riceve un orologio virtuale a 60 Hz. I fotogrammi non aspettano la sincronia verticale e ognuno termina il lavoro della GPU prima del successivo. L’intervallo fra due fotogrammi misura quindi il costo reale di un fotogramma.

| Finestra       | Contenuto                                                        |
| -------------- | ---------------------------------------------------------------- |
| m1-explore     | Missione 1, tick 300–1500: esplorazione e obiettivi              |
| m1-boss        | Missione 1, da 150 tick dopo la comparsa del guardiano, 600 tick |
| m30-squad-boss | Missione 30 con quattro piloti, guardiano finale, 600 tick       |
| arena-lava     | Arena Caldera, tick 240–1140                                     |

Tutte le finestre girano a 1920 × 1080. A velocità normale usano il profilo Qualità. Con la CPU rallentata 6 volte le finestre durano 400 tick: m1-explore, m1-boss e m30-squad-boss in Qualità, m1-explore e m1-boss in Prestazioni. Per ogni finestra la prova registra il tempo JavaScript del fotogramma, il tempo GPU, l’intervallo fra i fotogrammi, i fotogrammi oltre 25 e 50 ms, i task lunghi, draw call, triangoli, programmi shader collegati durante e prima della finestra, le mutazioni del DOM dell’interfaccia e la variazione dello heap JavaScript.

Con `--only=software` i primi 120 tick della finestra m1-boss girano anche su SwiftShader, il rasterizzatore software di ANGLE, a 1280 × 720 nel profilo Automatico. Approssima una GPU debole: su questa macchina disegna circa 3 fotogrammi al secondo. Non fa parte della suite completa.

## Risultato del 23 dicembre 2026

Misura di `pnpm bench` sul codice di gioco del commit `0685a0b`, invariato fino a `d33ef41`, salvata in `bench/baseline.json`. Ryzen 7 9800X3D, Radeon RX 9070 XT con ANGLE su OpenGL, Brave 159 senza finestra, 1920 × 1080. I valori sono mediane: tre ripetizioni per caricamento e partita, cinque per l’ingresso in missione. La macchina eseguiva anche il lavoro di altri agenti, con un carico medio fra 7 e 10 su 16 thread.

| Caricamento                        |                   Valore |
| ---------------------------------- | -----------------------: |
| Menu interattivo                   |                   801 ms |
| Trasferiti fino al menu            |   708 kB in 17 richieste |
| Trasferiti fino alla rete inattiva |  3345 kB in 24 richieste |
| Avvio della missione 1 a freddo    |                  4232 ms |
| Menu interattivo al ritorno        |          1141 ms, 153 kB |
| JavaScript della build             | 1617 kB, 496 kB con gzip |
| Build completa                     |                  11,0 MB |

Il menu risponde dopo 0,8 secondi. Il primo fotogramma della missione arriva dopo più di 4 secondi, perché la rete deve ancora portare il modulo della sessione e la CPU rallentata prepara la scena.

| Ingresso                | CPU | Clic → secondo fotogramma | Task più lungo | Blocco totale |
| ----------------------- | :-: | ------------------------: | -------------: | ------------: |
| Missione 1              | 1×  |                   1169 ms |         585 ms |        993 ms |
| Missione 2 (lava)       | 1×  |                   1582 ms |         884 ms |       1406 ms |
| Missione 3 (foresta)    | 1×  |                   1279 ms |         660 ms |       1107 ms |
| Missione 5 (abisso)     | 1×  |                   1694 ms |         968 ms |       1516 ms |
| Arena Caldera           | 1×  |                   1878 ms |        1310 ms |       1702 ms |
| Missione 1              | 6×  |                   4328 ms |        3250 ms |       4131 ms |
| Missione 1, Prestazioni | 6×  |                   3364 ms |        2697 ms |       3171 ms |

L’ingresso in missione blocca il thread principale con un solo task lungo da 0,6 a 1,3 secondi a velocità normale. Con la CPU rallentata 6 volte il task supera i 3 secondi. L’Arena Caldera è l’ingresso più lento.

| Finestra       | Profilo, CPU    | JS medio | Fotogramma p95 | Oltre 25 ms | GPU p50 | Draw call | Triangoli | Shader nella finestra |
| -------------- | --------------- | -------: | -------------: | ----------: | ------: | --------: | --------: | --------------------: |
| m1-explore     | Qualità, 1×     |  1,51 ms |         3,3 ms |           2 | 1,28 ms |       212 |      313k |                     5 |
| m1-boss        | Qualità, 1×     |  1,46 ms |         2,5 ms |           1 | 1,40 ms |       280 |      390k |                     2 |
| m30-squad-boss | Qualità, 1×     |  2,15 ms |         4,9 ms |           0 | 1,73 ms |       528 |      854k |                     0 |
| arena-lava     | Qualità, 1×     |  1,68 ms |         3,3 ms |          10 | 1,38 ms |       140 |      720k |                     4 |
| m1-explore     | Qualità, 6×     |  7,60 ms |        15,6 ms |           3 | 1,34 ms |       189 |      291k |                     2 |
| m1-boss        | Qualità, 6×     |  9,27 ms |        15,9 ms |           1 | 1,46 ms |       281 |      388k |                     2 |
| m30-squad-boss | Qualità, 6×     | 15,58 ms |        24,2 ms |          15 | 1,82 ms |       481 |      831k |                     0 |
| m1-explore     | Prestazioni, 6× |  4,88 ms |         9,9 ms |           1 | 0,87 ms |        94 |       90k |                     2 |
| m1-boss        | Prestazioni, 6× |  6,50 ms |        12,3 ms |           1 | 0,95 ms |       147 |      147k |                     2 |

A velocità normale un fotogramma costa fra 1,5 e 2,2 ms di JavaScript e meno di 2 ms di GPU, anche con quattro piloti. Il limite emerge con la CPU rallentata: contro il guardiano finale con quattro piloti il JavaScript arriva a 15,6 ms medi per fotogramma. Le finestre rallentate durano 400 tick, quindi i conteggi differiscono da quelli a velocità normale. In Arena il gioco collega 4 programmi shader durante la finestra e 10 fotogrammi superano 25 ms.

Due esecuzioni complete consecutive sullo stesso commit danno conteggi identici: byte, richieste, draw call, triangoli e shader. Il tempo GPU con la CPU rallentata varia meno dello 0,5%. I tempi CPU variano invece fra il 5 e il 25%, perché nella seconda esecuzione la macchina era meno carica. Per questo il confronto fra due esecuzioni separate non basta a dimostrare un guadagno del 10% sui tempi CPU.

Una prova appaiata della stessa build contro sé stessa (`--against=HEAD`, ingresso e partita) non segna nessuna differenza. Le mediane dell’ingresso restano entro il 6,4%, i minimi entro il 4,3%. Per il JavaScript medio della partita i minimi restano entro il 2,2%. Le mediane, con tre ripetizioni, possono però spostarsi anche del 30% quando un picco di carico esterno colpisce una sola ripetizione. Il p99 del JavaScript varia ancora di più e per questo non compare fra i valori principali. Il tempo GPU con la CPU rallentata resta entro lo 0,5%.

## Come leggere i numeri

Il tempo JavaScript comprende il tick della simulazione, la logica della sessione, l’interfaccia e il disegno della scena. Esclude il pilota automatico. Il tempo GPU arriva da una query `EXT_disjoint_timer_query_webgl2` intorno all’intero fotogramma. I conteggi di draw call, triangoli e shader sono deterministici: uguali fra le ripetizioni e fra macchine con lo stesso browser. Una differenza in questi valori è sempre reale. Il primo contenuto disegnato resta nel JSON ma non fra i valori principali: sulla stessa build oscilla fra circa 130 e 310 ms.

I tempi invece dipendono dalla macchina. Quando il computer esegue altro lavoro, gli stessi fotogrammi costano di più. La tabella di `bench:compare` segna con ▼ o ▲ ogni cambiamento di un conteggio esatto. Segna un tempo solo quando gli intervalli fra minimo e massimo non si sovrappongono e le mediane differiscono almeno del 5%. Su una macchina carica gli intervalli si allargano e una differenza del 10% può non emergere. Per dimostrare un’ottimizzazione usa `--against=<ref>`. La suite costruisce entrambe le versioni e le misura alternandole nella stessa sessione. Il disturbo colpisce così entrambe allo stesso modo. Il confronto viene salvato in `.local/bench/<etichetta>.compare.md`. Per una differenza vicina al 10% aggiungi `--reps=5` e guarda anche la colonna **Δ min**, che confronta le ripetizioni migliori: il disturbo esterno può solo allungare i tempi.

Le esecuzioni da altri checkout si mettono in coda sullo stesso lock (`/tmp/cyberquest-bench.lock`). La build avviene prima del lock, la misura mentre lo tiene. Il lock coordina solo chi lo usa. Test e build di altri progetti continuano a disturbare.

## Limiti

- La misura usa un solo computer desktop. Il rallentamento della CPU e la rete simulata approssimano un telefono, ma non riproducono la sua GPU, la memoria condivisa o il calore.
- Ogni prova apre un browser nuovo e disattiva la cache degli shader del driver. I numeri rappresentano quindi un primo avvio. Un giocatore che torna trova parte degli shader già compilati.
- La pagina di laboratorio esclude l’audio e i menu. Il caricamento e l’ingresso in missione usano invece il gioco completo.
- La finestra in Arena termina prima del tick 1340, quando il pilota automatico perde. La missione 1 termina circa 800 tick dopo la comparsa del guardiano.
