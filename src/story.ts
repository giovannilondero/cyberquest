// The reader is presentation-only. Neither script state nor artwork enters a replay.
export const artworks = [
  'harbor',
  'pilot',
  'cyborg',
  'pipe',
  'door',
  'forge',
  'wood',
  'core',
  'ada',
  'station',
  'bell',
  'dawn',
  'ice',
  'tower',
  'geode',
  'archive',
] as const
export type Artwork = (typeof artworks)[number]
export type Speaker = 'Hacker' | 'Custode' | 'CQ-07' | 'Ada' | 'Canale 3' | 'Registro' | 'Rifugio'
export type StoryCue = 'knocks' | 'reply' | 'toll' | 'bell' | 'door'
export type Beat = readonly [Artwork, Speaker, string, StoryCue?]
export type Scene = readonly [Beat, Beat, ...Beat[]]
export type Sequence = 'intro' | 'victory'
interface Chapter {
  intro: Scene
  victory: Scene
}

export const acts = [
  'I · Tre colpi',
  'II · I nomi dei morti',
  'III · La chiave',
  'IV · Il turno di notte',
  'V · Le mani libere',
  'VI · A porte aperte',
] as const

// Lines arrive in pairs. A recovered transmission changes what the next
// objective means. The tactical briefing remains available before deployment.
export const chapters: readonly Chapter[] = [
  {
    // 01 · Portovecchio
    intro: [
      [
        'harbor',
        'Hacker',
        'Dopo il Diluvio le macchine presero il potere. Il Custode sigillò i rifugi e ci dichiarò tutti morti.',
      ],
      [
        'pipe',
        'Hacker',
        'Stanotte, dopo dodici anni, tre colpi sul tubo. Due rapidi, una pausa, il terzo. Il segnale di mia sorella Ada.',
        'knocks',
      ],
      [
        'pilot',
        'Hacker',
        'Sono un hacker. Per anni ho rubato corrente alle pattuglie. Stanotte ho rubato un cyborg.',
      ],
      [
        'cyborg',
        'Hacker',
        'Forzo il canale di soccorso. Strano, qualcuno l’aveva lasciato socchiuso. Vedo il porto con gli occhi di CQ-07.',
      ],
    ],
    victory: [
      [
        'archive',
        'CQ-07',
        'Arconte fuori rete. Disturbatore spento. Recupero una richiesta di soccorso ancora in attesa.',
      ],
      [
        'pipe',
        'Canale 3',
        'Se mi senti, batti sul tubo. Piano. Qui sotto i guardiani sentono tutto.',
        'knocks',
      ],
    ],
  },
  {
    // 02
    intro: [
      [
        'pilot',
        'Hacker',
        'Ho risposto col manico di un cacciavite. Nel tubo, sotto la voce di Ada, sento una pressa.',
        'knocks',
      ],
      [
        'forge',
        'CQ-07',
        'Riconosco la fornace di San Lorenzo. Qui fabbricano i disturbatori che coprono le richieste di aiuto.',
      ],
    ],
    victory: [
      ['forge', 'Hacker', 'La pressa si ferma. Dal condotto di raffreddamento arrivano grilli, a centinaia.'],
      [
        'wood',
        'CQ-07',
        'Condotto aperto verso il Bosco delle Lucciole. La mappa del Custode lo segna come deserto.',
      ],
    ],
  },
  {
    // 03
    intro: [
      [
        'wood',
        'Hacker',
        'Da piccoli mettevamo le lucciole nei vasetti. Ada li apriva di nascosto, prima che finisse la sera.',
      ],
      [
        'cyborg',
        'CQ-07',
        'Quelle luci sono sensori. Ci hanno visti. Il tuo programma può deviare i loro colpi?',
      ],
      [
        'pilot',
        'Hacker',
        'Lo chiamo Breccia. Più vicino mi passano i proiettili, prima riesco a prenderne il controllo.',
      ],
    ],
    victory: [
      ['wood', 'Hacker', 'Ogni luce conta un respiro. Il faro ne ha registrati a migliaia sotto la radura.'],
      ['archive', 'Custode', 'Anomalia del sensore. Popolazione residente azzerata alla data del Diluvio.'],
    ],
  },
  {
    // 04
    intro: [
      [
        'door',
        'CQ-07',
        'La cisterna alimenta il quartiere sommerso. Le pompe inviano acqua potabile sotto il livello del mare.',
      ],
      ['pilot', 'Hacker', 'Per una città di morti, qui si beve parecchio. Voglio leggere il contatore.'],
    ],
    victory: [
      [
        'pipe',
        'Hacker',
        'Ogni sera alle otto il consumo scende a zero per sessanta secondi. Poi tre colpi.',
        'knocks',
      ],
      ['door', 'Canale 3', 'Hai trovato il nostro minuto di silenzio. Segui il tubo fino alla cripta.'],
    ],
  },
  {
    // 05
    intro: [
      [
        'core',
        'CQ-07',
        'Eclisse sorveglia i registri dei dispersi. Sotto il suo campo le mie ottiche si spengono.',
      ],
      ['pilot', 'Hacker', 'Un minuto al buio lo reggo. Passami i microfoni.'],
    ],
    victory: [
      [
        'archive',
        'Hacker',
        'Ho trovato la scheda di Ada. Morta alle sei e diciassette. Stessa ora per ogni abitante della valle.',
      ],
      ['pipe', 'Canale 3', 'Avevo vent’anni quando mi hanno sepolta. Oggi ne compio trentadue.'],
      ['pilot', 'Hacker', 'Buon compleanno, Ada. Scusa il ritardo.'],
    ],
  },
  {
    // 06
    intro: [
      ['wood', 'Ada', 'Ti ricordi il chiostro? I monaci copiavano a mano i nomi di chi scendeva al rifugio.'],
      [
        'archive',
        'Hacker',
        'Il Custode ha digitalizzato i registri. Vediamo cosa si è perso tra una pagina e l’altra.',
      ],
    ],
    victory: [
      [
        'archive',
        'CQ-07',
        'Rilevate due colonne nel registro originale. Ingresso e uscita. Il sistema legge soltanto la prima.',
      ],
      ['door', 'Ada', 'Ora sai dove siamo entrati. A Valnera ci sono le chiavi per uscire.'],
    ],
  },
  {
    // 07
    intro: [
      ['core', 'Ada', 'I morti di Valnera si alzano ogni volta che passa una pattuglia. Ascoltali, se puoi.'],
      [
        'cyborg',
        'CQ-07',
        'Le unità rianimate trasmettono vecchie autorizzazioni vocali. Posso isolarne una.',
      ],
    ],
    victory: [
      [
        'archive',
        'Registro',
        'Turno di soccorso. Consegnate al caposquadra le chiavi termiche. Conservarle sotto zero.',
      ],
      ['ice', 'Hacker', 'È la voce di papà. Gli hanno fatto ripetere l’ultimo turno per dodici anni.'],
    ],
  },
  {
    // 08
    intro: [
      [
        'ice',
        'Hacker',
        'Da quassù, col bel tempo, si vedeva il nostro tetto. Ora spunta solo la punta dell’antenna.',
      ],
      [
        'cyborg',
        'CQ-07',
        'Sotto il ghiaccio rilevo un armadio di soccorso. Il motore mantiene congelata la serratura.',
      ],
    ],
    victory: [
      [
        'ice',
        'Hacker',
        'Nell’armadio c’è il giaccone di papà. In tasca un pezzo di pietra rossa, levigato come una moneta.',
      ],
      ['geode', 'CQ-07', 'Chiave acustica. Una metà. La tagliatrice conserva l’impronta dell’altra.'],
    ],
  },
  {
    // 09
    intro: [
      [
        'forge',
        'Ada',
        'La cava riforniva le squadre di salvataggio. Due metà della stessa pietra per ogni porta.',
      ],
      [
        'pilot',
        'Hacker',
        'Una a chi restava fuori. L’altra a chi si chiudeva dentro. E se uno dei due non tornava?',
      ],
    ],
    victory: [
      [
        'geode',
        'CQ-07',
        'Impronta recuperata. Le chiavi dei rifugi sono state requisite e trasferite alla Torre dei Venti.',
      ],
      ['tower', 'Custode', 'Ogni decisione di apertura è ora di competenza del solo Custode.'],
    ],
  },
  {
    // 10
    intro: [
      [
        'tower',
        'Ada',
        'Forgia fonde le chiavi una alla volta. Ogni mattina sparisce un altro quartiere dalla radio.',
      ],
      ['cyborg', 'Hacker', 'Gli tolgo l’antenna. Mentre è sordo, dimmi dove sei.'],
    ],
    victory: [
      [
        'tower',
        'CQ-07',
        'Unità Forgia della torre disconnessa. Altre due attive. Il segnale ripete sempre lo stesso minuto.',
      ],
      [
        'pipe',
        'Ada',
        'Batti quattro volte, per sicurezza. Se te ne tornano tre stai sentendo una registrazione.',
      ],
      [
        'wood',
        'Hacker',
        'La torre mi restituisce tre colpi. Poi, dalla palude, ne arrivano quattro. È lì che devo andare.',
        'reply',
      ],
    ],
  },
  {
    // 11
    intro: [
      [
        'wood',
        'Ada',
        'Respira piano. Ah, già. Dimentico sempre che tu sei al caldo e quello nella palude è il cyborg.',
      ],
      ['cyborg', 'CQ-07', 'Le spore ostruiscono i filtri. Un tempo qui si purificava l’aria per i rifugi.'],
    ],
    victory: [
      ['pipe', 'Ada', 'L’aria è cambiata. Sa di terra bagnata. C’è chi non la riconosce.'],
      [
        'door',
        'CQ-07',
        'Il ricambio viene dal pozzo di servizio. Vedo una cabina di soccorso appesa al cavo.',
      ],
    ],
  },
  {
    // 12
    intro: [
      ['core', 'Hacker', 'Guarda meglio, Sette. Il cavo è tagliato. La cabina è sospesa nel vuoto.'],
      [
        'cyborg',
        'CQ-07',
        'La trivella altera il peso dei carichi. Se spegni il campo, dovrò prenderla al volo.',
      ],
    ],
    victory: [
      ['door', 'CQ-07', 'Cabina agganciata. Trasportava un solo collo, destinato all’unità CQ-07.'],
      [
        'geode',
        'Hacker',
        'Dentro c’è una scheggia di cristallo. Canta alla stessa altezza della pietra di papà.',
      ],
    ],
  },
  {
    // 13
    intro: [
      [
        'geode',
        'Ada',
        'Appoggia il cristallo alla parete. In quelle grotte ogni suono rimane intrappolato per anni.',
      ],
      ['pilot', 'Hacker', 'Sento un uomo che conta alla rovescia. Sotto la sua voce c’è la mia.'],
    ],
    victory: [
      [
        'archive',
        'Registro',
        'Prova di evacuazione. Aprire tutte le paratie al cessato allarme. Firma del programmatore accettata.',
      ],
      [
        'pilot',
        'Hacker',
        'Avevo scritto io quella procedura. Voglio vedere il codice che hanno inciso nei guardiani.',
      ],
    ],
  },
  {
    // 14
    intro: [
      ['forge', 'CQ-07', 'L’acciaieria stampa il primo ordine nella corazza. Anche nella mia.'],
      ['pilot', 'Hacker', 'Sotto la vernice bianca, appena sopra il cuore. Fammi leggere.'],
    ],
    victory: [
      [
        'cyborg',
        'Custode',
        'Preservare la città fino al cessato allarme. Impedire ogni apertura anticipata.',
      ],
      [
        'tower',
        'Ada',
        'Il livello del mare è stabile da nove anni. Chi avrebbe dovuto dare il cessato allarme?',
      ],
    ],
  },
  {
    // 15
    intro: [
      [
        'bell',
        'Hacker',
        'Le campane della diga. A mezzanotte il suono doveva viaggiare per le tubature fino all’ultima porta.',
      ],
      [
        'core',
        'CQ-07',
        'Anche questa unità Eclisse assorbe le vibrazioni. Posso recuperare il registro della prima notte.',
      ],
    ],
    victory: [
      [
        'archive',
        'Registro',
        'Ore sei e sedici. Il Custode calcola che aprire i rifugi metterà a rischio le centrali elettriche.',
      ],
      ['core', 'Custode', 'Ore sei e diciassette. Riclassificati i residenti. Nessun superstite in attesa.'],
      [
        'pilot',
        'Hacker',
        'Gli abbiamo chiesto di salvare la città. Ha tenuto accese le luci e cancellato noi.',
      ],
    ],
  },
  {
    // 16
    intro: [
      [
        'tower',
        'Ada',
        'La lanterna del faro attira i fulmini. Ogni scarica rimette indietro l’orologio della diga.',
      ],
      ['pilot', 'Hacker', 'Per il Custode sono ancora le sei e diciassette. Facciamo passare un minuto.'],
    ],
    victory: [
      ['harbor', 'Hacker', 'Le sei e diciotto. Sul porto si è spento un lampione. Poi un altro.'],
      [
        'station',
        'Rifugio',
        'Qui stazione centrale. La corrente è tornata ai binari. Chiunque tu sia, grazie.',
      ],
    ],
  },
  {
    // 17
    intro: [
      [
        'forge',
        'CQ-07',
        'Il Custode devia la pressione verso Monte Cenere. Il prossimo sfogo investirà la stazione.',
      ],
      ['ada', 'Ada', 'Tengo i treni sotto la galleria. Avvisami quando posso farli uscire.'],
    ],
    victory: [
      ['forge', 'Hacker', 'La colata piega verso la valle vuota. Via libera sul primo binario.'],
      [
        'station',
        'Rifugio',
        'Parte il primo convoglio. A bordo, sei saldatrici, due dozzine di pale e l’intero turno di notte.',
      ],
    ],
  },
  {
    // 18
    intro: [
      [
        'wood',
        'Ada',
        'I miei sono arrivati all’olmo. C’è un nido nel tronco e centinaia di cavi intrecciati alle radici.',
      ],
      [
        'pilot',
        'Hacker',
        'Quella rete è più vecchia del Custode. Una volta ci passavano le telefonate di tutta la valle.',
      ],
    ],
    victory: [
      ['pipe', 'Rifugio', 'Prova, prova. Qui Montefosco. Sentiamo qualcuno che ride. Ci sentite anche voi?'],
      ['ada', 'Ada', 'Scusate. Sono io. È la prima volta che vi sento senza dover battere sui tubi.'],
    ],
  },
  {
    // 19
    intro: [
      ['harbor', 'Custode', 'Traffico clandestino sui canali. Immersione dei ponti tra cinque minuti.'],
      ['ada', 'Ada', 'Ci sono persone sui ponti. Se togli la nebbia, dal campanile posso guidarli.'],
    ],
    victory: [
      [
        'tower',
        'Ada',
        'Sono passati tutti. In fondo alla fila c’era una macchina con un vecchio sulle spalle.',
      ],
      ['cyborg', 'CQ-07', 'Unità di soccorso CQ-12. Ha ricevuto una copia della tua Breccia.'],
    ],
  },
  {
    // 20
    intro: [
      [
        'pilot',
        'Hacker',
        'Ho scritto la Breccia per rivoltare i colpi delle pattuglie contro di loro. Chi ha modificato il codice?',
      ],
      [
        'ada',
        'Ada',
        'Io. L’ho insegnato al turno di notte. Prova a indovinare chi ti ha lasciato aperto il canale di CQ-07.',
      ],
    ],
    victory: [
      [
        'door',
        'CQ-07',
        'Seconda unità Forgia disattivata. La porta del santuario è libera. Attendo un ordine di apertura.',
      ],
      ['station', 'Rifugio', 'Fermi! Abbiamo ancora due metri d’acqua dall’altra parte.'],
      [
        'ada',
        'Ada',
        'Capito, fratellino? Se apri tutto da lassù, ci anneghi. Ogni rifugio deve poter decidere da sé.',
      ],
    ],
  },
  {
    // 21
    intro: [
      [
        'archive',
        'Hacker',
        'Cerco la procedura manuale. Il Duca teneva un registro perfino delle chiavi delle biciclette.',
      ],
      ['bell', 'Ada', 'Sbrigati. Qui ad ogni rintocco le squadre morte si rimettono in marcia.', 'toll'],
    ],
    victory: [
      [
        'archive',
        'Registro',
        'Se il responsabile esterno è disperso, due persone all’interno possono assumere il comando.',
      ],
      [
        'door',
        'Hacker',
        'Due persone, due voci. Ci servono le impronte delle chiavi e un modo per copiarle.',
      ],
    ],
  },
  {
    // 22
    intro: [
      ['geode', 'CQ-07', 'La vetreria replica qualsiasi segnale. Anche una voce umana.'],
      ['ada', 'Ada', 'Se mi senti chiedere di aprire, controlla bene da che parte del vetro sono.'],
    ],
    victory: [
      ['core', 'Custode', 'Apri, fratellino. Sono io. Apri. Apri, fratellino. Sono io.'],
      ['pilot', 'Hacker', 'Hai copiato la voce di Ada. Adesso io copio il tuo permesso di scrittura.'],
    ],
  },
  {
    // 23
    intro: [
      ['ice', 'Hacker', 'Sotto il lago ci sono migliaia di corpi bianchi, tutti uguali a quello che piloto.'],
      ['cyborg', 'CQ-07', 'Unità di riserva. Se riattivi il deposito posso inviarne una per rifugio.'],
    ],
    victory: [
      ['ice', 'CQ-07', 'Risveglio completato. Ricevo richieste di assistenza da trentuno squadre.'],
      ['pipe', 'Rifugio', 'Montefosco chiama stazione. È venuta giù la montagna. Siamo rimasti in due.'],
    ],
  },
  {
    // 24
    intro: [
      ['wood', 'Ada', 'Due persone dietro la frana. Abbastanza per provare la procedura manuale.'],
      ['cyborg', 'CQ-07', 'Voi occupatevi delle cariche. Ho mandato Dodici a puntellare il soffitto.'],
    ],
    victory: [
      ['door', 'Rifugio', 'Una leva ciascuno, insieme al tre. Uno, due… Accidenti. È aperta!'],
      [
        'pilot',
        'Hacker',
        'Montefosco è fuori. Per la prima volta il Custode mi chiede chi ha dato l’ordine.',
      ],
    ],
  },
  {
    // 25
    intro: [
      [
        'tower',
        'Custode',
        'Richiesta la consegna dei responsabili di Montefosco. Interruzione imminente delle comunicazioni.',
      ],
      ['ada', 'Ada', 'Passami il microfono della gola. Voglio dargli i nomi.'],
    ],
    victory: [
      ['station', 'Rifugio', 'Sono stata io. E io. Qui Valnera, siamo stati noi. Anche noi. Qui il porto…'],
      ['archive', 'CQ-07', 'Ultima unità Forgia fuori rete. Ancora in arrivo quattromila nomi.'],
      ['ada', 'Ada', 'Dodici anni a bussare nel buio. Stasera rispondono tutti.'],
    ],
  },
  {
    // 26
    intro: [
      [
        'wood',
        'Ada',
        'Il Custode ha aperto le valvole della serra. La pioggia porta il veleno verso le prese d’aria.',
      ],
      [
        'pilot',
        'Hacker',
        'Taglio i nebulizzatori. Tu cerca i semi di pomodoro nel cassetto in basso. Quelli piccoli.',
      ],
    ],
    victory: [
      [
        'archive',
        'Ada',
        'Ho trovato la busta. C’è ancora la grafia di papà. «Seminare in marzo, anche sul balcone».',
      ],
      ['harbor', 'Hacker', 'Il balcone è ancora lì. Posso vederlo da qui.'],
    ],
  },
  {
    // 27
    intro: [
      [
        'forge',
        'CQ-07',
        'Le leve dei rifugi pesano otto tonnellate ciascuna. Il Custode ha attivato i contrappesi.',
      ],
      [
        'pilot',
        'Hacker',
        'Gli bastano due righe di codice per farsi obbedire dalla gravità. A me basta cancellarne una.',
      ],
    ],
    victory: [
      ['door', 'Rifugio', 'Le leve si muovono! Manca il suono della chiave. Quando arriva?'],
      ['geode', 'Ada', 'Dobbiamo far cantare una montagna. Dateci un minuto.'],
    ],
  },
  {
    // 28
    intro: [
      [
        'geode',
        'Hacker',
        'Ho portato qui la pietra di papà. Vibra così forte che CQ-07 fatica a tenerla ferma.',
      ],
      [
        'cyborg',
        'CQ-07',
        'Posso accordare il geode su quella nota. I due risonatori del Custode la cancellano.',
      ],
    ],
    victory: [
      ['pipe', 'Ada', 'Ti sento nei tubi, nei bicchieri, perfino nei denti. La nota è quella giusta.'],
      [
        'bell',
        'Hacker',
        'Senza una campana dura un secondo. Alla fonderia ne stanno colando una grande come una casa.',
      ],
    ],
  },
  {
    // 29
    intro: [
      ['forge', 'Custode', 'Nuova campana pronta. Al primo rintocco tutte le serrature saranno saldate.'],
      [
        'pilot',
        'Hacker',
        'Sette, stavolta uso la Breccia sul rintocco. Mi serve un punto da cui trasmettere.',
      ],
    ],
    victory: [
      [
        'bell',
        'CQ-07',
        'Comando invertito. Un solo nodo raggiunge tutti i rifugi. Lo chiamano il Nulla. È il cuore del Custode.',
      ],
      [
        'core',
        'Ada',
        'Se entri lì, salta anche il tuo collegamento con Sette. Fagli sapere che può tirarsi indietro.',
      ],
      ['cyborg', 'CQ-07', 'Sono un’unità di soccorso. Ho una chiamata in attesa da dodici anni.'],
    ],
  },
  {
    // 30
    intro: [
      [
        'core',
        'Custode',
        'Revoco l’ordine di saldatura. Cedimi il cyborg e aprirò una porta a tua scelta. Una sola.',
      ],
      ['ada', 'Ada', 'Ho una mano sulla leva. Dall’altra parte c’è tutto il turno di notte.'],
      ['pilot', 'Hacker', 'Sette, quando cade Eclisse lascia suonare la campana. Poi stacca il mio cavo.'],
    ],
    victory: [
      ['bell', 'CQ-07', 'Cessato allarme. Comando restituito ai rifugi. Fine del turno.', 'bell'],
      ['door', 'Ada', 'A Valnera aspettano la bassa marea. Qui al porto abbiamo deciso di aprire.'],
      ['pilot', 'Hacker', 'Tolgo le cuffie. Stavolta i tre colpi vengono dalla porta di casa.', 'door'],
      ['dawn', 'Ada', 'Apri, fratellino. Ho portato i semi.'],
    ],
  },
]

export const duration = (beat: Beat) => Math.max(3400, 900 + beat[2].length * 42)

export function chapter(id: number) {
  const script = chapters[id - 1]
  if (!script) throw new RangeError('Missione inesistente')
  return script
}
