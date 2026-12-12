import { useState } from "react";
import { Link, useNavigate } from "react-router";
import type { Audience, Video, VideoCollection } from "../../api/videos";
import { VideoPage } from "../../app/lazyPages";
import { Byline } from "../../components/Byline";
import { Icon, type IconName } from "../../components/Icon";
import { goodConnection } from "../../lib/connection";
import { formatAge, formatDuration } from "../../lib/format";
import { audienceLabel } from "../sharing/audience";
import { canOpenWithMorph, openVideo } from "./coverMorph";
import { useClipPreview } from "./useClipPreview";
import styles from "./VideoCard.module.css";

type VideoCardProps = {
  video: Video;
  now: Date;
  // row puts the cover beside the text, for the list next to the player.
  layout?: "grid" | "row";
  // position is where the person stopped, in seconds: a bar on the cover
  // shows how much was watched.
  position?: number;
  // note is one more line under the details, like why it is suggested.
  note?: string;
  // to opens another page instead of the player, like the administrator's
  // page of the video: a plain link, without the cover growing into the
  // player. state goes with it.
  to?: string;
  state?: unknown;
  // place says, instead of the category, the course or set the video is
  // in, like "Lezione 2 di 8 · Docker" (the Home, decision 0028).
  place?: Place;
};

// Place is how a Home row names the lesson of a course (decision 0028).
// "discover": the rows where a course shows up only while not started
// (Ultimi arrivati, Tutti i video, Potrebbe piacerti), so its first lesson
// says "Prima lezione". "progress": every other row (Continua a guardare,
// Corsi in corso, salvati, mi piace), where the course may be started, so
// a lesson always says its number, "Lezione 1 di 8".
export type Place = "discover" | "progress";

// VideoCard is a video in a grid: cover with its duration, title, whose it
// is (its uploader, or the site for a video from a folder), and category with how long ago it arrived and how many people like it. On
// my own channel the cover also says who sees each of my videos. Resting the mouse on it
// plays a few silent seconds of the video; on a touch screen the card that
// stays in the middle of the screen plays them.
export function VideoCard({
  video,
  now,
  layout = "grid",
  position,
  note,
  to: elsewhere,
  state,
  place,
}: VideoCardProps) {
  const { playing, handlers, coverRef } = useClipPreview(video.clip, layout === "grid");
  const where = place ? video.collection : null;
  // A video in a course or set left its category: the place says where it is.
  const details = [where ? "" : video.category, formatAge(video.addedAt, now)]
    .filter(Boolean)
    .join(" · ");
  const watched =
    position !== undefined && video.duration ? Math.min(1, position / video.duration) : null;
  const navigate = useNavigate();
  const to = elsewhere ?? `/video/${video.id}`;
  const preload = elsewhere ? undefined : preloadPlayer;
  return (
    <Link
      to={to}
      state={elsewhere ? state : undefined}
      className={`glow ${styles.root}`}
      data-layout={layout}
      // Fetch the player's code as soon as the card is pointed at.
      onMouseEnter={preload}
      onFocus={preload}
      onTouchStart={preload}
      {...handlers}
      // Where the browser can, the cover grows into the player (coverMorph);
      // elsewhere, and with Ctrl, Cmd or the middle button, a plain link.
      onClick={(event) => {
        if (elsewhere) return;
        const cover = event.currentTarget.querySelector<HTMLElement>("[data-card-video]");
        if (!cover || !canOpenWithMorph(event)) return;
        event.preventDefault();
        void openVideo(
          cover,
          video.id,
          () => navigate(to, { state: { cover: video.cover, video: video.id } }),
          VideoPage.preload,
        );
      }}
    >
      <div ref={coverRef} className={styles.cover} data-card-video={video.id}>
        {video.cover ? (
          <img src={video.cover} alt="" loading="lazy" decoding="async" />
        ) : (
          <span className={styles.noCover}>
            <Icon name="play" size={28} />
          </span>
        )}
        {playing && video.clip && <Clip src={chooseClip(video.clip, video.clipHD)} />}
        {video.audience !== null && (
          <span className={styles.audience} data-audience={video.audience}>
            <Icon name={audienceIcon[video.audience]} size={13} />
            <span className="visually-hidden">Chi lo vede: </span>
            {audienceLabel[video.audience]}
          </span>
        )}
        {video.duration !== null && (
          <span className={styles.duration}>{formatDuration(video.duration)}</span>
        )}
        {watched !== null && (
          <span className={styles.watched}>
            <span style={{ width: `${watched * 100}%` }} />
            <span className="visually-hidden">Visto al {Math.round(watched * 100)}%</span>
          </span>
        )}
      </div>
      <div className={styles.text}>
        <h3 className={styles.title}>{video.title}</h3>
        {where && (
          <p className={styles.place} data-kind={where.kind}>
            <Icon name={where.kind} size={14} />
            <span className={styles.placeText}>{placeText(where, place === "discover")}</span>
          </p>
        )}
        {/* Plain text: the whole card is already a link to the video. */}
        <p className={styles.owner}>
          <Byline owner={video.owner} size={22} nameClass={styles.ownerName} />
        </p>
        <p className={styles.details}>
          {details}
          {video.likes > 0 && (
            <span className={styles.likes}>
              <Icon name="like" size={13} />
              {video.likes}
              <span className="visually-hidden">
                {video.likes === 1 ? " mi piace" : " persone a cui piace"}
              </span>
            </span>
          )}
        </p>
        {note && <p className={styles.note}>{note}</p>}
      </div>
    </Link>
  );
}

// placeText says where a video is: "Set · Estate", "Lezione 3 di 8 ·
// Docker"; with discover, "Prima lezione · Docker" for the lesson that
// starts a course not started yet.
export function placeText(c: VideoCollection, discover = false): string {
  if (c.kind === "set") return `Set · ${c.name}`;
  if (!c.lesson) return `Corso · ${c.name}`;
  if (discover && c.lesson.number === 1) return `Prima lezione · ${c.name}`;
  return `Lezione ${c.lesson.number} di ${c.lesson.total} · ${c.name}`;
}

// audienceIcon is the little picture next to who sees one of my videos.
const audienceIcon: Record<Audience, IconName> = {
  everyone: "globe",
  link: "link",
  people: "people",
  me: "lock",
};

// chooseClip picks which clip plays: the sharp one on a good connection,
// like the Wi-Fi at home, the light one otherwise. It asks each time a clip
// starts, so a phone leaving home switches to the light ones.
function chooseClip(clip: string, clipHD: string | null): string {
  return clipHD !== null && goodConnection() ? clipHD : clip;
}

// Clip plays a few silent seconds over the cover. It is made only while it
// plays, so nothing is downloaded before, and it shows once it really
// moves, so the cover stays while it loads.
function Clip({ src }: { src: string }) {
  const [moving, setMoving] = useState(false);
  return (
    <video
      className={styles.clip}
      data-moving={moving || undefined}
      src={src}
      muted
      loop
      playsInline
      autoPlay
      disablePictureInPicture
      data-testid="clip"
      onPlaying={() => setMoving(true)}
    />
  );
}

function preloadPlayer() {
  VideoPage.preload().catch(() => {});
}
