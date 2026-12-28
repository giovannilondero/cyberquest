# Cyberquest in Bloodshot

Nel gioco i modelli 3D di [Bloodshot](cyberquest/) affiancano le illustrazioni realistiche originali. I file in `public` sono pronti per giocare e sviluppare il client. Le tavole stilizzate di Bloodshot si possono esportare a parte.

![CQ-07 con il fucile sotto la pioggia, davanti alla città in fiamme](../public/cover.webp)

## Rigenerare i modelli

Il percorso provato è Linux x86-64-v3 con Vulkan. Oltre a Node e pnpm servono Git, curl, unzip, Clang con supporto C23, glslc, FFmpeg 8 o successivo con header e le [dipendenze Linux di Bloodshot](https://github.com/anomalyco/bloodshot/blob/51df0d87bc2123727d9e7be124d0c8d7b7351699/docs/setup.md#linux-headless). Per la variante illustrata facoltativa servono anche ImageMagick 7 con WebP e `avifenc` con l’opzione `-q`.

Dalla radice del progetto, dopo `pnpm install`, esegui una volta la preparazione e poi la generazione.

```sh
pnpm art:setup
pnpm art:build
```

[Lo script](build.mjs) prepara una copia locale di [Bloodshot alla revisione 51df0d8](https://github.com/anomalyco/bloodshot/tree/51df0d87bc2123727d9e7be124d0c8d7b7351699), il compilatore Blood 0.0.23 e wgpu-native 29.0.1.1 in `.local/bloodshot-cq`. Su Linux x64 scarica e verifica l’archivio di wgpu-native se non hai impostato `WGPU_HOME` o `WGPU_NATIVE_DIR`. Modifica i file di questa cartella. A ogni build lo script ne copia i sorgenti nel progetto Bloodshot locale.

| Comando                                         | Risultato                                                                                           |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `pnpm art:build` oppure `pnpm art:build models` | Esporta i quattro GLB e ne controlla parti, finiture e contatti.                                    |
| `pnpm art:build models --check`                 | Rigenera i GLB in una cartella temporanea e confronta i byte con quelli della versione distribuita. |
| `pnpm art:build illustrations`                  | Esporta la variante stilizzata solo in `.local/bloodshot-cq`.                                       |
| `pnpm art:build all`                            | Aggiorna i GLB del gioco ed esporta la variante stilizzata nella stessa cartella locale.            |
| `node --test test/baku.test.ts`                 | Verifica i modelli Bloodshot e Baku con gli stessi snodi animati, tutte le armature e le otto armi. |

Per verificare le immagini nella build usa `pnpm build` e `pnpm exec playwright test e2e/art.spec.ts e2e/models.spec.ts e2e/story.spec.ts e2e/offline.spec.ts`. Il percorso di rendering GPU può produrre leggere differenze fra driver. Il test delle immagini decodifica i due formati nel browser, confronta i ritagli e cerca celle duplicate.

## Modelli

Il punto di ingresso è [main.blood](cyberquest/main.blood). Le forme di [workshop.blood](cyberquest/workshop.blood) sono espresse in metri nello spazio locale dello snodo, con Y verso l’alto e Z in avanti. Il programma unisce le superfici per finitura e usa `bloodshot.export_scene_glb`. Ogni nome ha la forma `parte__finitura__0`. L’elenco ammesso è condiviso con il [renderer Three.js](../src/render/baku.ts).

| Sorgente                                | File in `public/models/bloodshot` | Gruppi                                                                               |
| --------------------------------------- | --------------------------------- | ------------------------------------------------------------------------------------ |
| [cyborg](cyberquest/cyborg.blood)       | `cyborg.glb`                      | Casco, corazza e spallaccio specchiato dal gioco                                     |
| [arsenal](cyberquest/arsenal.blood)     | `weapons.glb`                     | Otto armi con impugnature e volata allineate al [rig](../src/render/mech/weapons.ts) |
| [fauna](cyberquest/fauna.blood)         | `enemies.glb`                     | Otto corpi per i nemici comuni                                                       |
| [guardians](cyberquest/guardians.blood) | `bosses.glb`                      | Sei parti per i quattro guardiani, con due snodi distinti per Silvano e Leviatano    |

Three.js aggiunge arti, mani, sciarpa e appendici, applica materiali e colori di squadra e mantiene le animazioni. I GLB contengono le singole parti in posa di riposo. Per vedere i personaggi montati usa l’[Officina 3D](http://localhost:5173/models.html) con `pnpm dev`. Per confrontare la versione precedente scegli [Baku / Bloodshot](http://localhost:5173/models.html?compare=baku).

## Illustrazioni del gioco

La [copertina](../public/cover.webp) e le tavole originali misurano 1672 × 941 pixel. Il ritaglio da 941 × 941 per i telefoni segue il posizionamento orizzontale al 66% del [menu](../src/ui/title.css). Per rigenerare gli AVIF dai WebP in `public` e aggiornare le icone, esegui `sh scripts/encode-images.sh`.

Le tavole dei settori e della storia contengono quattro celle. L’ordine di lettura va da sinistra a destra, prima in alto e poi in basso. È determinato da [maps](../src/game.ts) e [artworks](../src/story.ts).

| Tavola                             | Celle                                         |
| ---------------------------------- | --------------------------------------------- |
| [Settori](../public/sectors.webp)  | Distretto 09, Caldera, Selva zero, Fossa Nera |
| [Storia 0](../public/story/0.webp) | Portovecchio, hacker, CQ-07, tre colpi        |
| [Storia 1](../public/story/1.webp) | Portello, fonderia, chiostro, Custode         |
| [Storia 2](../public/story/2.webp) | Ada, stazione, campana, alba                  |
| [Storia 3](../public/story/3.webp) | Funivia, faro, geode, archivio                |

## Variante stilizzata facoltativa

`pnpm art:build illustrations` scrive 21 PNG da 2560 × 1440 in `.local/bloodshot-cq/masters`. [Il codificatore](../scripts/encode-images.sh) prepara la copertina, il ritaglio per telefoni e le tavole in AVIF e WebP nella cartella `.local/bloodshot-cq/illustrations`. Le immagini realistiche in `public` restano intatte.

[portrait.blood](cyberquest/portrait.blood) usa lo stesso casco e la stessa corazza che il gioco carica nell’hangar per le due inquadrature di CQ-07. [plates.blood](cyberquest/plates.blood) le combina con i fondali. [ink.blood](cyberquest/ink.blood) gestisce forme, contorni e bagliori. [weather.blood](cyberquest/weather.blood) aggiunge atmosfera, riflessi e grana.

Per controllare rapidamente una tavola dipinta dopo una build puoi usare il binario locale. Per `cover` e `cyborg` servono prima i fotogrammi e le maschere della stessa risoluzione.

```sh
cd .local/bloodshot-cq/engine
mkdir -p target/proof
./target/cyberquest --proof target/proof ada
./target/cyberquest --size 1280x720 --scale 1 --stills target/proof --at f0,f1,f2,f3
./target/cyberquest --proof target/proof cover
```
