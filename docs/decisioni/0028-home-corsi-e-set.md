# 0028 · Corsi e set nella Home

9 novembre 2026. Cambia, **solo per la Home**, la regola "un video, un posto" della decisione 0026.
Le categorie, il canale e la ricerca restano come prima.

## Cosa si è deciso

**Video dei set.** In Home si vedono come gli altri video, nelle righe dove sarebbero comunque
(Ultimi arrivati, Tutti i video, Potrebbe piacerti, I tuoi salvati, Ti piacciono, Continua a
guardare). Sulla card, al posto della categoria, c'è l'icona del set e **«Set · Estate»**.

**Lezioni dei corsi.** In Home non ci sono tutte le lezioni, ma **una sola card per corso**:

- **Corso non iniziato** (nessun progresso su nessuna lezione): solo la **prima lezione** (la prima
  per sezione e posizione, come la numera la pagina del corso), con l'icona del corso e
  **«Prima lezione · Docker»**. Sta in **Ultimi arrivati** (se è tra le 12 più recenti) e in
  **Tutti i video**; in **Potrebbe piacerti** solo se non è già tra gli ultimi arrivati.
- **Corso iniziato** (basta aprire una lezione: il player salva subito il progresso): la prima
  lezione sparisce dalle righe sopra e il corso va in **Corsi in corso**, mostrato come la
  **lezione da guardare adesso**: la prima non finita dopo l'ultima guardata (se dopo non ce ne
  sono, la prima non finita dall'inizio). Etichetta **«Lezione 3 di 8 · Docker»**, e sotto quante
  lezioni sono completate.
- **Lezione lasciata a metà**: sta in **Continua a guardare**, con l'etichetta del corso; "Corsi in
  corso" mostra allora quella **dopo**, così la stessa lezione non è mai in due righe. Se l'unica
  rimasta è proprio quella a metà, il corso compare solo in "Continua a guardare".
- **Lezione appena aperta** (posizione 0 o pochi secondi): **non** sta in "Continua a guardare",
  ci pensa "Corsi in corso". Vale la soglia che c'era già per tutti i video (`progress.Decide`):
  sotto i primi **10 secondi**, o il primo **decimo** di un video corto, il progresso si salva a
  posizione 0, e "Continua" mostra solo posizione > 0. Il progresso però resta salvato, quindi il
  corso risulta comunque **iniziato**. La regola vale per tutti i video, non solo per le lezioni:
  un video aperto per sbaglio non deve finire in "Continua" in nessun caso.
- **Etichetta**: «Prima lezione · Docker» solo nelle righe dove un corso compare finché non è
  iniziato (Ultimi arrivati, Tutti i video, Potrebbe piacerti). Altrove (Continua a guardare,
  Corsi in corso, salvati, mi piace) il corso può essere iniziato, quindi sempre
  «Lezione 1 di 8 · Docker».
- **Corso finito**: niente in Home.
- Le altre lezioni non compaiono mai in "Potrebbe piacerti".

"Da guardare dopo" nel player non cambia (decisione 0026: niente video dello stesso corso o set).

## Perché così

- **Ultimi arrivati e Tutti i video** sono il posto naturale di un corso nuovo: si scopre lì,
  una volta. **Potrebbe piacerti** lo propone a chi guarda quella categoria, ma non ripete una
  card già visibile poco sopra.
- **Corsi in corso** prima mostrava la copertina del corso; ora mostra direttamente la lezione
  successiva: un tocco e si riparte, ed è lì che va "il prossimo video", invece di spargerlo tra
  le altre righe.
- "Iniziato" vuol dire *qualcosa in `watch_progress`*, la stessa regola della pagina del corso:
  niente di nuovo da salvare, **nessuna migrazione**. Se la persona cancella la cronologia di
  quel corso, il corso torna "non iniziato" e la prima lezione torna in Home.

## Come è fatto

- `GET /api/videos?home=1` (con o senza `order=random&seed=`): la lista della Home. Al posto di
  "solo i video in nessun corso o set" usa `onHome` (`internal/catalog/store.go`): i video in
  nessun corso, quelli dei set e la prima lezione (fra quelle che la persona può aprire) dei corsi
  senza progresso. `home=1` con `category`, `uploader`, `shared` o `q` risponde 400: la
  categoria scelta con i chip della Home resta la lista della categoria.
- Ogni video delle liste (`/api/videos`, e chi usa `ByIDs`/`ByIDsFor`: continua a guardare,
  salvati, mi piace, consigli, corsi) ha ora `collection` quando sta in un corso o set:
  `{id, kind: "course"|"set", name, lesson?: {number, total}}`, con il numero della lezione
  come lo vede chi chiede. Il campo manca per i video sciolti. La card lo mostra solo in Home
  (`VideoCard place`: `"discover"` nelle righe dei corsi non iniziati, `"progress"` nelle altre).
- `GET /api/collections/up-next`: `[{course: Collection, video: Video}]`, i corsi iniziati e non
  finiti nell'ordine della Libreria, ciascuno con la lezione da guardare (`lessonUpNext` in
  `internal/collections/rules.go`). La riga "Corsi in corso" usa questo al posto di
  `/api/collections?kind=course`.
- "Potrebbe piacerti" (`internal/recommend`): una lezione entra solo se è la prima del suo corso,
  il corso non è iniziato (nessuna lezione guardata) e non è tra le 12 più recenti della Home
  (`latestRow`, come `rowSize` di `LatestRow`).
- L'etichetta sulla card non è un link: tutta la card è già il link al video, e un link dentro un
  link non è valido. Il corso o il set si apre dalla pagina del video (lezioni a lato).
