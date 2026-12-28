# Geometrie Baku

Questa cartella genera la variante Baku, visibile [a fianco di Bloodshot](http://localhost:5173/models.html?compare=baku) o [in partita](http://localhost:5173/?models=baku). I quattro GLB direttamente in `public/models` contengono le singole parti nelle coordinate dei rispettivi snodi. La variante di serie ha [sorgenti Bloodshot](../art-source/README.md) separati e usa la sottocartella `public/models/bloodshot`. Gli shader, la tinta della squadra, la cinematica inversa, i punti di presa e le animazioni vivono in Three.js.

## Generazione locale

I modelli inclusi funzionano senza installare Blender. Per modificarli serve [Baku](https://github.com/anomalyco/baku). La versione usata è la 0.7.5 con Blender 5.3. Lo script cerca l’eseguibile indicato da `BAKU_CLI`, poi `.local/bin/ba` e infine `ba` nel PATH.

```sh
pnpm models:build cyborg
pnpm models:build weapons enemies bosses
pnpm models:build --check
node --test test/baku.test.ts
```

Senza argomenti il primo comando rigenera tutti e quattro i file. Per i nemici comuni [enemies.js](enemies.js) unisce le ricette di [predators.js](predators.js) e [ranged.js](ranged.js). Ogni sessione parte da una scena vuota. Prima della sostituzione lo script controlla triangoli degeneri e bordi non manifold. Con `--check` confronta il risultato byte per byte con i file presenti, senza sovrascriverli. Una versione diversa di Blender potrebbe produrre byte diversi anche per una geometria equivalente.

## Consegna

I GLB conservano la piena precisione per gli ancoraggi e i contatti verificati da `test/baku.test.ts`. La build scrive accanto a ogni file una variante Brotli (`cyborg.glb.br`), servita dal server Node e dal Worker Cloudflare. I quattro file Baku passano da 2,31 MB a 344 kB in rete. Nelle prove la compressione meshopt con quantizzazione ha ottenuto gli stessi 344 kB dopo Brotli, quindi il gioco può fare a meno di un decoder aggiuntivo. Il browser carica Baku a richiesta.

## Scrivere una parte

Ogni ricetta è un modulo Psychoscript con `export default function build(kit)`. Le misure sono in metri nello spazio locale dello snodo, con Y verso l’alto e Z in avanti. Le rotazioni sono angoli di Eulero XYZ in radianti. Il [kit](kit.js) converte in coordinate Blender, raggruppa i solidi per parte, finitura e smusso, applica il modificatore Bevel ed esporta con Y verso l’alto.

- `part(name)` seleziona il pezzo per le forme successive. I nomi ammessi sono in [baku.ts](../src/render/baku.ts). Lo spallaccio viene specchiato in gioco.
- `box(finitura, centro, dimensioni, smusso, rotazione)` usa le dimensioni intere.
- `cylinder(finitura, centro, raggio, lunghezza, asse, segmenti, smusso, rotazione)` orienta il cilindro lungo x, y o z prima della rotazione.
- `loft(finitura, sezioni, segmenti, smusso, esponente)` collega sezioni `[x,y,z,rx,ry]` con z crescente. L’esponente 1 produce ellissi, 0,4 rettangoli arrotondati.
- `rod(finitura, da, a, raggio, raggioFinale, segmenti, smusso)` collega due estremi con raggi positivi.
- `mesh(finitura, vertici, facce, smusso)` richiede facce antiorarie viste dall’esterno.

Ogni nodo esportato ha nome `parte__finitura__indice`. I materiali del GLB servono per l’anteprima. In gioco il caricatore risolve la finitura nella [palette del pilota](../src/render/mech/rig.ts) o nei tre canali del materiale di nemici e boss, che governano emissione, corazza e crepe. Per aggiungere una bocca da fuoco si parte dagli ancoraggi in [weapons.ts](../src/render/mech/weapons.ts).

Per misure e limiti del confronto vedi [i benchmark](../docs/modelli.md).
