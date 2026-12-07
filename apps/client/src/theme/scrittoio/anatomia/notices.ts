/** L'anatomia del pezzo `skin/notices.css`: campanella, lavori in corso e avvisi volanti. */
import { INTERACTIVE, REST, S, type PartAnatomy } from "./types";

export const NOTICES: PartAnatomy = {
  part: "notices",
  layer: "cornice",
  components: [
    {
      name: "bell-status",
      states: INTERACTIVE,
      hooks: ["status-notice", "n", "at-ring", "at-trk", "at-bar", "at-dot"],
    },
    {
      name: "bell-panel",
      states: REST,
      hooks: [
        "av-menu",
        "at-pin",
        "ico",
        "at-job",
        "at-l",
        "at-s",
        "av-row",
        "av-t",
        "av-f",
        "av-w",
        "av-x",
        "grow",
        "av-done",
        "av-a",
      ],
    },
    {
      name: "ink-toasts",
      states: [S("rest"), S("hover")],
      hooks: ["toasts", "toast-f", "is-card", "tf-ic", "tf-b", "tf-t", "tf-a", "tf-pri", "tf-x"],
    },
  ],
};
