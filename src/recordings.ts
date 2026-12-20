import type { Scene } from './story.ts'

/** One recording per act, recovered from any of its five vaults. */
export const recordings: readonly { title: string; scene: Scene }[] = [
  {
    title: 'Il cucchiaino',
    scene: [
      [
        'pipe',
        'Rifugio',
        'A chi ha preso il cucchiaino della mensa. Puoi tenerlo. Ne abbiamo altri.',
        'knocks',
      ],
      [
        'door',
        'Rifugio',
        'Ma quando bussi, spostati di un tubo. Su quello di sinistra sentiamo solo noi della cucina.',
      ],
      ['harbor', 'Canale 3', 'Così va meglio?', 'knocks'],
      ['station', 'Rifugio', 'Qui porto. Forte e chiaro. Che si mangia?'],
    ],
  },
  {
    title: 'La riga bianca',
    scene: [
      [
        'archive',
        'Registro',
        'Valnera. Rettifica del registro. Tra Riva Anna e Riva Bruno lasciare una riga bianca.',
      ],
      ['ice', 'Rifugio', 'Ci ha messo due giorni a nascere. Diamole almeno fino a domani per il nome.'],
      ['archive', 'Registro', 'Rettifica della rettifica. Riva Bianca. Tre chili e un etto.'],
    ],
  },
  {
    title: 'Previsioni',
    scene: [
      ['tower', 'Rifugio', 'Compito per domani. Chiedete ai grandi che rumore fa la pioggia.'],
      [
        'pipe',
        'Rifugio',
        'Mia madre dice come il riso che cade nella pentola. Mio padre dice come le dita sul tavolo.',
      ],
      [
        'wood',
        'Rifugio',
        'La maestra ci ha fatto provare tutti insieme. Dal piano di sotto sono corsi su coi secchi.',
      ],
    ],
  },
  {
    title: 'Cambio turno',
    scene: [
      [
        'cyborg',
        'CQ-07',
        'Archivio di servizio. Ore tre. Rilevata una presenza nella cabina del manovratore.',
      ],
      [
        'station',
        'Rifugio',
        'Sette, lascialo dormire. È in piedi da ieri. Se squilla il telefono, prendo io la chiamata.',
      ],
      ['cyborg', 'CQ-07', 'Ore tre e un minuto. Rilevate due presenze.'],
      ['archive', 'CQ-07', 'Ho abbassato la suoneria.'],
    ],
  },
  {
    title: 'Le prove del coro',
    scene: [
      ['station', 'Rifugio', 'Prova del collegamento fra i rifugi. Al mio via, una nota sola. Pronti?'],
      ['geode', 'Ada', 'Fermi. Dal fondo della valle la voce arriva con due secondi di ritardo.'],
      ['tower', 'Rifugio', 'Rifacciamola. Stavolta cominciate voi, laggiù. Qui vi veniamo dietro.'],
    ],
  },
  {
    title: 'Il davanzale',
    scene: [
      [
        'archive',
        'Registro',
        'Oggetti da portare in superficie. Sei materassi, due casse di medicinali, un davanzale.',
      ],
      [
        'door',
        'Rifugio',
        'Dodici anni che ci segnate sopra quanto sono alti i bambini. Volevate lasciarlo qui?',
        'toll',
      ],
      ['dawn', 'Rifugio', 'Mi date una mano con le scale? Bianca, tu prendilo dalla parte dei piccoli.'],
    ],
  },
]

export const recordingId = (mission: number) => Math.ceil(mission / 5)

export function recoverRecording(collection: number[], mission: number) {
  const id = recordingId(mission)
  if (!recordings[id - 1] || collection.includes(id)) return false
  collection.push(id)
  return true
}
