import { Link } from "react-router";
import { type Playlist, playlistName } from "../../api/playlists";
import { Icon, type IconName } from "../../components/Icon";
import { formatVideos } from "../../lib/format";
import styles from "./Playlists.module.css";

// PlaylistCard is a list in a grid. It must not look like one video: its
// cover lies on a small pile of other covers, like a folder of pictures,
// and a dark glass band on its right side says how many videos are inside.
// Under it, the name and what kind of list it is.
// With markPublic it also says when the list is on my channel or shared;
// with showOwner, whose it is.
export function PlaylistCard({
  list,
  markPublic = false,
  showOwner = false,
}: {
  list: Playlist;
  markPublic?: boolean;
  showOwner?: boolean;
}) {
  const later = list.kind === "later";
  return (
    <ListCard
      to={`/playlist/${list.id}`}
      name={playlistName(list)}
      icon={later ? "clock" : "playlist"}
      videos={list.videos}
      cover={list.cover}
      meta={[
        later ? "Playlist di sistema" : "Playlist",
        formatVideos(list.videos),
        markPublic && list.public ? "sul tuo canale" : "",
        markPublic && !list.public && list.sharedWith.length > 0 ? "condivisa" : "",
        showOwner ? `di ${list.owner.name}` : "",
      ]
        .filter(Boolean)
        .join(" · ")}
    />
  );
}

// ListCard draws any list of videos the same way: a playlist, "Guarda più
// tardi", "Mi piace", "Condivisi con te". The cover is a video of the list
// (or, with none, a plain cover with the list's icon in the middle), the
// band says how many videos and what kind of list.
export function ListCard({
  to,
  name,
  icon,
  videos,
  cover,
  meta,
}: {
  to: string;
  name: string;
  icon: IconName;
  videos: number;
  cover: string | null;
  meta: string;
}) {
  return (
    <Link to={to} className={`glow ${styles.card}`} aria-label={`${name}, ${meta}`}>
      <Pile />
      <span className={styles.cover}>
        {cover ? (
          <img src={cover} alt="" loading="lazy" decoding="async" />
        ) : (
          <span className={styles.noCover}>
            <Icon name={icon} size={32} />
          </span>
        )}
        <span className={styles.band}>
          <strong>{videos}</strong>
          <Icon name={icon} size={20} />
        </span>
      </span>
      <span className={styles.cardName}>{name}</span>
      <span className={styles.cardCount}>{meta}</span>
    </Link>
  );
}

// Pile is the two covers peeking out above a collection's cover.
export function Pile() {
  return (
    <span className={styles.stack} aria-hidden="true">
      <span />
      <span />
    </span>
  );
}
