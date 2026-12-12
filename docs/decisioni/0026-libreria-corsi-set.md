# 0026 · La Libreria: categorie, corsi e set

8 novembre 2026.

## Cosa si è deciso

La pagina "Categorie" diventa **Libreria**: tutti i video, ordinati in tre modi.

- **Categorie**: come prima, una per cartella. È il posto di partenza di ogni video.
- **Corsi**: video in un ordine obbligato, divisi in **sezioni**. Per ogni persona FranzPLAY dice
  quante lezioni ha finito, qual è la prossima e qual è l'ultima guardata (da
  `watch_progress.finished`, niente di nuovo da salvare).
- **Set**: video messi insieme a mano, in un ordine scelto a mano. Un set può contenere altri set
  ("Video di Tecnologia" › "Docker", "Linux"), fino a 8 livelli.

**Un video sta in un posto solo.** Di partenza è nella sua categoria; se entra in un corso o in un
set, esce dalla categoria, dalla Home (più recenti e mescolati) e dai video singoli del canale del
suo proprietario. La **ricerca lo trova sempre**. Se esce dal corso o dal set, torna nella sua
categoria. Lo garantisce il database: `collection_items` ha una riga per video (chiave `video_id`).

**Chi crea.**

- L'**amministratore** fa tutto: crea, cambia ed elimina corsi e set di chiunque, ci mette
  qualsiasi video, e dall'area cartelle può **segnare una cartella come corso**.
- Una **persona con video suoi** (che ha caricato video nel suo canale, `videos.uploaded_by`) crea
  corsi e set e ci mette **solo i suoi video**. Cambia ed elimina solo i suoi. Dai suoi corsi e
  set può però **togliere** (e spostare) **qualsiasi video**, anche di altri, se ce l'ha messo
  l'amministratore: è casa sua, decide lui cosa resta.
- Chi **guarda soltanto** (nessun video caricato) non ne crea: risposta 403.
- Tutti, una volta entrati, vedono tutti i corsi e i set: fanno parte della Libreria e del canale
  di chi li ha fatti. Un video privato dentro un corso lo vede solo chi lo poteva già aprire.

**Cartella segnata come corso.** La cartella smette di essere una categoria e diventa un corso; le
sottocartelle diventano sezioni ("Modulo 1/Parte A" diventa la sezione "Modulo 1 › Parte A"); i
video direttamente nella cartella stanno prima delle sezioni. Se i nomi hanno numeri, sezioni e
video seguono l'**ordine naturale** (2 prima di 10, "01 -", "Modulo 3") e il corso resta in ordine
automatico (`sort_mode = auto`); altrimenti parte in ordine alfabetico e poi resta a mano. Franz
può sempre riordinare a mano: da quel momento il corso è "a mano" e i video nuovi vanno in fondo
alla loro sezione; può rimetterlo in automatico con `sortMode: "auto"`.

A ogni controllo delle cartelle (la scansione), dopo aver aggiornato i video:

- un **video nuovo** sotto la cartella entra da solo nel corso, nella sezione della sua
  sottocartella (creata se non c'è), al suo posto se l'ordine è automatico, in fondo altrimenti;
- un **video spostato fuori** dalla cartella esce dal corso e torna nella sua categoria;
- un **video mancante** (disco staccato) resta nel corso, nascosto, finché non torna o viene
  dimenticato;
- i **video caricati dalle persone** non entrano mai in un corso-cartella: sono dei loro proprietari.

Nei corsi-cartella i video non si aggiungono né si tolgono a mano (risposta 409): decide la
cartella. Si possono però riordinare, spostare tra sezioni, rinominare le sezioni. **Togliere il
segno** elimina il corso: la cartella torna categoria e i suoi video tornano nelle categorie.

**"Potrebbe piacerti"** in Home non propone le lezioni dei corsi: una lezione fuori dal suo corso
ha poco senso. I video dei set invece restano tra i consigli. Per ritrovare un corso iniziato, la
Home ha la riga **"Corsi in corso"** (i corsi con qualcosa di guardato e non ancora finiti).

> **Cambiato per la Home il 9 novembre 2026 (decisione 0028).** In Home i video dei set si vedono,
> con l'etichetta del set; di ogni corso non iniziato si vede solo la prima lezione, e un corso
> iniziato sta in "Corsi in corso" con la lezione da guardare. Categorie, canale e ricerca restano
> come scritto qui.

Anche le **playlist** si possono ora riordinare (`PUT /api/playlists/{id}/videos/order`).

## Il cambio di regola (stesso giorno)

La prima versione prevedeva corsi e set **personali** di ogni persona (privati o pubblici come le
playlist, uno strato sopra la Libreria che non toglieva video dalle categorie) accanto a quelli
"di libreria" dell'amministratore. Franz ha scelto diversamente: **niente corsi personali**. Corsi
e set li fanno l'amministratore e chi ha video suoi, con i propri video; sono tutti visibili a
tutti e per tutti vale la regola "un video, un posto". Per le liste private restano le playlist.

## Perché così

- **Le stagioni e gli episodi restano fuori.** Un corso non è una serie: niente stagioni,
  numerazioni imposte o schede di film. È un ordine e un avanzamento, che è ciò che serve davvero
  a chi segue un corso scaricato o registrato.
- **Un posto solo vuol dire niente doppioni.** Un corso di 80 lezioni dentro "Docker" farebbe
  sparire tutti gli altri video della categoria e riempirebbe la Home di lezioni a caso. Così la
  categoria mostra i video sciolti e il corso tiene insieme le lezioni.
- **L'ordine naturale evita il lavoro a mano.** Quasi tutti i corsi hanno nomi come "01 - Intro" o
  "Lezione 12": l'ordine alfabetico metterebbe 10 prima di 2. Il pacchetto `internal/natural` lo
  fa una volta per tutti, senza badare a maiuscole e accenti.
- **Le cache restano giuste.** Entrare o uscire da un corso cambia cosa mostrano categorie e Home:
  i trigger su `collection_items` fanno avanzare `videos_version` (vedi la migrazione 0048).

## Dati

Migrazione `0059_collections.sql`:

- `collections(id, kind 'course'|'set', owner_id, parent_id → collections (solo set dentro set),
  name, description, source_folder (corso da cartella, unico), sort_mode 'auto'|'manual',
  position, created_at, updated_at)`. Eliminare un set elimina i set dentro.
- `collection_sections(id, collection_id, title, position, source_folder)`: eliminare una sezione
  lascia i suoi video nel corso, prima delle sezioni.
- `collection_items(video_id PRIMARY KEY, collection_id, section_id NULL, position, added_at)`.

Il percorso della cartella è quello delle categorie ("Corsi/Docker"), in qualsiasi cartella video.

## API

Tutte per chi è entrato; `/api/admin/…` solo per l'amministratore. Errori come nel resto:
`{"error": "…"}` con 400, 403, 404, 409.

**Tipi**

```text
Collection = {id, kind: "course"|"set", name, description, owner: {id, name}|null,
              parent: id|null, folder: "Corsi/Docker"|null, sortMode: "auto"|"manual",
              videos: n, children: n, cover: url|null, canEdit: bool, updatedAt,
              progress?: {finished, total, next: videoId|null, last: videoId|null}}  // solo corsi
Item       = Video (come /api/videos) + {section: id|null, watched: secondi, finished: bool}
Section    = {id, title, folder: "Modulo 1"|null, videos: [Item]}
Page       = {collection: Collection, path: [{id, name}], videos: [Item],
              sections: [Section], children: [Collection]}
```

**Indirizzi**

| Metodo e indirizzo | Richiesta | Risposta |
|---|---|---|
| `GET /api/collections/overview` | | `{categories: [Category], courses: [Collection], sets: [Collection], canCreate: bool}` (in cima, in ordine; `canCreate` = può fare corsi e set) |
| `GET /api/collections?kind=&parent=&owner=&editable=1` | `parent` = dentro un set (senza: in cima); `owner` = tutti quelli di una persona; `editable=1` = tutti quelli che chi chiede può cambiare, a ogni livello | `[Collection]` |
| `POST /api/collections` | `{kind, name, description?, parent?}` | 201 `Collection` |
| `GET /api/collections/{id}` | | `Page` |
| `PUT /api/collections/{id}` | `{name?, description?, sortMode?}` | 204 |
| `DELETE /api/collections/{id}` | | 204 (anche per un corso-cartella: toglie il segno) |
| `PUT /api/collections/{id}/parent` | `{parent: id o 0}` (solo set) | 204 |
| `PUT /api/collections/order` | `{ids}` stessi genitore e tipo; in cima solo l'admin | 204 |
| `POST /api/collections/{id}/sections` | `{title}` | 201 `Section` |
| `PUT /api/collections/{id}/sections/order` | `{ids}` | 204 |
| `PUT /api/collections/{id}/sections/{section}` | `{title}` | 204 |
| `DELETE /api/collections/{id}/sections/{section}` | | 204 |
| `PUT /api/collections/{id}/videos/{video}` | niente, oppure `{section?: id o 0, index?: n}` | 204: aggiunge o sposta (`index` conta i video visibili della sezione) |
| `DELETE /api/collections/{id}/videos/{video}` | | 204 (anche un video non suo, dal proprio corso o set) |
| `PUT /api/collections/{id}/videos/order` | `{section: id o 0, videos: [ids]}` | 204 |
| `GET /api/videos/{id}/collection` | | `{page: Page o null}`: il corso o set del video, per la pagina del video (lezioni a lato) |
| `GET /api/admin/course-folders` | | `[{folder, course: Collection}]` |
| `POST /api/admin/course-folders` | `{folder: "Corsi/Docker", name?}` | 201 `Collection` |
| `POST /api/admin/course-folders/sync` | | 204 |
| `DELETE /api/admin/course-folders/{id}` | | 204 |
| `PUT /api/playlists/{id}/videos/order` | `{videos: [ids]}` | 204 |

Rifiuti principali: 403 "only people with videos of their own make courses and sets", 403 "you
can put in only your own videos", 403 "only its owner or an administrator can change this", 409
"the video is already in another course or set…", 409 per i video di un corso-cartella, 409 se la
cartella (o una dentro o intorno) è già un corso.
