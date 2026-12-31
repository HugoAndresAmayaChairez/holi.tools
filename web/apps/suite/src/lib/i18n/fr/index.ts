import type { Pack } from "../types";
import { landings } from "./landings";
import { news } from "./news";
import { pages } from "./pages";
import { privacy } from "./privacy";
import { empty, search } from "./search";
import { tools } from "./tools";
import { words } from "./words";

export const fr: Pack = { words, pages, landings, search, empty, tools, news, privacy };
