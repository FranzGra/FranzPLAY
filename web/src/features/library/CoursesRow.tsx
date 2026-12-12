import { useEffect, useState } from "react";
import { fetchUpNext, type UpNext } from "../../api/collections";
import type { Fold } from "../home/useHomeLayout";
import { VideoCard } from "../videos/VideoCard";
import { VideoRow } from "../videos/VideoRow";
import { progressText } from "./course";

// CoursesRow shows on the Home the courses I started and did not finish,
// in the order of the Libreria, each as the lesson to watch next (decision
// 0028): the one after the lesson I watched last. A lesson left halfway is
// in "Continua a guardare", so here comes the one after it, never the same
// card twice. With none it shows nothing. It closes by its title, as the
// other rows.
export function CoursesRow({ fold }: { fold?: Fold }) {
  const [now] = useState(() => new Date());
  const [courses, setCourses] = useState<UpNext[]>([]);
  useEffect(() => {
    const controller = new AbortController();
    fetchUpNext(controller.signal)
      .then(setCourses)
      .catch((error: unknown) => {
        // Without it the Home still works: the row simply does not appear.
        if (!controller.signal.aborted) console.error(error);
      });
    return () => controller.abort();
  }, []);
  if (courses.length === 0) return null;
  return (
    <VideoRow title="Corsi in corso" icon="course" more="/libreria/corsi" fold={fold}>
      {courses.map(({ course, video }) => (
        <li key={course.id}>
          <VideoCard
            video={video}
            now={now}
            place="progress"
            note={course.progress ? progressText(course.progress) : undefined}
          />
        </li>
      ))}
    </VideoRow>
  );
}
