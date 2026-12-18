# Confronto dei modelli 3D

Apri [Officina 3D](http://localhost:5173/models.html) con `pnpm dev`. A sinistra trovi la versione originale, a destra la variante preparata in Blender con [Baku](https://github.com/anomalyco/baku). Su uno schermo stretto le viste si dispongono una sopra l’altra. Entrambe usano Three.js. In partita la variante è facoltativa e si attiva con [models=baku](http://localhost:5173/?models=baku).

![Confronto fra i due cyborg con fucile, scocca media e gambe bipedi](officina.jpg)

## Cosa cambia

- Il cyborg ha un nuovo casco con visore diviso, un nucleo sul petto, scambiatori dorsali e spallacci specchiati. Conserva sciarpa, mani, braccia, bacino e i tre telai articolati.
- Le otto armi hanno geometrie nuove. I punti di presa e di sparo rimangono gli stessi. Le armi Baku usano finiture colorate al posto di alcune decalcomanie originali.
- I quattro guardiani cambiano carapace, busto, addome oppure occhio e corona. Le appendici mobili e i relativi snodi sono condivisi.
- Nemici comuni, regole, collisioni, profili e messaggi di rete restano uguali.

Il confronto misura il costo delle due direzioni artistiche nel renderer attuale. Le geometrie hanno dettagli diversi. Il risultato dipende dal modello creato e dai suoi materiali, oltre che dalla tecnica di caricamento.

## Risultato del 18 dicembre 2026

Il vantaggio più netto riguarda la costruzione del cyborg con tutte le armi. Con le texture già pronte e i GLB in memoria, il tempo CPU mediano scende da **35,1 a 14,5 ms**. Per costruire i quattro guardiani insieme scende da **9,9 a 3,1 ms**. Ogni misura comprende 20 costruzioni per variante dopo 4 di riscaldamento. La prova rilascia ogni modello prima del successivo.

I tre GLB aggiungono **2.168.180 byte** al primo caricamento della variante completa, oltre al modulo del caricatore. Le prime decodifiche mediane nello stesso browser richiedono 6,5 ms per il cyborg, 4,5 ms per le armi e 1,4 ms per i guardiani, in quest’ordine. Le successive richiedono 1,6, 3,2 e 1,3 ms. Il test esclude rete, trasferimento alla GPU e compilazione degli shader dai tempi CPU. L’apertura normale evita queste richieste.

### Combattimento a Portovecchio

Il pilota automatico affronta Arconte nella missione 1, seed 7. Entrambe le versioni riproducono gli stessi stati di gioco dal tick 5525 al 5764 dopo 24 fotogrammi di riscaldamento. La sequenza arriva a 201 proiettili. Il test usa il renderer di gioco con terreno, meteo, animazioni, effetti e postproduzione del profilo scelto. Misura il tempo trascorso fra l’invio degli eventi e la lettura sincrona di un pixel. Include quindi l’attesa del driver ed esclude simulazione, interfaccia e audio.

| Profilo     | Risoluzione effettiva | Originale p50 / p95 | Baku p50 / p95 |
| ----------- | --------------------- | ------------------- | -------------- |
| Qualità     | 1280 × 720            | 1,5 / 1,7 ms        | 1,5 / 1,7 ms   |
| Prestazioni | 1152 × 648            | 0,9 / 1,1 ms        | 0,9 / 1,1 ms   |

Le due versioni risultano equivalenti alla precisione della misura. La lettura sincrona interrompe la normale sovrapposizione fra CPU e GPU, quindi questi tempi non si convertono direttamente in FPS.

## Prove GPU isolate

La scheda è una Radeon RX 9070 XT, CPU Ryzen 7 9800X3D, Brave headless con Chromium 159.0.8154.59 su Linux, ANGLE OpenGL. I tempi indicati sono la mediana dei rispettivi percentili su tre esecuzioni. Ogni esecuzione alterna A/B e B/A per 240 campioni per variante dopo 24 di riscaldamento, con camera, luci e animazioni sincronizzate. Il timer WebGL `EXT_disjoint_timer_query_webgl2` misura solo il rendering della vista a 1280 × 720. Una discontinuità dell’orologio GPU invalida la prova.

- A indica l’originale, B la variante Baku. Per il controllo A/A entrambe le viste usano l’originale.
- Cyborg mantiene il fucile originale in entrambe le viste per isolare il costo dell’armatura. Nell’officina cambia anche l’arma. Arsenale mostra tutte le otto armi contemporaneamente.
- Squadra include quattro piloti, Arconte e 32 nemici normali. Le scene isolate escludono terreno di gioco, bloom, HUD e simulazione. I conteggi comprendono i passaggi delle ombre quando attivi.
- Un tempo GPU più basso indica un rendering più veloce. Il risparmio di triangoli è evidente soprattutto sulle armi, mentre Arconte e Leviatano richiedono leggermente più tempo GPU. I risultati riguardano un singolo desktop. Il profilo Prestazioni non simula un telefono o una GPU integrata.

### Con ombre e MSAA

| Scena         |       Triangoli A → B | Draw call A → B | GPU p50, ms A → B | GPU p95, ms A → B |
| ------------- | --------------------: | --------------: | ----------------: | ----------------: |
| Cyborg        |       70.280 → 64.520 |         91 → 92 |   0,1235 → 0,1225 |   0,1350 → 0,1326 |
| Arsenale      |       81.904 → 37.672 |         48 → 40 |   0,0517 → 0,0471 |   0,0600 → 0,0539 |
| Arconte       |       44.902 → 39.082 |         17 → 17 |   0,1386 → 0,1416 |   0,1438 → 0,1463 |
| Vulcan        |       35.782 → 22.078 |         11 → 11 |   0,1504 → 0,1427 |   0,1537 → 0,1479 |
| Silvano       |       44.982 → 33.418 |         13 → 13 |   0,1405 → 0,1347 |   0,1462 → 0,1393 |
| Leviatano     |       53.670 → 51.678 |         13 → 13 |   0,1334 → 0,1386 |   0,1394 → 0,1465 |
| Squadra       | 1.109.956 → 1.060.112 |       495 → 495 |   0,3439 → 0,3382 |   0,3508 → 0,3452 |
| Controllo A/A | 1.109.956 → 1.109.956 |       495 → 495 |   0,3456 → 0,3451 |   0,3512 → 0,3508 |

### Senza ombre e MSAA

| Scena         |   Triangoli A → B | Draw call A → B | GPU p50, ms A → B | GPU p95, ms A → B |
| ------------- | ----------------: | --------------: | ----------------: | ----------------: |
| Cyborg        |   35.490 → 32.648 |         51 → 52 |   0,0709 → 0,0724 |   0,0832 → 0,0842 |
| Arsenale      |   43.040 → 19.160 |         32 → 24 |   0,0200 → 0,0156 |   0,0250 → 0,0227 |
| Arconte       |   22.454 → 19.544 |         10 → 10 |   0,0948 → 0,0979 |   0,1006 → 0,1075 |
| Vulcan        |   17.894 → 11.042 |           7 → 7 |   0,1016 → 0,1014 |   0,1077 → 0,1112 |
| Silvano       |   22.494 → 16.712 |           8 → 8 |   0,0922 → 0,0895 |   0,0972 → 0,0983 |
| Leviatano     |   26.838 → 25.842 |           8 → 8 |   0,0877 → 0,0912 |   0,0924 → 0,0998 |
| Squadra       | 557.744 → 531.806 |       269 → 269 |   0,1622 → 0,1603 |   0,2074 → 0,2029 |
| Controllo A/A | 557.744 → 557.744 |       269 → 269 |   0,1623 → 0,1622 |   0,1682 → 0,1678 |

## Ripetere le prove

```sh
SAMPLES=240 pnpm models:bench
```

Serve un browser Chromium con accelerazione WebGL 2 e timer GPU. Se necessario, imposta `CQ_BROWSER` con il percorso dell’eseguibile. Controlla il nome della GPU stampato a inizio prova. Il comando usa solo asset locali e scrive campioni, percentili e informazioni sull’ambiente in `.local/benchmark.json`, sovrascrivendo la misura precedente. Il valore predefinito è 120 campioni per vista. La sequenza di Portovecchio è sempre di 240 fotogrammi.

Le [ricette](../model-source/CONTRACT.md) spiegano come rigenerare gli asset. I [test dei modelli](../test/baku.test.ts) controllano geometrie, vincoli delle armi e separazione delle cache. I [test nel browser](../e2e/models.spec.ts) coprono officina, ingresso in missione e ripiego sugli originali.
