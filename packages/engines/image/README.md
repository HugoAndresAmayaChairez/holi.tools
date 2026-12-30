# @holi/engine-image

Removes metadata from JPEG, PNG, WebP and GIF files without decoding the
picture, so the visible pixels do not change. Used by Holi Metadata and Holi
Image.

- `stripImageMetadata(bytes)` returns a clean copy, or `null` when the format is
  unsupported or the file is malformed. It keeps what affects how the picture
  looks: color profile, transparency, animation and rotation.
- `findExif(bytes)` returns the raw EXIF block (starting at the TIFF header) of
  a JPEG, PNG or WebP file.

It has no DOM, network or storage access.
