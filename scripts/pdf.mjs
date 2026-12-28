/* The bundled PDF.js, loaded only when something needs it. */
const LIB = new URL("../lib/pdfjs/", import.meta.url).href;
export const route = src => /^(https?:|data:|blob:|\/)/.test(src) ? src : foundry.utils.getRoute(src);

export async function loadPdf(source) {
  const pdfjs = await import(`${LIB}pdf.min.mjs`);
  pdfjs.GlobalWorkerOptions.workerSrc = `${LIB}pdf.worker.min.mjs`;
  const from = typeof source === "string" ? { url: route(source) } : { data: source };
  const doc = await pdfjs.getDocument({ ...from, standardFontDataUrl: `${LIB}standard_fonts/`, isEvalSupported: false }).promise;
  return { pdfjs, doc };
}

export async function renderPage(doc, number, width = 1600) {
  const page = await doc.getPage(Math.min(Math.max(1, number), doc.numPages));
  const viewport = page.getViewport({ scale: width / page.getViewport({ scale: 1 }).width });
  const canvas = Object.assign(document.createElement("canvas"), { width: viewport.width, height: viewport.height });
  await page.render({ canvasContext: canvas.getContext("2d"), viewport }).promise;
  return { canvas, page, viewport };
}

/* Text of one page, rebuilt line by line. */
export async function pageText(doc, number) {
  const { items } = await (await doc.getPage(number)).getTextContent();
  let text = "", y = null;
  for (const item of items) {
    if (y !== null && Math.abs(item.transform[5] - y) > 3 && !text.endsWith("\n")) text += "\n";
    text += item.str + (item.hasEOL ? "\n" : "");
    y = item.transform[5];
  }
  return text.replace(/\n{2,}/g, "\n");
}
