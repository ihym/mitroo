// Pictures of a PDF's pages, for the model to read by eye what the file does
// not hold as text: scans, and letters drawn as shapes.

/**
 * The longest side, in pixels: about what models read a page at before they
 * scale it down.
 */
const LONGEST_SIDE = 1568;
/**
 * Claude refuses a tool result over 1 MB, and a picture grows by a third on
 * its way there as text, so MAX_PICTURES of these fit in one.
 */
const MAX_BYTES = 180_000;
export const MAX_PICTURES = 4;
/** JPEG qualities to try, until a page is small enough. */
const QUALITIES = [75, 55, 40, 25];

export interface PagePicture {
  page: number;
  jpeg: Uint8Array;
}

/**
 * The given pages as pictures. Those that cannot be drawn are left out, all of
 * them where the canvas has no build for the machine.
 */
export async function picturesOf(
  pdfFile: Uint8Array,
  pages: number[],
): Promise<PagePicture[]> {
  const pictures: PagePicture[] = [];
  try {
    const { createCanvas } = await import("@napi-rs/canvas");
    const { createIsomorphicCanvasFactory, getDocumentProxy } =
      await import("unpdf");
    const pdf = await getDocumentProxy(
      // pdf.js empties the array it is given.
      new Uint8Array(pdfFile),
      {
        CanvasFactory: await createIsomorphicCanvasFactory(
          () => import("@napi-rs/canvas"),
        ),
      },
    );
    // One at a time: a page's canvas takes several megabytes.
    for (const number of pages) {
      const page = await pdf.getPage(number);
      const { width, height } = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({
        scale: LONGEST_SIDE / Math.max(width, height),
      });
      const canvas = createCanvas(
        Math.round(viewport.width),
        Math.round(viewport.height),
      );
      await page.render({
        canvas: canvas as never,
        canvasContext: canvas.getContext("2d") as never,
        viewport,
      }).promise;
      for (const quality of QUALITIES) {
        const jpeg = await canvas.encode("jpeg", quality);
        if (jpeg.length <= MAX_BYTES) {
          pictures.push({ page: number, jpeg });
          break;
        }
      }
    }
  } catch {
    // The text still says which pages could not be read.
  }
  return pictures;
}
