/** Opens the fold around `el`, if it is in a closed one: call before
 *  focusing or scrolling to something a fold may hide. */
export function openFoldAround(el: Element): void {
  el.closest("details.fold:not([open])")?.querySelector<HTMLElement>("summary")?.click();
}
