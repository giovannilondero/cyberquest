# Cosa deve poter leggere il pilota

## Portovecchio

Il primo incontro deve permettere tre risposte valide. Un pilota può eliminare il tiratore prima che spari, spostarsi oppure aspettare che la raffica entri nel raggio della Breccia. La prima imboscata arriva a 2,5 s. Al sesto secondo si accende l’avviso del fulmine. All’ottavo entrano gli inseguitori. Rompere un cancello o attivare un obiettivo anticipa il passaggio agli scontri ordinari.

[Encounter Design](https://gamedesignskills.com/game-design/encounter-design/) suggerisce di usare prevedibilità e preavviso per rendere leggibili gli scontri. Qui il vincolo riguarda solo i primi due gruppi della prima missione. Aspettare il primo terminale per introdurre i nemici avrebbe lasciato il viaggio iniziale senza un bersaglio su cui provare le armi.

Il [test di apertura](../test/coaching.test.ts) usa il pilota standard in solo, fermo, con i semi da 1 a 100. Conta i tick consecutivi in cui tutti e tre i colpi sono convertibili prima del primo danno. A velocità ordinaria la finestra durava 12–15 tick. Rallentando solo la raffica iniziale dura 24–28 tick, circa 0,40–0,47 s a 60 Hz. Il pulsante indica i colpi nel raggio attuale. Se premi quando compare il primo, gli altri due possono ancora raggiungerti.

## Avvisi e conseguenze

Il criterio preso da [Combat Design](https://gamedesignskills.com/game-design/combat-design/) è che il segnale lasci il tempo di scegliere una risposta. Le cinque linee del mortaio indicano dove partono i proiettili. La traiettoria può cambiare per il vento. Il cecchino blocca la mira, mentre le cariche possono seguire il bersaglio fino allo scatto. I [test degli avvisi](../test/warnings.test.ts) confrontano le forme disegnate con gli attacchi della simulazione.

Il rapporto di sconfitta attribuisce il colpo fatale al singolo pilota. Una scarica elettrica richiede di uscire dalla zona, mentre una raffica può diventare fuoco alleato. La causa dell’ultimo danno da sola non spiega perché il pilota abbia perso il controllo dello scontro.

## Scelta dei moduli

[Designing Player Agency](https://gamedesignskills.com/game-design/player-agency/) insiste sulle conseguenze visibili delle scelte. Prima dell’acquisto il pilota vede saldo, armi coinvolte e trasformazioni immediate. Un’arma già evoluta non può sottrarre la priorità al modulo che ne completa un’altra. Rimangono due alternative casuali e il prezzo può ancora imporre un rinvio. Il [test delle offerte](../test/evolution.test.ts) verifica il caso di fucile evoluto, pompa a cui manca Gemella e railgun di base su 200 semi per modalità.

## Prova con nuovi giocatori

Far giocare Portovecchio senza spiegazioni. Osservare se il pilota distingue l’accesso automatico al terminale dall’attivazione della Breccia e se collega il numero sul pulsante ai proiettili. Se elimina subito il tiratore, osservare la prima raffica successiva. Dopo una sconfitta chiedere quale azione cambierebbe al secondo tentativo. I test automatici verificano tempi e regole. La comprensione e il divertimento restano da valutare con persone reali.

## Perché deviare

Il deposito premia la scoperta. Gli eventi richiedono tempo sotto il fuoco e consentono di preparare lo scontro finale. Il ripetitore favorisce chi vuole respingere più raffiche, la tempesta aiuta chi attraversa i proiettili e il convoglio aggiunge una seconda linea di tiro. La [prova dei rinforzi](../test/salvage.test.ts) verifica entrambi i fianchi in tutte le arene. Il valore dei tre vantaggi per un giocatore reale rimane da confrontare.

Un segnale vicino in linea d’aria può trovarsi dall’altro lato di un muro. La [mappa tattica](../src/ui/tactical.ts) distingue i percorsi attraverso i corridoi e mostra quanti cancelli dovrai aprire. La distanza segue i centri delle celle. La traccia ignora la posizione dei nemici e il tempo necessario ad abbattere un cancello. Ogni pilota può scegliere una destinazione diversa senza modificare la simulazione.

In co-op un pilota che raggiunge il guardiano durante una prova a tempo deve aspettare che l’evento si risolva o che gli altri piloti in vita lo raggiungano. La regola evita di annullare la prova di un compagno e limita l’attesa alla durata residua dell’evento.
