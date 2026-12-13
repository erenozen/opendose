// The PDF route of the project report: the report's HTML in a hidden
// frame, printed by the browser with the report's own print rules (the
// app's print sheet, app/print.css, is not involved). "Save as PDF" in
// the print dialog then writes the PDF. Browser only.

let frame: HTMLIFrameElement | null = null;

export function printReport(html: string, title: string): Promise<void> {
  frame?.remove();
  const f = document.createElement("iframe");
  frame = f;
  f.title = title;
  f.tabIndex = -1;
  f.setAttribute("aria-hidden", "true");
  // laid out at a page's width, off screen: a frame of no size can
  // print blank
  Object.assign(f.style, { position: "fixed", left: "-10000px", top: "0", width: "800px", height: "600px",
    border: "0" });
  return new Promise((resolve, reject) => {
    f.addEventListener("load", () => {
      const w = f.contentWindow;
      if (!w) { reject(new Error("the browser did not open the print view")); return; }
      w.addEventListener("afterprint", () => { if (frame === f) { f.remove(); frame = null; } }, { once: true });
      // images are data URIs: decoded by now, but wait one frame for layout
      requestAnimationFrame(() => {
        w.focus();
        w.print();
        resolve();
      });
    }, { once: true });
    f.srcdoc = html;
    document.body.appendChild(f);
  });
}
