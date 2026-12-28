# Confronto dei modelli 3D

Avvia `pnpm dev` e apri l’[Officina 3D](http://localhost:5173/models.html). Le due viste mostrano l’originale e la versione di serie realizzata con [Bloodshot](../art-source/README.md). Il selettore **Confronto** permette di [affiancare Baku e Bloodshot](http://localhost:5173/models.html?compare=baku) oppure di [confrontare gli originali con Baku](http://localhost:5173/models.html?compare=legacy). Puoi mettere in pausa e cambiare coppia conservando posa, angolo e zoom. Su uno schermo stretto le viste si dispongono una sopra l’altra.

Durante il normale avvio il gioco richiede solo i quattro GLB Bloodshot a bassa priorità. Se dopo 1,5 secondi dall’ingresso in una scena il caricamento è ancora in corso, quella scena usa gli originali. La successiva potrà usare i nuovi modelli senza cambiare quelli di una partita in corso. Puoi scegliere [Baku](http://localhost:5173/?models=baku) o [gli originali procedurali](http://localhost:5173/?models=original) per tutta la sessione.

![Confronto fra i cyborg Baku e Bloodshot con fucile, scocca media e gambe bipedi](officina.jpg)

## Cosa cambia

- Il cyborg ha un casco con visore a V, un nucleo sul petto, scambiatori dorsali e spallacci specchiati. Conserva sciarpa, mani, braccia, bacino e i tre telai articolati.
- Le otto armi hanno geometrie nuove. I punti di presa e di sparo rimangono gli stessi. Il profilo e i dettagli colorati di canna, caricatori e bobine aiutano a distinguere le armi.
- I quattro guardiani cambiano carapace, busto, addome oppure occhio e corona. Le appendici mobili e i relativi snodi sono condivisi.
- Gli otto nemici comuni hanno un corpo nuovo con segni luminosi leggibili dall’alto. Zampe, ali e altre appendici mantengono le animazioni originali. La vista **Orda** li mostra tutti insieme.
- Regole, collisioni e messaggi di rete restano uguali.

## File Bloodshot

| GLB           | Gruppi |  Triangoli |          Byte | Byte con Brotli |
| ------------- | -----: | ---------: | ------------: | --------------: |
| Cyborg        |      3 |      5.692 |       361.248 |          62.138 |
| Armi          |      8 |     16.596 |     1.069.976 |          76.720 |
| Nemici comuni |      8 |      5.000 |       207.824 |          45.611 |
| Guardiani     |      6 |     14.680 |       529.216 |         113.297 |
| **Totale**    | **25** | **41.968** | **2.168.264** |     **297.766** |

Il conteggio riguarda i triangoli indicizzati nei GLB. L’Officina conta anche il resto dello scheletro articolato, le repliche dei pezzi e i passaggi delle ombre. La versione Baku contiene 51.992 triangoli e occupa 343.953 byte con Brotli. La riduzione complessiva dipende soprattutto dai guardiani. I nemici comuni di Bloodshot hanno più dettagli dei corrispondenti modelli Baku.

## Verifica dei modelli

I test ricostruiscono le parti solide di ciascuno dei 25 gruppi esportati e controllano che i pezzi siano a contatto anche quando usano materiali diversi. Per i guardiani e i nemici comuni verificano che i punti di ancoraggio delle appendici animate seguano le stesse trasformazioni rispetto agli originali. Per Bloodshot controllano anche la chiusura di ogni superficie, l’orientamento delle facce e la lunghezza delle normali.

Sul cyborg i test riproducono 640 fotogrammi per ciascuna delle nove combinazioni di telaio e armatura. Durante la corsa, le sterzate, gli scatti e il cambio fra le otto armi, i punti di presa delle mani e il punto di sparo devono restare entro un millimetro dai rispettivi ancoraggi. Il controllo riguarda gli ancoraggi e non esclude ogni possibile compenetrazione delle superfici.

## Misure storiche di Baku del 18 dicembre 2026

Le misure seguenti confrontano gli originali con [Baku](https://github.com/anomalyco/baku) nel renderer del commit `3812c89`, prima del ritocco dei materiali, della risoluzione adattiva e dell’introduzione di Bloodshot.

Il vantaggio più netto in scena si vede con 64 nemici insieme. In **Orda** con ombre e MSAA 4×, i corpi Baku riducono del 39% i triangoli e del 36% il tempo GPU mediano. Il numero di draw call rimane 90. In partita, sullo stesso hardware, il tempo mediano per disegnare l’intera scena resta invariato.

Con le texture già pronte e i GLB in memoria, il tempo CPU mediano per costruire il cyborg con tutte le armi scende da **36,3 a 15,1 ms**. Per costruire i quattro guardiani insieme scende da **10,2 a 3,1 ms**. Ogni misura comprende 20 costruzioni per variante dopo 4 di riscaldamento. La prova rilascia ogni modello prima del successivo.

I quattro GLB aggiungono **2.313.332 byte** al primo caricamento, oltre al modulo del caricatore. Le prime decodifiche mediane nello stesso browser richiedono 6,8 ms per il cyborg, 4,6 ms per le armi, 0,8 ms per i nemici e 1,6 ms per i guardiani, in quest’ordine. Le successive richiedono 1,7, 3,5, 0,7 e 1,3 ms. Il test esclude rete, trasferimento alla GPU e compilazione degli shader dai tempi CPU.

### Combattimento a Portovecchio

Il pilota automatico affronta Arconte nella missione 1, seed 7. Entrambe le versioni riproducono gli stessi stati di gioco dal tick 5525 al 5764 dopo 24 fotogrammi di riscaldamento. La sequenza arriva a 201 proiettili. Il test usa il renderer di gioco con terreno, meteo, animazioni, effetti e postproduzione del profilo scelto. Misura il tempo trascorso fra l’invio degli eventi e la lettura sincrona di un pixel. Include quindi l’attesa del driver ed esclude simulazione, interfaccia e audio.

| Profilo     | Risoluzione effettiva | Originale p50 / p95 / p99 | Baku p50 / p95 / p99 |
| ----------- | --------------------- | ------------------------- | -------------------- |
| Qualità     | 1280 × 720            | 1,6 / 1,9 / 2,2 ms        | 1,6 / 1,9 / 2,3 ms   |
| Prestazioni | 1280 × 720            | 1,0 / 1,2 / 1,4 ms        | 1,0 / 1,2 / 1,5 ms   |

I valori sono le mediane dei percentili su tre esecuzioni consecutive. Le due varianti usano gli stessi shader e la stessa inquadratura. In Qualità la scena usa MSAA 4× su questa scheda. Il confronto isola la scelta dei modelli e non misura il costo aggiuntivo dell’antialiasing.

La lettura sincrona interrompe la normale sovrapposizione fra CPU e GPU, quindi questi tempi non si convertono direttamente in FPS.

### Prove GPU isolate

La scheda è una Radeon RX 9070 XT, CPU Ryzen 7 9800X3D, Brave headless con Chromium 159.0.8154.59 su Linux, ANGLE OpenGL. I tempi indicati sono la mediana dei rispettivi percentili su tre esecuzioni. Ogni esecuzione alterna A/B e B/A per 240 campioni per variante dopo 24 di riscaldamento, con camera, luci e animazioni sincronizzate. Il timer WebGL `EXT_disjoint_timer_query_webgl2` misura solo il rendering della vista a 1280 × 720. Una discontinuità dell’orologio GPU invalida la prova.

- A indica l’originale, B la variante Baku. Per il controllo A/A entrambe le viste usano l’originale.
- Cyborg mantiene il fucile originale in entrambe le viste per isolare il costo dell’armatura. Nell’officina cambia anche l’arma. Arsenale mostra tutte le otto armi contemporaneamente.
- Orda include otto esemplari per tipo. Squadra include quattro piloti, Arconte e 32 nemici normali. Le scene isolate escludono terreno di gioco, bloom, HUD e simulazione. I conteggi comprendono i passaggi delle ombre quando attivi.
- Un tempo GPU più basso indica un rendering più veloce. Il risparmio di triangoli è evidente soprattutto sulle armi, mentre Arconte e Leviatano richiedono leggermente più tempo GPU. I risultati riguardano un singolo desktop. Il profilo Prestazioni non simula un telefono o una GPU integrata.

#### Con ombre e MSAA 4×

| Scena         |       Triangoli A → B | Draw call A → B | GPU p50, ms A → B | GPU p95, ms A → B |
| ------------- | --------------------: | --------------: | ----------------: | ----------------: |
| Cyborg        |       70.280 → 64.520 |         91 → 92 |   0,1260 → 0,1264 |   0,1376 → 0,1378 |
| Arsenale      |       81.904 → 37.632 |         48 → 40 |   0,0520 → 0,0470 |   0,0625 → 0,0543 |
| Arconte       |       44.902 → 39.082 |         17 → 17 |   0,1417 → 0,1452 |   0,1474 → 0,1504 |
| Vulcan        |       35.782 → 22.078 |         11 → 11 |   0,1524 → 0,1443 |   0,1563 → 0,1511 |
| Silvano       |       44.982 → 33.418 |         13 → 13 |   0,1415 → 0,1366 |   0,1462 → 0,1427 |
| Leviatano     |       53.670 → 51.678 |         13 → 13 |   0,1362 → 0,1412 |   0,1426 → 0,1484 |
| Orda          |   1.488.290 → 910.818 |         90 → 90 |   0,4058 → 0,2608 |   0,4339 → 0,2785 |
| Squadra       |   1.109.956 → 771.336 |       495 → 495 |   0,3668 → 0,2693 |   0,3712 → 0,2735 |
| Controllo A/A | 1.109.956 → 1.109.956 |       495 → 495 |   0,3632 → 0,3632 |   0,3705 → 0,3706 |

#### Senza ombre e MSAA

| Scena         |   Triangoli A → B | Draw call A → B | GPU p50, ms A → B | GPU p95, ms A → B |
| ------------- | ----------------: | --------------: | ----------------: | ----------------: |
| Cyborg        |   35.490 → 32.648 |         51 → 52 |   0,0727 → 0,0732 |   0,0844 → 0,0852 |
| Arsenale      |   43.040 → 19.140 |         32 → 24 |   0,0200 → 0,0156 |   0,0245 → 0,0227 |
| Arconte       |   22.454 → 19.544 |         10 → 10 |   0,0958 → 0,0994 |   0,1020 → 0,1091 |
| Vulcan        |   17.894 → 11.042 |           7 → 7 |   0,1064 → 0,1060 |   0,1123 → 0,1148 |
| Silvano       |   22.494 → 16.712 |           8 → 8 |   0,0947 → 0,0917 |   0,0991 → 0,0995 |
| Leviatano     |   26.838 → 25.842 |           8 → 8 |   0,0896 → 0,0930 |   0,0943 → 0,1027 |
| Orda          | 744.322 → 455.586 |         47 → 47 |   0,1768 → 0,1284 |   0,1914 → 0,1410 |
| Squadra       | 557.744 → 387.418 |       269 → 269 |   0,1718 → 0,1432 |   0,1762 → 0,1486 |
| Controllo A/A | 557.744 → 557.744 |       269 → 269 |   0,1716 → 0,1715 |   0,1748 → 0,1764 |

## Ripetere le prove con il renderer attuale

```sh
SAMPLES=240 pnpm models:bench
SAMPLES=240 pnpm models:bench baku
```

Serve un browser Chromium con accelerazione WebGL 2 e timer GPU. Se necessario, imposta `CQ_BROWSER` con il percorso dell’eseguibile. Controlla il nome della GPU stampato a inizio prova. Le prove usano solo asset locali. Il primo comando confronta gli originali con Bloodshot e scrive i campioni in `.local/benchmark-bloodshot.json`. Il secondo confronta gli originali con Baku e scrive in `.local/benchmark.json`. Ogni comando sostituisce la propria misura precedente. Il valore predefinito è 120 campioni per vista. La sequenza attuale di Portovecchio usa gli ultimi 240 tick di Arconte dopo 24 fotogrammi di riscaldamento. La durata dello scontro è cambiata dalla prova storica.

Le ricette [Bloodshot](../art-source/README.md) e [Baku](../model-source/CONTRACT.md) spiegano come rigenerare gli asset. I [test dei modelli](../test/baku.test.ts) controllano geometrie, vincoli delle armi e separazione delle cache. I [test nel browser](../e2e/models.spec.ts) coprono officina, ingresso in missione e ripiego sugli originali.
