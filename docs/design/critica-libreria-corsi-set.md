# Critica UI/UX · Libreria, corsi e set

9 novembre 2026. Guardati come Paolo a 1440 e 375 px: Libreria (Categorie, Corsi, Set), pagina del
corso, editor del corso, pagina ed editor del set, finestra "Aggiungi video", Amministrazione ›
Cartelle, riordino della playlist. Riferimenti: le skill di design (`design-taste-frontend`,
`web-design-guidelines`) e i token di `web/src/styles/global.css`.

## Problemi trovati

| # | Dove | Problema | Gravità | Cosa cambia |
|---|---|---|---|---|
| 1 | Ogni riordino (corso, set, playlist, ordine dei corsi) | La riga trascinata resta nella lista e le altre **saltano** al nuovo posto: nessun livello in primo piano, nessuno scorrimento, nessun atterraggio. Esc riporta tutto di scatto. | Alta | Copia "sollevata" sopra la pagina (scala 1,02, ombra profonda, bordo accento), segnaposto tratteggiato, le altre righe scorrono (FLIP, 200 ms), atterraggio animato nello slot, Esc torna indietro animato (`lib/drag.ts`, `lib/useFlip.ts`). |
| 2 | Editor del corso, trascinare una sezione | Le lezioni spariscono di colpo (`display: none`) e la pagina salta. | Media | Le sezioni scivolano al loro posto ripiegate; la sezione atterra sulla sua intestazione e le lezioni ricompaiono in dissolvenza. |
| 3 | Telefono | La maniglia aveva `touch-action: none`: un dito che ci passava sopra non scorreva la pagina e trascinava subito. | Media | Pressione breve (200 ms) per iniziare, con piccola vibrazione; prima di allora il dito scorre la pagina. Niente menu del sistema sulla maniglia. |
| 4 | Scorrimento ai bordi | Velocità fissa a scatti (`setInterval` 30 ms) e partiva anche se la riga era già vicina al bordo. | Bassa | Velocità che cresce verso il bordo, su `requestAnimationFrame`; parte solo dopo che il puntatore si è mosso di 24 px. |
| 5 | Righe dell'editor | Maniglia, pillola grigia del numero e copertina affollano il lato sinistro; le maniglie sempre accese pesano. | Media | Numero senza pillola (cifre tenui), maniglia più tenue che si accende al passaggio sulla riga; sezione bersaglio con anello d'accento. |
| 6 | Editor | "Tutto si salva da solo", ma non si vede mai che ha salvato. | Media | Stato discreto accanto al titolo: "Salvo…" con punto che respira, poi "Salvato ✓" verde che sparisce dopo 2,4 s. |
| 7 | Micro-interazioni | Il menu ⋯ si apre dal centro; conferma di eliminazione, campo "Nuova sezione" e righe tolte compaiono/spariscono di colpo. | Bassa | Menu dall'angolo del pulsante; conferma e campo nuovo entrano con `--motion-enter`; la riga tolta si richiude in altezza; righe nuove salgono in dissolvenza. |
| 8 | Pagina del corso | La barra di avanzamento e le spunte sono statiche. | Bassa | La barra si riempie da sinistra all'apertura, la spunta delle lezioni finite compare con un piccolo pop. |

Non toccati, per scelta: l'etichetta maiuscola "CORSO · DALLA CARTELLA" e il vetro fanno parte del
design system di FranzPLAY (la skill li sconsiglia per le landing page, non per l'app).

## Regole di movimento

Token globali nuovi: `--duration-slide` (200 ms), `--duration-land` (240 ms), `--lift-scale`
(1,02), `--shadow-lifted`. Curva `--ease-out`. Si muovono solo `translate`, `scale` e opacità
(eccezione voluta: la riga tolta si richiude in altezza). Con `prefers-reduced-motion` i token
vanno a zero: tutto avviene subito, il trascinamento resta usabile. Un solo sistema per tutto il
progetto: `startDrag` + `useFlip`, usati da `SortableList`, `Outline` e `SetChildren`.

## Perché a mano e non con dnd-kit

`@dnd-kit/core` + `@dnd-kit/sortable` sono validi (MIT, accessibili), ma la logica che conta qui
(lezioni tra sezioni, sezioni vuote, numerazione continua) sta già in `arrange.ts` con i suoi test, e
dnd-kit avrebbe chiesto di riscriverla nel suo modello di contenitori. Il nuovo modulo è piccolo
(~250 righe), senza dipendenze, e copre presa, segnaposto, FLIP, atterraggio, Esc, scorrimento ai
bordi, pressione breve e tastiera.
