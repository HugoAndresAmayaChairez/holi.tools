/** Endings of recordings that open here, for the devices that do not know their type. */
export const KNOWN = [
  "mp4", "m4v", "mov", "webm", "mkv", "ts", "mts", "m2ts", "mp3", "m4a", "m4b", "aac", "ogg", "oga", "opus", "wav", "flac",
  // These are converted first.
  "avi", "wmv", "asf", "flv", "f4v", "mpg", "mpeg", "vob", "3gp", "3g2", "ogv", "wma", "amr", "aif", "aiff", "caf", "ac3", "mp2", "au", "wv", "ape", "mka",
];
/** Whether it is worth bringing the converter for it: a PDF will never have a voice inside. */
export const sounds = ({ name, type }: { name: string; type: string }): boolean =>
  /^(audio|video)\//.test(type) || KNOWN.includes(name.slice(name.lastIndexOf(".") + 1).toLowerCase());
