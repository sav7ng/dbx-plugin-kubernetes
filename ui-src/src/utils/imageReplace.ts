/**
 * Safely replaces the tag portion of a container image reference,
 * preserving registry ports (e.g. `harbor.local:5000/team/api:v1`)
 * and stripping any trailing `@sha256:...` digest.
 */
export function replaceImageTag(image: string, newTag: string): string {
  const trimmedImage = (image || '').trim();
  const cleanTag = (newTag || '').trim().replace(/^:+/, '');
  if (!trimmedImage || !cleanTag) {
    return image;
  }

  const atIdx = trimmedImage.indexOf('@');
  const withoutDigest = atIdx >= 0 ? trimmedImage.slice(0, atIdx) : trimmedImage;

  const lastSlash = withoutDigest.lastIndexOf('/');
  const lastColon = withoutDigest.lastIndexOf(':');
  const repo = lastColon > lastSlash ? withoutDigest.slice(0, lastColon) : withoutDigest;

  if (!repo) {
    return image;
  }
  return `${repo}:${cleanTag}`;
}

/**
 * Performs safe literal substring replacement without regex interpretation.
 */
export function replaceImagePattern(image: string, find: string, replaceWith: string): string {
  if (!find) {
    return image;
  }
  return image.split(find).join(replaceWith);
}
