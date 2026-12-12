import type { HomeRow } from "../../api/home";
import type { IconName } from "../../components/Icon";

// rowInfo is how each row of the Home is called and drawn, the same in the
// rows themselves and in Personalizza.
export const rowInfo: Record<HomeRow, { title: string; icon: IconName }> = {
  continue: { title: "Continua a guardare", icon: "history" },
  saved: { title: "I tuoi salvati", icon: "save" },
  liked: { title: "Ti piacciono", icon: "like" },
  latest: { title: "Ultimi arrivati", icon: "clock" },
  courses: { title: "Corsi in corso", icon: "course" },
  recommended: { title: "Potrebbe piacerti", icon: "sparkles" },
};
