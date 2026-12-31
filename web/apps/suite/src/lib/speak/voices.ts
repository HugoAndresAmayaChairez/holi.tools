import type { Text } from "../i18n";

export interface Voice {
  /** As the model calls it. */
  id: string;
  name: string;
  woman: boolean;
  /** By its measured pitch, not by taste. */
  about: Text;
}
export const VOICES: Voice[] = [
  { id: "F1", name: "Lucía", woman: true, about: "Tono medio" },
  { id: "F2", name: "Renata", woman: true, about: "Tono agudo" },
  { id: "F3", name: "Elena", woman: true, about: "Tono medio" },
  { id: "F5", name: "Sofía", woman: true, about: "Tono grave" },
  { id: "M1", name: "Mateo", woman: false, about: "Tono agudo" },
  { id: "M4", name: "Diego", woman: false, about: "Tono medio" },
  { id: "M2", name: "Andrés", woman: false, about: "Tono grave" },
  { id: "M5", name: "Tomás", woman: false, about: "Tono grave" },
];
/** Folder of the model and bytes of the first download. */
export const MODEL = "supertonic-3-1";
export const WEIGHS = 137_100_000;
/** Letters said per second at normal speed, to estimate before there is sound. */
export const PACE = 14.5;
/** Samples per second of every sound. */
export const RATE = 44_100;
