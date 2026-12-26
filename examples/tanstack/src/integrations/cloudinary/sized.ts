/**
 * The same image no wider than `width`, in the best format and quality for
 * the browser: Cloudinary makes it from what the address asks for.
 */
export function sized(url: string, width: number): string {
  return url.replace(
    "/image/upload/",
    `/image/upload/c_limit,w_${width},f_auto,q_auto/`,
  );
}
