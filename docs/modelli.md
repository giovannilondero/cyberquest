# Confronto dei modelli 3D

Apri [Officina 3D](http://localhost:5173/models.html) con `pnpm dev`. A sinistra trovi la versione originale, a destra la variante preparata in Blender con [Baku](https://github.com/anomalyco/baku). Su uno schermo stretto le viste si dispongono una sopra l’altra. Entrambe usano Three.js. In partita la variante è facoltativa e si attiva con [models=baku](http://localhost:5173/?models=baku).

![Confronto fra i due cyborg con fucile, scocca media e gambe bipedi](officina.jpg)

## Cosa cambia

- Il cyborg ha un nuovo casco con visore diviso, un nucleo sul petto, scambiatori dorsali e spallacci specchiati. Conserva sciarpa, mani, braccia, bacino e i tre telai articolati.
- Le otto armi hanno geometrie nuove. I punti di presa e di sparo rimangono gli stessi. Le armi Baku usano finiture colorate al posto di alcune decalcomanie originali.
- I quattro guardiani cambiano carapace, busto, addome oppure occhio e corona. Le appendici mobili e i relativi snodi sono condivisi.
- Nemici comuni, regole, collisioni, profili e messaggi di rete restano uguali.

Il confronto misura il costo delle due direzioni artistiche nel renderer attuale. Le geometrie hanno dettagli diversi. Il risultato dipende dal modello creato e dai suoi materiali, oltre che dalla tecnica di caricamento.

## Verifica dei modelli

I test ricostruiscono le parti solide di ciascuno dei 17 gruppi esportati e controllano che i pezzi siano a contatto anche quando usano materiali diversi. Per i guardiani verificano che i punti di ancoraggio delle appendici animate seguano le stesse trasformazioni nelle due versioni.

Sul cyborg i test riproducono 640 fotogrammi per ciascuna delle nove combinazioni di telaio e armatura. Durante la corsa, le sterzate, gli scatti e il cambio fra le otto armi, i punti di presa delle mani e il punto di sparo devono restare entro un millimetro dai rispettivi ancoraggi. Il controllo riguarda gli ancoraggi e non esclude ogni possibile compenetrazione delle superfici.

## Risultato del 18 dicembre 2026

Il vantaggio più netto riguarda la costruzione del cyborg con tutte le armi. Con le texture già pronte e i GLB in memoria, il tempo CPU mediano scende da **38,0 a 15,7 ms**. Per costruire i quattro guardiani insieme scende da **10,6 a 3,2 ms**. Ogni misura comprende 20 costruzioni per variante dopo 4 di riscaldamento. La prova rilascia ogni modello prima del successivo.

I tre GLB aggiungono **2.168.860 byte** al primo caricamento della variante completa, oltre al modulo del caricatore. Le prime decodifiche mediane nello stesso browser richiedono 6,9 ms per il cyborg, 4,8 ms per le armi e 1,6 ms per i guardiani, in quest’ordine. Le successive richiedono 1,7, 3,2 e 1,5 ms. Il test esclude rete, trasferimento alla GPU e compilazione degli shader dai tempi CPU. L’apertura normale evita queste richieste.

### Combattimento a Portovecchio

Il pilota automatico affronta Arconte nella missione 1, seed 7. Entrambe le versioni riproducono gli stessi stati di gioco dal tick 5525 al 5764 dopo 24 fotogrammi di riscaldamento. La sequenza arriva a 201 proiettili. Il test usa il renderer di gioco con terreno, meteo, animazioni, effetti e postproduzione del profilo scelto. Misura il tempo trascorso fra l’invio degli eventi e la lettura sincrona di un pixel. Include quindi l’attesa del driver ed esclude simulazione, interfaccia e audio.

| Profilo     | Risoluzione effettiva | Originale p50 / p95 / p99 | Baku p50 / p95 / p99 |
| ----------- | --------------------- | ------------------------- | -------------------- |
| Qualità     | 1280 × 720            | 1,6 / 1,9 / 2,2 ms        | 1,6 / 1,9 / 2,2 ms   |
| Prestazioni | 1152 × 648            | 0,9 / 1,2 / 1,5 ms        | 0,9 / 1,2 / 1,5 ms   |

I valori sono le mediane dei percentili su tre esecuzioni consecutive. In una serie precedente sulla stessa missione, entrambe le versioni hanno mostrato picchi negli stessi intervalli. In Qualità il p99 arrivava a 13,9 ms per l’originale e a 13,8 ms per Baku. La causa resta incerta. In questa prova non emerge un vantaggio stabile in partita.

La lettura sincrona interrompe la normale sovrapposizione fra CPU e GPU, quindi questi tempi non si convertono direttamente in FPS.

## Prove GPU isolate

La scheda è una Radeon RX 9070 XT, CPU Ryzen 7 9800X3D, Brave headless con Chromium 159.0.8154.59 su Linux, ANGLE OpenGL. I tempi indicati sono la mediana dei rispettivi percentili su tre esecuzioni. Ogni esecuzione alterna A/B e B/A per 240 campioni per variante dopo 24 di riscaldamento, con camera, luci e animazioni sincronizzate. Il timer WebGL `EXT_disjoint_timer_query_webgl2` misura solo il rendering della vista a 1280 × 720. Una discontinuità dell’orologio GPU invalida la prova.

- A indica l’originale, B la variante Baku. Per il controllo A/A entrambe le viste usano l’originale.
- Cyborg mantiene il fucile originale in entrambe le viste per isolare il costo dell’armatura. Nell’officina cambia anche l’arma. Arsenale mostra tutte le otto armi contemporaneamente.
- Squadra include quattro piloti, Arconte e 32 nemici normali. Le scene isolate escludono terreno di gioco, bloom, HUD e simulazione. I conteggi comprendono i passaggi delle ombre quando attivi.
- Un tempo GPU più basso indica un rendering più veloce. Il risparmio di triangoli è evidente soprattutto sulle armi, mentre Arconte e Leviatano richiedono leggermente più tempo GPU. I risultati riguardano un singolo desktop. Il profilo Prestazioni non simula un telefono o una GPU integrata.

### Con ombre e MSAA 4×

| Scena         |       Triangoli A → B | Draw call A → B | GPU p50, ms A → B | GPU p95, ms A → B |
| ------------- | --------------------: | --------------: | ----------------: | ----------------: |
| Cyborg        |       70.280 → 64.520 |         91 → 92 |   0,1246 → 0,1247 |   0,1362 → 0,1370 |
| Arsenale      |       81.904 → 37.632 |         48 → 40 |   0,0520 → 0,0470 |   0,0657 → 0,0590 |
| Arconte       |       44.902 → 39.082 |         17 → 17 |   0,1387 → 0,1419 |   0,1437 → 0,1456 |
| Vulcan        |       35.782 → 22.078 |         11 → 11 |   0,1483 → 0,1416 |   0,1535 → 0,1474 |
| Silvano       |       44.982 → 33.418 |         13 → 13 |   0,1399 → 0,1348 |   0,1440 → 0,1416 |
| Leviatano     |       53.670 → 51.678 |         13 → 13 |   0,1340 → 0,1390 |   0,1394 → 0,1462 |
| Squadra       | 1.109.956 → 1.060.072 |       495 → 495 |   0,3525 → 0,3471 |   0,3580 → 0,3524 |
| Controllo A/A | 1.109.956 → 1.109.956 |       495 → 495 |   0,3499 → 0,3495 |   0,3566 → 0,3572 |

### Senza ombre e MSAA

| Scena         |   Triangoli A → B | Draw call A → B | GPU p50, ms A → B | GPU p95, ms A → B |
| ------------- | ----------------: | --------------: | ----------------: | ----------------: |
| Cyborg        |   35.490 → 32.648 |         51 → 52 |   0,0720 → 0,0729 |   0,0845 → 0,0848 |
| Arsenale      |   43.040 → 19.140 |         32 → 24 |   0,0198 → 0,0154 |   0,0240 → 0,0226 |
| Arconte       |   22.454 → 19.544 |         10 → 10 |   0,0934 → 0,0964 |   0,0988 → 0,1052 |
| Vulcan        |   17.894 → 11.042 |           7 → 7 |   0,0999 → 0,1004 |   0,1084 → 0,1102 |
| Silvano       |   22.494 → 16.712 |           8 → 8 |   0,0936 → 0,0903 |   0,0977 → 0,0993 |
| Leviatano     |   26.838 → 25.842 |           8 → 8 |   0,0873 → 0,0908 |   0,0914 → 0,1001 |
| Squadra       | 557.744 → 531.786 |       269 → 269 |   0,1661 → 0,1636 |   0,1729 → 0,1682 |
| Controllo A/A | 557.744 → 557.744 |       269 → 269 |   0,1664 → 0,1665 |   0,1725 → 0,1714 |

## Ripetere le prove

```sh
SAMPLES=240 pnpm models:bench
```

Serve un browser Chromium con accelerazione WebGL 2 e timer GPU. Se necessario, imposta `CQ_BROWSER` con il percorso dell’eseguibile. Controlla il nome della GPU stampato a inizio prova. Il comando usa solo asset locali e scrive campioni, percentili e informazioni sull’ambiente in `.local/benchmark.json`, sovrascrivendo la misura precedente. Il valore predefinito è 120 campioni per vista. La sequenza di Portovecchio è sempre di 240 fotogrammi.

Le [ricette](../model-source/CONTRACT.md) spiegano come rigenerare gli asset. I [test dei modelli](../test/baku.test.ts) controllano geometrie, vincoli delle armi e separazione delle cache. I [test nel browser](../e2e/models.spec.ts) coprono officina, ingresso in missione e ripiego sugli originali.
