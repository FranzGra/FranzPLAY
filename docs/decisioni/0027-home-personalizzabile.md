# 0027 · La Home personalizzabile

9 novembre 2026.

## Cosa si è deciso

Ogni persona sistema le **sezioni iniziali della Home** come vuole, e la scelta la segue su ogni
dispositivo (la tiene il server, non il browser).

Le sezioni sono sei, in quest'ordine per chi non ha mai cambiato niente: **Continua a guardare**,
**I tuoi salvati**, **Ti piacciono**, **Ultimi arrivati**, **Corsi in corso**, **Potrebbe
piacerti**. "Corsi in corso" scende dopo gli ultimi arrivati: non deve stare sempre in primo piano.

Per ogni sezione si sceglie:

- **l'ordine** (trascinandola per la maniglia, o con le frecce su e giù);
- **mostra o nascondi**: una sezione nascosta non c'è proprio nella Home;
- **ridotta**: resta in Home con il solo titolo; un tocco sulla freccia la apre (e il server se lo
  ricorda, come prima). Anche "Corsi in corso" ora si riduce come le altre.

Più, come prima, l'aspetto delle card (quante per riga, quanto grandi, quanto mostrare di ogni
sezione), solo su computer e tablet.

**Personalizza** sta sempre in alto a destra, sotto la foto del profilo, fisso mentre la pagina
scorre (da scorrere diventa la sola icona). Apre un pannello da destra: la Home dietro cambia
subito a ogni scelta. Si chiude con Esc, la X o un clic fuori; mentre è aperto il tasto Tab gira
dentro il pannello. Su un computer largo la Home si stringe per fargli posto; su uno schermo più
piccolo il pannello sta sopra la Home con un velo leggero; sul telefono prende tutto lo schermo.
**Ripristina predefinite** rimette tutto com'era (ordine, sezioni, ridotte e card).

## Come è fatto

- Tabella nuova `home_row_order` (migrazione 0060): per persona, ogni sezione con la sua posizione
  e se è nascosta. Chi non ha righe ha l'ordine solito. `closed_home_rows` (le ridotte) è rifatta
  solo per accettare anche `courses`.
- API: `GET /api/home` risponde anche `order` (tutte le sezioni, nell'ordine della persona) e
  `hidden`; `PUT /api/home/order {order, hidden}` le salva; `DELETE /api/home` torna al solito.
- **Sezioni nuove o sconosciute.** Una sezione che la persona non ha mai sistemato (una aggiunta
  in futuro) va in fondo, visibile. Una che il database ha ma FranzPLAY non mostra più viene
  saltata. Lo fanno sia il server (`complete`) sia la pagina (`mergeOrder`), così una pagina
  vecchia o nuova non si rompe.
- L'ordine e l'aspetto si salvano mezzo secondo dopo l'ultima modifica (un trascinamento o un
  cursore mandano molte modifiche di fila); "ridotta" subito.

## Perché

- Le preferenze sul server, come già le sezioni ridotte e l'aspetto delle card (decisione della
  Home dell'ottobre 2026): chi apre FranzPLAY dal telefono ritrova la sua Home.
- Righe in una tabella, non un JSON: il database stesso rifiuta sezioni inesistenti o doppie, e
  quando una persona viene eliminata le sue scelte se ne vanno con lei.
- Il trascinamento è quello di tutte le altre liste (`lib/drag.ts`, `SortableList`): stesso gesto,
  stessa animazione.
